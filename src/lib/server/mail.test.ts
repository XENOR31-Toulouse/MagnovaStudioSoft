import { randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const sent = vi.hoisted(() => [] as { to: string; subject: string; text: string; html: string }[]);
vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: async (m: (typeof sent)[number]) => void sent.push(m) }) } }));

process.env.DATA_DIR = mkdtempSync(path.join(os.tmpdir(), 'magnova-mail-'));
process.env.SMTP_URL = 'smtp://essai';
process.env.MAIL_FROM = 'Magnova <commande@exemple.fr>';
process.env.PUBLIC_URL = 'https://commande.exemple.fr/';

const { run, get } = await import('./db');
const { createEvent, getEvent } = await import('./catalog');
const orders = await import('./orders');
const mail = await import('./mail');

let eventId: number;
let productId: number;

async function newOrder(email: string | null) {
	const upload = randomUUID();
	const file = orders.uploadPath(eventId, productId, upload);
	mkdirSync(path.dirname(file), { recursive: true });
	await sharp({ create: { width: 638, height: 638, channels: 3, background: '#e06030' } }).jpeg().toFile(file);
	return orders.createOrder(getEvent(eventId)!, { firstName: 'Léa', email, items: [{ upload, productId, copies: 2 }] });
}

/** Paie et « imprime » la commande (mode immédiat : sa planche part tout de suite). */
async function payAndPrint(id: number) {
	await orders.payOrder(id, 'cash');
	const s = get<{ id: number; print_requested_at: number }>(
		`SELECT s.id, s.print_requested_at FROM sheets s JOIN sheet_slots ss ON ss.sheet_id = s.id
		 JOIN order_items oi ON oi.id = ss.order_item_id WHERE oi.order_id = ?`,
		id
	)!;
	orders.markSheetPrinted(s.id, s.print_requested_at);
}

beforeAll(() => {
	productId = get<{ id: number }>('SELECT id FROM products LIMIT 1')!.id;
	eventId = createEvent('Marché <de> Noël', '2026-12-20');
	run("UPDATE events SET status = 'open', print_mode = 'immediate' WHERE id = ?", eventId);
});

describe('emails', () => {
	it('envoie le ticket à la commande, puis « prête » une seule fois', async () => {
		const o = await newOrder('lea@exemple.fr');
		await mail.sendOrderMail(o.id, getEvent(eventId)!);
		expect(sent).toHaveLength(1);
		expect(sent[0]).toMatchObject({ to: 'lea@exemple.fr', subject: 'Ta commande n° 001 · Marché <de> Noël' });
		expect(sent[0].text).toMatch(/2\smagnets · 5,00\s€/); // espaces insécables
		expect(sent[0].text).toContain('Montre ce numéro au stand pour payer.');
		expect(sent[0].text).toContain(`https://commande.exemple.fr/e/${getEvent(eventId)!.code}/t/${o.token}`);

		await mail.sendReadyMails(eventId); // pas encore imprimée
		expect(sent).toHaveLength(1);
		await payAndPrint(o.id);
		await Promise.all([mail.sendReadyMails(eventId), mail.sendReadyMails(eventId)]);
		expect(sent).toHaveLength(2);
		expect(sent[1]).toMatchObject({ to: 'lea@exemple.fr', subject: 'Ta commande n° 001 est prête' });
		await mail.sendReadyMails(eventId);
		expect(sent).toHaveLength(2);
	});

	it('n’écrit ni sans email, ni aux commandes passées avant les emails', async () => {
		const none = await newOrder(null);
		await mail.sendOrderMail(none.id, getEvent(eventId)!);
		const before = await newOrder('ancien@exemple.fr'); // jamais passée par sendOrderMail
		await payAndPrint(none.id);
		await payAndPrint(before.id);
		await mail.sendReadyMails(eventId);
		expect(sent).toHaveLength(2);
	});

	it('envoie « prête » tout seul dès que la planche est imprimée', async () => {
		mail.startMailer();
		const o = await newOrder('tom@exemple.fr');
		await mail.sendOrderMail(o.id, getEvent(eventId)!);
		await payAndPrint(o.id);
		await vi.waitFor(() => expect(sent.at(-1)).toMatchObject({ to: 'tom@exemple.fr', subject: expect.stringMatching(/est prête$/) }));
	});

	it('échappe le HTML des noms', () => {
		expect(sent[0].html).toContain('(Marché &lt;de&gt; Noël)');
		expect(sent[0].html).not.toContain('<de>');
	});
});
