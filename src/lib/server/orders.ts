import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MONTH_RE } from '#lib/calendar.ts';
import { cellOf, packSheet, type Box } from '#lib/packing.ts';
import { bestPrice } from '#lib/pricing.ts';
import { FAIL_REASONS, takesOrders, type EventRow, type FailReason, type Order, type PaymentMethod, type Product, type Sheet } from '#lib/types.ts';
import { DATA_DIR, all, db, get, run, tx } from './db';
import { eventOffer, getEvent } from './catalog';
import { eventDir, toAbs, toRel } from './files';
import { notify } from './bus';
import { purgeDrops } from './drops';
import { consumeSheet, returnPiece, shortage, wastesSupply } from './supplies';
import { sheetPdf } from './pdf';
import { layoutSlots, sheetSlots, sheetSummary } from './sheets';
import { getSettings } from './settings';

export class OrderError extends Error {}

export const UPLOAD_ID = /^[0-9a-f-]{36}$/;
/** Fichier d'une photo envoyée : le produit est dans le nom, pour vérifier la commande. */
export const uploadPath = (eventId: number, productId: number, uploadId: string) =>
	path.join(eventDir(eventId), 'uploads', `${productId}_${uploadId}.jpg`);

export type NewOrder = {
	firstName: string;
	email?: string | null;
	/** « stand » : saisie par la tablette du stand pour un client. */
	source?: 'stand' | null;
	/** Identifiant de l'invité (son téléphone), pour le quota de pièces offertes. */
	guest?: string | null;
	/** month : « 2027-01 », obligatoire pour un magnet calendrier. */
	items: { upload: string; productId: number; copies: number; month?: string | null }[];
};

/** Calcule le total à partir des packs de l'événement ; c'est toujours le serveur qui fixe le prix. */
export function priceItems(eventId: number, items: NewOrder['items']) {
	const offer = eventOffer(eventId);
	let total = 0;
	const counts = new Map<number, number>();
	for (const it of items) counts.set(it.productId, (counts.get(it.productId) ?? 0) + it.copies);
	for (const [productId, n] of counts) {
		const prod = offer.find((p) => p.id === productId);
		if (!prod) throw new OrderError('Produit indisponible sur cet événement.');
		const best = bestPrice(n, prod.packs);
		if (!best) throw new OrderError(`La quantité de « ${prod.name} » ne correspond à aucun pack.`);
		total += best.cents;
	}
	return total;
}

export function createOrder(event: EventRow, input: NewOrder) {
	if (!takesOrders(event)) throw new OrderError("Les commandes ne sont pas ouvertes pour l'instant.");
	const firstName = input.firstName.trim().slice(0, 40);
	if (!firstName) throw new OrderError('Le prénom est obligatoire.');
	const email = input.email?.trim().slice(0, 120) || null;
	if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new OrderError('Email invalide.');
	if (!input.items.length) throw new OrderError('Ajoute au moins une photo.');
	if (input.items.reduce((s, i) => s + i.copies, 0) > 200) throw new OrderError('Commande trop grande.');
	for (const it of input.items) {
		if (!UPLOAD_ID.test(it.upload) || !Number.isInteger(it.copies) || it.copies < 1 || it.copies > 50)
			throw new OrderError('Photo invalide.');
		if (!fs.existsSync(uploadPath(event.id, it.productId, it.upload)))
			throw new OrderError('Une photo est introuvable, renvoie-la.');
	}
	const offer = eventOffer(event.id);
	for (const it of input.items) {
		const calendar = offer.find((p) => p.id === it.productId)?.template === 'calendar';
		if (calendar ? !MONTH_RE.test(it.month ?? '') : it.month) throw new OrderError('Mois du calendrier invalide.');
	}
	const total = priceItems(event.id, input.items);
	const guest = input.guest && /^[\w-]{8,64}$/.test(input.guest) ? input.guest : null;
	const order = tx(() => {
		// Dans la transaction : deux clients ne peuvent pas prendre les mêmes derniers dos.
		const short = event.status === 'open' ? shortage(input.items) : null;
		if (short) throw new OrderError(short);
		const gift = offeredShare(event, input.items, guest, total);
		const { n } = get<{ n: number }>('SELECT COALESCE(MAX(number), 0) + 1 AS n FROM orders WHERE event_id = ?', event.id)!;
		const token = randomBytes(16).toString('base64url');
		const { id } = run(
			`INSERT INTO orders (event_id, number, token, first_name, email, total_cents, created_at, source, guest, offered_cents, offered_pieces, preorder)
			 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			event.id,
			n,
			token,
			firstName,
			email,
			total,
			Date.now(),
			input.source ?? null,
			guest,
			gift.cents,
			gift.pieces,
			event.status === 'draft' ? 1 : 0
		);
		for (const it of input.items)
			run(
				'INSERT INTO order_items (order_id, product_id, image, copies, month) VALUES (?, ?, ?, ?, ?)',
				id,
				it.productId,
				toRel(uploadPath(event.id, it.productId, it.upload)),
				it.copies,
				it.month ?? null
			);
		return { id, number: n, token, due: total - gift.cents, offered: gift.cents };
	});
	notify({ eventId: event.id, kind: 'order_new' });
	return order;
}

/** Pièces déjà offertes sur l'événement (toutes, ou celles d'un invité). */
export function offeredUsed(eventId: number, guest: string | null = null) {
	return get<{ n: number }>(
		`SELECT COALESCE(SUM(offered_pieces), 0) AS n FROM orders WHERE event_id = ? AND status != 'cancelled'${guest ? ' AND guest = ?' : ''}`,
		...(guest ? [eventId, guest] : [eventId])
	)!.n;
}

/**
 * Événement offert (mariage, entreprise) : combien de pièces de la commande l'hôte paie, et pour combien.
 * Limité par le quota de l'invité et le plafond total ; au-delà, payant au stand ou refusé.
 */
function offeredShare(event: EventRow, items: NewOrder['items'], guest: string | null, total: number) {
	if (!event.offered_by) return { pieces: 0, cents: 0 };
	const pieces = items.reduce((s, i) => s + i.copies, 0);
	const left = Math.max(
		0,
		Math.min(
			event.offered_per_guest ? event.offered_per_guest - (guest ? offeredUsed(event.id, guest) : 0) : Infinity,
			event.offered_cap ? event.offered_cap - offeredUsed(event.id) : Infinity
		)
	);
	const n = Math.min(pieces, left);
	if (n < pieces && !event.offered_extra)
		throw new OrderError(
			n
				? `${event.offered_by} offre${/&| et /.test(event.offered_by) ? 'nt' : ''} encore ${n} pièce${n > 1 ? 's' : ''} : retires-en ${pieces - n}.`
				: 'Tu as déjà eu toutes tes pièces offertes.'
		);
	if (n === pieces) return { pieces: n, cents: total };
	if (n === 0) return { pieces: 0, cents: 0 };
	// Prix des n premières pièces (dans l'ordre de la commande) ; sinon au prorata si ce nombre n'est pas un pack.
	let rest = n;
	const subset = items.flatMap((i) => {
		const c = Math.min(i.copies, rest);
		rest -= c;
		return c ? [{ ...i, copies: c }] : [];
	});
	try {
		return { pieces: n, cents: Math.min(total, priceItems(event.id, subset)) };
	} catch {
		return { pieces: n, cents: Math.round((total * n) / pieces) };
	}
}

const getOrder = (id: number) => get<Order>('SELECT * FROM orders WHERE id = ?', id);

/**
 * Encaissement au stand : la commande part dans les planches.
 * Sans moyen de paiement (null) : commande entièrement offerte par l'hôte.
 */
export async function payOrder(orderId: number, method: PaymentMethod | null) {
	const order = getOrder(orderId);
	if (!order) throw new OrderError('Commande introuvable.');
	if (order.status !== 'pending') throw new OrderError('Commande déjà payée ou annulée.');
	if (getEvent(order.event_id)!.status === 'draft') throw new OrderError('Précommande : à encaisser une fois l’événement ouvert.');
	if (method === null && order.total_cents > order.offered_cents) throw new OrderError('Il reste une part à payer.');
	const event = getEvent(order.event_id)!;
	tx(() => {
		run("UPDATE orders SET status = 'paid', payment_method = ?, paid_at = ? WHERE id = ?", method, Date.now(), orderId);
		const touched = placeOrderOnSheets(orderId, event.id);
		// Précommande : le client attend au stand, sa planche part tout de suite.
		if (event.print_mode === 'immediate' || order.preorder) markReady([...touched]);
		refreshOrderStatuses(event.id);
	});
	await finalizeReadySheets();
	notify({ eventId: event.id, kind: 'order' });
}

export function cancelOrder(orderId: number) {
	const order = getOrder(orderId);
	if (!order) throw new OrderError('Commande introuvable.');
	if (order.status === 'cancelled' || order.status === 'delivered') return;
	tx(() => {
		const sent = get<{ n: number }>(
			`SELECT COUNT(*) AS n FROM sheet_slots ss JOIN sheets s ON s.id = ss.sheet_id
			 JOIN order_items oi ON oi.id = ss.order_item_id
			 WHERE oi.order_id = ? AND s.status != 'filling'`,
			orderId
		)!.n;
		if (sent > 0) throw new OrderError('Déjà envoyée à l’imprimante : annulation impossible.');
		run('DELETE FROM sheet_slots WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id = ?)', orderId);
		run("UPDATE orders SET status = 'cancelled' WHERE id = ?", orderId);
	});
	notify({ eventId: order.event_id, kind: 'order' });
}

export function deliverOrder(orderId: number) {
	const order = getOrder(orderId);
	if (!order || !['paid', 'printing', 'printed'].includes(order.status))
		throw new OrderError('Commande pas encore payée.');
	run("UPDATE orders SET status = 'delivered', delivered_at = ? WHERE id = ?", Date.now(), orderId);
	notify({ eventId: order.event_id, kind: 'order' });
}

type SlotBox = Box & { itemId: number };

const itemBoxes = (where: string, id: number) =>
	all<{ id: number; copies: number; product_id: number } & Pick<Product, 'name' | 'width_mm' | 'height_mm' | 'bleed_mm' | 'template'>>(
		`SELECT oi.id, oi.copies, oi.product_id, p.name, p.width_mm, p.height_mm, p.bleed_mm, p.template
		 FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE ${where} ORDER BY oi.id`,
		id
	);

/**
 * Place la commande sur UNE planche, tous formats mélangés : la première planche en cours où elle
 * tient en entier, sinon une nouvelle. Seule une commande plus grande qu'une planche est répartie.
 */
function placeOrderOnSheets(orderId: number, eventId: number) {
	const settings = getSettings();
	const fits = (boxes: Box[]) => packSheet(boxes, settings) !== null;
	const items = itemBoxes('oi.order_id = ?', orderId);
	const boxes = items.flatMap((it) => {
		if (!fits([cellOf(it)])) throw new OrderError(`Le format « ${it.name} » ne tient pas sur une planche A4.`);
		return Array.from({ length: it.copies }, () => ({ itemId: it.id, ...cellOf(it) }));
	});
	return placeBoxes(eventId, boxes, items[0].product_id, false);
}

/** Pose des pièces ensemble sur une planche en cours (ou plusieurs si elles ne tiennent pas sur une seule). */
function placeBoxes(eventId: number, boxes: SlotBox[], firstProduct: number, remake: boolean) {
	const settings = getSettings();
	const fits = (b: Box[]) => packSheet(b, settings) !== null;
	const existing = (sheetId: number) => sheetSlots(sheetId).map(cellOf);
	const newSheet = () =>
		run(
			'INSERT INTO sheets (event_id, product_id, capacity, created_at) VALUES (?, ?, 0, ?)',
			eventId,
			firstProduct, // format du premier magnet, pour l'historique ; une planche peut en mélanger plusieurs
			Date.now()
		).id;

	// Groupes à poser ensemble : toute la commande, ou des morceaux d'une planche si elle est trop grande.
	let chunks: SlotBox[][] = [boxes];
	if (!fits(boxes)) {
		chunks = [[]];
		for (const b of boxes) {
			if (!fits([...chunks.at(-1)!, b])) chunks.push([]);
			chunks.at(-1)!.push(b);
		}
	}

	const touched = new Set<number>();
	for (const chunk of chunks) {
		const filling = all<{ id: number }>("SELECT id FROM sheets WHERE event_id = ? AND status = 'filling' ORDER BY id", eventId);
		const sheetId = filling.find((sh) => fits([...existing(sh.id), ...chunk]))?.id ?? newSheet();
		let pos = all<{ p: number | null }>('SELECT MAX(position) AS p FROM sheet_slots WHERE sheet_id = ?', sheetId)[0].p ?? -1;
		for (const b of chunk)
			run('INSERT INTO sheet_slots (sheet_id, position, order_item_id, remake) VALUES (?, ?, ?, ?)', sheetId, ++pos, b.itemId, remake ? 1 : 0);
		run('UPDATE sheets SET first_paid_at = COALESCE(first_paid_at, ?) WHERE id = ?', Date.now(), sheetId);
		touched.add(sheetId);
	}

	// Planche pleine quand même le plus petit format proposé n'y rentre plus.
	const smallest = eventOffer(eventId)
		.map(cellOf)
		.sort((a, b) => a.w * a.h - b.w * b.h)[0] ?? [...boxes].sort((a, b) => a.w * a.h - b.w * b.h)[0];
	for (const id of touched) if (!fits([...existing(id), smallest])) markReady([id]);
	return touched;
}

/** Planche prête à imprimer : le PDF est généré juste après (finalizeReadySheets). */
function markReady(sheetIds: number[]) {
	for (const id of sheetIds)
		run(
			"UPDATE sheets SET status = 'ready', print_requested_at = ?, pdf_path = NULL WHERE id = ? AND status = 'filling' AND EXISTS (SELECT 1 FROM sheet_slots WHERE sheet_id = sheets.id)",
			Date.now(),
			id
		);
}

/**
 * Statut des commandes payées d'après leurs planches : en impression, puis imprimée.
 * Une pièce ratée ne compte plus ; c'est sa remplaçante qui décide.
 */
function refreshOrderStatuses(eventId: number) {
	run(
		`UPDATE orders SET status = CASE
			WHEN NOT EXISTS (
				SELECT 1 FROM order_items oi JOIN sheet_slots ss ON ss.order_item_id = oi.id JOIN sheets s ON s.id = ss.sheet_id
				WHERE oi.order_id = orders.id AND ss.failed_at IS NULL AND s.status != 'printed')
			THEN 'printed'
			WHEN EXISTS (
				SELECT 1 FROM order_items oi JOIN sheet_slots ss ON ss.order_item_id = oi.id JOIN sheets s ON s.id = ss.sheet_id
				WHERE oi.order_id = orders.id AND ss.failed_at IS NULL AND s.status != 'filling')
			THEN 'printing'
			ELSE 'paid' END
		 WHERE event_id = ? AND status IN ('paid', 'printing', 'printed')`,
		eventId
	);
}

/** Génère le PDF des planches prêtes qui n'en ont pas encore. */
export async function finalizeReadySheets() {
	const settings = getSettings();
	const sheets = all<Sheet & { event_name: string; caption: string | null }>(
		`SELECT s.*, e.name AS event_name, e.caption FROM sheets s JOIN events e ON e.id = s.event_id
		 WHERE s.status = 'ready' AND s.pdf_path IS NULL`
	);
	for (const s of sheets) {
		const slots = sheetSlots(s.id);
		const placed = layoutSlots(slots, settings);
		if (!placed) {
			// Possible seulement si les marges ont changé depuis le placement : on le signale sans bloquer les autres.
			console.error(`[magnova] planche ${s.id} : les magnets ne tiennent plus avec les marges actuelles`);
			continue;
		}
		const bytes = await sheetPdf({
			title: `${s.event_name} · planche ${s.id} · ${sheetSummary(slots)}`,
			settings,
			caption: s.caption,
			cells: placed.map((c) => ({ ...c, image: toAbs(c.image), orderNumber: c.number }))
		});
		const file = path.join(eventDir(s.event_id), 'sheets', `planche-${String(s.id).padStart(3, '0')}.pdf`);
		await mkdir(path.dirname(file), { recursive: true });
		await writeFile(file, bytes);
		run('UPDATE sheets SET pdf_path = ? WHERE id = ?', toRel(file), s.id);
		notify({ eventId: s.event_id, kind: 'sheet' });
	}
}

/** « Imprimer maintenant » : envoie toutes les planches entamées de l'événement. */
export async function printNow(eventId: number) {
	tx(() => {
		const ids = all<{ id: number }>("SELECT id FROM sheets WHERE event_id = ? AND status = 'filling'", eventId).map((r) => r.id);
		markReady(ids);
		refreshOrderStatuses(eventId);
	});
	await finalizeReadySheets();
	notify({ eventId, kind: 'order' });
}

/** Envoie une seule planche à l'impression, sans attendre qu'elle soit pleine. */
export async function sendSheet(sheetId: number) {
	const s = get<Sheet>('SELECT * FROM sheets WHERE id = ?', sheetId);
	if (!s || s.status !== 'filling') throw new OrderError('Cette planche est déjà partie à l’impression.');
	tx(() => {
		markReady([sheetId]);
		refreshOrderStatuses(s.event_id);
	});
	await finalizeReadySheets();
	notify({ eventId: s.event_id, kind: 'order' });
}

export function reprintSheet(sheetId: number) {
	const s = get<Sheet>('SELECT * FROM sheets WHERE id = ?', sheetId);
	if (!s || s.status === 'filling') throw new OrderError('Planche pas encore envoyée.');
	run("UPDATE sheets SET status = 'ready', print_requested_at = ? WHERE id = ?", Date.now(), sheetId);
	notify({ eventId: s.event_id, kind: 'sheet' });
}

/** Retour de l'agent : la planche est sortie de l'imprimante. */
export function markSheetPrinted(sheetId: number, requestedAt: number) {
	const s = get<Sheet>('SELECT * FROM sheets WHERE id = ?', sheetId);
	if (!s) return false;
	// Ignoré si une réimpression a été demandée entre-temps.
	if (s.status !== 'ready' || s.print_requested_at !== requestedAt) return true;
	tx(() => {
		run("UPDATE sheets SET status = 'printed', printed_at = ? WHERE id = ?", Date.now(), sheetId);
		// Déjà sortie une fois (printed_at rempli) : c'est une réimpression.
		consumeSheet(sheetId, s.event_id, Date.now(), s.printed_at !== null);
		refreshOrderStatuses(s.event_id);
	});
	notify({ eventId: s.event_id, kind: 'order' });
	return true;
}

/** À la main, depuis l'espace pro : impression sans agent (PDF imprimé soi-même) ou agent en panne. */
export function markSheetPrintedByHand(sheetId: number) {
	const s = get<Sheet>('SELECT * FROM sheets WHERE id = ?', sheetId);
	if (!s || s.status !== 'ready' || s.print_requested_at === null)
		throw new OrderError('Cette planche n’attend pas l’imprimante.');
	markSheetPrinted(sheetId, s.print_requested_at);
}

// ---------------------------------------------------------------- montage


type PieceRow = {
	sheet_id: number;
	position: number;
	order_item_id: number;
	assembled_at: number | null;
	failed_at: number | null;
	wasted: number | null;
	sheet_status: string;
	event_id: number;
	order_status: string;
};

function piece(sheetId: number, position: number) {
	const p = get<PieceRow>(
		`SELECT ss.sheet_id, ss.position, ss.order_item_id, ss.assembled_at, ss.failed_at,
		        s.status AS sheet_status, s.event_id, o.status AS order_status
		 FROM sheet_slots ss JOIN sheets s ON s.id = ss.sheet_id
		 JOIN order_items oi ON oi.id = ss.order_item_id JOIN orders o ON o.id = oi.order_id
		 WHERE ss.sheet_id = ? AND ss.position = ?`,
		sheetId,
		position
	);
	if (!p) throw new OrderError('Pièce introuvable.');
	if (p.sheet_status !== 'printed') throw new OrderError('Cette planche n’est pas encore imprimée.');
	return p;
}

/** Montage : la pièce est montée (ou ne l'est plus, en cas d'erreur de doigt). */
export function assemblePiece(sheetId: number, position: number, done: boolean) {
	const p = piece(sheetId, position);
	if (p.failed_at) throw new OrderError('Cette pièce est à refaire.');
	run('UPDATE sheet_slots SET assembled_at = ? WHERE sheet_id = ? AND position = ?', done ? Date.now() : null, sheetId, position);
	notify({ eventId: p.event_id, kind: 'sheet' });
}

/**
 * Pièce ratée (bulle, coupe…) : elle seule repart, gratuitement, sur une planche en cours.
 * La commande repasse « en impression » jusqu'à ce que la nouvelle pièce sorte.
 */
export async function redoPiece(sheetId: number, position: number, reason: FailReason) {
	if (!(reason in FAIL_REASONS)) throw new OrderError('Raison inconnue.');
	const p = piece(sheetId, position);
	if (p.failed_at) throw new OrderError('Cette pièce est déjà à refaire.');
	if (!['printing', 'printed'].includes(p.order_status)) throw new OrderError('Commande déjà remise ou annulée.');
	const event = getEvent(p.event_id)!;
	const wasted = wastesSupply(reason, p.assembled_at !== null);
	tx(() => {
		run(
			'UPDATE sheet_slots SET failed_at = ?, fail_reason = ?, assembled_at = NULL, wasted = ? WHERE sheet_id = ? AND position = ?',
			Date.now(),
			reason,
			wasted ? 1 : 0,
			sheetId,
			position
		);
		const [it] = itemBoxes('oi.id = ?', p.order_item_id);
		if (!wasted) returnPiece(it.product_id, event.id, sheetId);
		const touched = placeBoxes(event.id, [{ itemId: it.id, ...cellOf(it) }], it.product_id, true);
		if (event.print_mode === 'immediate') markReady([...touched]);
		refreshOrderStatuses(event.id);
	});
	await finalizeReadySheets();
	notify({ eventId: event.id, kind: 'order' });
}

/** Annule « à refaire », tant que la pièce de remplacement n'est pas partie à l'impression. */
export function undoRedo(sheetId: number, position: number) {
	const p = get<PieceRow>(
		`SELECT ss.*, s.event_id FROM sheet_slots ss JOIN sheets s ON s.id = ss.sheet_id WHERE ss.sheet_id = ? AND ss.position = ?`,
		sheetId,
		position
	);
	if (!p?.failed_at) throw new OrderError('Cette pièce n’est pas à refaire.');
	tx(() => {
		const spare = get<{ sheet_id: number; position: number }>(
			`SELECT ss.sheet_id, ss.position FROM sheet_slots ss JOIN sheets s ON s.id = ss.sheet_id
			 WHERE ss.order_item_id = ? AND ss.remake = 1 AND s.status = 'filling' ORDER BY ss.sheet_id DESC, ss.position DESC LIMIT 1`,
			p.order_item_id
		);
		if (!spare) throw new OrderError('La pièce refaite est déjà partie à l’impression.');
		run('DELETE FROM sheet_slots WHERE sheet_id = ? AND position = ?', spare.sheet_id, spare.position);
		run('UPDATE sheet_slots SET failed_at = NULL, fail_reason = NULL, wasted = NULL WHERE sheet_id = ? AND position = ?', sheetId, position);
		// Le dos rendu repart avec la pièce, qui redevient bonne.
		if (p.wasted === 0) {
			const { product_id } = get<{ product_id: number }>('SELECT product_id FROM order_items WHERE id = ?', p.order_item_id)!;
			returnPiece(product_id, p.event_id, sheetId, -1);
		}
		refreshOrderStatuses(p.event_id);
	});
	notify({ eventId: p.event_id, kind: 'order' });
}

/**
 * Tâche de fond (toutes les 20 s) : mode « délai maximum », PDF manquants,
 * et suppression des photos N jours après la fin de l'événement (RGPD).
 */
export async function tick(now = Date.now()) {
	const due = all<{ id: number; event_id: number }>(
		`SELECT s.id, s.event_id FROM sheets s JOIN events e ON e.id = s.event_id
		 WHERE s.status = 'filling' AND e.print_mode = 'delay' AND s.first_paid_at IS NOT NULL
		   AND s.first_paid_at <= ? - e.print_delay_min * 60000`,
		now
	);
	if (due.length) {
		tx(() => {
			markReady(due.map((d) => d.id));
			for (const eventId of new Set(due.map((d) => d.event_id))) refreshOrderStatuses(eventId);
		});
		for (const eventId of new Set(due.map((d) => d.event_id))) notify({ eventId, kind: 'order' });
	}
	await finalizeReadySheets();

	const { retention_days } = getSettings();
	const old = all<{ id: number }>(
		"SELECT id FROM events WHERE status = 'closed' AND purged_at IS NULL AND closed_at <= ?",
		now - retention_days * 86400_000
	);
	for (const e of old) {
		await rm(eventDir(e.id), { recursive: true, force: true });
		// L'email et l'identifiant d'appareil partent avec les photos ; prénom et montants restent (comptabilité).
		tx(() => {
			run('UPDATE orders SET email = NULL, guest = NULL, mail_ready = NULL WHERE event_id = ?', e.id);
			run('UPDATE events SET purged_at = ? WHERE id = ?', now, e.id);
		});
	}

	await purgeDrops(now);
	await dailyBackup(now);
}

/** Copie de la base une fois par jour dans DATA_DIR/backups (7 jours gardés). */
async function dailyBackup(now: number) {
	const dir = path.join(DATA_DIR, 'backups');
	const file = path.join(dir, `magnova-${new Date(now).toISOString().slice(0, 10)}.db`);
	if (fs.existsSync(file)) return;
	await mkdir(dir, { recursive: true });
	db().exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
	const files = (await readdir(dir)).filter((f) => /^magnova-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort();
	for (const f of files.slice(0, -7)) await rm(path.join(dir, f), { force: true });
}
