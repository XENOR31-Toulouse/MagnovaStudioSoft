import { fail } from '@sveltejs/kit';
import { all } from '#lib/server/db.ts';
import { agent } from '#lib/server/bus.ts';
import { OrderError, markSheetPrintedByHand, printNow, reprintSheet, sendSheet } from '#lib/server/orders.ts';
import type { Sheet } from '#lib/types.ts';
import { getSettings } from '#lib/server/settings.ts';
import { sheetFill, sheetSlots, sheetSummary } from '#lib/server/sheets.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const settings = getSettings();
	return {
		sheets: all<Sheet & { assembled: number; pieces: number; redo: number }>(
			`SELECT s.*,
			   (SELECT COUNT(*) FROM sheet_slots WHERE sheet_id = s.id AND assembled_at IS NOT NULL AND failed_at IS NULL) AS assembled,
			   (SELECT COUNT(*) FROM sheet_slots WHERE sheet_id = s.id AND failed_at IS NULL) AS pieces,
			   (SELECT COUNT(*) FROM sheet_slots WHERE sheet_id = s.id AND failed_at IS NOT NULL) AS redo
			 FROM sheets s WHERE event_id = ? ORDER BY id DESC`,
			Number(params.id)
		).map((s) => {
			const slots = sheetSlots(s.id);
			return { ...s, used: slots.length, fill: sheetFill(slots, settings), summary: sheetSummary(slots) };
		}),
		agentSeen: agent.lastSeen
	};
};

export const actions: Actions = {
	printNow: async ({ params }) => {
		await printNow(Number(params.id));
	},
	send: async ({ request }) => {
		try {
			await sendSheet(Number((await request.formData()).get('id')));
		} catch (e) {
			if (e instanceof OrderError) return fail(400, { error: e.message });
			throw e;
		}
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
