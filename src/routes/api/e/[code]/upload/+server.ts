import { randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { error, json } from '@sveltejs/kit';
import { photoFormat, targetPixels } from '#lib/layout.ts';
import { eventOffer, getEventByCode } from '#lib/server/catalog.ts';
import { uploadPath } from '#lib/server/orders.ts';
import { rateLimit } from '#lib/server/security.ts';
import { takesOrders } from '#lib/types.ts';
import type { RequestHandler } from './$types';

const MAX_BYTES = 8 * 1024 * 1024;

/** Reçoit une photo déjà recadrée, la contrôle et la ré-encode (EXIF retiré, fichier piégé neutralisé). */
export const POST: RequestHandler = async ({ params, request, getClientAddress }) => {
	if (!rateLimit(`upload:${getClientAddress()}`, 150)) error(429, 'Trop d’envois, réessaie dans une minute.');
	const event = getEventByCode(params.code);
	if (!event) error(404, 'Événement introuvable');
	if (!takesOrders(event)) error(403, 'Les commandes ne sont pas ouvertes.');

	const form = await request.formData();
	const file = form.get('file');
	const product = eventOffer(event.id).find((p) => p.id === Number(form.get('productId')));
	if (!product) error(400, 'Produit indisponible.');
	if (!(file instanceof File) || file.size === 0) error(400, 'Photo manquante.');
	if (file.size > MAX_BYTES) error(413, 'Photo trop lourde.');

	const { w, h } = targetPixels(photoFormat(product));
	const id = randomUUID();
	const dest = uploadPath(event.id, product.id, id);
	await mkdir(path.dirname(dest), { recursive: true });
	try {
		await sharp(Buffer.from(await file.arrayBuffer()), { limitInputPixels: 60_000_000 })
			.rotate()
			.resize(w, h, { fit: 'cover' })
			.toColorspace('srgb')
			.jpeg({ quality: 92, chromaSubsampling: '4:4:4' })
			.toFile(dest);
	} catch {
		error(400, 'Ce fichier n’est pas une image lisible.');
	}
	return json({ id });
};
