import QRCode from 'qrcode';
import { error } from '@sveltejs/kit';
import { getEvent } from '#lib/server/catalog.ts';
import { publicUrl } from '#lib/server/files.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url }) => {
	const event = getEvent(Number(params.id));
	if (!event) error(404);
	const png = await QRCode.toBuffer(`${publicUrl(url)}/e/${event.code}`, { type: 'png', width: 1024, margin: 2 });
	return new Response(new Uint8Array(png), { headers: { 'content-type': 'image/png', 'cache-control': 'private, max-age=60' } });
};
