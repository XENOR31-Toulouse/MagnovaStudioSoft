// Fournitures de montage (dos aimantés, épingles, anneaux, papier…) : le stock baisse tout seul
// quand une planche sort de l'imprimante, et un format dont une fourniture est à 0 n'est plus proposé.
import { KIND_LABEL, type Kind } from '#lib/types.ts';
import { all, get, run, tx } from './db';
import { getSetting } from './settings';

export type SupplyPer = 'piece' | 'sheet';
export type Supply = { id: number; name: string; per: SupplyPer; stock: number | null };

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

function move(supplyId: number, delta: number, at: number, eventId: number | null, sheetId: number | null) {
	run('INSERT INTO supply_moves (supply_id, delta, at, event_id, sheet_id) VALUES (?, ?, ?, ?, ?)', supplyId, delta, at, eventId, sheetId);
	// Stock pas encore compté (NULL) : on garde l'historique sans rien inventer.
	run('UPDATE supplies SET stock = MAX(0, stock + ?) WHERE id = ? AND stock IS NOT NULL', delta, supplyId);
}

/** « J'en ai rajouté » (ou retiré, avec un nombre négatif). */
export function restock(supplyId: number, quantity: number, now = Date.now()) {
	if (!Number.isInteger(quantity) || quantity === 0 || Math.abs(quantity) > 100_000) throw new Error('Quantité invalide.');
	tx(() => {
		run('UPDATE supplies SET stock = COALESCE(stock, 0) WHERE id = ?', supplyId);
		move(supplyId, quantity, now, null, null);
	});
}

/** Stock compté à la main (inventaire). */
export function setStock(supplyId: number, stock: number | null) {
	if (stock !== null && !(Number.isInteger(stock) && stock >= 0 && stock <= 1_000_000)) throw new Error('Stock invalide.');
	run('UPDATE supplies SET stock = ? WHERE id = ?', stock, supplyId);
}

/** État de chaque fourniture : stock, rythme récent, temps qu'elle tient encore, alerte. */
export function supplyStatus(now = Date.now()) {
	const supplies = all<Supply>('SELECT id, name, per, stock FROM supplies ORDER BY per DESC, name');
	const links = all<{ supply_id: number; product_id: number; name: string; active: number }>(
		'SELECT ps.supply_id, p.id AS product_id, p.name, p.active FROM product_supplies ps JOIN products p ON p.id = ps.product_id ORDER BY p.id'
	);
	const used = all<{ supply_id: number; n: number; first: number }>(
		'SELECT supply_id, -SUM(delta) AS n, MIN(at) AS first FROM supply_moves WHERE delta < 0 AND at >= ? GROUP BY supply_id',
		now - WINDOW
	);
	const alert = alertMinutes();
	return supplies.map((s) => {
		const u = used.find((x) => x.supply_id === s.id);
		// Par heure, depuis la première consommation de la fenêtre (au moins 30 min, pour ne pas s'affoler au début).
		const perHour = u ? u.n / (Math.max(now - u.first, 1800_000) / 3600_000) : 0;
		const hoursLeft = s.stock !== null && perHour > 0 ? s.stock / perHour : null;
		const out = s.stock === 0;
		const low = out || (hoursLeft !== null && hoursLeft * 60 < alert);
		return {
			...s,
			products: links.filter((l) => l.supply_id === s.id).map((l) => ({ id: l.product_id, name: l.name, active: !!l.active })),
			perHour: Math.round(perHour * 10) / 10,
			hoursLeft,
			out,
			low
		};
	});
}

/** Les fournitures à surveiller (barre de l'espace pro). */
export const supplyAlerts = (now = Date.now()) => supplyStatus(now).filter((s) => s.low);

/**
 * À emporter pour un événement : ce qu'a consommé l'événement passé le plus proche
 * (même nom d'abord, sinon le dernier), plus 10 % de marge.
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
	const ref = past.find((p) => stem(p.name) === stem(ev.name)) ?? past[0];
	if (!ref) return null;
	const rows = all<{ id: number; name: string; stock: number | null; n: number }>(
		`SELECT s.id, s.name, s.stock, -SUM(m.delta) AS n FROM supply_moves m JOIN supplies s ON s.id = m.supply_id
		 WHERE m.event_id = ? AND m.delta < 0 GROUP BY s.id ORDER BY s.name`,
		ref.id
	);
	return {
		from: ref,
		items: rows.map((r) => {
			const need = Math.ceil(r.n * 1.1);
			return { id: r.id, name: r.name, used: r.n, need, stock: r.stock, missing: r.stock === null ? null : Math.max(0, need - r.stock) };
		})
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
