import { error } from '@sveltejs/kit';
import { getEvent } from '#lib/server/catalog.ts';
import { all } from '#lib/server/db.ts';
import { offeredRecapPdf } from '#lib/server/pdf.ts';
import { eventReport } from '#lib/server/stats.ts';
import { euros } from '#lib/pricing.ts';
import type { RequestHandler } from './$types';

/** Récapitulatif des pièces offertes, à remettre à l'hôte (mariés, entreprise) pour la facture. */
export const GET: RequestHandler = async ({ params }) => {
	const event = getEvent(Number(params.id));
	if (!event?.offered_by) error(404, 'Événement sans pièces offertes');
	const r = eventReport(event.id);
	const formats = all<{ name: string; n: number }>(
		`SELECT p.name, SUM(oi.copies) AS n FROM order_items oi JOIN orders o ON o.id = oi.order_id JOIN products p ON p.id = oi.product_id
		 WHERE o.event_id = ? AND o.offered_cents > 0 AND o.status IN ('paid', 'printing', 'printed', 'delivered')
		 GROUP BY p.id ORDER BY n DESC`,
		event.id
	);
	const pdf = await offeredRecapPdf({
		event: event.name,
		date: new Date(event.date).toLocaleDateString('fr-FR', { dateStyle: 'long' }),
		host: event.offered_by,
		rows: [
			['Invités servis', String(r.offered.guests)],
			['Pièces offertes', String(r.offered.pieces)],
			['Montant offert (prix de l’événement)', euros(r.offered.cents)],
			['Payé en plus par les invités', euros(r.offered.extra)],
			['Total des commandes', euros(r.revenue)]
		],
		formats
	});
	return new Response(new Uint8Array(pdf), {
		headers: { 'content-type': 'application/pdf', 'content-disposition': `inline; filename="recapitulatif-${event.code}.pdf"` }
	});
};
