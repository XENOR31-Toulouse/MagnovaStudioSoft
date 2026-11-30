import { error, json } from '@sveltejs/kit';
import { getEventByCode } from '#lib/server/catalog.ts';
import { offeredUsed } from '#lib/server/orders.ts';
import type { RequestHandler } from './$types';

/** Pièces encore offertes à cet invité (quota par téléphone et plafond de l'événement) ; null = sans limite. */
export const GET: RequestHandler = ({ params, url }) => {
	const event = getEventByCode(params.code);
	if (!event?.offered_by) error(404, 'Pas de pièces offertes ici');
	const guest = url.searchParams.get('guest');
	const g = guest && /^[\w-]{8,64}$/.test(guest) ? guest : null;
	const limits = [
		event.offered_per_guest ? event.offered_per_guest - (g ? offeredUsed(event.id, g) : 0) : null,
		event.offered_cap ? event.offered_cap - offeredUsed(event.id) : null
	].filter((n): n is number => n !== null);
	return json({ left: limits.length ? Math.max(0, Math.min(...limits)) : null }, { headers: { 'cache-control': 'no-store' } });
};
