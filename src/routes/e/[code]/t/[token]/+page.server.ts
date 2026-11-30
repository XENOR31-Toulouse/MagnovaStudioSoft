import { error, fail, redirect } from '@sveltejs/kit';
import { all, get } from '#lib/server/db.ts';
import { getEventByCode } from '#lib/server/catalog.ts';
import { orderSheet } from '#lib/server/progress.ts';
import { publicUrl } from '#lib/server/files.ts';
import { rateLimit, signedMediaUrl } from '#lib/server/security.ts';
import { canPayOnline, checkoutUrl, confirmSession } from '#lib/server/stripe.ts';
import { unitsSummary, type Kind, type Order, type Shape } from '#lib/types.ts';
import { ratioTrim, type Template } from '#lib/layout.ts';
import type { Actions, PageServerLoad } from './$types';

const find = (code: string, token: string) => {
	const event = getEventByCode(code);
	const order = event && get<Order>('SELECT * FROM orders WHERE token = ? AND event_id = ?', token, event.id);
	if (!event || !order) error(404, 'Commande introuvable');
	return { event, order };
};

export const load: PageServerLoad = async ({ params, url, setHeaders }) => {
	const { event, order } = find(params.code, params.token);
	// Retour de la page de paiement Stripe : on vérifie le paiement auprès de Stripe, puis adresse propre.
	const session = url.searchParams.get('session_id');
	if (session) {
		if (order.status === 'pending')
			await confirmSession(session, order.id).catch((e) => console.error('[magnova] retour Stripe', e));
		redirect(303, url.pathname);
	}
	setHeaders({ 'cache-control': 'no-store' });
	const items = all<{ image: string; copies: number; shape: Shape; kind: Kind; width_mm: number; height_mm: number; bleed_mm: number; template: Template | null }>(
		`SELECT oi.image, oi.copies, p.shape, p.kind, p.width_mm, p.height_mm, p.bleed_mm, p.template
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
			payOnline: canPayOnline(event, order),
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
					...ratioTrim(i)
				}))
	};
};

export const actions: Actions = {
	/** « Payer en ligne » : direction la page de paiement Stripe. */
	pay: async ({ params, url, getClientAddress }) => {
		const { event, order } = find(params.code, params.token);
		if (!canPayOnline(event, order)) return fail(400, { error: 'Paiement en ligne indisponible pour cette commande.' });
		if (!rateLimit(`pay:${getClientAddress()}`, 10)) return fail(429, { error: 'Trop d’essais, réessaie dans une minute.' });
		let to: string;
		try {
			to = await checkoutUrl(event, order, publicUrl(url));
		} catch (e) {
			console.error('[magnova] Stripe', e);
			return fail(502, { error: 'Le paiement en ligne ne répond pas : paie au stand.' });
		}
		redirect(303, to);
	}
};
