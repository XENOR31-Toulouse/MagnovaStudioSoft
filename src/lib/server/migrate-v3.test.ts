import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';

it('remplace SumUp par la carte (Stripe) dans une base existante, sans perdre les commandes', async () => {
	const dir = mkdtempSync(path.join(os.tmpdir(), 'magnova-migr3-'));
	// Base d'avant Stripe (v2) : « sumup » dans les commandes et les moyens de paiement des événements.
	const old = new DatabaseSync(path.join(dir, 'magnova.db'));
	old.exec(`
		CREATE TABLE events (id INTEGER PRIMARY KEY, name TEXT NOT NULL, date TEXT NOT NULL, code TEXT NOT NULL UNIQUE,
			status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'open', 'closed')), welcome TEXT NOT NULL DEFAULT '',
			payment_methods TEXT NOT NULL DEFAULT 'cash,sumup', print_mode TEXT NOT NULL DEFAULT 'delay' CHECK (print_mode IN ('full', 'delay', 'immediate')),
			print_delay_min INTEGER NOT NULL DEFAULT 10, created_at INTEGER NOT NULL, closed_at INTEGER, purged_at INTEGER);
		CREATE TABLE orders (id INTEGER PRIMARY KEY, event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
			number INTEGER NOT NULL, token TEXT NOT NULL UNIQUE, first_name TEXT NOT NULL, email TEXT, total_cents INTEGER NOT NULL,
			status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'printing', 'printed', 'delivered', 'cancelled')),
			payment_method TEXT CHECK (payment_method IN ('cash', 'sumup', 'stripe')), created_at INTEGER NOT NULL, paid_at INTEGER,
			delivered_at INTEGER, UNIQUE (event_id, number));
		CREATE TABLE order_items (id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
			product_id INTEGER NOT NULL, image TEXT NOT NULL, copies INTEGER NOT NULL CHECK (copies > 0));
		INSERT INTO events (name, date, code, created_at) VALUES ('Marché', '2026-12-05', 'abc', 0);
		INSERT INTO orders (event_id, number, token, first_name, total_cents, status, payment_method, created_at)
			VALUES (1, 1, 't1', 'Léa', 500, 'paid', 'sumup', 0), (1, 2, 't2', 'Tom', 300, 'paid', 'cash', 0);
		INSERT INTO order_items (order_id, product_id, image, copies) VALUES (1, 1, 'a.jpg', 1);
		PRAGMA user_version = 2;`);
	old.close();

	process.env.DATA_DIR = dir;
	const { all, run } = await import('./db');
	expect(all('SELECT number, payment_method FROM orders ORDER BY number')).toEqual([
		{ number: 1, payment_method: 'card' },
		{ number: 2, payment_method: 'cash' }
	]);
	expect(all('SELECT payment_methods FROM events')).toEqual([{ payment_methods: 'cash,card' }]);
	// Le CHECK est rétabli : plus de « sumup », mais « stripe » et la nouvelle colonne passent.
	expect(() => run("UPDATE orders SET payment_method = 'sumup' WHERE number = 2")).toThrow();
	run("UPDATE orders SET payment_method = 'stripe', stripe_payment = 'pi_1' WHERE number = 2");
	// Index et clés étrangères toujours en place.
	expect(all("SELECT name FROM sqlite_master WHERE type = 'index' AND name = 'orders_event'")).toHaveLength(1);
	expect(all<{ table: string }>('PRAGMA foreign_key_list(order_items)')[0].table).toBe('orders');
	run('DELETE FROM orders WHERE number = 1');
	expect(all('SELECT * FROM order_items')).toHaveLength(0);
	expect(all<{ user_version: number }>('PRAGMA user_version')[0].user_version).toBe(3);
});
