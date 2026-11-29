import { fail } from '@sveltejs/kit';
import { all } from '#lib/server/db.ts';
import { cancelOrder, deliverOrder, OrderError, payOrder } from '#lib/server/orders.ts';
import { signedMediaUrl } from '#lib/server/security.ts';
import type { Order, PaymentMethod } from '#lib/types.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, depends }) => {
	depends('app:orders');
	const id = Number(params.id);
	const orders = all<Order>('SELECT * FROM orders WHERE event_id = ? ORDER BY number DESC', id);
	const items = all<{ order_id: number; image: string; copies: number; product: string }>(
		`SELECT oi.order_id, oi.image, oi.copies, p.name AS product FROM order_items oi
		 JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id WHERE o.event_id = ? ORDER BY oi.id`,
		id
	);
	return {
		orders: orders.map((o) => {
			const mine = items.filter((i) => i.order_id === o.id);
			return {
				...o,
				magnets: mine.reduce((s, i) => s + i.copies, 0),
				photos: mine.map((i) => ({ url: signedMediaUrl(i.image), copies: i.copies, product: i.product }))
			};
		})
	};
};

async function act(request: Request, fn: (id: number, f: FormData) => unknown) {
	const f = await request.formData();
	try {
		await fn(Number(f.get('id')), f);
	} catch (e) {
		if (e instanceof OrderError) return fail(400, { error: e.message });
		throw e;
	}
}

export const actions: Actions = {
	pay: ({ request }) =>
		act(request, (id, f) => {
			const method = String(f.get('method')) as PaymentMethod;
			if (method !== 'cash' && method !== 'sumup') throw new OrderError('Moyen de paiement invalide.');
			return payOrder(id, method);
		}),
	deliver: ({ request }) => act(request, (id) => deliverOrder(id)),
	cancel: ({ request }) => act(request, (id) => cancelOrder(id))
};
