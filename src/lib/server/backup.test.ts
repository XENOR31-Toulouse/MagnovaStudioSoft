import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { expect, it } from 'vitest';
import sharp from 'sharp';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'magnova-backup-'));
const { get, run } = await import('./db');
const { createEvent, getEvent } = await import('./catalog');
const orders = await import('./orders');
const { backupDue, lastDownload, snapshot } = await import('./backup');

const DAY = 86400_000;

async function order() {
	const productId = get<{ id: number }>('SELECT id FROM products LIMIT 1')!.id;
	const eventId = createEvent('Marché sauvegarde', '2026-12-05');
	run("UPDATE events SET status = 'open' WHERE id = ?", eventId);
	const id = randomUUID();
	const file = orders.uploadPath(eventId, productId, id);
	mkdirSync(path.dirname(file), { recursive: true });
	await sharp({ create: { width: 638, height: 638, channels: 3, background: '#e06030' } }).jpeg().toFile(file);
	return orders.createOrder(getEvent(eventId)!, { firstName: 'Léa', items: [{ upload: id, productId, copies: 1 }] });
}

it('ne rappelle rien tant qu’aucune commande n’a été prise', () => {
	expect(backupDue()).toBe(false);
});

it('rappelle de télécharger une copie dès la première commande, puis 7 jours après la dernière copie', async () => {
	await order();
	expect(backupDue()).toBe(true);

	const now = Date.now();
	const bytes = snapshot(now);
	expect(lastDownload()).toBe(now);
	expect(backupDue(now + DAY)).toBe(false);
	// Une semaine plus tard, sans nouvelle commande : rien à sauver de neuf.
	expect(backupDue(now + 8 * DAY)).toBe(false);

	await order();
	expect(backupDue(now + 8 * DAY)).toBe(true);

	// La copie est une vraie base SQLite, lisible telle quelle.
	const copy = path.join(process.env.DATA_DIR!, 'copie.db');
	writeFileSync(copy, bytes);
	const db = new DatabaseSync(copy, { readOnly: true });
	expect((db.prepare('SELECT COUNT(*) AS n FROM orders').get() as { n: number }).n).toBe(1);
	db.close();
});
