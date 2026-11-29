import { readFile } from 'node:fs/promises';
import { error } from '@sveltejs/kit';
import { get } from '#lib/server/db.ts';
import { toAbs } from '#lib/server/files.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	const s = get<{ pdf_path: string | null }>('SELECT pdf_path FROM sheets WHERE id = ?', Number(params.id));
	if (!s?.pdf_path) error(404, 'PDF pas encore prêt');
	try {
		return new Response(new Uint8Array(await readFile(toAbs(s.pdf_path))), {
			headers: {
				'content-type': 'application/pdf',
				'content-disposition': `inline; filename="planche-${params.id}.pdf"`
			}
		});
	} catch {
		error(404, 'PDF supprimé');
	}
};
