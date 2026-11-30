import { error, json } from '@sveltejs/kit';
import { getEventByCode } from '#lib/server/catalog.ts';
import { DropError, addToDrop } from '#lib/server/drops.ts';
import { rateLimit } from '#lib/server/security.ts';
import type { RequestHandler } from './$types';

const MAX_BYTES = 15 * 1024 * 1024;

/** Le client envoie une photo sur la tablette du stand (QR « envoi seul »). */
export const POST: RequestHandler = async ({ params, request, getClientAddress }) => {
	if (!rateLimit(`drop:${getClientAddress()}`, 60)) error(429, 'Trop d’envois, réessaie dans une minute.');
	const event = getEventByCode(params.code);
	if (!event || event.status !== 'open') error(404, 'Événement introuvable');
	const file = (await request.formData()).get('file');
	if (!(file instanceof File) || file.size === 0) error(400, 'Photo manquante.');
	if (file.size > MAX_BYTES) error(413, 'Photo trop lourde.');
	try {
		await addToDrop(event.id, params.token, Buffer.from(await file.arrayBuffer()));
	} catch (e) {
		if (e instanceof DropError) error(400, e.message);
		throw e;
	}
	return json({ ok: true });
};
