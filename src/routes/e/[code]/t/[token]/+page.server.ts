import { error } from '@sveltejs/kit';
import { all, get } from '#lib/server/db.ts';
import { getEventByCode } from '#lib/server/catalog.ts';
import { orderSheet } from '#lib/server/progress.ts';
import { signedMediaUrl } from '#lib/server/security.ts';
import { unitsSummary, type Kind, type Order, type Shape } from '#lib/types.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, setHeaders }) => {
	const event = getEventByCode(params.code);
	const order = event && get<Order>('SELECT * FROM orders WHERE token = ? AND event_id = ?', params.token, event.id);
	if (!event || !order) error(404, 'Commande introuvable');
	setHeaders({ 'cache-control': 'no-store' });
	const items = all<{ image: string; copies: number; shape: Shape; kind: Kind; width_mm: number; height_mm: number; bleed_mm: number }>(
		`SELECT oi.image, oi.copies, p.shape, p.kind, p.width_mm, p.height_mm, p.bleed_mm
		 FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ? ORDER BY oi.id`,
		order.id
	);
	return {
		event: { name: event.name, code: event.code, offeredBy: event.offered_by },
		order: {
			number: order.number,
			first_name: order.first_name,
			total_cents: order.total_cents,
			offered_cents: order.offered_cents,
			preorder: !!order.preorder,
			status: order.status,
			payment_method: order.payment_method,
			created_at: order.created_at,
			paid_at: order.paid_at,
			delivered_at: order.delivered_at,
			summary: unitsSummary(items)
		},
		sheet: ['paid', 'printing'].includes(order.status) ? orderSheet(order, event) : null,
		photos: event.purged_at
			? []
			: items.map((i) => ({
					url: signedMediaUrl(i.image),
					copies: i.copies,
					shape: i.shape,
					ratio: i.width_mm / i.height_mm,
					trim: { x: i.bleed_mm / i.width_mm, y: i.bleed_mm / i.height_mm }
				}))
	};
};
