import { readFile } from 'node:fs/promises';
import { error } from '@sveltejs/kit';
import { DropError, dropFile } from '#lib/server/drops.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ params }) => {
	try {
		const bytes = await readFile(dropFile(Number(params.id), params.token, params.file));
		return new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, no-store' } });
	} catch (e) {
		if (e instanceof DropError) error(404, e.message);
		throw e;
	}
};
