import { fail, redirect } from '@sveltejs/kit';
import { all, get, run, tx } from '#lib/server/db.ts';
import { duplicateEvent } from '#lib/server/catalog.ts';
import { parseEuros, publicUrl } from '#lib/server/files.ts';
import { stripeEnabled } from '#lib/server/stripe.ts';
import type { Kind } from '#lib/types.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, url, parent }) => {
	const id = Number(params.id);
	const stats = get<{ orders: number; revenue: number; magnets: number; pending: number; preorders: number }>(
		`SELECT
		   COUNT(DISTINCT CASE WHEN o.status NOT IN ('pending', 'cancelled') THEN o.id END) AS orders,
		   COUNT(DISTINCT CASE WHEN o.status = 'pending' THEN o.id END) AS pending,
		   COUNT(DISTINCT CASE WHEN o.preorder = 1 AND o.status != 'cancelled' THEN o.id END) AS preorders,
		   (SELECT COALESCE(SUM(total_cents), 0) FROM orders WHERE event_id = ? AND status NOT IN ('pending', 'cancelled')) AS revenue,
		   COALESCE(SUM(CASE WHEN o.status NOT IN ('pending', 'cancelled') THEN oi.copies END), 0) AS magnets
		 FROM orders o LEFT JOIN order_items oi ON oi.order_id = o.id WHERE o.event_id = ?`,
		id,
		id
	)!;
	const packs = all<{ pack_id: number; product: string; kind: Kind; quantity: number; catalog_cents: number; price_cents: number | null }>(
		`SELECT pp.id AS pack_id, p.name AS product, p.kind, pp.quantity, pp.price_cents AS catalog_cents, ep.price_cents
		 FROM product_packs pp JOIN products p ON p.id = pp.product_id
		 LEFT JOIN event_products ep ON ep.pack_id = pp.id AND ep.event_id = ?
		 WHERE p.active = 1 ORDER BY p.id, pp.quantity`,
		id
	);
	const { event } = await parent();
	return { stats, packs, clientUrl: `${publicUrl(url)}/e/${event.code}`, stripe: stripeEnabled() };
};

export const actions: Actions = {
	status: async ({ params, request }) => {
		const status = String((await request.formData()).get('status'));
		if (!['draft', 'open', 'closed'].includes(status)) return fail(400, { error: 'Statut invalide.' });
		run(
			'UPDATE events SET status = ?, closed_at = CASE WHEN ? = \'closed\' THEN ? ELSE NULL END WHERE id = ?',
			status,
			status,
			Date.now(),
			Number(params.id)
		);
	},

	update: async ({ params, request }) => {
		const f = await request.formData();
		const name = String(f.get('name') ?? '').trim();
		const date = String(f.get('date') ?? '');
		const methods = ['cash', 'card', 'stripe'].filter((m) => f.get(`pay_${m}`));
		const mode = String(f.get('print_mode'));
		const delay = Math.max(1, Math.min(120, Number(f.get('print_delay_min')) || 10));
		if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail(400, { error: 'Nom et date obligatoires.' });
		if (!methods.length) return fail(400, { error: 'Choisis au moins un moyen de paiement.' });
		if (!['full', 'delay', 'immediate'].includes(mode)) return fail(400, { error: 'Mode d’impression invalide.' });
		// Rentabilité (facultatif) : vide = pas renseigné.
		const feeRaw = String(f.get('stand_fee') ?? '').trim();
		const fee = feeRaw ? parseEuros(feeRaw) : null;
		if (feeRaw && fee === null) return fail(400, { error: 'Prix de l’emplacement invalide.' });
		const hoursRaw = String(f.get('stand_hours') ?? '').trim().replace(',', '.');
		const hours = hoursRaw ? Number(hoursRaw) : null;
		if (hours !== null && !(hours > 0 && hours <= 24)) return fail(400, { error: 'Heures de stand invalides (entre 0 et 24).' });
		run(
			'UPDATE events SET name = ?, date = ?, welcome = ?, payment_methods = ?, print_mode = ?, print_delay_min = ?, stand_fee_cents = ?, stand_hours = ? WHERE id = ?',
			name,
			date,
			String(f.get('welcome') ?? '').slice(0, 500),
			methods.join(','),
			mode,
			delay,
			fee,
			hours,
			Number(params.id)
		);
		return { saved: 'Réglages enregistrés.' };
	},

	/** Précommandes avant l'ouverture, et heure d'ouverture annoncée aux clients. */
	preorder: async ({ params, request }) => {
		const f = await request.formData();
		const opens = String(f.get('opens_at') ?? '');
		const at = opens ? new Date(opens).getTime() : null;
		if (at !== null && !Number.isFinite(at)) return fail(400, { error: 'Heure d’ouverture invalide.' });
		run('UPDATE events SET preorder = ?, opens_at = ? WHERE id = ?', f.get('preorder') ? 1 : 0, at, Number(params.id));
		return { saved: f.get('preorder') ? 'Précommandes ouvertes.' : 'Précommandes fermées.' };
	},

	/** Mariage, entreprise : qui offre, combien par invité, plafond, et texte imprimé sur la pièce. */
	offered: async ({ params, request }) => {
		const f = await request.formData();
		const by = String(f.get('offered_by') ?? '').trim().slice(0, 60) || null;
		const count = (k: string) => {
			const v = String(f.get(k) ?? '').trim();
			return v === '' ? null : Number(v);
		};
		const per = count('offered_per_guest');
		const cap = count('offered_cap');
		if (per !== null && !(Number.isInteger(per) && per >= 1 && per <= 50)) return fail(400, { error: 'Pièces par invité : entre 1 et 50.' });
		if (cap !== null && !(Number.isInteger(cap) && cap >= 1 && cap <= 5000)) return fail(400, { error: 'Plafond invalide.' });
		const caption = String(f.get('caption') ?? '').trim().slice(0, 40) || null;
		run(
			'UPDATE events SET offered_by = ?, offered_per_guest = ?, offered_cap = ?, offered_extra = ?, caption = ? WHERE id = ?',
			by,
			by ? per : null,
			by ? cap : null,
			f.get('offered_extra') ? 1 : 0,
			caption,
			Number(params.id)
		);
		return { saved: by ? `Pièces offertes par ${by}.` : 'Réglages enregistrés.' };
	},

	prices: async ({ params, request }) => {
		const f = await request.formData();
		const id = Number(params.id);
		const packIds = all<{ id: number }>('SELECT id FROM product_packs').map((r) => r.id);
		const rows: [number, number][] = [];
		for (const pid of packIds) {
			if (!f.get(`on_${pid}`)) continue;
			const cents = parseEuros(f.get(`price_${pid}`));
			if (cents === null) return fail(400, { error: 'Un prix est invalide.' });
			rows.push([pid, cents]);
		}
		tx(() => {
			run('DELETE FROM event_products WHERE event_id = ?', id);
			for (const [pid, cents] of rows) run('INSERT INTO event_products (event_id, pack_id, price_cents) VALUES (?, ?, ?)', id, pid, cents);
		});
		return { saved: 'Prix enregistrés.' };
	},

	duplicate: async ({ params, request }) => {
		const f = await request.formData();
		const name = String(f.get('name') ?? '').trim();
		const date = String(f.get('date') ?? '');
		if (!name || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail(400, { error: 'Nom et date obligatoires.' });
		redirect(303, `/pro/evenements/${duplicateEvent(Number(params.id), name, date)}`);
	}
};
