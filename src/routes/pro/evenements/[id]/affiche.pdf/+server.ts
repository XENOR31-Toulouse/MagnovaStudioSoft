import { error } from '@sveltejs/kit';
import { eventOffer, getEvent } from '#lib/server/catalog.ts';
import { publicUrl } from '#lib/server/files.ts';
import { posterPdf } from '#lib/server/pdf.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params, url }) => {
	const event = getEvent(Number(params.id));
	if (!event) error(404);
	const pdf = await posterPdf({
		name: event.name,
		welcome: event.welcome,
		offer: eventOffer(event.id),
		url: `${publicUrl(url)}/e/${event.code}`
	});
	return new Response(new Uint8Array(pdf), {
		headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="affiche-${event.code}.pdf"` }
	});
};
