import { error, fail } from '@sveltejs/kit';
import { A4, type Template } from '#lib/layout.ts';
import { all, get } from '#lib/server/db.ts';
import { OrderError, assemblePiece, redoPiece, undoRedo } from '#lib/server/orders.ts';
import { signedMediaUrl } from '#lib/server/security.ts';
import { getSettings } from '#lib/server/settings.ts';
import { layoutSlots, sheetSummary } from '#lib/server/sheets.ts';
import type { FailReason, Kind, OrderStatus, Shape, Sheet } from '#lib/types.ts';
import type { Actions, PageServerLoad } from './$types';

type Row = {
	position: number;
	order_item_id: number;
	image: string;
	number: number;
	first_name: string;
	order_id: number;
	order_status: OrderStatus;
	name: string;
	kind: Kind;
	shape: Shape;
	width_mm: number;
	height_mm: number;
	bleed_mm: number;
	template: Template | null;
	month: string | null;
	assembled_at: number | null;
	failed_at: number | null;
	fail_reason: FailReason | null;
	remake: number;
};

export const load: PageServerLoad = ({ params, depends }) => {
	depends('app:orders');
	const sheet = get<Sheet>('SELECT * FROM sheets WHERE id = ? AND event_id = ?', Number(params.sheet), Number(params.id));
	if (!sheet) error(404, 'Planche introuvable');
	const rows = all<Row>(
		`SELECT ss.position, ss.order_item_id, oi.image, o.number, o.first_name, o.id AS order_id, o.status AS order_status,
		        p.name, p.kind, p.shape, p.width_mm, p.height_mm, p.bleed_mm, p.template, oi.month,
		        ss.assembled_at, ss.failed_at, ss.fail_reason, ss.remake
		 FROM sheet_slots ss
		 JOIN order_items oi ON oi.id = ss.order_item_id
		 JOIN orders o ON o.id = oi.order_id
		 JOIN products p ON p.id = oi.product_id
		 WHERE ss.sheet_id = ? ORDER BY ss.position`,
		sheet.id
	);
	const placed = layoutSlots(rows, getSettings()) ?? [];

	// Où est partie la remplaçante d'une pièce ratée (pour « Annuler » et pour le dire).
	const spares = all<{ order_item_id: number; sheet_id: number; status: string }>(
		`SELECT ss.order_item_id, ss.sheet_id, s.status FROM sheet_slots ss JOIN sheets s ON s.id = ss.sheet_id
		 WHERE ss.remake = 1 AND ss.order_item_id IN (SELECT order_item_id FROM sheet_slots WHERE sheet_id = ? AND failed_at IS NOT NULL)
		 ORDER BY ss.sheet_id`,
		sheet.id
	);

	const pieces = rows.map((r, i) => {
		const c = placed[i];
		const spare = r.failed_at ? spares.find((s) => s.order_item_id === r.order_item_id) : undefined;
		return {
			position: r.position,
			orderId: r.order_id,
			number: r.number,
			url: signedMediaUrl(r.image),
			shape: r.shape,
			ratio: r.width_mm / r.height_mm,
			trim: { x: r.bleed_mm / r.width_mm, y: r.bleed_mm / r.height_mm },
			name: r.name,
			remake: !!r.remake,
			state: r.failed_at ? ('redo' as const) : r.assembled_at ? ('done' as const) : ('todo' as const),
			reason: r.fail_reason,
			spare: spare ? { sheet: spare.sheet_id, status: spare.status } : null,
			cell: c ? { left: (c.x / A4.w) * 100, top: (c.y / A4.h) * 100, width: (c.w / A4.w) * 100, height: (c.h / A4.h) * 100 } : null
		};
	});

	// Les commandes de la planche, dans l'ordre de leur première pièce.
	const orders: { id: number; number: number; firstName: string; status: OrderStatus; elsewhere: number }[] = [];
	for (const r of rows)
		if (!orders.some((o) => o.id === r.order_id))
			orders.push({ id: r.order_id, number: r.number, firstName: r.first_name, status: r.order_status, elsewhere: 0 });
	for (const o of orders)
		o.elsewhere = get<{ n: number }>(
			`SELECT COUNT(*) AS n FROM sheet_slots ss JOIN order_items oi ON oi.id = ss.order_item_id
			 WHERE oi.order_id = ? AND ss.sheet_id != ? AND ss.failed_at IS NULL`,
			o.id,
			sheet.id
		)!.n;

	return { sheet: { ...sheet, summary: sheetSummary(rows) }, pieces, orders };
};

async function act(request: Request, fn: (position: number, f: FormData) => unknown) {
	const f = await request.formData();
	try {
		await fn(Number(f.get('position')), f);
	} catch (e) {
		if (e instanceof OrderError) return fail(400, { error: e.message });
		throw e;
	}
}

export const actions: Actions = {
	assemble: ({ request, params }) => act(request, (pos, f) => assemblePiece(Number(params.sheet), pos, f.get('done') === '1')),
	redo: ({ request, params }) => act(request, (pos, f) => redoPiece(Number(params.sheet), pos, String(f.get('reason')) as FailReason)),
	undo: ({ request, params }) => act(request, (pos) => undoRedo(Number(params.sheet), pos))
};
