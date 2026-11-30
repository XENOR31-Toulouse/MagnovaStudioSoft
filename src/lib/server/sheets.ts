import { cellOf, fillRatio, packSheet } from '#lib/packing.ts';
import type { SheetSettings, Template } from '#lib/layout.ts';
import type { Shape } from '#lib/types.ts';
import { all } from './db';

/** Contenu d'une planche : un élément par magnet, avec le format de son produit. */
export type SlotRow = {
	position: number;
	order_item_id: number;
	image: string;
	number: number;
	name: string;
	shape: Shape;
	width_mm: number;
	height_mm: number;
	bleed_mm: number;
	template: Template | null;
	month: string | null;
};

export function sheetSlots(sheetId: number): SlotRow[] {
	return all<SlotRow>(
		`SELECT ss.position, ss.order_item_id, oi.image, o.number, p.name, p.shape, p.width_mm, p.height_mm, p.bleed_mm, p.template, oi.month
		 FROM sheet_slots ss
		 JOIN order_items oi ON oi.id = ss.order_item_id
		 JOIN orders o ON o.id = oi.order_id
		 JOIN products p ON p.id = oi.product_id
		 WHERE ss.sheet_id = ? ORDER BY ss.position`,
		sheetId
	);
}

/** Position de chaque magnet sur la planche (recalculée à la demande : même résultat à chaque fois). */
export function layoutSlots(slots: SlotRow[], settings: SheetSettings) {
	return packSheet(
		slots.map((s) => ({ ...s, ...cellOf(s) })),
		settings
	);
}

export const sheetFill = (slots: SlotRow[], settings: SheetSettings) => fillRatio(slots.map(cellOf), settings);

/** « 3 carrés · 1 cœur » : ce que contient une planche. */
export function sheetSummary(slots: SlotRow[]) {
	const counts = new Map<string, number>();
	for (const s of slots) counts.set(s.name, (counts.get(s.name) ?? 0) + 1);
	return [...counts].map(([name, n]) => `${n} × ${name.replace(/^Magnet /, '')}`).join(' · ');
}
