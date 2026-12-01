import { FAIL_REASONS, type FailReason } from '#lib/types.ts';
import { all, get } from './db';
import { waitEstimate } from './progress';
import { supplyCosts } from './supplies';

/** Heures affichées en heure de Paris, même si le serveur tourne en UTC. */
export const TZ = process.env.DISPLAY_TZ ?? 'Europe/Paris';
const hourFmt = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: TZ });
const hourOf = (t: number) => Number(hourFmt.formatToParts(t).find((p) => p.type === 'hour')!.value);

const PAID = "status IN ('paid', 'printing', 'printed', 'delivered')";

/** Indicateurs du stand, rafraîchis en direct. */
export function liveStats(eventId: number, now = Date.now()) {
	const money = get<{ total: number; cash: number; card: number; online: number; offered: number; orders: number; lastHour: number }>(
		`SELECT COALESCE(SUM(total_cents - offered_cents), 0) AS total,
		        COALESCE(SUM(CASE WHEN payment_method = 'cash' THEN total_cents - offered_cents END), 0) AS cash,
		        COALESCE(SUM(CASE WHEN payment_method = 'card' THEN total_cents - offered_cents END), 0) AS card,
		        COALESCE(SUM(CASE WHEN payment_method = 'stripe' THEN total_cents - offered_cents END), 0) AS online,
		        COALESCE(SUM(offered_cents), 0) AS offered,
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

/**
 * Ce que l'événement a rapporté une fois payés l'emplacement et la matière.
 * Matière = chaque pièce sortie de l'imprimante (refaites comprises) × le coût de son format :
 * celui saisi dans Produits, sinon celui calculé d'après le prix des fournitures.
 */
export function eventMargin(eventId: number) {
	const e = get<{ stand_fee_cents: number | null; stand_hours: number | null }>('SELECT stand_fee_cents, stand_hours FROM events WHERE id = ?', eventId)!;
	const revenue = get<{ n: number }>(`SELECT COALESCE(SUM(total_cents), 0) AS n FROM orders WHERE event_id = ? AND ${PAID}`, eventId)!.n;
	const auto = supplyCosts();
	const m = { material: 0, pieces: 0, unknown: 0 };
	for (const r of all<{ product_id: number; cost_cents: number | null; n: number }>(
		`SELECT p.id AS product_id, p.cost_cents, COUNT(*) AS n
		 FROM sheet_slots ss JOIN sheets s ON s.id = ss.sheet_id AND s.status = 'printed'
		 JOIN order_items oi ON oi.id = ss.order_item_id JOIN products p ON p.id = oi.product_id
		 WHERE s.event_id = ? GROUP BY p.id`,
		eventId
	)) {
		const cost = r.cost_cents ?? auto.get(r.product_id) ?? null;
		m.pieces += r.n;
		if (cost === null) m.unknown += r.n;
		else m.material += cost * r.n;
	}
	m.material = Math.round(m.material);
	const fee = e.stand_fee_cents ?? 0;
	const margin = revenue - fee - m.material;
	return {
		revenue,
		fee,
		material: m.material,
		margin,
		pieces: m.pieces,
		hours: e.stand_hours,
		perHour: e.stand_hours ? Math.round(margin / e.stand_hours) : null,
		// Ce qui manque pour que le calcul soit complet.
		missing: { fee: e.stand_fee_cents === null, hours: !e.stand_hours, cost: m.unknown > 0 }
	};
}

/** Saison : les événements d'une année qui ont eu des ventes, du plus récent au plus ancien. */
export function seasonReport(year: number) {
	const events = all<{ id: number; name: string; date: string; status: string }>(
		`SELECT e.id, e.name, e.date, e.status FROM events e
		 WHERE substr(e.date, 1, 4) = ? AND EXISTS (SELECT 1 FROM orders o WHERE o.event_id = e.id AND o.${PAID})
		 ORDER BY e.date DESC, e.id DESC`,
		String(year)
	).map((e) => ({ ...e, ...eventMargin(e.id) }));
	const sum = (k: 'revenue' | 'fee' | 'material' | 'margin' | 'pieces') => events.reduce((s, e) => s + e[k], 0);
	const timed = events.filter((e) => e.hours);
	const hours = timed.reduce((s, e) => s + e.hours!, 0);
	const ranked = [...timed].sort((a, b) => b.perHour! - a.perHour!);
	const years = all<{ y: string }>(
		`SELECT DISTINCT substr(e.date, 1, 4) AS y FROM events e WHERE EXISTS (SELECT 1 FROM orders o WHERE o.event_id = e.id AND o.${PAID}) ORDER BY y DESC`
	).map((r) => Number(r.y));
	return {
		year,
		years,
		events,
		totals: {
			revenue: sum('revenue'),
			fee: sum('fee'),
			material: sum('material'),
			margin: sum('margin'),
			pieces: sum('pieces'),
			hours,
			perHour: hours ? Math.round(timed.reduce((s, e) => s + e.margin, 0) / hours) : null
		},
		best: ranked.length > 1 ? ranked[0] : null,
		worst: ranked.length > 1 ? ranked.at(-1)! : null,
		incomplete: events.some((e) => e.missing.fee || e.missing.hours || e.missing.cost)
	};
}

/** Bilan d'un événement : tout ce qu'affichent les graphiques. */
export function eventReport(eventId: number) {
	const orders = all<{ id: number; status: string; total_cents: number; offered_cents: number; offered_pieces: number; guest: string | null; preorder: number; payment_method: string | null; created_at: number; paid_at: number | null; done: number | null; source: string | null }>(
		`SELECT o.id, o.status, o.total_cents, o.offered_cents, o.offered_pieces, o.guest, o.preorder, o.payment_method, o.created_at, o.paid_at, o.source,
		        (SELECT MAX(s.printed_at) FROM order_items oi JOIN sheet_slots ss ON ss.order_item_id = oi.id
		         JOIN sheets s ON s.id = ss.sheet_id WHERE oi.order_id = o.id) AS done
		 FROM orders o WHERE o.event_id = ?`,
		eventId
	);
	const paid = orders.filter((o) => o.paid_at && o.status !== 'cancelled');
	const revenue = paid.reduce((s, o) => s + o.total_cents, 0);
	// Encaissé au stand : la part payée par le client ; la part offerte sera facturée à l'hôte.
	const cash = paid.filter((o) => o.payment_method === 'cash').reduce((s, o) => s + o.total_cents - o.offered_cents, 0);
	const card = paid.filter((o) => o.payment_method === 'card').reduce((s, o) => s + o.total_cents - o.offered_cents, 0);
	const online = paid.filter((o) => o.payment_method === 'stripe').reduce((s, o) => s + o.total_cents - o.offered_cents, 0);
	const gifts = paid.filter((o) => o.offered_cents > 0);
	const offered = {
		cents: gifts.reduce((s, o) => s + o.offered_cents, 0),
		pieces: gifts.reduce((s, o) => s + o.offered_pieces, 0),
		guests: new Set(gifts.map((o) => o.guest ?? `commande ${o.id}`)).size,
		extra: gifts.reduce((s, o) => s + o.total_cents - o.offered_cents, 0)
	};
	const unpaid = orders.filter((o) => !o.paid_at).length;
	const standPaid = paid.filter((o) => o.source === 'stand');
	const stand = { orders: standPaid.length, revenue: standPaid.reduce((s, o) => s + o.total_cents, 0) };
	const preorders = { paid: paid.filter((o) => o.preorder).length, unpaid: orders.filter((o) => o.preorder && !o.paid_at).length };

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
		margin: eventMargin(eventId),
		revenue,
		cash,
		card,
		online,
		offered,
		orders: paid.length,
		unpaid,
		stand,
		preorders,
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
