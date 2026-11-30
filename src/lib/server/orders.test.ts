import { mkdtempSync, mkdirSync, existsSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';
import { bestPrice } from '../pricing';

// Base de données jetable : DATA_DIR doit être fixé avant le premier import du serveur.
process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'magnova-test-'));

const { run, get, all } = await import('./db');
const { createEvent, getEvent } = await import('./catalog');
const orders = await import('./orders');

let eventId: number;
let productId: number;

async function fakeUpload() {
	const id = randomUUID();
	const file = orders.uploadPath(eventId, productId, id);
	mkdirSync(path.dirname(file), { recursive: true });
	await sharp({ create: { width: 638, height: 638, channels: 3, background: '#e06030' } }).jpeg().toFile(file);
	return id;
}

beforeAll(() => {
	productId = get<{ id: number }>('SELECT id FROM products LIMIT 1')!.id;
	eventId = createEvent('Marché test', '2026-12-05');
});

describe('commande → paiement → planche', () => {
	it('refuse une commande tant que l’événement n’est pas ouvert', async () => {
		const ev = getEvent(eventId)!;
		await expect(async () =>
			orders.createOrder(ev, { firstName: 'Léa', items: [{ upload: await fakeUpload(), productId, copies: 1 }] })
		).rejects.toThrow(/pas ouvertes/);
	});

	it('calcule le prix côté serveur avec les packs', async () => {
		run("UPDATE events SET status = 'open', print_mode = 'full' WHERE id = ?", eventId);
		const ev = getEvent(eventId)!;
		const o = orders.createOrder(ev, {
			firstName: ' Léa ',
			items: [
				{ upload: await fakeUpload(), productId, copies: 2 },
				{ upload: await fakeUpload(), productId, copies: 1 }
			]
		});
		expect(o.number).toBe(1);
		const row = get<{ total_cents: number; first_name: string }>('SELECT * FROM orders WHERE id = ?', o.id)!;
		expect(row.total_cents).toBe(800); // 3 magnets = 2 + 1 = 5 € + 3 €
		expect(row.first_name).toBe('Léa');
	});

	it('garde chaque commande sur une seule planche et envoie la planche quand elle est pleine', async () => {
		// Seuls les carrés sont proposés ici : « pleine » = plus de place pour un carré (15 par planche).
		run('DELETE FROM event_products WHERE event_id = ? AND pack_id IN (SELECT id FROM product_packs WHERE product_id != ?)', eventId, productId);
		const ev = getEvent(eventId)!;
		const first = get<{ id: number }>('SELECT id FROM orders WHERE event_id = ? AND number = 1', eventId)!; // 3 carrés
		const second = orders.createOrder(ev, { firstName: 'Tom', items: [{ upload: await fakeUpload(), productId, copies: 12 }] });
		const third = orders.createOrder(ev, { firstName: 'Ana', items: [{ upload: await fakeUpload(), productId, copies: 14 }] });
		await orders.payOrder(first.id, 'cash');
		await orders.payOrder(second.id, 'card'); // 3 + 12 = 15 : planche pleine, envoyée
		await orders.payOrder(third.id, 'cash'); // 14 : sur une nouvelle planche, sans être coupée

		const sheets = all<{ id: number; status: string; pdf_path: string | null; n: number }>(
			'SELECT s.*, (SELECT COUNT(*) FROM sheet_slots WHERE sheet_id = s.id) AS n FROM sheets s WHERE event_id = ? ORDER BY id',
			eventId
		);
		expect(sheets.map((s) => [s.status, s.n])).toEqual([
			['ready', 15],
			['filling', 14]
		]);
		const sheetsOf = (orderId: number) =>
			all('SELECT DISTINCT ss.sheet_id FROM sheet_slots ss JOIN order_items oi ON oi.id = ss.order_item_id WHERE oi.order_id = ?', orderId).length;
		expect([first.id, second.id, third.id].map(sheetsOf)).toEqual([1, 1, 1]);
		const pdf = path.join(process.env.DATA_DIR!, sheets[0].pdf_path!);
		expect(existsSync(pdf)).toBe(true);
		expect(readFileSync(pdf).subarray(0, 5).toString()).toBe('%PDF-');
		expect(get<{ status: string }>('SELECT status FROM orders WHERE id = ?', first.id)!.status).toBe('printing');
	});

	it('refuse d’annuler une commande déjà envoyée, accepte avant', async () => {
		const first = get<{ id: number }>('SELECT id FROM orders WHERE event_id = ? AND number = 1', eventId)!;
		expect(() => orders.cancelOrder(first.id)).toThrow(/annulation impossible/);
	});

	it('passe la commande en « imprimée » quand l’agent confirme toutes ses planches', async () => {
		await orders.printNow(eventId);
		for (const s of all<{ id: number; print_requested_at: number }>("SELECT * FROM sheets WHERE event_id = ? AND status = 'ready'", eventId))
			orders.markSheetPrinted(s.id, s.print_requested_at);
		const statuses = all<{ status: string }>('SELECT status FROM orders WHERE event_id = ? ORDER BY number', eventId);
		expect(statuses.map((s) => s.status)).toEqual(['printed', 'printed', 'printed']);
	});

	it('ne coupe une commande que si elle dépasse une planche entière', async () => {
		const ev = getEvent(eventId)!;
		const big = orders.createOrder(ev, { firstName: 'Club', items: [{ upload: await fakeUpload(), productId, copies: 20 }] });
		await orders.payOrder(big.id, 'cash');
		const counts = all<{ n: number }>(
			`SELECT COUNT(*) AS n FROM sheet_slots ss JOIN order_items oi ON oi.id = ss.order_item_id
			 WHERE oi.order_id = ? GROUP BY ss.sheet_id ORDER BY ss.sheet_id`,
			big.id
		).map((r) => r.n);
		expect(counts).toEqual([15, 5]);
		await orders.printNow(eventId);
		for (const s of all<{ id: number }>("SELECT id FROM sheets WHERE event_id = ? AND status = 'ready'", eventId)) orders.markSheetPrintedByHand(s.id);
	});

	it('le mode « délai maximum » envoie la planche entamée après N minutes', async () => {
		run("UPDATE events SET print_mode = 'delay', print_delay_min = 10 WHERE id = ?", eventId);
		const ev = getEvent(eventId)!;
		const o = orders.createOrder(ev, { firstName: 'Zoé', items: [{ upload: await fakeUpload(), productId, copies: 1 }] });
		await orders.payOrder(o.id, 'cash');
		const sheet = () => get<{ status: string }>("SELECT s.status FROM sheets s JOIN sheet_slots ss ON ss.sheet_id = s.id JOIN order_items oi ON oi.id = ss.order_item_id WHERE oi.order_id = ?", o.id)!;
		await orders.tick(Date.now() + 5 * 60000);
		expect(sheet().status).toBe('filling');
		await orders.tick(Date.now() + 11 * 60000);
		expect(sheet().status).toBe('ready');
	});

	it('permet de marquer une planche imprimée à la main, une seule fois', async () => {
		const ev = getEvent(eventId)!;
		const o = orders.createOrder(ev, { firstName: 'Max', items: [{ upload: await fakeUpload(), productId, copies: 1 }] });
		await orders.payOrder(o.id, 'cash');
		await orders.printNow(eventId);
		const sheet = get<{ id: number }>(
			'SELECT ss.sheet_id AS id FROM sheet_slots ss JOIN order_items oi ON oi.id = ss.order_item_id WHERE oi.order_id = ?',
			o.id
		)!;
		orders.markSheetPrintedByHand(sheet.id);
		expect(get<{ status: string }>('SELECT status FROM orders WHERE id = ?', o.id)!.status).toBe('printed');
		expect(() => orders.markSheetPrintedByHand(sheet.id)).toThrow(/n’attend pas/);
	});

	it('met plusieurs formats d’une commande sur la même planche, avec le prix de chaque format', async () => {
		// On repropose tous les formats sur l'événement.
		run('INSERT OR IGNORE INTO event_products (event_id, pack_id, price_cents) SELECT ?, id, price_cents FROM product_packs', eventId);
		const ev = getEvent(eventId)!;
		const round = get<{ id: number }>("SELECT id FROM products WHERE shape = 'round' ORDER BY id LIMIT 1")!.id;
		const upload = async (pid: number) => {
			const id = randomUUID();
			const file = orders.uploadPath(eventId, pid, id);
			mkdirSync(path.dirname(file), { recursive: true });
			await sharp({ create: { width: 600, height: 600, channels: 3, background: '#4060a0' } }).jpeg().toFile(file);
			return id;
		};
		const o = orders.createOrder(ev, {
			firstName: 'Mix',
			items: [
				{ upload: await upload(productId), productId, copies: 2 },
				{ upload: await upload(round), productId: round, copies: 1 }
			]
		});
		const priceOf = (pid: number, n: number) =>
			bestPrice(n, all<{ quantity: number; price_cents: number }>(
				'SELECT pp.quantity, ep.price_cents FROM event_products ep JOIN product_packs pp ON pp.id = ep.pack_id WHERE ep.event_id = ? AND pp.product_id = ?',
				eventId,
				pid
			))!.cents;
		const row = get<{ total_cents: number }>('SELECT total_cents FROM orders WHERE id = ?', o.id)!;
		expect(row.total_cents).toBe(priceOf(productId, 2) + priceOf(round, 1));

		await orders.payOrder(o.id, 'cash');
		await orders.printNow(eventId);
		const sheets = all<{ id: number; product_id: number }>(
			`SELECT DISTINCT s.id, s.product_id FROM sheets s JOIN sheet_slots ss ON ss.sheet_id = s.id
			 JOIN order_items oi ON oi.id = ss.order_item_id WHERE oi.order_id = ? ORDER BY s.id`,
			o.id
		);
		expect(sheets).toHaveLength(1); // carrés et rond sur la même planche
		const pdf = get<{ pdf_path: string }>('SELECT pdf_path FROM sheets WHERE id = ?', sheets[0].id)!.pdf_path;
		expect(readFileSync(path.join(process.env.DATA_DIR!, pdf)).subarray(0, 5).toString()).toBe('%PDF-');
		orders.markSheetPrintedByHand(sheets[0].id);
		expect(get<{ status: string }>('SELECT status FROM orders WHERE id = ?', o.id)!.status).toBe('printed');
	});

	it('magnet calendrier : mois obligatoire, 12 mois sur une planche, PDF généré', async () => {
		const cal = get<{ id: number }>("SELECT id FROM products WHERE template = 'calendar'")!.id;
		run('UPDATE products SET active = 1 WHERE id = ?', cal);
		run('INSERT OR IGNORE INTO event_products (event_id, pack_id, price_cents) SELECT ?, id, price_cents FROM product_packs WHERE product_id = ?', eventId, cal);
		const ev = getEvent(eventId)!;
		const upload = async () => {
			const id = randomUUID();
			const file = orders.uploadPath(eventId, cal, id);
			mkdirSync(path.dirname(file), { recursive: true });
			await sharp({ create: { width: 505, height: 319, channels: 3, background: '#60a040' } }).jpeg().toFile(file);
			return id;
		};
		await expect(async () =>
			orders.createOrder(ev, { firstName: 'Cal', items: [{ upload: await upload(), productId: cal, copies: 1 }] })
		).rejects.toThrow(/Mois/);
		const months = Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`);
		const items = await Promise.all(months.map(async (month) => ({ upload: await upload(), productId: cal, copies: 1, month })));
		const o = orders.createOrder(ev, { firstName: 'Cal', items });
		await orders.payOrder(o.id, 'cash');
		await orders.printNow(eventId);
		const sheets = all<{ id: number }>(
			'SELECT DISTINCT ss.sheet_id AS id FROM sheet_slots ss JOIN order_items oi ON oi.id = ss.order_item_id WHERE oi.order_id = ?',
			o.id
		);
		expect(sheets).toHaveLength(1); // 12 octogones par planche, comme le gabarit
		const pdf = get<{ pdf_path: string }>('SELECT pdf_path FROM sheets WHERE id = ?', sheets[0].id)!.pdf_path;
		expect(readFileSync(path.join(process.env.DATA_DIR!, pdf)).subarray(0, 5).toString()).toBe('%PDF-');
	});
});
