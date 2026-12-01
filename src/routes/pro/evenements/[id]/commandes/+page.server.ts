import { fail } from '@sveltejs/kit';
import { A4 } from '#lib/layout.ts';
import { layoutSlots, sheetFill, sheetSlots, sheetSummary } from '#lib/server/sheets.ts';
import { all, get } from '#lib/server/db.ts';
import { cancelOrder, deliverOrder, markSheetPrintedByHand, OrderError, payOrder, sendSheet } from '#lib/server/orders.ts';
import { signedMediaUrl } from '#lib/server/security.ts';
import { getSettings } from '#lib/server/settings.ts';
import { liveStats } from '#lib/server/stats.ts';
import { refund } from '#lib/server/stripe.ts';
import { unitsSummary, type Kind, type Order, type PaymentMethod, type Shape } from '#lib/types.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, depends }) => {
	depends('app:orders');
	const id = Number(params.id);
	const orders = all<Order & { sheet_id: number | null; sheet_status: string | null; printed_at: number | null; ready_sheet: number | null; sheet_list: string | null; pieces: number; assembled: number }>(
		`SELECT o.*,
		   (SELECT COUNT(*) FROM order_items oi JOIN sheet_slots ss ON ss.order_item_id = oi.id WHERE oi.order_id = o.id AND ss.failed_at IS NULL) AS pieces,
		   (SELECT COUNT(*) FROM order_items oi JOIN sheet_slots ss ON ss.order_item_id = oi.id WHERE oi.order_id = o.id AND ss.failed_at IS NULL AND ss.assembled_at IS NOT NULL) AS assembled,
		   (SELECT MAX(ss.sheet_id) FROM order_items oi JOIN sheet_slots ss ON ss.order_item_id = oi.id WHERE oi.order_id = o.id) AS sheet_id,
		   (SELECT s.status FROM sheets s WHERE s.id = (SELECT MAX(ss.sheet_id) FROM order_items oi JOIN sheet_slots ss ON ss.order_item_id = oi.id WHERE oi.order_id = o.id)) AS sheet_status,
		   (SELECT MAX(s.printed_at) FROM order_items oi JOIN sheet_slots ss ON ss.order_item_id = oi.id JOIN sheets s ON s.id = ss.sheet_id WHERE oi.order_id = o.id) AS printed_at,
		   (SELECT MIN(s.id) FROM order_items oi JOIN sheet_slots ss ON ss.order_item_id = oi.id JOIN sheets s ON s.id = ss.sheet_id WHERE oi.order_id = o.id AND s.status = 'ready') AS ready_sheet,
		   (SELECT GROUP_CONCAT(x, ',') FROM (SELECT DISTINCT s.id || ':' || s.status AS x FROM order_items oi JOIN sheet_slots ss ON ss.order_item_id = oi.id JOIN sheets s ON s.id = ss.sheet_id WHERE oi.order_id = o.id ORDER BY s.id)) AS sheet_list
		 FROM orders o WHERE o.event_id = ? ORDER BY o.number`,
		id
	);
	const items = all<{ order_id: number; image: string; copies: number; product: string; shape: Shape; kind: Kind; width_mm: number; height_mm: number; bleed_mm: number }>(
		`SELECT oi.order_id, oi.image, oi.copies, p.name AS product, p.shape, p.kind, p.width_mm, p.height_mm, p.bleed_mm
		 FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
		 WHERE o.event_id = ? ORDER BY oi.id`,
		id
	);
	const photo = (i: (typeof items)[number]) => ({
		url: signedMediaUrl(i.image),
		copies: i.copies,
		product: i.product,
		shape: i.shape,
		ratio: i.width_mm / i.height_mm,
		trim: { x: i.bleed_mm / i.width_mm, y: i.bleed_mm / i.height_mm }
	});

	// Planches en cours de remplissage : l'aperçu montre ce qui va sortir.
	const settings = getSettings();
	const filling = all<{ id: number; first_paid_at: number | null; print_mode: string; print_delay_min: number }>(
		`SELECT s.id, s.first_paid_at, e.print_mode, e.print_delay_min
		 FROM sheets s JOIN events e ON e.id = s.event_id
		 WHERE s.event_id = ? AND s.status = 'filling' AND EXISTS (SELECT 1 FROM sheet_slots WHERE sheet_id = s.id)
		 ORDER BY s.id`,
		id
	).map((s) => {
		const slots = sheetSlots(s.id);
		// Mini A4 : chaque magnet à sa vraie place, en % de la page (formats mélangés).
		const cells = (layoutSlots(slots, settings) ?? []).map((c) => ({
			left: (c.x / A4.w) * 100,
			top: (c.y / A4.h) * 100,
			width: (c.w / A4.w) * 100,
			height: (c.h / A4.h) * 100,
			shape: c.shape,
			url: signedMediaUrl(c.image)
		}));
		return {
			id: s.id,
			summary: sheetSummary(slots),
			fill: sheetFill(slots, settings),
			departAt: s.print_mode === 'delay' && s.first_paid_at ? s.first_paid_at + s.print_delay_min * 60000 : null,
			cells
		};
	});

	return {
		now: Date.now(),
		stats: liveStats(id),
		filling,
		orders: orders.map((o) => {
			const mine = items.filter((i) => i.order_id === o.id);
			// Une planche par format : une commande multi-formats en a plusieurs.
			const sheets = (o.sheet_list ?? '').split(',').filter(Boolean).map((x) => {
				const [id, status] = x.split(':');
				return { id: Number(id), status };
			});
			return { ...o, sheets, summary: unitsSummary(mine), photos: mine.map(photo) };
		})
	};
};

async function act(request: Request, fn: (id: number, f: FormData) => unknown) {
	const f = await request.formData();
	try {
		await fn(Number(f.get('id')), f);
	} catch (e) {
		if (e instanceof OrderError) return fail(400, { error: e.message });
		throw e;
	}
}

export const actions: Actions = {
	pay: ({ request }) =>
		act(request, (id, f) => {
			const method = String(f.get('method')) as PaymentMethod;
			if (method !== 'cash' && method !== 'card') throw new OrderError('Moyen de paiement invalide.');
			return payOrder(id, method);
		}),
	deliver: ({ request }) => act(request, (id) => deliverOrder(id)),
	sheetPrinted: ({ request }) => act(request, (_order, f) => markSheetPrintedByHand(Number(f.get('sheet')))),
	sendSheet: ({ request }) => act(request, (_order, f) => sendSheet(Number(f.get('sheet')))),
	cancel: ({ request }) =>
		act(request, async (id) => {
			const o = get<Pick<Order, 'status' | 'stripe_payment'>>('SELECT status, stripe_payment FROM orders WHERE id = ?', id);
			cancelOrder(id);
			// Payée en ligne : on rembourse le client sur sa carte.
			if (o?.stripe_payment && o.status !== 'cancelled')
				await refund(o.stripe_payment).catch((e) => {
					console.error('[magnova] remboursement Stripe', e);
					throw new OrderError('Commande annulée, mais le remboursement a échoué : rembourse-la depuis le tableau de bord Stripe.');
				});
		})
};
