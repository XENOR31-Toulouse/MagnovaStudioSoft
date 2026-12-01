import nodemailer, { type Transporter } from 'nodemailer';
import { euros } from '#lib/pricing.ts';
import { formatNumber, unitsSummary, type EventRow, type Kind, type Order } from '#lib/types.ts';
import { bus, type Change } from './bus';
import { all, get, run } from './db';
import { canPayOnline } from './stripe';

/**
 * Emails au client qui a donné son adresse : son ticket à la commande, puis « c'est prêt ».
 * SMTP_URL : smtps://utilisateur:motdepasse@serveur:465 (n'importe quel fournisseur), ou « log »
 * pour seulement les afficher dans la console (dev). Sans SMTP_URL, MAIL_FROM et PUBLIC_URL : aucun email.
 */
export const mailEnabled = () => !!(process.env.SMTP_URL && process.env.MAIL_FROM && process.env.PUBLIC_URL);

let transport: Transporter | undefined;

async function send(to: string, subject: string, lines: string[], link: { href: string; label: string }) {
	const url = process.env.SMTP_URL!;
	transport ??= url === 'log' ? nodemailer.createTransport({ jsonTransport: true }) : nodemailer.createTransport(url);
	const text = [...lines, '', `${link.label} : ${link.href}`, '', 'Magnova Studio'].join('\n');
	const html = `<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#382729;max-width:520px">
${lines.map((l) => (l ? `<p style="margin:0 0 12px">${esc(l)}</p>` : '')).join('\n')}
<p style="margin:20px 0"><a href="${esc(link.href)}" style="background:#6f3a48;color:#fff;padding:12px 20px;border-radius:12px;text-decoration:none;display:inline-block">${esc(link.label)}</a></p>
<p style="margin:0;color:#8a7a7b;font-size:14px">Magnova Studio</p></div>`;
	await transport.sendMail({ from: process.env.MAIL_FROM, to, subject, text, html });
	if (url === 'log') console.log(`[magnova] email (non envoyé, SMTP_URL=log) à ${to} : ${subject}\n${text}`);
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

type MailOrder = Order & { event_name: string; code: string };

function details(o: MailOrder) {
	const items = all<{ kind: Kind; copies: number }>(
		'SELECT p.kind, oi.copies FROM order_items oi JOIN products p ON p.id = oi.product_id WHERE oi.order_id = ?',
		o.id
	);
	return {
		n: formatNumber(o.number),
		summary: unitsSummary(items),
		ticket: { href: `${process.env.PUBLIC_URL!.replace(/\/$/, '')}/e/${o.code}/t/${o.token}`, label: 'Suivre ma commande' }
	};
}

const mailOrder = (id: number) =>
	get<MailOrder>('SELECT o.*, e.name AS event_name, e.code FROM orders o JOIN events e ON e.id = o.event_id WHERE o.id = ?', id);

/**
 * Juste après la commande : le ticket par email. La commande est ensuite marquée pour le mail « prête »
 * (les commandes passées avant les emails n'en reçoivent jamais).
 */
export async function sendOrderMail(orderId: number, event: EventRow) {
	const o = mailOrder(orderId);
	if (!mailEnabled() || !o?.email) return;
	run('UPDATE orders SET mail_ready = 1 WHERE id = ?', o.id);
	const d = details(o);
	const due = o.total_cents - o.offered_cents;
	const next =
		o.status !== 'pending'
			? due
				? 'C’est payé : elle part à l’impression.'
				: 'Elle est offerte : elle part à l’impression.'
			: o.preorder
				? 'Le jour J, montre ce numéro au stand et paie : on l’imprime aussitôt.'
				: canPayOnline(event, o)
					? 'Paie en ligne depuis ton ticket, ou montre ce numéro au stand.'
					: 'Montre ce numéro au stand pour payer.';
	await send(o.email, `Ta commande n° ${d.n} · ${o.event_name}`, [
		`Bonjour ${o.first_name},`,
		`Ta commande n° ${d.n} (${o.event_name}) est bien enregistrée : ${d.summary} · ${due ? euros(due) : 'offerte'}.`,
		next,
		'On t’écrit dès qu’elle est prête.'
	], d.ticket);
}

/** Commandes passées à « imprimée » : un seul email « c'est prêt » chacune. */
export async function sendReadyMails(eventId: number) {
	if (!mailEnabled()) return;
	const ready = all<{ id: number }>("SELECT id FROM orders WHERE event_id = ? AND status = 'printed' AND mail_ready = 1", eventId);
	for (const { id } of ready) {
		// Marquée avant l'envoi : deux passages simultanés n'envoient pas deux fois.
		if (run('UPDATE orders SET mail_ready = 2 WHERE id = ? AND mail_ready = 1', id).changes === 0) continue;
		const o = mailOrder(id)!;
		const d = details(o);
		await send(o.email!, `Ta commande n° ${d.n} est prête`, [
			`Bonjour ${o.first_name},`,
			`Ta commande n° ${d.n} (${d.summary}) est prête : passe la récupérer au stand Magnova avec ce numéro.`
		], d.ticket).catch((e) => console.error(`[magnova] email « prête » de la commande ${id}`, e));
	}
}

/** Au démarrage du serveur : à chaque changement de commande, on regarde s'il y a des « prête » à envoyer. */
export function startMailer() {
	bus.on('change', (c: Change) => {
		if (c.kind === 'order') sendReadyMails(c.eventId).catch((e) => console.error('[magnova] emails', e));
	});
}
