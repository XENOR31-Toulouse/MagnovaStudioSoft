import { error } from '@sveltejs/kit';
import { getEvent } from '#lib/server/catalog.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ params }) => {
	const event = getEvent(Number(params.id));
	if (!event) error(404, 'Événement introuvable');
	return { event };
};
