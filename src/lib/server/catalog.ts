import { randomInt } from 'node:crypto';
import { all, get, run, tx } from './db';
import { unavailableProducts } from './supplies';
import type { EventRow, OfferProduct } from '#lib/types.ts';

/** Produits et packs proposés sur un événement : produits actifs, dont aucune fourniture n'est épuisée ni toute réservée. */
export function eventOffer(eventId: number): OfferProduct[] {
	const rows = all<{
		product_id: number;
		name: string;
		width_mm: number;
		height_mm: number;
		bleed_mm: number;
		shape: OfferProduct['shape'];
		kind: OfferProduct['kind'];
		template: OfferProduct['template'];
		pack_id: number;
		quantity: number;
		price_cents: number;
	}>(
		`SELECT p.id AS product_id, p.name, p.width_mm, p.height_mm, p.bleed_mm, p.shape, p.kind, p.template,
		        pp.id AS pack_id, pp.quantity, ep.price_cents
		 FROM event_products ep
		 JOIN product_packs pp ON pp.id = ep.pack_id
		 JOIN products p ON p.id = pp.product_id
		 WHERE ep.event_id = ? AND p.active = 1
		   AND NOT EXISTS (SELECT 1 FROM product_supplies ps JOIN supplies s ON s.id = ps.supply_id WHERE ps.product_id = p.id AND s.stock = 0)
		 ORDER BY p.id, pp.quantity`,
		eventId
	);
	// Événement ouvert : un format dont tout est déjà promis disparaît aussi (en précommande, on aura réassorti d'ici là).
	const out = get<{ status: string }>('SELECT status FROM events WHERE id = ?', eventId)?.status === 'open' ? unavailableProducts() : new Set<number>();
	const byId = new Map<number, OfferProduct>();
	for (const r of rows.filter((r) => !out.has(r.product_id))) {
		let p = byId.get(r.product_id);
		if (!p) {
			p = {
				id: r.product_id,
				name: r.name,
				width_mm: r.width_mm,
				height_mm: r.height_mm,
				bleed_mm: r.bleed_mm,
				shape: r.shape,
				kind: r.kind,
				template: r.template,
				packs: []
			};
			byId.set(r.product_id, p);
		}
		p.packs.push({ pack_id: r.pack_id, quantity: r.quantity, price_cents: r.price_cents });
	}
	return [...byId.values()];
}

// Code d'URL non devinable : 10 caractères sans ambiguïté (≈ 50 bits).
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
const newCode = () => Array.from({ length: 10 }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

export const getEvent = (id: number) => get<EventRow>('SELECT * FROM events WHERE id = ?', id);
export const getEventByCode = (code: string) => get<EventRow>('SELECT * FROM events WHERE code = ?', code);

/** Nouvel événement, avec tous les packs des produits actifs au prix catalogue. */
export function createEvent(name: string, date: string) {
	return tx(() => {
		const { id } = run(
			"INSERT INTO events (name, date, code, payment_methods, created_at) VALUES (?, ?, ?, 'cash,card', ?)",
			name,
			date,
			newCode(),
			Date.now()
		);
		run(
			`INSERT INTO event_products (event_id, pack_id, price_cents)
			 SELECT ?, pp.id, pp.price_cents FROM product_packs pp JOIN products p ON p.id = pp.product_id WHERE p.active = 1`,
			id
		);
		return id;
	});
}

/** Copie d'un événement (réglages et prix), sans les commandes. */
export function duplicateEvent(sourceId: number, name: string, date: string) {
	return tx(() => {
		const { id } = run(
			`INSERT INTO events (name, date, code, welcome, payment_methods, print_mode, print_delay_min, stand_fee_cents, stand_hours,
			                     offered_per_guest, offered_cap, offered_extra, created_at)
			 SELECT ?, ?, ?, welcome, payment_methods, print_mode, print_delay_min, stand_fee_cents, stand_hours,
			        offered_per_guest, offered_cap, offered_extra, ? FROM events WHERE id = ?`,
			name,
			date,
			newCode(),
			Date.now(),
			sourceId
		);
		run(
			'INSERT INTO event_products (event_id, pack_id, price_cents) SELECT ?, pack_id, price_cents FROM event_products WHERE event_id = ?',
			id,
			sourceId
		);
		return id;
	});
}
