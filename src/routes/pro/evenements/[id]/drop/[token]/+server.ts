import { error, json } from '@sveltejs/kit';
import { DropError, dropOpen, listDrop } from '#lib/server/drops.ts';
import type { RequestHandler } from './$types';

/** Photos déjà reçues pour cet envoi (la tablette interroge toutes les 2-3 s). */
export const GET: RequestHandler = async ({ params }) => {
	const id = Number(params.id);
	try {
		return json({ files: await listDrop(id, params.token), open: dropOpen(id, params.token) });
	} catch (e) {
		if (e instanceof DropError) error(404, e.message);
		throw e;
	}
};
