import { describe, expect, it } from 'vitest';
import { A4 } from './layout';
import { cellOf, packSheet, type Placed, type Box } from './packing';

const S = { margin_mm: 5, spacing_mm: 3 };
const carre = cellOf({ width_mm: 50, height_mm: 50, bleed_mm: 2 });
const rect = cellOf({ width_mm: 78, height_mm: 53, bleed_mm: 2 });
const coeur = cellOf({ width_mm: 57, height_mm: 53, bleed_mm: 2 });
const rond25 = cellOf({ width_mm: 25, height_mm: 25, bleed_mm: 2 });
const rond58 = cellOf({ width_mm: 58, height_mm: 58, bleed_mm: 2 });

/** Aucune case ne dépasse la marge ni n'en chevauche une autre (espacement compris). */
function valid(placed: Placed<Box>[]) {
	for (const p of placed) {
		expect(p.x).toBeGreaterThanOrEqual(S.margin_mm - 1e-9);
		expect(p.y).toBeGreaterThanOrEqual(S.margin_mm - 1e-9);
		expect(p.x + p.w).toBeLessThanOrEqual(A4.w - S.margin_mm + 1e-9);
		expect(p.y + p.h).toBeLessThanOrEqual(A4.h - S.margin_mm + 1e-9);
	}
	for (const [i, a] of placed.entries())
		for (const b of placed.slice(i + 1)) {
			const apart =
				a.x + a.w + S.spacing_mm <= b.x + 1e-9 ||
				b.x + b.w + S.spacing_mm <= a.x + 1e-9 ||
				a.y + a.h + S.spacing_mm <= b.y + 1e-9 ||
				b.y + b.h + S.spacing_mm <= a.y + 1e-9;
			expect(apart).toBe(true);
		}
}

describe('packSheet', () => {
	it('range 12 magnets calendrier par planche (octogones presque jointifs), pas 13', () => {
		const cal = cellOf({ width_mm: 65.55, height_mm: 65.91, bleed_mm: 0, template: 'calendar' });
		const placed = packSheet(Array(12).fill(cal), S)!;
		expect(placed).toHaveLength(12);
		for (const p of placed) expect(p.x + p.w).toBeLessThanOrEqual(A4.w - S.margin_mm + 1e-9);
		expect(packSheet(Array(13).fill(cal), S)).toBeNull();
		// Avec d'autres formats, l'espacement normal est gardé autour d'eux.
		const [a, b] = packSheet([cal, carre], S)!;
		expect(b.x - (a.x + a.w)).toBeGreaterThanOrEqual(S.spacing_mm - 1e-9);
	});

	it('range 15 carrés 50 mm comme la grille du dossier, pas un de plus', () => {
		const placed = packSheet(Array(15).fill(carre), S)!;
		valid(placed);
		expect(packSheet(Array(16).fill(carre), S)).toBeNull();
	});

	it('mélange les formats sur une même planche sans chevauchement', () => {
		const boxes = [carre, carre, rect, coeur, coeur, rond58, rond25, rond25, rond25, rect];
		const placed = packSheet(boxes, S)!;
		expect(placed).not.toBeNull();
		valid(placed);
		// Chaque case garde sa taille et l'ordre d'entrée est conservé.
		expect(placed.map((p) => [p.w, p.h])).toEqual(boxes.map((b) => [b.w, b.h]));
	});

	it('remplit les trous d’une rangée avec les petits formats', () => {
		// 3 carrés laissent ~32 mm à droite : un rond 25 (29 mm) y tient sur la même rangée.
		const placed = packSheet([carre, carre, carre, rond25], S)!;
		expect(placed[3].y).toBe(placed[0].y);
	});

	it('refuse un format plus grand que la page', () => {
		expect(packSheet([{ w: 250, h: 40 }], S)).toBeNull();
	});
});
