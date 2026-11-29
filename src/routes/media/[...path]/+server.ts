import { readFile } from 'node:fs/promises';
import { error } from '@sveltejs/kit';
import { toAbs } from '#lib/server/files.ts';
import { checkMediaSignature } from '#lib/server/security.ts';
import type { RequestHandler } from './$types';

/** Photos privées : servies uniquement avec un lien signé et temporaire. */
export const GET: RequestHandler = async ({ params, url }) => {
	if (!/^events\/\d+\/uploads\/[\w-]+\.jpg$/.test(params.path)) error(404);
	if (!checkMediaSignature(params.path, url.searchParams.get('e'), url.searchParams.get('s'))) error(403, 'Lien expiré');
	try {
		const body = await readFile(toAbs(params.path));
		return new Response(body, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600' } });
	} catch {
		error(404);
	}
};
