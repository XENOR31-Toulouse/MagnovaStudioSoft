import { mkdirSync, mkdtempSync, existsSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import sharp from 'sharp';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'magnova-legal-'));
const { get, run } = await import('./db');
const { createEvent, getEvent } = await import('./catalog');
const { eventDir } = await import('./files');
const orders = await import('./orders');
const { getLegal, legalMissing, setLegal } = await import('./legal');

it('demande les informations légales obligatoires, avec la TVA et l’hébergeur préremplis', () => {
	const l = getLegal();
	expect(l.brand).toBe('Magnova Studio');
	expect(l.vat).toMatch(/293 B/);
	expect(l.host).toMatch(/^OVH SAS/);
	expect(legalMissing()).toEqual([
		'Nom et prénom, ou raison sociale',
		'Statut',
		'SIRET',
		'Adresse',
		'Email de contact',
		'Médiateur de la consommation'
	]);

	setLegal({
		...l,
		name: ' Léa Martin ',
		status: 'Entrepreneur individuel',
		siret: '12345678900012',
		address: '1 rue du Stand, 31000 Toulouse',
		email: 'contact@exemple.fr',
		mediator: 'Médiateur X, mediateur-x.fr'
	});
	expect(getLegal().name).toBe('Léa Martin');
	expect(legalMissing()).toEqual([]);
});

it('efface l’email et l’identifiant d’appareil avec les photos, garde prénom et montant', async () => {
	const productId = get<{ id: number }>('SELECT id FROM products LIMIT 1')!.id;
	const eventId = createEvent('Marché purge', '2026-12-05');
	run("UPDATE events SET status = 'open' WHERE id = ?", eventId);
	const upload = randomUUID();
	const file = orders.uploadPath(eventId, productId, upload);
	mkdirSync(path.dirname(file), { recursive: true });
	await sharp({ create: { width: 638, height: 638, channels: 3, background: '#e06030' } }).jpeg().toFile(file);
	const o = orders.createOrder(getEvent(eventId)!, {
		firstName: 'Léa',
		email: 'lea@exemple.fr',
		guest: 'appareil-de-lea',
		items: [{ upload, productId, copies: 1 }]
	});

	const now = Date.now();
	run("UPDATE events SET status = 'closed', closed_at = ? WHERE id = ?", now - 30 * 86400_000, eventId);
	await orders.tick(now);

	expect(existsSync(eventDir(eventId))).toBe(false);
	const after = get<{ first_name: string; email: string | null; guest: string | null; total_cents: number }>(
		'SELECT first_name, email, guest, total_cents FROM orders WHERE id = ?',
		o.id
	)!;
	expect(after).toEqual({ first_name: 'Léa', email: null, guest: null, total_cents: 300 });
});
