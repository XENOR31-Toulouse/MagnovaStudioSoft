import { fail, redirect } from '@sveltejs/kit';
import { checkPassword, hasSession, openSession, rateLimit } from '#lib/server/security.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ cookies }) => {
	if (hasSession(cookies)) redirect(303, '/pro');
	return { configured: !!process.env.ADMIN_PASSWORD };
};

export const actions: Actions = {
	default: async ({ request, cookies, getClientAddress }) => {
		if (!rateLimit(`login:${getClientAddress()}`, 10)) return fail(429, { error: 'Trop d’essais, attends une minute.' });
		const pw = String((await request.formData()).get('password') ?? '');
		if (!(await checkPassword(pw))) return fail(401, { error: 'Mot de passe incorrect.' });
		openSession(cookies);
		redirect(303, '/pro');
	}
};
