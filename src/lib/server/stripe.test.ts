import { createHmac, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'magnova-stripe-'));
process.env.STRIPE_SECRET_KEY = 'sk_test_x';

const { run, get } = await import('./db');
const { createEvent, getEvent } = await import('./catalog');
const orders = await import('./orders');
const stripe = await import('./stripe');

let eventId: number;
let productId: number;

async function newOrder() {
	const upload = randomUUID();
	const file = orders.uploadPath(eventId, productId, upload);
	mkdirSync(path.dirname(file), { recursive: true });
	await sharp({ create: { width: 638, height: 638, channels: 3, background: '#e06030' } }).jpeg().toFile(file);
	return orders.createOrder(getEvent(eventId)!, { firstName: 'Léa', items: [{ upload, productId, copies: 1 }] });
}
const order = (id: number) => get<{ status: string; payment_method: string | null; stripe_payment: string | null }>('SELECT * FROM orders WHERE id = ?', id)!;
const session = (orderId: number, pi: string) => ({ id: 'cs_1', url: null, payment_status: 'paid', payment_intent: pi, metadata: { order_id: String(orderId) } });

beforeAll(() => {
	productId = get<{ id: number }>('SELECT id FROM products LIMIT 1')!.id;
	eventId = createEvent('Marché en ligne', '2026-12-20');
	run("UPDATE events SET status = 'open', payment_methods = 'cash,card,stripe' WHERE id = ?", eventId);
});
afterEach(() => {
	vi.unstubAllGlobals();
});

describe('paiement en ligne', () => {
	it('propose le paiement en ligne seulement quand il est possible', () => {
		const ev = getEvent(eventId)!;
		const o = { status: 'pending' as const, total_cents: 300, offered_cents: 0 };
		expect(stripe.canPayOnline(ev, o)).toBe(true);
		expect(stripe.canPayOnline({ ...ev, payment_methods: 'cash,card' }, o)).toBe(false);
		expect(stripe.canPayOnline({ ...ev, status: 'draft' }, o)).toBe(false); // précommande : au stand
		expect(stripe.canPayOnline(ev, { ...o, offered_cents: 260 })).toBe(false); // 0,40 € : sous le minimum Stripe
		expect(stripe.canPayOnline(ev, { ...o, status: 'paid' })).toBe(false);
	});

	it('passe la commande payée une seule fois, même si Stripe prévient deux fois', async () => {
		const fetch = vi.fn();
		vi.stubGlobal('fetch', fetch);
		const o = await newOrder();
		await stripe.settleSession(session(o.id, 'pi_1'));
		await stripe.settleSession(session(o.id, 'pi_1'));
		expect(order(o.id)).toMatchObject({ status: 'paid', payment_method: 'stripe', stripe_payment: 'pi_1' });
		expect(fetch).not.toHaveBeenCalled();
	});

	it('ignore une session pas encore payée', async () => {
		const o = await newOrder();
		await stripe.settleSession({ ...session(o.id, 'pi_2'), payment_status: 'unpaid' });
		expect(order(o.id).status).toBe('pending');
	});

	it('rembourse un paiement arrivé sur une commande annulée entre-temps', async () => {
		const fetch = vi.fn(async () => Response.json({ id: 're_1' }));
		vi.stubGlobal('fetch', fetch);
		const o = await newOrder();
		orders.cancelOrder(o.id);
		await stripe.settleSession(session(o.id, 'pi_3'));
		expect(order(o.id).status).toBe('cancelled');
		expect(fetch).toHaveBeenCalledOnce();
		const [url, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe('https://api.stripe.com/v1/refunds');
		expect(String(init.body)).toBe('payment_intent=pi_3');
	});
});

describe('webhook', () => {
	const secret = 'whsec_test';
	const payload = JSON.stringify({ type: 'checkout.session.completed', data: { object: { id: 'cs_1' } } });
	const sign = (t: number, key = secret) => `t=${t},v1=${createHmac('sha256', key).update(`${t}.${payload}`).digest('hex')}`;
	const now = Date.now();
	const t = Math.floor(now / 1000);

	it('accepte une signature Stripe valide', () => {
		expect(stripe.verifyWebhook(payload, sign(t), secret, now)?.type).toBe('checkout.session.completed');
	});

	it('refuse une fausse signature, une absente, une trop ancienne ou un contenu modifié', () => {
		expect(stripe.verifyWebhook(payload, sign(t, 'autre'), secret, now)).toBeNull();
		expect(stripe.verifyWebhook(payload, null, secret, now)).toBeNull();
		expect(stripe.verifyWebhook(payload, sign(t - 600), secret, now)).toBeNull();
		expect(stripe.verifyWebhook(payload + ' ', sign(t), secret, now)).toBeNull();
	});
});
