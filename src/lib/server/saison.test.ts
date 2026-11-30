import { mkdtempSync, mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import sharp from 'sharp';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'magnova-saison-'));

const { run, get, all } = await import('./db');
const { createEvent, duplicateEvent, getEvent } = await import('./catalog');
const orders = await import('./orders');
const { eventMargin, seasonReport } = await import('./stats');

let productId: number;

/** Un événement avec n pièces vendues et imprimées. */
async function sold(name: string, date: string, copies: number, fee: number | null, hours: number | null) {
	const eventId = createEvent(name, date);
	run("UPDATE events SET status = 'open', print_mode = 'full', stand_fee_cents = ?, stand_hours = ? WHERE id = ?", fee, hours, eventId);
	const id = randomUUID();
	const file = orders.uploadPath(eventId, productId, id);
	mkdirSync(path.dirname(file), { recursive: true });
	await sharp({ create: { width: 600, height: 600, channels: 3, background: '#a06040' } }).jpeg().toFile(file);
	const o = orders.createOrder(getEvent(eventId)!, { firstName: 'Léa', items: [{ upload: id, productId, copies }] });
	await orders.payOrder(o.id, 'cash');
	await orders.printNow(eventId);
	for (const s of all<{ id: number }>("SELECT id FROM sheets WHERE event_id = ? AND status = 'ready'", eventId)) orders.markSheetPrintedByHand(s.id);
	run("UPDATE events SET status = 'closed' WHERE id = ?", eventId);
	return { eventId, total: get<{ t: number }>('SELECT total_cents AS t FROM orders WHERE id = ?', o.id)!.t };
}

beforeAll(() => {
	productId = get<{ id: number }>('SELECT id FROM products WHERE active = 1 ORDER BY id LIMIT 1')!.id;
	run('UPDATE products SET cost_cents = 60 WHERE id = ?', productId);
});

describe('rentabilité', () => {
	it('calcule la marge : chiffre d’affaires − emplacement − matière, et les euros par heure', async () => {
		const { eventId, total } = await sold('Marché de Noël', '2026-12-06', 10, 6000, 9);
		const m = eventMargin(eventId);
		expect(m.revenue).toBe(total);
		expect(m.material).toBe(600); // 10 pièces × 0,60 €
		expect(m.margin).toBe(total - 6000 - 600);
		expect(m.perHour).toBe(Math.round((total - 6600) / 9));
		expect(m.missing).toEqual({ fee: false, hours: false, cost: false });
	});

	it('signale ce qui manque au calcul', async () => {
		const { eventId } = await sold('Brocante', '2026-09-07', 2, null, null);
		const m = eventMargin(eventId);
		expect(m.missing.fee).toBe(true);
		expect(m.missing.hours).toBe(true);
		expect(m.perHour).toBeNull();
	});

	it('additionne la saison et désigne l’événement à refaire et celui à revoir', async () => {
		await sold('Salon', '2026-10-18', 3, 12000, 8);
		const r = seasonReport(2026);
		expect(r.events.map((e) => e.name)).toEqual(['Marché de Noël', 'Salon', 'Brocante']);
		expect(r.totals.revenue).toBe(r.events.reduce((s, e) => s + e.revenue, 0));
		expect(r.best!.name).toBe('Marché de Noël');
		expect(r.worst!.name).toBe('Salon');
		expect(r.incomplete).toBe(true);
		expect(seasonReport(2025).events).toHaveLength(0);
	});

	it('reprend l’emplacement et les heures quand on duplique un événement', () => {
		const src = get<{ id: number }>("SELECT id FROM events WHERE name = 'Marché de Noël'")!.id;
		const copy = getEvent(duplicateEvent(src, 'Marché de Noël 2027', '2027-12-05'))!;
		expect([copy.stand_fee_cents, copy.stand_hours]).toEqual([6000, 9]);
	});
});
