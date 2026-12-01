import { error, redirect } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { db } from '#lib/server/db.ts';
import { startMailer } from '#lib/server/mail.ts';
import { tick } from '#lib/server/orders.ts';
import { checkAgentToken, hasSession, syncAdminPassword } from '#lib/server/security.ts';

export const init: ServerInit = async () => {
	db();
	await syncAdminPassword();
	startMailer();
	if (!process.env.ADMIN_PASSWORD) console.warn('[magnova] ADMIN_PASSWORD non défini : impossible de se connecter à l’espace pro.');
	const loop = () => tick().catch((e) => console.error('[magnova] tâche de fond', e));
	setInterval(loop, 20_000).unref();
	loop();
};

export const handle: Handle = async ({ event, resolve }) => {
	const p = event.url.pathname;

	// Espace pro : session obligatoire (pages ET routes API), sauf la page de connexion.
	if (p.startsWith('/pro') && p !== '/pro/login') {
		if (!hasSession(event.cookies)) {
			if (event.request.method === 'GET' && !p.startsWith('/pro/api')) redirect(303, '/pro/login');
			error(401, 'Connexion requise');
		}
	}

	// Agent d'impression : jeton propre à l'appareil.
	if (p.startsWith('/api/agent') && !checkAgentToken(event.request.headers.get('authorization'))) {
		error(401, 'Jeton agent invalide');
	}

	const response = await resolve(event);
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'same-origin');
	return response;
};
