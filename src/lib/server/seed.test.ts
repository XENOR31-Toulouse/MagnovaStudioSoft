import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'magnova-seed-'));
const { all } = await import('./db');
const { getSettings } = await import('./settings');
const { sheetLayout } = await import('#lib/layout.ts');

it('crée les 7 formats de l’atelier au premier lancement, et chacun tient sur une planche A4', () => {
	const products = all<{ name: string; width_mm: number; height_mm: number; bleed_mm: number; shape: string }>(
		'SELECT * FROM products ORDER BY id'
	);
	expect(products.map((p) => p.name)).toEqual([
		'Magnet carré 50 × 50',
		'Magnet rectangle 78 × 53',
		'Magnet cœur 57 × 53',
		'Magnet rond 25 mm',
		'Magnet rond 32 mm',
		'Magnet rond 45 mm',
		'Magnet rond 58 mm'
	]);
	const capacity = Object.fromEntries(products.map((p) => [p.name, sheetLayout(p, getSettings()).capacity]));
	expect(capacity).toEqual({
		'Magnet carré 50 × 50': 15,
		'Magnet rectangle 78 × 53': 8,
		'Magnet cœur 57 × 53': 12,
		'Magnet rond 25 mm': 54,
		'Magnet rond 32 mm': 35,
		'Magnet rond 45 mm': 15,
		'Magnet rond 58 mm': 12
	});
	expect(all('SELECT * FROM product_packs')).toHaveLength(15);
});
