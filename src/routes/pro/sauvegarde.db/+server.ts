import { snapshot } from '#lib/server/backup.ts';
import { TZ } from '#lib/server/stats.ts';
import type { RequestHandler } from './$types';

/** Copie complète de la base (commandes, réglages, fournitures) ; pas les photos, qui sont temporaires. */
export const GET: RequestHandler = () => {
	const now = new Date();
	const stamp = new Intl.DateTimeFormat('sv-SE', {
		timeZone: TZ,
		dateStyle: 'short',
		timeStyle: 'short'
	})
		.format(now)
		.replace(' ', '-')
		.replace(':', 'h');
	return new Response(new Uint8Array(snapshot(now.getTime())), {
		headers: {
			'content-type': 'application/vnd.sqlite3',
			'content-disposition': `attachment; filename="magnova-${stamp}.db"`,
			'cache-control': 'no-store'
		}
	});
};
