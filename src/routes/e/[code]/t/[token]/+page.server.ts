import { error } from '@sveltejs/kit';
import { all, get } from '#lib/server/db.ts';
import { getEventByCode } from '#lib/server/catalog.ts';
import { signedMediaUrl } from '#lib/server/security.ts';
import type { Order } from '#lib/types.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, setHeaders }) => {
	const event = getEventByCode(params.code);
	const order = event && get<Order>('SELECT * FROM orders WHERE token = ? AND event_id = ?', params.token, event.id);
	if (!event || !order) error(404, 'Commande introuvable');
	setHeaders({ 'cache-control': 'no-store' });
	const items = all<{ image: string; copies: number }>('SELECT image, copies FROM order_items WHERE order_id = ?', order.id);
	return {
		event: { name: event.name, code: event.code },
		order: { number: order.number, first_name: order.first_name, total_cents: order.total_cents, status: order.status },
		photos: event.purged_at ? [] : items.map((i) => ({ url: signedMediaUrl(i.image), copies: i.copies }))
	};
};
