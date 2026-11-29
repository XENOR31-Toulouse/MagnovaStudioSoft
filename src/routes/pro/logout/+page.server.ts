import { redirect } from '@sveltejs/kit';
import { closeSession } from '#lib/server/security.ts';
import type { Actions } from './$types';

export const actions: Actions = {
	default: ({ cookies }) => {
		closeSession(cookies);
		redirect(303, '/pro/login');
	}
};
