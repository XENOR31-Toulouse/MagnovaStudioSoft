import { error } from '@sveltejs/kit';
import { targetPixels } from '#lib/layout.ts';
import { eventOffer, getEventByCode } from '#lib/server/catalog.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const event = getEventByCode(params.code);
	if (!event) error(404, 'Événement introuvable');
	return {
		event: { code: event.code, name: event.name, welcome: event.welcome, status: event.status },
		products: eventOffer(event.id).map((p) => ({ ...p, target: targetPixels(p) }))
	};
};
