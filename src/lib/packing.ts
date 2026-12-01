// Rangement de magnets de formats différents sur une planche A4.
// Méthode « par rangées » (FFDH) : du plus haut au plus bas, chaque case va dans la première
// rangée qui a la hauteur et la place ; sinon on ouvre une rangée en dessous.

import { CAL } from './calendar';
import { A4, type Format, type SheetSettings, type Template } from './layout';

/** Les octogones calendrier se touchent presque, comme sur le gabarit : 12 par planche au lieu de 8. */
const CALENDAR_GAP = 0.5;

/** gap : écart voulu autour de la case (sinon l'espacement des réglages) ; le plus grand des deux voisins l'emporte. */
export type Box = { w: number; h: number; gap?: number };
export type Placed<T> = T & { x: number; y: number };

/** Taille d'une case : le magnet fini plus son fond perdu tout autour, en mm. */
export const cellOf = (f: Format & { template?: Template | null }): Box =>
	f.template === 'calendar'
		? { w: CAL.w, h: CAL.h, gap: CALENDAR_GAP }
		: { w: f.width_mm + 2 * f.bleed_mm, h: f.height_mm + 2 * f.bleed_mm };

const usable = (s: SheetSettings) => ({ w: A4.w - 2 * s.margin_mm, h: A4.h - 2 * s.margin_mm });

/**
 * Place toutes les cases sur une planche, ou renvoie null si elles n'y tiennent pas.
 * Positions en mm depuis le coin haut-gauche de la page. Résultat déterministe.
 */
export function packSheet<T extends Box>(boxes: T[], s: SheetSettings): Placed<T>[] | null {
	const area = usable(s);
	const order = boxes
		.map((b, i) => ({ b, i }))
		.sort((p, q) => q.b.h - p.b.h || q.b.w - p.b.w || p.i - q.i);
	const shelves: { y: number; h: number; x: number; gap: number }[] = [];
	const out: Placed<T>[] = new Array(boxes.length);
	const eps = 1e-9;

	const gapOf = (b: Box) => b.gap ?? s.spacing_mm;
	// x : où poser la prochaine case, écart compris (le plus grand de la case précédente et de la nouvelle).
	const nextX = (sh: (typeof shelves)[number], b: Box) => (sh.x === 0 ? 0 : sh.x + Math.max(sh.gap, gapOf(b)));

	for (const { b, i } of order) {
		if (b.w > area.w + eps || b.h > area.h + eps) return null;
		let shelf = shelves.find((sh) => b.h <= sh.h + eps && nextX(sh, b) + b.w <= area.w + eps);
		if (!shelf) {
			const last = shelves.at(-1);
			const y = last ? last.y + last.h + Math.max(last.gap, gapOf(b)) : 0;
			if (y + b.h > area.h + eps) return null;
			shelf = { y, h: b.h, x: 0, gap: 0 };
			shelves.push(shelf);
		}
		const x = nextX(shelf, b);
		out[i] = { ...b, x: s.margin_mm + x, y: s.margin_mm + shelf.y };
		shelf.x = x + b.w;
		shelf.gap = Math.max(shelf.gap, gapOf(b));
	}
	return out;
}

/** Part de la surface utile occupée (0..1), pour afficher le remplissage d'une planche. */
export function fillRatio(boxes: Box[], s: SheetSettings) {
	const a = usable(s);
	return Math.min(1, boxes.reduce((sum, b) => sum + b.w * b.h, 0) / (a.w * a.h));
}
