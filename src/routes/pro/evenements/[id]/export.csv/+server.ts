import { error } from '@sveltejs/kit';
import { all } from '#lib/server/db.ts';
import { getEvent } from '#lib/server/catalog.ts';
import { TZ } from '#lib/server/stats.ts';
import { ORDER_STATUS_LABEL, PAYMENT_LABEL, formatNumber, type Order } from '#lib/types.ts';
import type { RequestHandler } from './$types';

/** Export comptable : une ligne par commande, au format CSV d'Excel en français (« ; », BOM UTF-8). */
export const GET: RequestHandler = ({ params }) => {
	const event = getEvent(Number(params.id));
	if (!event) error(404);
	const rows = all<Order & { magnets: number }>(
		`SELECT o.*, (SELECT COALESCE(SUM(copies), 0) FROM order_items WHERE order_id = o.id) AS magnets
		 FROM orders o WHERE o.event_id = ? ORDER BY o.number`,
		event.id
	);
	const dt = (t: number | null) =>
		t ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: TZ }).format(t) : '';
	const cell = (v: string | number) => {
		const s = String(v);
		return /[";\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
	};
	const header = ['Numéro', 'Créée le', 'Prénom', 'Email', 'Pièces', 'Total (€)', 'Offert (€)', 'Statut', 'Paiement', 'Payée le', 'Remise le'];
	const lines = rows.map((o) =>
		[
			formatNumber(o.number),
			dt(o.created_at),
			o.first_name,
			o.email ?? '',
			o.magnets,
			(o.total_cents / 100).toFixed(2).replace('.', ','),
			(o.offered_cents / 100).toFixed(2).replace('.', ','),
			ORDER_STATUS_LABEL[o.status],
			o.payment_method ? PAYMENT_LABEL[o.payment_method] : '',
			dt(o.paid_at),
			dt(o.delivered_at)
		]
			.map(cell)
			.join(';')
	);
	const slug = event.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
	return new Response('\uFEFF' + [header.join(';'), ...lines].join('\r\n'), {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="magnova-${slug}-${event.date}.csv"`
		}
	});
};
