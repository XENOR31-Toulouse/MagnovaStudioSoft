import { fail, redirect } from '@sveltejs/kit';
import { all } from '#lib/server/db.ts';
import { createEvent } from '#lib/server/catalog.ts';
import type { EventRow } from '#lib/types.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({
	events: all<EventRow & { orders: number; revenue: number }>(
		`SELECT e.*,
		   (SELECT COUNT(*) FROM orders o WHERE o.event_id = e.id AND o.status NOT IN ('pending', 'cancelled')) AS orders,
		   (SELECT COALESCE(SUM(total_cents), 0) FROM orders o WHERE o.event_id = e.id AND o.status NOT IN ('pending', 'cancelled')) AS revenue
		 FROM events e ORDER BY e.date DESC, e.id DESC`
	)
});

export const actions: Actions = {
	create: async ({ request }) => {
		const f = await request.formData();
		const name = String(f.get('name') ?? '').trim();
		const date = String(f.get('date') ?? '');
		if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail(400, { error: 'Nom et date obligatoires.' });
		redirect(303, `/pro/evenements/${createEvent(name, date)}`);
	}
};
