import { error, json } from '@sveltejs/kit';
import { getEventByCode } from '#lib/server/catalog.ts';
import { createOrder, OrderError, payOrder, type NewOrder } from '#lib/server/orders.ts';
import { hasSession, rateLimit } from '#lib/server/security.ts';
import type { PaymentMethod } from '#lib/types.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request, getClientAddress, cookies }) => {
	if (!rateLimit(`order:${getClientAddress()}`, 30)) error(429, 'Trop de commandes, réessaie dans une minute.');
	const event = getEventByCode(params.code);
	if (!event) error(404, 'Événement introuvable');
	let body: NewOrder;
	// Commande au stand : seulement depuis l'espace pro connecté, qui peut aussi encaisser tout de suite.
	let pay: PaymentMethod | null = null;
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
		if (b.stand && hasSession(cookies)) {
			body.source = 'stand';
			if (event.payment_methods.split(',').includes(b.pay)) pay = b.pay;
		}
	} catch {
		error(400, 'Requête invalide.');
	}
	try {
		const o = createOrder(event, body);
		// Encaissement refusé (ex. format trop grand) : la commande existe, elle attend dans « À encaisser ».
		if (pay) await payOrder(o.id, pay).catch((e) => {
			if (!(e instanceof OrderError)) throw e;
		});
		return json({ token: o.token, number: o.number, ...(body.source ? { eventId: event.id } : {}) });
	} catch (e) {
		if (e instanceof OrderError) error(400, e.message);
		throw e;
	}
};
