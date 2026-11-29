import { error, json } from '@sveltejs/kit';
import { getEventByCode } from '#lib/server/catalog.ts';
import { createOrder, OrderError, type NewOrder } from '#lib/server/orders.ts';
import { rateLimit } from '#lib/server/security.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request, getClientAddress }) => {
	if (!rateLimit(`order:${getClientAddress()}`, 30)) error(429, 'Trop de commandes, réessaie dans une minute.');
	const event = getEventByCode(params.code);
	if (!event) error(404, 'Événement introuvable');
	let body: NewOrder;
	try {
		const b = await request.json();
		body = {
			firstName: String(b.firstName ?? ''),
			email: b.email ? String(b.email) : null,
			items: (Array.isArray(b.items) ? b.items : []).map((i: any) => ({
				upload: String(i.upload),
				productId: Number(i.productId),
				copies: Number(i.copies)
			}))
		};
	} catch {
		error(400, 'Requête invalide.');
	}
	try {
		const o = createOrder(event, body);
		return json({ token: o.token, number: o.number });
	} catch (e) {
		if (e instanceof OrderError) error(400, e.message);
		throw e;
	}
};
