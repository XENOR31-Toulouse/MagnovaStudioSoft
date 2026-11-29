import { calibrationPdf } from '#lib/server/pdf.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async () =>
	new Response(new Uint8Array(await calibrationPdf()), {
		headers: { 'content-type': 'application/pdf', 'content-disposition': 'inline; filename="calibration.pdf"' }
	});
