import { mkdtempSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'magnova-supplies-'));

const { run, get, all } = await import('./db');
const { createEvent, eventOffer, getEvent } = await import('./catalog');
const orders = await import('./orders');
const supplies = await import('./supplies');

let eventId: number;
let productId: number;
const stock = (name: string) => get<{ stock: number | null }>('SELECT stock FROM supplies WHERE name = ?', name)!.stock;

async function paidOrder(copies: number) {
	const id = randomUUID();
	const file = orders.uploadPath(eventId, productId, id);
	mkdirSync(path.dirname(file), { recursive: true });
	await sharp({ create: { width: 600, height: 600, channels: 3, background: '#6040a0' } }).jpeg().toFile(file);
	const o = orders.createOrder(getEvent(eventId)!, { firstName: 'Léa', items: [{ upload: id, productId, copies }] });
	await orders.payOrder(o.id, 'cash');
	await orders.printNow(eventId);
	for (const s of all<{ id: number }>("SELECT id FROM sheets WHERE status = 'ready'")) orders.markSheetPrintedByHand(s.id);
	return o.id;
}

beforeAll(() => {
	productId = get<{ id: number }>('SELECT id FROM products WHERE active = 1 ORDER BY id LIMIT 1')!.id;
	eventId = createEvent('Marché de Noël 2026', '2026-12-06');
	run("UPDATE events SET status = 'open', print_mode = 'full' WHERE id = ?", eventId);
});

describe('fournitures', () => {
	it('crée une fourniture par format actif et le papier, stocks à compter', () => {
		const n = supplies.createDefaultSupplies();
		const actives = get<{ n: number }>('SELECT COUNT(*) AS n FROM products WHERE active = 1')!.n;
		expect(n).toBe(actives + 1);
		expect(supplies.createDefaultSupplies()).toBe(0); // pas de doublon
		expect(all('SELECT * FROM supplies WHERE stock IS NOT NULL')).toHaveLength(0);
	});

	it('ne décompte rien tant que le stock n’est pas compté, mais garde l’historique', async () => {
		await paidOrder(2);
		expect(all('SELECT * FROM supply_moves WHERE delta < 0').length).toBeGreaterThan(0);
		expect(all('SELECT * FROM supplies WHERE stock IS NOT NULL')).toHaveLength(0);
		expect(supplies.supplyAlerts()).toHaveLength(0);
	});

	it('décompte une fourniture par pièce et le papier par planche', async () => {
		const piece = get<{ id: number; name: string }>(
			'SELECT s.id, s.name FROM supplies s JOIN product_supplies ps ON ps.supply_id = s.id WHERE ps.product_id = ?',
			productId
		)!;
		const paper = get<{ id: number }>("SELECT id FROM supplies WHERE per = 'sheet'")!;
		supplies.restock(piece.id, 10);
		supplies.restock(paper.id, 5);
		await paidOrder(3);
		expect(stock(piece.name)).toBe(7);
		expect(stock('Papier photo A4')).toBe(4);
	});

	it('une réimpression ne reprend que le papier', () => {
		const piece = get<{ id: number; name: string }>(
			'SELECT s.id, s.name FROM supplies s JOIN product_supplies ps ON ps.supply_id = s.id WHERE ps.product_id = ?',
			productId
		)!;
		const sheet = get<{ id: number }>("SELECT id FROM sheets WHERE status = 'printed' ORDER BY id DESC LIMIT 1")!;
		orders.reprintSheet(sheet.id);
		orders.markSheetPrintedByHand(sheet.id);
		expect(stock(piece.name)).toBe(7);
		expect(stock('Papier photo A4')).toBe(3);
		supplies.restock(get<{ id: number }>("SELECT id FROM supplies WHERE per = 'sheet'")!.id, 1);
	});

	it('un papier lié à un format ne baisse que pour ses planches', async () => {
		const other = get<{ id: number }>('SELECT id FROM products WHERE active = 1 AND id != ? ORDER BY id LIMIT 1', productId)!.id;
		const { id: matte } = run("INSERT INTO supplies (name, per, stock) VALUES ('Papier mat A4', 'sheet', 10)");
		run('INSERT INTO product_supplies (product_id, supply_id) VALUES (?, ?)', other, matte);
		const before = stock('Papier photo A4')!;
		await paidOrder(1);
		expect(stock('Papier mat A4')).toBe(10); // planche d'un autre format
		expect(stock('Papier photo A4')).toBe(before - 1); // lié à aucun format : papier par défaut
		// Une planche de l'autre format prend son papier attitré, pas le papier par défaut.
		const { id: sheet } = run("INSERT INTO sheets (event_id, product_id, capacity, created_at) VALUES (?, ?, 1, 0)", eventId, other);
		supplies.consumeSheet(sheet, eventId);
		expect(stock('Papier mat A4')).toBe(9);
		expect(stock('Papier photo A4')).toBe(before - 1);
		run('DELETE FROM sheets WHERE id = ?', sheet);
		run('DELETE FROM supplies WHERE id = ?', matte);
		supplies.restock(get<{ id: number }>("SELECT id FROM supplies WHERE name = 'Papier photo A4'")!.id, 1);
	});

	it('alerte quand il reste moins d’une heure au rythme récent, et masque le format à 0', async () => {
		const piece = get<{ id: number; name: string }>(
			'SELECT s.id, s.name FROM supplies s JOIN product_supplies ps ON ps.supply_id = s.id WHERE ps.product_id = ?',
			productId
		)!;
		// 6 pièces en 30 min = 12 / h ; il en reste 6 → moins d'une heure.
		expect(supplies.supplyAlerts().map((s) => s.name)).toContain(piece.name);
		expect(eventOffer(eventId).some((p) => p.id === productId)).toBe(true);
		supplies.setStock(piece.id, 0);
		expect(eventOffer(eventId).some((p) => p.id === productId)).toBe(false);
		supplies.restock(piece.id, 50);
		expect(eventOffer(eventId).some((p) => p.id === productId)).toBe(true);
	});

	it('calcule la liste à emporter d’après l’événement passé du même nom, plus 10 %', () => {
		run("UPDATE events SET status = 'closed' WHERE id = ?", eventId);
		const next = createEvent('Marché de Noël 2027', '2027-12-05');
		createEvent('Brocante', '2027-06-01');
		const list = supplies.packingList(next)!;
		expect(list.from.id).toBe(eventId);
		const piece = list.items.find((i) => i.name.includes('·'))!;
		expect(piece.used).toBe(6);
		expect(piece.need).toBe(7); // 6 × 1,1 arrondi au-dessus
	});
});
