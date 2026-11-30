import { error } from '@sveltejs/kit';
import { getEventByCode } from '#lib/server/catalog.ts';
import { DROP_MAX, dropOpen } from '#lib/server/drops.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const event = getEventByCode(params.code);
	if (!event) error(404, 'Événement introuvable');
	return {
		event: { code: event.code, name: event.name },
		token: params.token,
		open: event.status === 'open' && dropOpen(event.id, params.token),
		max: DROP_MAX
	};
};
