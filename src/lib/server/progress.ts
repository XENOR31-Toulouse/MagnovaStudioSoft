import type { EventRow, Order } from '#lib/types.ts';
import { all, get } from './db';
import { getSettings } from './settings';
import { sheetFill, sheetSlots } from './sheets';

/**
 * Attente actuelle, du paiement à la sortie de l'imprimante : médiane des 10 dernières
 * commandes imprimées depuis 2 h. Null tant qu'il n'y a pas au moins 3 exemples.
 */
export function waitEstimate(eventId: number, now = Date.now()): number | null {
	const rows = all<{ paid_at: number; done: number }>(
		`SELECT o.paid_at, MAX(s.printed_at) AS done
		 FROM orders o
		 JOIN order_items oi ON oi.order_id = o.id
		 JOIN sheet_slots ss ON ss.order_item_id = oi.id
		 JOIN sheets s ON s.id = ss.sheet_id
		 WHERE o.event_id = ? AND o.paid_at IS NOT NULL AND o.status IN ('printed', 'delivered')
		 GROUP BY o.id
		 HAVING done >= ?
		 ORDER BY done DESC LIMIT 10`,
		eventId,
		now - 2 * 3600_000
	);
	if (rows.length < 3) return null;
	const minutes = rows.map((r) => (r.done - r.paid_at) / 60000).sort((a, b) => a - b);
	return Math.max(1, Math.round(minutes[Math.floor(minutes.length / 2)]));
}

export type SheetProgress = {
	/** Remplissage de la planche (0..1), tous formats confondus. */
	fill: number;
	magnets: number;
	status: 'filling' | 'ready' | 'printed';
	/** Minutes avant le départ de la planche (mode « délai maximum »), sinon null. */
	etaMin: number | null;
};

/** Où en est la dernière planche de la commande : ce que le client voit sur son ticket. */
export function orderSheet(order: Order, event: EventRow, now = Date.now()): SheetProgress | null {
	const s = get<{ id: number; status: SheetProgress['status']; first_paid_at: number | null }>(
		`SELECT s.id, s.status, s.first_paid_at
		 FROM sheets s
		 WHERE s.id = (SELECT MAX(ss.sheet_id) FROM sheet_slots ss JOIN order_items oi ON oi.id = ss.order_item_id WHERE oi.order_id = ?)`,
		order.id
	);
	if (!s) return null;
	const etaMin =
		s.status === 'filling' && event.print_mode === 'delay' && s.first_paid_at
			? Math.max(1, Math.ceil((s.first_paid_at + event.print_delay_min * 60000 - now) / 60000))
			: null;
	const slots = sheetSlots(s.id);
	return { fill: sheetFill(slots, getSettings()), magnets: slots.length, status: s.status, etaMin };
}
