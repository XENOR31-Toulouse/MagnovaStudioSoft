import { mkdtempSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'magnova-montage-'));

const { run, get, all } = await import('./db');
const { createEvent, getEvent } = await import('./catalog');
const orders = await import('./orders');

let eventId: number;
let productId: number;

async function paidOrder(firstName: string, copies: number) {
	const id = randomUUID();
	const file = orders.uploadPath(eventId, productId, id);
	mkdirSync(path.dirname(file), { recursive: true });
	await sharp({ create: { width: 600, height: 600, channels: 3, background: '#a04060' } }).jpeg().toFile(file);
	const o = orders.createOrder(getEvent(eventId)!, { firstName, items: [{ upload: id, productId, copies }] });
	await orders.payOrder(o.id, 'cash');
	return o.id;
}
const status = (orderId: number) => get<{ status: string }>('SELECT status FROM orders WHERE id = ?', orderId)!.status;
const slotsOf = (orderId: number) =>
	all<{ sheet_id: number; position: number; failed_at: number | null; remake: number; sheet_status: string }>(
		`SELECT ss.sheet_id, ss.position, ss.failed_at, ss.remake, s.status AS sheet_status FROM sheet_slots ss
		 JOIN sheets s ON s.id = ss.sheet_id JOIN order_items oi ON oi.id = ss.order_item_id WHERE oi.order_id = ? ORDER BY ss.sheet_id, ss.position`,
		orderId
	);
async function printAll() {
	await orders.printNow(eventId);
	for (const s of all<{ id: number }>("SELECT id FROM sheets WHERE event_id = ? AND status = 'ready'", eventId)) orders.markSheetPrintedByHand(s.id);
}

beforeAll(() => {
	productId = get<{ id: number }>('SELECT id FROM products LIMIT 1')!.id;
	eventId = createEvent('Marché montage', '2026-12-06');
	run("UPDATE events SET status = 'open', print_mode = 'full' WHERE id = ?", eventId);
});

describe('montage', () => {
	it('refuse de monter une pièce tant que la planche n’est pas imprimée', async () => {
		const o = await paidOrder('Léa', 3);
		const [s] = slotsOf(o);
		expect(() => orders.assemblePiece(s.sheet_id, s.position, true)).toThrow(/pas encore imprimée/);
	});

	it('marque une pièce montée, et revient en arrière', async () => {
		await printAll();
		const o = get<{ id: number }>("SELECT id FROM orders WHERE first_name = 'Léa'")!.id;
		const [s] = slotsOf(o);
		orders.assemblePiece(s.sheet_id, s.position, true);
		expect(get<{ a: number | null }>('SELECT assembled_at AS a FROM sheet_slots WHERE sheet_id = ? AND position = ?', s.sheet_id, s.position)!.a).toBeTypeOf('number');
		orders.assemblePiece(s.sheet_id, s.position, false);
		expect(get<{ a: number | null }>('SELECT assembled_at AS a FROM sheet_slots WHERE sheet_id = ? AND position = ?', s.sheet_id, s.position)!.a).toBeNull();
	});

	it('refait une seule pièce, gratuite : la commande repasse en impression puis redevient imprimée', async () => {
		const o = get<{ id: number; total_cents: number }>("SELECT id, total_cents FROM orders WHERE first_name = 'Léa'")!;
		expect(status(o.id)).toBe('printed');
		const [s] = slotsOf(o.id);
		await orders.redoPiece(s.sheet_id, s.position, 'bubble');

		const after = slotsOf(o.id);
		expect(after).toHaveLength(4); // 3 pièces + 1 refaite
		expect(after.filter((x) => x.failed_at)).toHaveLength(1);
		const spare = after.find((x) => x.remake)!;
		expect(spare.sheet_status).toBe('filling');
		expect(spare.sheet_id).not.toBe(s.sheet_id);
		expect(status(o.id)).toBe('printing');
		expect(get<{ t: number }>('SELECT total_cents AS t FROM orders WHERE id = ?', o.id)!.t).toBe(o.total_cents);
		await expect(orders.redoPiece(s.sheet_id, s.position, 'cut')).rejects.toThrow(/déjà à refaire/);

		await printAll();
		expect(status(o.id)).toBe('printed');
	});

	it('annule « à refaire » tant que la remplaçante n’est pas partie', async () => {
		const o = await paidOrder('Tom', 2);
		await printAll();
		const [s] = slotsOf(o);
		await orders.redoPiece(s.sheet_id, s.position, 'cut');
		expect(status(o)).toBe('printing');
		orders.undoRedo(s.sheet_id, s.position);
		expect(slotsOf(o)).toHaveLength(2);
		expect(slotsOf(o).every((x) => !x.failed_at)).toBe(true);
		expect(status(o)).toBe('printed');

		await orders.redoPiece(s.sheet_id, s.position, 'color');
		await printAll();
		expect(() => orders.undoRedo(s.sheet_id, s.position)).toThrow(/déjà partie/);
	});

	it('refuse une raison inconnue et une commande déjà remise', async () => {
		const o = await paidOrder('Ana', 1);
		await printAll();
		const [s] = slotsOf(o);
		// @ts-expect-error raison volontairement invalide
		await expect(orders.redoPiece(s.sheet_id, s.position, 'chat')).rejects.toThrow(/Raison/);
		orders.deliverOrder(o);
		await expect(orders.redoPiece(s.sheet_id, s.position, 'bubble')).rejects.toThrow(/remise/);
	});
});
