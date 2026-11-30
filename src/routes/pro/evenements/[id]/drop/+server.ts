import QRCode from 'qrcode';
import { error, json } from '@sveltejs/kit';
import { getEvent } from '#lib/server/catalog.ts';
import { createDrop } from '#lib/server/drops.ts';
import { publicUrl } from '#lib/server/files.ts';
import type { RequestHandler } from './$types';

/** Nouvel envoi : un lien et son QR code, à montrer au client depuis la tablette. */
export const POST: RequestHandler = async ({ params, url }) => {
	const event = getEvent(Number(params.id));
	if (!event || event.status !== 'open') error(404, 'Événement fermé');
	const token = await createDrop(event.id);
	const link = `${publicUrl(url)}/e/${event.code}/envoi/${token}`;
	const qr = await QRCode.toString(link, { type: 'svg', margin: 1, color: { dark: '#382729', light: '#ffffff' } });
	return json({ token, link, qr });
};
