// Fournitures de montage (dos aimantés, épingles, anneaux, papier…) : le stock baisse tout seul
// quand une planche sort de l'imprimante, et un format dont une fourniture est à 0 n'est plus proposé.
import { sheetLayout } from '#lib/layout.ts';
import { KIND_LABEL, type FailReason, type Kind } from '#lib/types.ts';
import { all, get, run, tx } from './db';
import { getSetting, getSettings } from './settings';

export type SupplyPer = 'piece' | 'sheet';
export type Supply = {
	id: number;
	name: string;
	per: SupplyPer;
	stock: number | null;
	pack_cents: number | null;
	pack_size: number;
	supplier: string | null;
	url: string | null;
	reorder_at: number | null;
};
const SUPPLY_COLS = 'id, name, per, stock, pack_cents, pack_size, supplier, url, reorder_at';

/** Prix d'une unité (une pièce, une feuille), en centimes non arrondis ; null si le prix n'est pas saisi. */
export const unitCents = (s: Pick<Supply, 'pack_cents' | 'pack_size'>) => (s.pack_cents === null ? null : s.pack_cents / Math.max(1, s.pack_size));

/**
 * Coût matière d'une pièce de chaque format, d'après le prix des fournitures :
 * ses fournitures « par pièce », plus le papier divisé par le nombre de pièces par planche.
 * null quand une de ses fournitures n'a pas de prix (ou qu'il n'en a aucune).
 */
export function supplyCosts() {
	const settings = getSettings();
	const supplies = all<Supply>(`SELECT ${SUPPLY_COLS} FROM supplies`);
	const links = all<{ product_id: number; supply_id: number }>('SELECT product_id, supply_id FROM product_supplies');
	const products = all<{ id: number; width_mm: number; height_mm: number; bleed_mm: number }>('SELECT id, width_mm, height_mm, bleed_mm FROM products');
	const linked = (s: Supply) => links.filter((l) => l.supply_id === s.id).map((l) => l.product_id);
	// Formats qui ont leur papier attitré : le papier par défaut (lié à aucun format) ne les concerne pas.
	const ownPaper = new Set(supplies.filter((s) => s.per === 'sheet').flatMap(linked));
	const costs = new Map<number, number | null>();
	for (const p of products) {
		const perSheet = sheetLayout(p, settings).capacity;
		const mine = supplies.filter((s) => {
			const ids = linked(s);
			return ids.includes(p.id) || (s.per === 'sheet' && ids.length === 0 && !ownPaper.has(p.id));
		});
		if (!mine.some((s) => s.per === 'piece') || !perSheet) {
			costs.set(p.id, null);
			continue;
		}
		let cents: number | null = 0;
		for (const s of mine) {
			const u = unitCents(s);
			if (u === null) {
				cents = null;
				break;
			}
			cents += s.per === 'sheet' ? u / perSheet : u;
		}
		costs.set(p.id, cents === null ? null : Math.round(cents * 10) / 10);
	}
	return costs;
}

/** Fenêtre du « rythme du jour » : la consommation des 3 dernières heures. */
const WINDOW = 3 * 3600_000;

/** Ce qu'il faut sous chaque type d'objet (noms par défaut, modifiables). */
const PART: Record<Kind, string> = {
	magnet: 'Dos aimanté',
	badge: 'Dos à épingle',
	keychain: 'Attache porte-clés',
	opener: 'Support décapsuleur'
};

export const alertMinutes = () => Number(getSetting('supply_alert_min') ?? 60);

/**
 * Décompte une planche imprimée : une fourniture « par pièce » pour chaque pièce, « par planche » une fois.
 * Réimpression : seul le papier repart ; les dos ne servent qu'au montage, une seule fois.
 */
export function consumeSheet(sheetId: number, eventId: number, now = Date.now(), reprint = false) {
	const perPiece = reprint ? [] : all<{ supply_id: number; n: number }>(
		`SELECT ps.supply_id, COUNT(*) AS n FROM sheet_slots ss
		 JOIN order_items oi ON oi.id = ss.order_item_id
		 JOIN product_supplies ps ON ps.product_id = oi.product_id
		 JOIN supplies s ON s.id = ps.supply_id AND s.per = 'piece'
		 WHERE ss.sheet_id = ? GROUP BY ps.supply_id`,
		sheetId
	);
	// Papier : celui lié au format de la planche ; sinon celui qui n'est lié à aucun format (le papier « par défaut »).
	const perSheet = all<{ supply_id: number }>(
		`SELECT s.id AS supply_id FROM supplies s
		 WHERE s.per = 'sheet' AND (
		   EXISTS (SELECT 1 FROM product_supplies ps JOIN sheets sh ON sh.product_id = ps.product_id WHERE ps.supply_id = s.id AND sh.id = ?)
		   OR (NOT EXISTS (SELECT 1 FROM product_supplies ps WHERE ps.supply_id = s.id)
		       AND NOT EXISTS (SELECT 1 FROM product_supplies ps JOIN supplies o ON o.id = ps.supply_id AND o.per = 'sheet'
		                       JOIN sheets sh ON sh.product_id = ps.product_id WHERE sh.id = ?)))`,
		sheetId,
		sheetId
	).map((s) => ({ ...s, n: 1 }));
	for (const { supply_id, n } of [...perPiece, ...perSheet]) move(supply_id, -n, now, eventId, sheetId);
}

function move(supplyId: number, delta: number, at: number, eventId: number | null, sheetId: number | null, reason: string | null = null) {
	run('INSERT INTO supply_moves (supply_id, delta, at, event_id, sheet_id, reason) VALUES (?, ?, ?, ?, ?, ?)', supplyId, delta, at, eventId, sheetId, reason);
	// Stock pas encore compté (NULL) : on garde l'historique sans rien inventer.
	run('UPDATE supplies SET stock = MAX(0, stock + ?) WHERE id = ? AND stock IS NOT NULL', delta, supplyId);
}

/**
 * Une pièce ratée a-t-elle gâché sa fourniture ? Oui si elle était montée, ou si le défaut vient du montage
 * (bulle, coupe, autre). Non pour un défaut vu sur le tirage (couleur, photo) avant de la monter.
 */
export const wastesSupply = (reason: FailReason, assembled: boolean) => assembled || !['color', 'photo'].includes(reason);

/**
 * Pièce ratée sans être montée : son dos (et le reste « par pièce ») revient en stock, puisque
 * la pièce refaite en reprendra un. sign = -1 annule ce retour (« à refaire » annulé).
 */
export function returnPiece(productId: number, eventId: number, sheetId: number, sign: 1 | -1 = 1, now = Date.now()) {
	const ids = all<{ id: number }>(
		"SELECT s.id FROM product_supplies ps JOIN supplies s ON s.id = ps.supply_id AND s.per = 'piece' WHERE ps.product_id = ?",
		productId
	);
	for (const { id } of ids) move(id, sign, now, eventId, sheetId, 'return');
}

/** Part des pièces sorties dont la fourniture a été gâchée au montage, par fourniture « par pièce ». */
export function breakageBySupply() {
	const rows = all<{ supply_id: number; lost: number; n: number }>(
		`SELECT ps.supply_id, SUM(ss.failed_at IS NOT NULL AND COALESCE(ss.wasted, 1) = 1) AS lost, COUNT(*) AS n
		 FROM sheet_slots ss JOIN sheets sh ON sh.id = ss.sheet_id AND sh.status = 'printed'
		 JOIN order_items oi ON oi.id = ss.order_item_id
		 JOIN product_supplies ps ON ps.product_id = oi.product_id
		 JOIN supplies s ON s.id = ps.supply_id AND s.per = 'piece' GROUP BY ps.supply_id`
	);
	return new Map(rows.map((r) => [r.supply_id, { lost: r.lost, pieces: r.n, rate: r.n ? r.lost / r.n : 0 }]));
}

/** « J'en ai rajouté » (ou retiré, avec un nombre négatif). */
export function restock(supplyId: number, quantity: number, now = Date.now()) {
	if (!Number.isInteger(quantity) || quantity === 0 || Math.abs(quantity) > 100_000) throw new Error('Quantité invalide.');
	tx(() => {
		run('UPDATE supplies SET stock = COALESCE(stock, 0) WHERE id = ?', supplyId);
		move(supplyId, quantity, now, null, null, 'restock');
	});
}

/** Stock compté à la main (inventaire) : l'écart avec le stock d'avant reste dans l'historique. */
export function setStock(supplyId: number, stock: number | null, now = Date.now()) {
	if (stock !== null && !(Number.isInteger(stock) && stock >= 0 && stock <= 1_000_000)) throw new Error('Stock invalide.');
	const before = get<{ stock: number | null }>('SELECT stock FROM supplies WHERE id = ?', supplyId)?.stock ?? null;
	if (stock === before) return;
	run('UPDATE supplies SET stock = ? WHERE id = ?', stock, supplyId);
	if (stock !== null)
		run("INSERT INTO supply_moves (supply_id, delta, at, reason) VALUES (?, ?, ?, 'count')", supplyId, stock - (before ?? 0), now);
}

/** Un réassort se défait (faute de frappe) : le mouvement disparaît et le stock revient. Les autres mouvements restent. */
export function undoRestock(moveId: number) {
	const m = get<{ supply_id: number; delta: number }>(
		"SELECT supply_id, delta FROM supply_moves WHERE id = ? AND sheet_id IS NULL AND event_id IS NULL AND (reason = 'restock' OR reason IS NULL)",
		moveId
	);
	if (!m) throw new Error('Seul un réassort peut être annulé.');
	tx(() => {
		run('DELETE FROM supply_moves WHERE id = ?', moveId);
		run('UPDATE supplies SET stock = MAX(0, stock - ?) WHERE id = ? AND stock IS NOT NULL', m.delta, m.supply_id);
	});
}

export type JournalEntry = { id: number; kind: 'print' | 'restock' | 'count'; delta: number; at: number; event: string | null; sheets: number };

/**
 * Historique d'une fourniture, du plus récent au plus ancien : réassorts et inventaires un par un,
 * impressions regroupées par événement (dos rendus déduits).
 */
export function supplyJournal(supplyId: number, limit = 20): JournalEntry[] {
	return all<{ id: number; kind: JournalEntry['kind']; delta: number; at: number; event: string | null; sheets: number }>(
		`SELECT m.id, CASE m.reason WHEN 'count' THEN 'count' ELSE 'restock' END AS kind, m.delta, m.at, NULL AS event, 0 AS sheets
		 FROM supply_moves m WHERE m.supply_id = ? AND m.sheet_id IS NULL AND m.event_id IS NULL
		 UNION ALL
		 SELECT MAX(m.id), 'print', SUM(m.delta), MAX(m.at), e.name, COUNT(DISTINCT m.sheet_id)
		 FROM supply_moves m LEFT JOIN events e ON e.id = m.event_id
		 WHERE m.supply_id = ? AND (m.sheet_id IS NOT NULL OR m.event_id IS NOT NULL) GROUP BY m.event_id
		 ORDER BY at DESC LIMIT ?`,
		supplyId,
		supplyId,
		limit
	);
}

/** Commande pas encore payée qui garde sa place : précommande, ou passée depuis moins de 2 h (au-delà, client parti). */
const PENDING_HOLD = 2 * 3600_000;

/**
 * Ce qui est déjà promis mais pas encore sorti de l'imprimante, par fourniture :
 * pièces sur des planches pas encore imprimées, et commandes en attente de paiement.
 * Le papier : une feuille par planche en attente.
 */
export function reservedBySupply(now = Date.now()) {
	const rows = all<{ supply_id: number; n: number }>(
		`WITH waiting (product_id, n) AS (
		   SELECT oi.product_id, COUNT(*) FROM sheet_slots ss
		   JOIN sheets s ON s.id = ss.sheet_id AND s.status != 'printed' AND s.printed_at IS NULL
		   JOIN order_items oi ON oi.id = ss.order_item_id GROUP BY oi.product_id
		   UNION ALL
		   SELECT oi.product_id, SUM(oi.copies) FROM order_items oi
		   JOIN orders o ON o.id = oi.order_id JOIN events e ON e.id = o.event_id
		   WHERE o.status = 'pending' AND e.status != 'closed' AND (o.preorder = 1 OR o.created_at >= ?) GROUP BY oi.product_id
		 )
		 SELECT ps.supply_id, SUM(w.n) AS n FROM waiting w
		 JOIN product_supplies ps ON ps.product_id = w.product_id
		 JOIN supplies su ON su.id = ps.supply_id AND su.per = 'piece' GROUP BY ps.supply_id
		 UNION ALL
		 SELECT su.id, COUNT(*) FROM sheets sh JOIN supplies su ON su.per = 'sheet'
		 WHERE sh.status != 'printed' AND EXISTS (SELECT 1 FROM sheet_slots WHERE sheet_id = sh.id)
		   AND (EXISTS (SELECT 1 FROM product_supplies ps WHERE ps.supply_id = su.id AND ps.product_id = sh.product_id)
		        OR (NOT EXISTS (SELECT 1 FROM product_supplies ps WHERE ps.supply_id = su.id)
		            AND NOT EXISTS (SELECT 1 FROM product_supplies ps JOIN supplies o ON o.id = ps.supply_id AND o.per = 'sheet'
		                            WHERE ps.product_id = sh.product_id)))
		 GROUP BY su.id`,
		now - PENDING_HOLD
	);
	return new Map(rows.map((r) => [r.supply_id, r.n]));
}

/** Formats dont une fourniture comptée n'a plus rien de libre (stock moins ce qui est déjà promis). */
export function unavailableProducts(now = Date.now()) {
	const reserved = reservedBySupply(now);
	const links = all<{ product_id: number; supply_id: number; stock: number }>(
		'SELECT ps.product_id, ps.supply_id, s.stock FROM product_supplies ps JOIN supplies s ON s.id = ps.supply_id WHERE s.stock IS NOT NULL'
	);
	return new Set(links.filter((l) => l.stock - (reserved.get(l.supply_id) ?? 0) <= 0).map((l) => l.product_id));
}

/**
 * Une commande qui demande plus de pièces qu'il n'en reste de libres :
 * le message pour le client, ou null si tout tient.
 */
export function shortage(items: { productId: number; copies: number }[], now = Date.now()) {
	const reserved = reservedBySupply(now);
	const wanted = new Map<number, number>();
	for (const it of items) wanted.set(it.productId, (wanted.get(it.productId) ?? 0) + it.copies);
	const links = all<{ product_id: number; supply_id: number; stock: number; name: string }>(
		`SELECT ps.product_id, ps.supply_id, s.stock, p.name FROM product_supplies ps
		 JOIN supplies s ON s.id = ps.supply_id AND s.per = 'piece' AND s.stock IS NOT NULL
		 JOIN products p ON p.id = ps.product_id`
	);
	for (const supplyId of new Set(links.map((l) => l.supply_id))) {
		const mine = links.filter((l) => l.supply_id === supplyId && wanted.has(l.product_id));
		if (!mine.length) continue;
		const need = mine.reduce((n, l) => n + wanted.get(l.product_id)!, 0);
		const free = Math.max(0, mine[0].stock - (reserved.get(supplyId) ?? 0));
		if (need > free) {
			const names = mine.map((l) => `« ${l.name} »`).join(', ');
			return free ? `Il ne reste que ${free} pièce${free > 1 ? 's' : ''} ${names} pour l’instant.` : `${names} : plus disponible pour l’instant.`;
		}
	}
	return null;
}

/** État de chaque fourniture : stock, rythme récent, temps qu'elle tient encore, alerte. */
export function supplyStatus(now = Date.now()) {
	const supplies = all<Supply>(`SELECT ${SUPPLY_COLS} FROM supplies ORDER BY per DESC, name`);
	const links = all<{ supply_id: number; product_id: number; name: string; active: number }>(
		'SELECT ps.supply_id, p.id AS product_id, p.name, p.active FROM product_supplies ps JOIN products p ON p.id = ps.product_id ORDER BY p.id'
	);
	const used = all<{ supply_id: number; n: number; first: number }>(
		'SELECT supply_id, -SUM(delta) AS n, MIN(at) AS first FROM supply_moves WHERE delta < 0 AND sheet_id IS NOT NULL AND at >= ? GROUP BY supply_id',
		now - WINDOW
	);
	const alert = alertMinutes();
	const reservedMap = reservedBySupply(now);
	const breakage = breakageBySupply();
	return supplies.map((s) => {
		const u = used.find((x) => x.supply_id === s.id);
		const reserved = reservedMap.get(s.id) ?? 0;
		// Libre : ce qui reste une fois servies les pièces déjà commandées.
		const available = s.stock === null ? null : Math.max(0, s.stock - reserved);
		// Par heure, depuis la première consommation de la fenêtre (au moins 30 min, pour ne pas s'affoler au début).
		const perHour = u ? u.n / (Math.max(now - u.first, 1800_000) / 3600_000) : 0;
		const hoursLeft = available !== null && perHour > 0 ? available / perHour : null;
		const out = available === 0;
		const low = out || (hoursLeft !== null && hoursLeft * 60 < alert);
		// Sous le seuil de réassort : à racheter, sans être urgent pour autant.
		const reorder = available !== null && s.reorder_at !== null && available < s.reorder_at;
		return {
			...s,
			products: links.filter((l) => l.supply_id === s.id).map((l) => ({ id: l.product_id, name: l.name, active: !!l.active })),
			reserved,
			available,
			unitCents: unitCents(s),
			breakage: breakage.get(s.id) ?? null,
			perHour: Math.round(perHour * 10) / 10,
			hoursLeft,
			out,
			low,
			reorder
		};
	});
}

/** Les fournitures à surveiller (barre de l'espace pro). */
export const supplyAlerts = (now = Date.now()) => supplyStatus(now).filter((s) => s.low);

/** Événements de référence : les 3 derniers du même nom (« Marché de Noël 2025 », « … 2024 »), sinon les 3 derniers. */
const REFS = 3;

/**
 * À emporter pour un événement : la consommation moyenne des événements de référence, plus 10 % de marge,
 * et jamais moins que les précommandes déjà reçues, plus la même marge et la casse habituelle
 * (la moyenne passée, elle, compte déjà les pièces refaites).
 */
export function packingList(eventId: number) {
	const ev = get<{ name: string; date: string }>('SELECT name, date FROM events WHERE id = ?', eventId);
	if (!ev) return null;
	const past = all<{ id: number; name: string; date: string }>(
		`SELECT e.id, e.name, e.date FROM events e WHERE e.id != ? AND EXISTS (SELECT 1 FROM supply_moves m WHERE m.event_id = e.id AND m.delta < 0)
		 ORDER BY e.date DESC, e.id DESC`,
		eventId
	);
	const stem = (n: string) => n.toLowerCase().replace(/\d{4}/g, '').trim();
	const same = past.filter((p) => stem(p.name) === stem(ev.name));
	const refs = (same.length ? same : past).slice(0, REFS);
	const used = refs.length
		? all<{ id: number; n: number }>(
				`SELECT supply_id AS id, -SUM(delta) AS n FROM supply_moves
				 WHERE event_id IN (${refs.map(() => '?').join(',')}) GROUP BY supply_id`,
				...refs.map((r) => r.id)
			)
		: [];
	// Précommandes de cet événement : des pièces sûres.
	const pre = all<{ id: number; n: number }>(
		`SELECT ps.supply_id AS id, SUM(oi.copies) AS n FROM order_items oi
		 JOIN orders o ON o.id = oi.order_id AND o.event_id = ? AND o.preorder = 1 AND o.status != 'cancelled'
		 JOIN product_supplies ps ON ps.product_id = oi.product_id
		 JOIN supplies s ON s.id = ps.supply_id AND s.per = 'piece' GROUP BY ps.supply_id`,
		eventId
	);
	const supplies = all<{ id: number; name: string; stock: number | null }>('SELECT id, name, stock FROM supplies ORDER BY name');
	const breakage = breakageBySupply();
	const items = supplies.flatMap((s) => {
		const avg = (used.find((u) => u.id === s.id)?.n ?? 0) / Math.max(1, refs.length);
		const preorders = pre.find((p) => p.id === s.id)?.n ?? 0;
		if (avg <= 0 && preorders <= 0) return [];
		const need = Math.ceil(Math.max(avg * 1.1, preorders * (1.1 + (breakage.get(s.id)?.rate ?? 0))));
		return [
			{
				id: s.id,
				name: s.name,
				used: Math.round(avg * 10) / 10,
				preorders,
				need,
				stock: s.stock,
				missing: s.stock === null ? null : Math.max(0, need - s.stock)
			}
		];
	});
	if (!items.length) return null;
	return { from: refs, items };
}

/**
 * À racheter : de quoi repasser au-dessus du seuil de réassort, et couvrir la liste à emporter
 * du prochain événement. Arrondi au lot entier, groupé par fournisseur. Stocks pas comptés : ignorés.
 */
export function shoppingList(pack: ReturnType<typeof packingList> = null, now = Date.now()) {
	const items = supplyStatus(now).flatMap((s) => {
		if (s.available === null) return [];
		const need = pack?.items.find((i) => i.id === s.id)?.need ?? 0;
		const target = Math.max(need, s.reorder_at ?? 0);
		if (s.available >= target) return [];
		const size = Math.max(1, s.pack_size);
		const packs = Math.max(1, Math.ceil((target - s.available) / size));
		return [
			{
				id: s.id,
				name: s.name,
				supplier: s.supplier?.trim() || null,
				url: s.url,
				packs,
				packSize: size,
				quantity: packs * size,
				cents: s.pack_cents === null ? null : packs * s.pack_cents,
				forEvent: need > (s.reorder_at ?? 0)
			}
		];
	});
	const suppliers = [...new Set(items.map((i) => i.supplier))].sort((a, b) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b, 'fr')));
	return {
		groups: suppliers.map((supplier) => ({ supplier, items: items.filter((i) => i.supplier === supplier) })),
		total: items.reduce((t, i) => t + (i.cents ?? 0), 0),
		unpriced: items.some((i) => i.cents === null)
	};
}

/** Première mise en place : une fourniture par format actif, plus le papier, stocks « à compter ». */
export function createDefaultSupplies() {
	return tx(() => {
		let n = 0;
		const products = all<{ id: number; name: string; kind: Kind }>('SELECT id, name, kind FROM products WHERE active = 1 ORDER BY id');
		for (const p of products) {
			if (get('SELECT 1 FROM product_supplies WHERE product_id = ?', p.id)) continue;
			const short = p.name.replace(new RegExp(`^${KIND_LABEL[p.kind].one}\\s+`, 'i'), '');
			const { id } = run("INSERT INTO supplies (name, per) VALUES (?, 'piece')", `${PART[p.kind]} · ${short}`);
			run('INSERT INTO product_supplies (product_id, supply_id) VALUES (?, ?)', p.id, id);
			n++;
		}
		if (!get("SELECT 1 FROM supplies WHERE per = 'sheet'")) {
			run("INSERT INTO supplies (name, per) VALUES ('Papier photo A4', 'sheet')");
			n++;
		}
		return n;
	});
}
