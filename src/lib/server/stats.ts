import { FAIL_REASONS, type FailReason } from '#lib/types.ts';
import { all, get } from './db';
import { waitEstimate } from './progress';

/** Heures affichées en heure de Paris, même si le serveur tourne en UTC. */
export const TZ = process.env.DISPLAY_TZ ?? 'Europe/Paris';
const hourFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: TZ });
const hourOf = (t: number) => Number(hourFmt.formatToParts(t).find((p) => p.type === 'hour')!.value);

const PAID = "status IN ('paid', 'printing', 'printed', 'delivered')";

/** Indicateurs du stand, rafraîchis en direct. */
export function liveStats(eventId: number, now = Date.now()) {
	const money = get<{ total: number; cash: number; sumup: number; orders: number; lastHour: number }>(
		`SELECT COALESCE(SUM(total_cents), 0) AS total,
		        COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN total_cents END), 0) AS cash,
		        COALESCE(SUM(CASE WHEN payment_method = 'sumup' THEN total_cents END), 0) AS sumup,
		        COUNT(*) AS orders,
		        COUNT(CASE WHEN paid_at >= ? THEN 1 END) AS lastHour
		 FROM orders WHERE event_id = ? AND ${PAID}`,
		now - 3600_000,
		eventId
	)!;
	const magnets = get<{ n: number }>(
		`SELECT COALESCE(SUM(oi.copies), 0) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id
		 WHERE o.event_id = ? AND o.${PAID}`,
		eventId
	)!.n;
	const sheets = get<{ n: number }>("SELECT COUNT(*) AS n FROM sheets WHERE event_id = ? AND status = 'printed'", eventId)!.n;
	return { ...money, magnets, sheets, waitMin: waitEstimate(eventId, now) };
}

/** Bilan d'un événement : tout ce qu'affichent les graphiques. */
export function eventReport(eventId: number) {
	const orders = all<{ id: number; status: string; total_cents: number; payment_method: string | null; created_at: number; paid_at: number | null; done: number | null; source: string | null }>(
		`SELECT o.id, o.status, o.total_cents, o.payment_method, o.created_at, o.paid_at, o.source,
		        (SELECT MAX(s.printed_at) FROM order_items oi JOIN sheet_slots ss ON ss.order_item_id = oi.id
		         JOIN sheets s ON s.id = ss.sheet_id WHERE oi.order_id = o.id) AS done
		 FROM orders o WHERE o.event_id = ?`,
		eventId
	);
	const paid = orders.filter((o) => o.paid_at && o.status !== 'cancelled');
	const revenue = paid.reduce((s, o) => s + o.total_cents, 0);
	const cash = paid.filter((o) => o.payment_method === 'cash').reduce((s, o) => s + o.total_cents, 0);
	const sumup = paid.filter((o) => o.payment_method === 'sumup').reduce((s, o) => s + o.total_cents, 0);
	const unpaid = orders.filter((o) => !o.paid_at).length;
	const standPaid = paid.filter((o) => o.source === 'stand');
	const stand = { orders: standPaid.length, revenue: standPaid.reduce((s, o) => s + o.total_cents, 0) };

	const formats = all<{ name: string; n: number }>(
		`SELECT p.name, SUM(oi.copies) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id
		 JOIN products p ON p.id = oi.product_id WHERE o.event_id = ? AND o.${PAID}
		 GROUP BY p.id ORDER BY n DESC`,
		eventId
	);
	const magnets = formats.reduce((s, f) => s + f.n, 0);
	const sheets = get<{ n: number }>("SELECT COUNT(*) AS n FROM sheets WHERE event_id = ? AND status = 'printed'", eventId)!.n;

	// Pièces ratées au montage et refaites gratuitement, par raison.
	const remakes = all<{ reason: FailReason | null; n: number }>(
		`SELECT ss.fail_reason AS reason, COUNT(*) AS n FROM sheet_slots ss JOIN sheets s ON s.id = ss.sheet_id
		 WHERE s.event_id = ? AND ss.failed_at IS NOT NULL GROUP BY ss.fail_reason ORDER BY n DESC`,
		eventId
	).map((r) => ({ label: r.reason ? FAIL_REASONS[r.reason] : 'Autre', n: r.n }));

	// Commandes payées et attente (paiement → imprimée), heure par heure, sans trou entre la première et la dernière heure.
	const hoursSeen = paid.map((o) => hourOf(o.paid_at!));
	const first = hoursSeen.length ? Math.min(...hoursSeen) : 0;
	const last = hoursSeen.length ? Math.max(...hoursSeen) : -1;
	const hourly = [];
	for (let h = first; h <= last; h++) {
		const inHour = paid.filter((o) => hourOf(o.paid_at!) === h);
		const waits = inHour.filter((o) => o.done).map((o) => (o.done! - o.paid_at!) / 60000);
		hourly.push({
			hour: h,
			orders: inHour.length,
			waitMin: waits.length ? Math.round(waits.reduce((a, b) => a + b, 0) / waits.length) : null
		});
	}

	// Comparaison avec l'événement précédent qui a eu des ventes.
	const prev = get<{ name: string; revenue: number }>(
		`SELECT e.name, SUM(o.total_cents) AS revenue FROM events e JOIN orders o ON o.event_id = e.id
		 WHERE e.id != ? AND e.date <= (SELECT date FROM events WHERE id = ?) AND o.${PAID}
		 GROUP BY e.id ORDER BY e.date DESC, e.id DESC LIMIT 1`,
		eventId,
		eventId
	);

	return {
		revenue,
		cash,
		sumup,
		orders: paid.length,
		unpaid,
		stand,
		total: orders.length,
		basket: paid.length ? Math.round(revenue / paid.length) : 0,
		magnets,
		perOrder: paid.length ? Math.round((magnets / paid.length) * 10) / 10 : 0,
		sheets,
		remakes,
		formats,
		hourly,
		prev: prev ? { name: prev.name, revenue: prev.revenue, delta: prev.revenue ? Math.round(((revenue - prev.revenue) / prev.revenue) * 100) : null } : null
	};
}
