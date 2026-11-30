import { mkdtempSync, mkdirSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'magnova-stand-'));

const { run, get } = await import('./db');
const { createEvent, getEvent } = await import('./catalog');
const orders = await import('./orders');
const drops = await import('./drops');
const { eventReport } = await import('./stats');

let eventId: number;
let productId: number;
const jpeg = (w = 3000, h = 2000) => sharp({ create: { width: w, height: h, channels: 3, background: '#30a060' } }).jpeg().toBuffer();

beforeAll(() => {
	productId = get<{ id: number }>('SELECT id FROM products LIMIT 1')!.id;
	eventId = createEvent('Marché stand', '2026-12-13');
	run("UPDATE events SET status = 'open', print_mode = 'full' WHERE id = ?", eventId);
});

describe('envoi des photos par QR', () => {
	it('reçoit les photos dans l’ordre, réduites à 2048 px', async () => {
		const token = await drops.createDrop(eventId);
		expect(drops.dropOpen(eventId, token)).toBe(true);
		const a = await drops.addToDrop(eventId, token, await jpeg());
		const b = await drops.addToDrop(eventId, token, await jpeg(800, 600));
		expect(await drops.listDrop(eventId, token)).toEqual([a, b]);
		const meta = await sharp(drops.dropFile(eventId, token, a)).metadata();
		expect(Math.max(meta.width!, meta.height!)).toBe(2048);
	});

	it('refuse un lien inconnu, expiré, ou un fichier qui n’est pas une image', async () => {
		expect(drops.dropOpen(eventId, 'nimportequoi')).toBe(false);
		const token = await drops.createDrop(eventId, Date.now() - drops.DROP_TTL - 1);
		await expect(drops.addToDrop(eventId, token, await jpeg())).rejects.toThrow(/expiré/);
		const ok = await drops.createDrop(eventId);
		await expect(drops.addToDrop(eventId, ok, Buffer.from('pas une image'))).rejects.toThrow(/image lisible/);
		expect(() => drops.dropFile(eventId, ok, '../../magnova.db')).toThrow(/introuvable/);
	});

	it('supprime les envois de plus de 2 h', async () => {
		const token = await drops.createDrop(eventId, Date.now() - 3 * 3600_000);
		await drops.purgeDrops();
		expect(existsSync(path.join(process.env.DATA_DIR!, 'events', String(eventId), 'drops', token))).toBe(false);
	});
});

describe('commande au stand', () => {
	it('garde l’origine « stand » et la compte à part dans le bilan', async () => {
		const id = randomUUID();
		const file = orders.uploadPath(eventId, productId, id);
		mkdirSync(path.dirname(file), { recursive: true });
		await sharp(await jpeg(638, 638)).toFile(file);
		const o = orders.createOrder(getEvent(eventId)!, { firstName: 'Monique', source: 'stand', items: [{ upload: id, productId, copies: 1 }] });
		await orders.payOrder(o.id, 'cash');
		expect(get<{ source: string }>('SELECT source FROM orders WHERE id = ?', o.id)!.source).toBe('stand');
		const r = eventReport(eventId);
		expect(r.stand.orders).toBe(1);
		expect(r.stand.revenue).toBe(r.revenue);
	});
});
