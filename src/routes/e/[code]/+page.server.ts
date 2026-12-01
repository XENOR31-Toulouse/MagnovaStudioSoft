import { error } from '@sveltejs/kit';
import { calendarYear } from '#lib/calendar.ts';
import { photoFormat, targetPixels } from '#lib/layout.ts';
import { eventOffer, getEventByCode } from '#lib/server/catalog.ts';
import { waitEstimate } from '#lib/server/progress.ts';
import { mailEnabled } from '#lib/server/mail.ts';
import { hasSession } from '#lib/server/security.ts';
import { stripeEnabled } from '#lib/server/stripe.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url, cookies }) => {
	const event = getEventByCode(params.code);
	if (!event) error(404, 'Événement introuvable');
	return {
		event: {
			code: event.code,
			name: event.name,
			date: event.date,
			welcome: event.welcome,
			status: event.status,
			payment: event.payment_methods.split(','),
			mail: mailEnabled(),
			payOnline: stripeEnabled() && event.status === 'open' && event.payment_methods.split(',').includes('stripe'),
			offeredBy: event.offered_by,
			offeredPerGuest: event.offered_per_guest,
			offeredExtra: !!event.offered_extra,
			caption: event.caption,
			preorder: event.status === 'draft' && !!event.preorder,
			opensAt: event.opens_at,
			calendarYear: calendarYear(event.date)
		},
		waitMin: event.status === 'open' ? waitEstimate(event.id) : null,
		products: eventOffer(event.id).map((p) => ({ ...p, target: targetPixels(photoFormat(p)) })),
		// Commande au stand : ouverte depuis le Direct, sur la tablette connectée à l'espace pro.
		stand: url.searchParams.has('stand') && hasSession(cookies) ? { eventId: event.id } : null
	};
};
