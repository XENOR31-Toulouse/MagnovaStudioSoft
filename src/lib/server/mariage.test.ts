import { mkdtempSync, mkdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { bestPrice } from '../pricing';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'magnova-mariage-'));

const { run, get, all } = await import('./db');
const { createEvent, getEvent } = await import('./catalog');
const orders = await import('./orders');
const { eventReport, liveStats } = await import('./stats');
const { offeredRecapPdf } = await import('./pdf');

let eventId: number;
let productId: number;
const LEA = 'invite-lea-0001';
const TOM = 'invite-tom-0002';

async function upload() {
	const id = randomUUID();
	const file = orders.uploadPath(eventId, productId, id);
	mkdirSync(path.dirname(file), { recursive: true });
	await sharp({ create: { width: 600, height: 600, channels: 3, background: '#e0a0b0' } }).jpeg().toFile(file);
	return id;
}
const order = async (guest: string | null, copies: number) =>
	orders.createOrder(getEvent(eventId)!, { firstName: 'Invité', guest, items: [{ upload: await upload(), productId, copies }] });
const price = (n: number) =>
	bestPrice(n, all<{ quantity: number; price_cents: number }>(
		'SELECT pp.quantity, ep.price_cents FROM event_products ep JOIN product_packs pp ON pp.id = ep.pack_id WHERE ep.event_id = ? AND pp.product_id = ?',
		eventId,
		productId
	))!.cents;

beforeAll(() => {
	productId = get<{ id: number }>('SELECT id FROM products WHERE active = 1 ORDER BY id LIMIT 1')!.id;
	eventId = createEvent('Mariage Léa & Tom', '2027-09-12');
	run(
		"UPDATE events SET status = 'open', print_mode = 'full', offered_by = 'Léa & Tom', offered_per_guest = 2, offered_cap = 5, offered_extra = 1, caption = 'Léa & Tom · 12.09.27' WHERE id = ?",
		eventId
	);
});

describe('pièces offertes', () => {
	it('offre toute la commande dans le quota de l’invité', async () => {
		const o = await order(LEA, 2);
		expect(o.due).toBe(0);
		expect(o.offered).toBe(price(2));
		await orders.payOrder(o.id, null);
		expect(get<{ status: string; payment_method: string | null }>('SELECT status, payment_method FROM orders WHERE id = ?', o.id)).toMatchObject({
			payment_method: null
		});
	});

	it('au-delà du quota, l’invité paie le reste au stand', async () => {
		const o = await order(TOM, 3);
		expect(o.offered).toBe(price(2));
		expect(o.due).toBe(price(3) - price(2));
		await expect(orders.payOrder(o.id, null)).rejects.toThrow(/reste une part/);
		await orders.payOrder(o.id, 'cash');
	});

	it('un invité qui a déjà eu son quota paie tout', async () => {
		const o = await order(LEA, 1);
		expect(o.offered).toBe(0);
		expect(o.due).toBe(price(1));
	});

	it('respecte le plafond de l’événement', async () => {
		// 4 pièces offertes sur 5 : il n'en reste qu'une, même pour un nouvel invité.
		const o = await order('invite-ana-0003', 2);
		expect(o.offered).toBe(price(1));
	});

	it('refuse les pièces en trop quand l’au-delà n’est pas permis', async () => {
		run('UPDATE events SET offered_cap = NULL, offered_extra = 0 WHERE id = ?', eventId);
		await expect(order('invite-max-0004', 3)).rejects.toThrow(/offrent encore 2 pièces/);
		await expect(order(LEA, 1)).rejects.toThrow(/déjà eu toutes/);
	});

	it('compte l’offert à part dans la caisse et le bilan', () => {
		const live = liveStats(eventId);
		expect(live.offered).toBe(price(2) * 2);
		expect(live.cash).toBe(price(3) - price(2)); // seule la part payée par Tom
		const r = eventReport(eventId);
		expect(r.offered.pieces).toBe(4);
		expect(r.offered.guests).toBe(2);
		expect(r.cash + r.card + r.online + r.offered.cents).toBe(r.revenue);
	});

	it('imprime le texte sur la planche et fait le récapitulatif PDF', async () => {
		await orders.printNow(eventId);
		const pdf = get<{ pdf_path: string }>("SELECT pdf_path FROM sheets WHERE event_id = ? AND status = 'ready'", eventId)!.pdf_path;
		const bytes = readFileSync(path.join(process.env.DATA_DIR!, pdf));
		expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');
		const recap = await offeredRecapPdf({ event: 'Mariage', date: '12 septembre 2027', host: 'Léa & Tom', rows: [['Pièces offertes', '4']], formats: [{ name: 'Magnet carré', n: 4 }] });
		expect(Buffer.from(recap).subarray(0, 5).toString()).toBe('%PDF-');
	});
});
