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

async function newOrder(ev: number, copies: number) {
	const id = randomUUID();
	const file = orders.uploadPath(ev, productId, id);
	mkdirSync(path.dirname(file), { recursive: true });
	await sharp({ create: { width: 600, height: 600, channels: 3, background: '#6040a0' } }).jpeg().toFile(file);
	return orders.createOrder(getEvent(ev)!, { firstName: 'Léa', items: [{ upload: id, productId, copies }] });
}

async function paidOrder(copies: number) {
	const o = await newOrder(eventId, copies);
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
		expect(list.from.map((e) => e.id)).toEqual([eventId]);
		const piece = list.items.find((i) => i.name.includes('·'))!;
		expect(piece.used).toBe(6);
		expect(piece.need).toBe(7); // 6 × 1,1 arrondi au-dessus
	});

	it('met de côté les pièces commandées et pas encore imprimées', async () => {
		const fair = createEvent('Fête du village', '2026-12-13');
		run("UPDATE events SET status = 'open', print_mode = 'full' WHERE id = ?", fair);
		const piece = get<{ id: number; name: string }>(
			'SELECT s.id, s.name FROM supplies s JOIN product_supplies ps ON ps.supply_id = s.id WHERE ps.product_id = ?',
			productId
		)!;
		supplies.setStock(piece.id, 3);
		const waiting = await newOrder(fair, 2); // pas encore payée : gardée 2 h
		const status = () => supplies.supplyStatus().find((s) => s.id === piece.id)!;
		expect(status()).toMatchObject({ stock: 3, reserved: 2, available: 1 });
		await expect(newOrder(fair, 2)).rejects.toThrow('Il ne reste que 1 pièce');
		await newOrder(fair, 1);
		expect(status().out).toBe(true);
		expect(eventOffer(fair).some((p) => p.id === productId)).toBe(false);
		// Une commande en attente depuis plus de 2 h ne bloque plus rien.
		expect(supplies.reservedBySupply(Date.now() + 3 * 3600_000).get(piece.id)).toBeUndefined();
		// Payée puis imprimée : le stock baisse et la réservation tombe d'autant.
		await orders.payOrder(waiting.id, 'cash');
		expect(status()).toMatchObject({ stock: 3, reserved: 3 });
		await orders.printNow(fair);
		for (const s of all<{ id: number }>("SELECT id FROM sheets WHERE status = 'ready'")) orders.markSheetPrintedByHand(s.id);
		expect(status()).toMatchObject({ stock: 1, reserved: 1, available: 0 });
	});

	it('calcule le coût matière d’un format d’après le prix des fournitures', async () => {
		const { eventMargin } = await import('./stats');
		const { sheetLayout } = await import('#lib/layout.ts');
		const { getSettings } = await import('./settings');
		const p = get<{ id: number; width_mm: number; height_mm: number; bleed_mm: number }>('SELECT * FROM products WHERE id = ?', productId)!;
		const perSheet = sheetLayout(p, getSettings()).capacity;
		const piece = get<{ id: number }>('SELECT supply_id AS id FROM product_supplies WHERE product_id = ?', productId)!;
		const paper = get<{ id: number }>("SELECT id FROM supplies WHERE name = 'Papier photo A4'")!;
		expect(supplies.supplyCosts().get(productId)).toBeNull(); // pas encore de prix
		run('UPDATE supplies SET pack_cents = 1290, pack_size = 100 WHERE id = ?', piece.id); // 12,90 € les 100
		run('UPDATE supplies SET pack_cents = 2500, pack_size = 50 WHERE id = ?', paper.id); // 25 € les 50 feuilles
		const cost = supplies.supplyCosts().get(productId)!;
		expect(cost).toBeCloseTo(12.9 + 50 / perSheet, 0);
		// Le bilan s'en sert quand le coût n'est pas saisi dans Produits.
		run('UPDATE products SET cost_cents = NULL WHERE id = ?', productId);
		const m = eventMargin(eventId);
		expect(m.missing.cost).toBe(false);
		expect(m.material).toBe(Math.round(cost * m.pieces));
		run('UPDATE products SET cost_cents = 60 WHERE id = ?', productId);
		expect(eventMargin(eventId).material).toBe(60 * m.pieces);
	});

	it('fait la liste de courses : seuil de réassort et prochain événement, au lot entier', () => {
		const { id } = run(
			"INSERT INTO supplies (name, per, stock, pack_cents, pack_size, supplier, reorder_at) VALUES ('Film 50 mm', 'piece', 30, 990, 100, 'Badge Maker', 50)"
		);
		const list = supplies.shoppingList(null);
		const film = list.groups.find((g) => g.supplier === 'Badge Maker')!.items.find((i) => i.id === id)!;
		expect(film).toMatchObject({ packs: 1, quantity: 100, cents: 990, forEvent: false });
		expect(supplies.supplyStatus().find((s) => s.id === id)!.reorder).toBe(true);
		// Le prochain événement en demande 260 : 3 lots pour passer de 30 à 330.
		const pack = { from: [], items: [{ id, name: 'Film 50 mm', used: 237, preorders: 0, need: 260, stock: 30, missing: 230 }] };
		expect(supplies.shoppingList(pack).groups.flatMap((g) => g.items).find((i) => i.id === id)).toMatchObject({ packs: 3, forEvent: true });
		supplies.restock(id, 100);
		expect(supplies.shoppingList(null).groups.flatMap((g) => g.items).some((i) => i.id === id)).toBe(false);
		run('DELETE FROM supplies WHERE id = ?', id);
	});

	it('fait la moyenne des derniers événements du même nom et compte les précommandes', async () => {
		const piece = get<{ id: number }>('SELECT supply_id AS id FROM product_supplies WHERE product_id = ?', productId)!.id;
		const old = createEvent('Marché de Noël 2025', '2025-12-07');
		run('INSERT INTO supply_moves (supply_id, delta, at, event_id) VALUES (?, -20, 0, ?)', piece, old);
		const next = createEvent('Marché de Noël 2028', '2028-12-03');
		let list = supplies.packingList(next)!;
		expect(list.from.map((e) => e.name)).toEqual(['Marché de Noël 2026', 'Marché de Noël 2025']);
		const before = list.items.find((i) => i.id === piece)!;
		expect(before.used).toBe(13); // (6 + 20) / 2
		expect(before.need).toBe(15); // 13 × 1,1 arrondi au-dessus
		// 40 pièces précommandées : la liste en prévoit au moins autant, plus la marge.
		run("UPDATE events SET status = 'draft', preorder = 1 WHERE id = ?", next);
		const id = randomUUID();
		const file = orders.uploadPath(next, productId, id);
		mkdirSync(path.dirname(file), { recursive: true });
		await sharp({ create: { width: 600, height: 600, channels: 3, background: '#6040a0' } }).jpeg().toFile(file);
		orders.createOrder(getEvent(next)!, { firstName: 'Zoé', items: [{ upload: id, productId, copies: 40 }] });
		list = supplies.packingList(next)!;
		expect(list.items.find((i) => i.id === piece)).toMatchObject({ preorders: 40, need: 44 });
	});

	it('rend le dos d’une pièce ratée avant montage, et compte la casse au montage', async () => {
		const fair = createEvent('Kermesse', '2026-12-20');
		run("UPDATE events SET status = 'open', print_mode = 'full' WHERE id = ?", fair);
		const piece = get<{ id: number; name: string }>(
			'SELECT s.id, s.name FROM supplies s JOIN product_supplies ps ON ps.supply_id = s.id WHERE ps.product_id = ?',
			productId
		)!;
		supplies.setStock(piece.id, 100);
		const printAll = async () => {
			await orders.printNow(fair);
			for (const s of all<{ id: number }>("SELECT id FROM sheets WHERE status = 'ready'")) orders.markSheetPrintedByHand(s.id);
		};
		const o = await newOrder(fair, 2);
		await orders.payOrder(o.id, 'cash');
		await printAll();
		expect(stock(piece.name)).toBe(98);
		const [a, b] = all<{ sheet_id: number; position: number }>(
			'SELECT ss.sheet_id, ss.position FROM sheet_slots ss JOIN order_items oi ON oi.id = ss.order_item_id WHERE oi.order_id = ? ORDER BY ss.position',
			o.id
		);
		const before = supplies.breakageBySupply().get(piece.id)!;
		// Couleur ratée, vue avant montage : le dos revient, la pièce refaite en reprend un.
		await orders.redoPiece(a.sheet_id, a.position, 'color');
		expect(stock(piece.name)).toBe(99);
		orders.undoRedo(a.sheet_id, a.position);
		expect(stock(piece.name)).toBe(98);
		await orders.redoPiece(a.sheet_id, a.position, 'color');
		await printAll();
		expect(stock(piece.name)).toBe(98);
		// Montée puis ratée : le dos est perdu, c'est de la casse.
		orders.assemblePiece(b.sheet_id, b.position, true);
		await orders.redoPiece(b.sheet_id, b.position, 'photo');
		await printAll();
		expect(stock(piece.name)).toBe(97);
		const after = supplies.breakageBySupply().get(piece.id)!;
		expect(after.lost - before.lost).toBe(1);
		expect(after.pieces - before.pieces).toBe(2); // les 2 pièces refaites
	});

	it('garde l’historique : impressions par événement, réassorts annulables, inventaires', () => {
		const piece = get<{ id: number; name: string }>(
			'SELECT s.id, s.name FROM supplies s JOIN product_supplies ps ON ps.supply_id = s.id WHERE ps.product_id = ?',
			productId
		)!;
		supplies.setStock(piece.id, 50, Date.now() + 1);
		supplies.restock(piece.id, 1000, Date.now() + 2); // faute de frappe : 100
		let journal = supplies.supplyJournal(piece.id);
		expect(journal[0]).toMatchObject({ kind: 'restock', delta: 1000 });
		expect(journal[1]).toMatchObject({ kind: 'count' });
		expect(journal.find((m) => m.kind === 'print' && m.event === 'Kermesse')).toMatchObject({ delta: -3, sheets: 3 });
		supplies.undoRestock(journal[0].id);
		expect(stock(piece.name)).toBe(50);
		expect(() => supplies.undoRestock(journal[1].id)).toThrow(/réassort/);
		// Ni l'inventaire ni un retrait ne comptent comme consommation dans le rythme.
		supplies.setStock(piece.id, 10);
		journal = supplies.supplyJournal(piece.id);
		expect(journal[0]).toMatchObject({ kind: 'count', delta: -40 });
		const rate = supplies.supplyStatus().find((s) => s.id === piece.id)!.perHour;
		supplies.restock(piece.id, -5);
		expect(supplies.supplyStatus().find((s) => s.id === piece.id)!.perHour).toBe(rate);
	});
});
