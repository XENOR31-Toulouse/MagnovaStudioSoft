import { describe, expect, it } from 'vitest';
import { sheetLayout, targetPixels } from './layout';
import { bestPrice, missingToComplete, packNudge } from './pricing';

describe('sheetLayout', () => {
	it("donne 3 × 5 = 15 magnets pour l'exemple du dossier", () => {
		const l = sheetLayout({ width_mm: 50, height_mm: 50, bleed_mm: 2 }, { margin_mm: 5, spacing_mm: 3 });
		expect([l.cols, l.rows, l.capacity]).toEqual([3, 5, 15]);
		// grille centrée, jamais dans la marge
		expect(l.x0).toBeGreaterThanOrEqual(5);
		expect(l.cell(14).y + l.cellH).toBeLessThanOrEqual(297 - 5);
	});

	it('renvoie 0 si le format ne tient pas', () => {
		expect(sheetLayout({ width_mm: 300, height_mm: 50, bleed_mm: 2 }, { margin_mm: 5, spacing_mm: 3 }).capacity).toBe(0);
	});

	it('calcule la taille d’envoi à 300 dpi', () => {
		expect(targetPixels({ width_mm: 50, height_mm: 50, bleed_mm: 2 })).toEqual({ w: 638, h: 638 });
	});
});

describe('bestPrice', () => {
	const packs = [
		{ quantity: 1, price_cents: 300 },
		{ quantity: 2, price_cents: 500 }
	];
	it('combine les packs au moins cher', () => {
		expect(bestPrice(1, packs)?.cents).toBe(300);
		expect(bestPrice(2, packs)?.cents).toBe(500);
		expect(bestPrice(3, packs)?.cents).toBe(800);
		expect(bestPrice(4, packs)?.cents).toBe(1000);
	});
	it('refuse une quantité impossible et dit combien ajouter', () => {
		const only3 = [{ quantity: 3, price_cents: 800 }];
		expect(bestPrice(2, only3)).toBeNull();
		expect(missingToComplete(2, only3)).toBe(1);
	});
});

describe('packNudge', () => {
	const packs = [
		{ quantity: 1, price_cents: 300 },
		{ quantity: 2, price_cents: 500 },
		{ quantity: 5, price_cents: 1100 }
	];
	it('signale quand une photo de plus coûte moins qu’un magnet à l’unité', () => {
		expect(packNudge(1, packs)).toEqual({ count: 2, extra: 200, total: 500, without: 600 });
		expect(packNudge(4, packs)).toEqual({ count: 5, extra: 100, total: 1100, without: 1500 });
	});
	it('se tait quand la photo suivante est au prix normal', () => {
		expect(packNudge(2, packs)).toBeNull(); // 3 magnets = 5 + 3 : +3 €, pas d'avantage
		expect(packNudge(0, packs)).toBeNull();
	});
});
