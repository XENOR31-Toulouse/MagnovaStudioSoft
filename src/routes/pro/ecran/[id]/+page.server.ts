import { error } from '@sveltejs/kit';
import { all } from '#lib/server/db.ts';
import { getEvent } from '#lib/server/catalog.ts';
import type { PageServerLoad } from './$types';

/** Écran tourné vers les clients : numéros prêts et en cours, sans prénom ni photo. */
export const load: PageServerLoad = ({ params }) => {
	const event = getEvent(Number(params.id));
	if (!event) error(404, 'Événement introuvable');
	const orders = all<{ number: number; status: string }>(
		"SELECT number, status FROM orders WHERE event_id = ? AND status IN ('paid', 'printing', 'printed') ORDER BY number",
		event.id
	);
	return {
		event: { id: event.id, name: event.name },
		ready: orders.filter((o) => o.status === 'printed').map((o) => o.number),
		printing: orders.filter((o) => o.status !== 'printed').map((o) => o.number)
	};
};
