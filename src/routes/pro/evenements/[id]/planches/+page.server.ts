import { fail } from '@sveltejs/kit';
import { all } from '#lib/server/db.ts';
import { agent } from '#lib/server/bus.ts';
import { OrderError, markSheetPrintedByHand, printNow, reprintSheet } from '#lib/server/orders.ts';
import type { Sheet } from '#lib/types.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => ({
	sheets: all<Sheet & { product: string; used: number }>(
		`SELECT s.*, p.name AS product, (SELECT COUNT(*) FROM sheet_slots WHERE sheet_id = s.id) AS used
		 FROM sheets s JOIN products p ON p.id = s.product_id WHERE s.event_id = ? ORDER BY s.id DESC`,
		Number(params.id)
	),
	agentSeen: agent.lastSeen
});

export const actions: Actions = {
	printNow: async ({ params }) => {
		await printNow(Number(params.id));
	},
	printed: async ({ request }) => {
		try {
			markSheetPrintedByHand(Number((await request.formData()).get('id')));
		} catch (e) {
			if (e instanceof OrderError) return fail(400, { error: e.message });
			throw e;
		}
	},
	reprint: async ({ request }) => {
		try {
			reprintSheet(Number((await request.formData()).get('id')));
		} catch (e) {
			if (e instanceof OrderError) return fail(400, { error: e.message });
			throw e;
		}
	}
};
