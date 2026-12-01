import { error, text } from '@sveltejs/kit';
import { settleSession, verifyWebhook } from '#lib/server/stripe.ts';
import type { RequestHandler } from './$types';

/** Stripe prévient ici quand un paiement en ligne aboutit, même si le client a fermé la page. */
export const POST: RequestHandler = async ({ request }) => {
	const secret = process.env.STRIPE_WEBHOOK_SECRET;
	if (!secret) error(404, 'Webhook Stripe non configuré');
	const event = verifyWebhook(await request.text(), request.headers.get('stripe-signature'), secret);
	if (!event) error(400, 'Signature invalide');
	if (event.type === 'checkout.session.completed' || event.type === 'checkout.session.async_payment_succeeded')
		await settleSession(event.data.object);
	return text('ok');
};
