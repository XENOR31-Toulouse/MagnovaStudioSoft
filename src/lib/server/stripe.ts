import { createHmac, timingSafeEqual } from 'node:crypto';
import type { EventRow, Order } from '#lib/types.ts';
import { get, run } from './db';
import { OrderError, payOrder } from './orders';

/**
 * Paiement en ligne avec Stripe Checkout, sans SDK : l'API REST suffit.
 * Le client paie sur la page Stripe ; la commande passe payée au retour sur son ticket
 * (session vérifiée auprès de Stripe) et par le webhook, si le client ferme la page avant.
 */

/** Stripe refuse les paiements de moins de 0,50 €. */
export const STRIPE_MIN_CENTS = 50;

export const stripeEnabled = () => !!process.env.STRIPE_SECRET_KEY;

/** Le client peut payer en ligne : Stripe configuré, accepté sur l'événement ouvert, reste à payer suffisant. */
export const canPayOnline = (event: Pick<EventRow, 'status' | 'payment_methods'>, order: Pick<Order, 'status' | 'total_cents' | 'offered_cents'>) =>
	stripeEnabled() &&
	event.status === 'open' &&
	event.payment_methods.split(',').includes('stripe') &&
	order.status === 'pending' &&
	order.total_cents - order.offered_cents >= STRIPE_MIN_CENTS;

async function stripe<T>(path: string, params?: Record<string, string>): Promise<T> {
	const res = await fetch(`https://api.stripe.com/v1/${path}`, {
		method: params ? 'POST' : 'GET',
		headers: {
			authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}`,
			...(params ? { 'content-type': 'application/x-www-form-urlencoded' } : {})
		},
		body: params ? new URLSearchParams(params) : undefined
	});
	const body = await res.json();
	if (!res.ok) throw new Error(`Stripe ${path} : ${body?.error?.message ?? res.status}`);
	return body as T;
}

type Session = { id: string; url: string | null; payment_status: string; payment_intent: string | null; metadata: { order_id?: string } };

/** Ouvre une page de paiement Stripe pour la part à payer de la commande ; renvoie son adresse. */
export async function checkoutUrl(event: EventRow, order: Order, base: string) {
	const ticket = `${base}/e/${event.code}/t/${order.token}`;
	const s = await stripe<Session>('checkout/sessions', {
		mode: 'payment',
		locale: 'fr',
		'line_items[0][quantity]': '1',
		'line_items[0][price_data][currency]': 'eur',
		'line_items[0][price_data][unit_amount]': String(order.total_cents - order.offered_cents),
		'line_items[0][price_data][product_data][name]': `Commande n° ${order.number} · ${event.name}`,
		client_reference_id: String(order.id),
		'metadata[order_id]': String(order.id),
		'payment_intent_data[metadata][order_id]': String(order.id),
		...(order.email ? { customer_email: order.email } : {}),
		success_url: `${ticket}?session_id={CHECKOUT_SESSION_ID}`,
		cancel_url: ticket
	});
	return s.url!;
}

/**
 * Session de paiement terminée (retour du client ou webhook) : la commande part dans les planches.
 * Appelée deux fois pour le même paiement, elle ne fait rien la seconde.
 * Paiement arrivé sur une commande annulée ou déjà encaissée au stand : remboursé.
 */
export async function settleSession(s: Session) {
	const orderId = Number(s.metadata.order_id);
	if (s.payment_status !== 'paid' || !orderId || !s.payment_intent) return;
	const order = get<Order>('SELECT * FROM orders WHERE id = ?', orderId);
	if (!order || order.stripe_payment === s.payment_intent) return;
	if (order.status !== 'pending') {
		await refund(s.payment_intent);
		console.warn(`[magnova] paiement en ligne remboursé : commande ${orderId} déjà ${order.status}`);
		return;
	}
	run('UPDATE orders SET stripe_payment = ? WHERE id = ?', s.payment_intent, orderId);
	await payOrder(orderId, 'stripe').catch((e) => {
		// Payée mais pas placée (ex. format trop grand) : elle reste dans « À encaisser », le paiement est noté.
		if (!(e instanceof OrderError)) throw e;
		console.error(`[magnova] commande ${orderId} payée en ligne mais pas placée : ${e.message}`);
	});
}

/** Retour du client sur son ticket : on demande à Stripe si la session est bien payée. */
export async function confirmSession(sessionId: string, orderId: number) {
	if (!/^cs_[A-Za-z0-9_]+$/.test(sessionId)) return;
	const s = await stripe<Session>(`checkout/sessions/${sessionId}`);
	if (Number(s.metadata.order_id) === orderId) await settleSession(s);
}

export const refund = (paymentIntent: string) => stripe('refunds', { payment_intent: paymentIntent });

/** Vérifie la signature d'un webhook Stripe (en-tête Stripe-Signature) et renvoie l'événement. */
export function verifyWebhook(payload: string, header: string | null, secret: string, now = Date.now()) {
	const parts = new Map<string, string[]>();
	for (const kv of (header ?? '').split(',')) {
		const [k, v] = kv.split('=');
		if (k && v) parts.set(k, [...(parts.get(k) ?? []), v]);
	}
	const t = Number(parts.get('t')?.[0]);
	if (!t || Math.abs(now / 1000 - t) > 300) return null;
	const expected = Buffer.from(createHmac('sha256', secret).update(`${t}.${payload}`).digest('hex'));
	const ok = (parts.get('v1') ?? []).some((sig) => {
		const b = Buffer.from(sig);
		return b.length === expected.length && timingSafeEqual(b, expected);
	});
	return ok ? (JSON.parse(payload) as { type: string; data: { object: Session } }) : null;
}
