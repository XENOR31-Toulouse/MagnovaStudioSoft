import { json } from '@sveltejs/kit';
import { all } from '#lib/server/db.ts';
import { agent } from '#lib/server/bus.ts';
import type { RequestHandler } from './$types';

/** Planches payées prêtes à imprimer, les plus anciennes d'abord. (Jeton vérifié dans hooks.server.ts.) */
export const GET: RequestHandler = () => {
	agent.lastSeen = Date.now();
	const sheets = all<{ id: number; requestedAt: number; title: string }>(
		`SELECT s.id, s.print_requested_at AS requestedAt, e.name || ' · ' || p.name AS title
		 FROM sheets s JOIN events e ON e.id = s.event_id JOIN products p ON p.id = s.product_id
		 WHERE s.status = 'ready' AND s.pdf_path IS NOT NULL
		 ORDER BY s.print_requested_at, s.id`
	);
	return json({ sheets });
};
