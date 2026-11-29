import { error, json } from '@sveltejs/kit';
import { markSheetPrinted } from '#lib/server/orders.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
	const { requestedAt } = await request.json().catch(() => ({}));
	if (!Number.isFinite(requestedAt)) error(400, 'requestedAt manquant');
	if (!markSheetPrinted(Number(params.id), Number(requestedAt))) error(404, 'Planche introuvable');
	return json({ ok: true });
};
