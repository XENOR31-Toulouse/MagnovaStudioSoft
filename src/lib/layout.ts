// Calcul d'une planche A4 : partagé entre le serveur (PDF) et le client (taille d'envoi).

import { CAL_PHOTO } from './calendar';

export const A4 = { w: 210, h: 297 } as const;
export const PRINT_DPI = 300;

export type Format = { width_mm: number; height_mm: number; bleed_mm: number };
/** Modèle imprimé autour de la photo (null : la photo seule). */
export type Template = 'calendar';

/** Format de la photo que le client recadre : le produit lui-même, ou la fenêtre photo du modèle. */
export const photoFormat = <T extends Format>(p: T & { template?: Template | null }): Format => (p.template === 'calendar' ? CAL_PHOTO : p);

/** Aperçu d'une photo commandée : proportions et part de fond perdu à masquer. */
export function ratioTrim(p: Format & { template?: Template | null }) {
	const f = photoFormat(p);
	return { ratio: f.width_mm / f.height_mm, trim: { x: f.bleed_mm / f.width_mm, y: f.bleed_mm / f.height_mm } };
}
export type SheetSettings = { margin_mm: number; spacing_mm: number };

export type Cell = { x: number; y: number }; // coin haut-gauche de la case (fond perdu inclus), en mm depuis le haut-gauche de la page

export function sheetLayout(f: Format, s: SheetSettings) {
	const cellW = f.width_mm + 2 * f.bleed_mm;
	const cellH = f.height_mm + 2 * f.bleed_mm;
	const fit = (page: number, cell: number) =>
		Math.max(0, Math.floor((page - 2 * s.margin_mm + s.spacing_mm) / (cell + s.spacing_mm) + 1e-9));
	const cols = fit(A4.w, cellW);
	const rows = fit(A4.h, cellH);
	// La grille est centrée sur la page : les marges restantes se répartissent des deux côtés.
	const gridW = cols * cellW + Math.max(0, cols - 1) * s.spacing_mm;
	const gridH = rows * cellH + Math.max(0, rows - 1) * s.spacing_mm;
	const x0 = (A4.w - gridW) / 2;
	const y0 = (A4.h - gridH) / 2;
	return {
		cols,
		rows,
		capacity: cols * rows,
		cellW,
		cellH,
		x0,
		y0,
		gridW,
		gridH,
		cell(i: number): Cell {
			const c = i % cols;
			const r = Math.floor(i / cols);
			return { x: x0 + c * (cellW + s.spacing_mm), y: y0 + r * (cellH + s.spacing_mm) };
		}
	};
}

/** Taille en pixels de l'image à imprimer (fond perdu inclus) : (mm + fond perdu) ÷ 25,4 × 300. */
export function targetPixels(f: Format) {
	return {
		w: Math.round(((f.width_mm + 2 * f.bleed_mm) / 25.4) * PRINT_DPI),
		h: Math.round(((f.height_mm + 2 * f.bleed_mm) / 25.4) * PRINT_DPI)
	};
}
