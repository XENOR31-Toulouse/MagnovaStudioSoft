import { mkdtempSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'magnova-precommande-'));

const { run, get } = await import('./db');
const { createEvent, getEvent } = await import('./catalog');
const orders = await import('./orders');
const { eventReport } = await import('./stats');

let eventId: number;
let productId: number;

async function order(firstName: string) {
	const id = randomUUID();
	const file = orders.uploadPath(eventId, productId, id);
	mkdirSync(path.dirname(file), { recursive: true });
	await sharp({ create: { width: 600, height: 600, channels: 3, background: '#4080c0' } }).jpeg().toFile(file);
	return orders.createOrder(getEvent(eventId)!, { firstName, items: [{ upload: id, productId, copies: 1 }] });
}
const sheetOf = (orderId: number) =>
	get<{ status: string }>(
		'SELECT s.status FROM sheets s JOIN sheet_slots ss ON ss.sheet_id = s.id JOIN order_items oi ON oi.id = ss.order_item_id WHERE oi.order_id = ?',
		orderId
	);

beforeAll(() => {
	productId = get<{ id: number }>('SELECT id FROM products WHERE active = 1 ORDER BY id LIMIT 1')!.id;
	eventId = createEvent('Marché de Noël', '2026-12-06');
	run("UPDATE events SET print_mode = 'full' WHERE id = ?", eventId);
});

describe('précommande', () => {
	it('refuse de commander avant l’ouverture sans précommandes', async () => {
		await expect(order('Léa')).rejects.toThrow(/pas ouvertes/);
	});

	it('accepte une précommande avant l’ouverture, sans rien imprimer ni encaisser', async () => {
		run('UPDATE events SET preorder = 1 WHERE id = ?', eventId);
		const o = await order('Camille');
		expect(get<{ preorder: number; status: string }>('SELECT preorder, status FROM orders WHERE id = ?', o.id)).toEqual({ preorder: 1, status: 'pending' });
		await expect(orders.payOrder(o.id, 'cash')).rejects.toThrow(/une fois l’événement ouvert/);
		expect(sheetOf(o.id)).toBeUndefined();
	});

	it('une fois ouvert, la précommande payée part tout de suite à l’impression', async () => {
		run("UPDATE events SET status = 'open' WHERE id = ?", eventId);
		const pre = get<{ id: number }>("SELECT id FROM orders WHERE first_name = 'Camille'")!.id;
		await orders.payOrder(pre, 'cash');
		expect(sheetOf(pre)!.status).toBe('ready'); // planche envoyée malgré le mode « planche pleine »

		const normal = await order('Tom');
		expect(get<{ preorder: number }>('SELECT preorder FROM orders WHERE id = ?', normal.id)!.preorder).toBe(0);
		await orders.payOrder(normal.id, 'cash');
		expect(sheetOf(normal.id)!.status).toBe('filling'); // une commande du jour suit le mode de l'événement
	});

	it('compte les précommandes payées et celles jamais venues', async () => {
		run("UPDATE events SET status = 'draft' WHERE id = ?", eventId);
		await order('Fantôme');
		const r = eventReport(eventId);
		expect(r.preorders).toEqual({ paid: 1, unpaid: 1 });
	});
});
