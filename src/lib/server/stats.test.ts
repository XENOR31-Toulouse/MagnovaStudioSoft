import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'magnova-stats-'));
const { run, get } = await import('./db');
const { createEvent } = await import('./catalog');
const { eventReport, liveStats } = await import('./stats');

it('compte par heure de Paris, sépare espèces et SumUp, et repère les commandes jamais payées', () => {
	const ev = createEvent('Marché', '2026-12-05');
	const product = get<{ id: number }>('SELECT id FROM products LIMIT 1')!.id;
	// 5 déc. : 9 h 30 UTC = 10 h 30 à Paris ; 15 h 10 UTC = 16 h 10 à Paris.
	const at = (h: number, m: number) => Date.UTC(2026, 11, 5, h, m);
	const add = (n: number, paid: number | null, method: string | null, total: number, printedAfterMin: number | null) => {
		const o = run(
			'INSERT INTO orders (event_id, number, token, first_name, total_cents, status, payment_method, created_at, paid_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
			ev, n, `t${n}`, 'X', total, paid ? 'printed' : 'pending', method, paid ?? at(9, 0), paid
		).id;
		const item = run('INSERT INTO order_items (order_id, product_id, image, copies) VALUES (?, ?, ?, 2)', o, product, 'x.jpg').id;
		if (paid && printedAfterMin !== null) {
			const s = run("INSERT INTO sheets (event_id, product_id, status, capacity, created_at, printed_at) VALUES (?, ?, 'printed', 15, ?, ?)", ev, product, paid, paid + printedAfterMin * 60000).id;
			run('INSERT INTO sheet_slots (sheet_id, position, order_item_id) VALUES (?, 0, ?)', s, item);
		}
	};
	add(1, at(9, 30), 'cash', 500, 6);
	add(2, at(9, 45), 'sumup', 500, 10);
	add(3, at(15, 10), 'cash', 800, 14);
	add(4, null, null, 300, null);

	const r = eventReport(ev);
	expect(r.revenue).toBe(1800);
	expect([r.cash, r.sumup]).toEqual([1300, 500]);
	expect([r.orders, r.unpaid, r.total]).toEqual([3, 1, 4]);
	expect(r.magnets).toBe(6);
	expect(r.hourly.map((h) => [h.hour, h.orders, h.waitMin])).toEqual([
		[10, 2, 8],
		[11, 0, null],
		[12, 0, null],
		[13, 0, null],
		[14, 0, null],
		[15, 0, null],
		[16, 1, 14]
	]);
	expect(liveStats(ev, at(15, 30)).lastHour).toBe(1);
});
