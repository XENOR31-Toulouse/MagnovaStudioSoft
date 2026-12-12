import { readFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts, degrees, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';
import { CAL, WEEKDAYS, dayX, monthColor, monthName, monthWeeks, octagon } from '#lib/calendar.ts';
import { A4, type Template } from '#lib/layout.ts';
import { euros } from '#lib/pricing.ts';
import type { OfferProduct, Shape } from '#lib/types.ts';
import { formatNumber, kindsPhrase, units } from '#lib/types.ts';
import type { Settings } from './settings';

const PT = 72 / 25.4; // 1 mm en points PDF
const BLACK = rgb(0, 0, 0);
const GREY = rgb(0.45, 0.45, 0.45);

/** Les polices standard PDF ne codent que le latin : on retire le reste (émojis…). */
function clean(font: PDFFont, s: string) {
	return [...s.replace(/[  ]/g, ' ')]
		.filter((ch) => {
			try {
				font.encodeText(ch);
				return true;
			} catch {
				return false;
			}
		})
		.join('');
}

/** Page en mm, origine en haut à gauche (pdf-lib part du bas). */
function mmPage(page: PDFPage, heightMm: number) {
	const y = (mmFromTop: number) => (heightMm - mmFromTop) * PT;
	return {
		text(s: string, x: number, top: number, size: number, font: PDFFont, color = BLACK) {
			page.drawText(clean(font, s), { x: x * PT, y: y(top), size, font, color });
		},
		line(x1: number, y1: number, x2: number, y2: number, thickness = 0.3) {
			page.drawLine({ start: { x: x1 * PT, y: y(y1) }, end: { x: x2 * PT, y: y(y2) }, thickness, color: BLACK });
		},
		image(img: PDFImage, x: number, top: number, w: number, h: number) {
			page.drawImage(img, { x: x * PT, y: y(top + h), width: w * PT, height: h * PT });
		},
		/** Texte centré sur (cx, cy), tourné de `angle` degrés (sens inverse des aiguilles). */
		centered(s: string, cx: number, cy: number, size: number, font: PDFFont, angle = 0, color = BLACK) {
			const t = clean(font, s);
			const w = font.widthOfTextAtSize(t, size);
			const a = (angle * Math.PI) / 180;
			const [ux, uy, vx, vy] = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a)];
			const mid = size * 0.35; // demi-hauteur des capitales
			page.drawText(t, {
				x: cx * PT - ux * (w / 2) - vx * mid,
				y: y(cy) - uy * (w / 2) - vy * mid,
				size,
				font,
				color,
				rotate: degrees(angle)
			});
		},
		polygon(points: [number, number][], ox: number, oy: number, thickness: number, color = BLACK) {
			points.forEach(([x1, y1], i) => {
				const [x2, y2] = points[(i + 1) % points.length];
				page.drawLine({ start: { x: (ox + x1) * PT, y: y(oy + y1) }, end: { x: (ox + x2) * PT, y: y(oy + y2) }, thickness, color });
			});
		},
		rect(x: number, top: number, w: number, h: number, color: ReturnType<typeof rgb>) {
			page.drawRectangle({ x: x * PT, y: y(top + h), width: w * PT, height: h * PT, color });
		}
	};
}

/** Une case placée sur la planche (mm depuis le haut-gauche), fond perdu compris. */
export type SheetCell = {
	x: number;
	y: number;
	w: number;
	h: number;
	bleed_mm: number;
	shape: Shape;
	image: string;
	orderNumber: number;
	template?: Template | null;
	month?: string | null;
};

const hex = (h: string) => rgb(...([1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as [number, number, number]));

/** Magnet calendrier : octogone de coupe, marque sur les 4 côtés, photo, bande du mois et grille. */
function drawCalendar(p: ReturnType<typeof mmPage>, c: SheetCell, img: PDFImage, f: { bold: PDFFont; font: PDFFont; italic: PDFFont }) {
	const { x, y } = c;
	const month = c.month ?? '';
	p.polygon(octagon(), x, y, 0.6, GREY);
	const i = CAL.brandInset;
	p.centered(CAL.brand, x + CAL.w / 2, y + i, 7.5, f.bold);
	p.centered(CAL.brand, x + CAL.w / 2, y + CAL.h - i, 7.5, f.bold, 180);
	p.centered(CAL.brand, x + i, y + CAL.h / 2, 7.5, f.bold, 90);
	p.centered(CAL.brand, x + CAL.w - i, y + CAL.h / 2, 7.5, f.bold, -90);

	const { strip, photo, grid } = CAL;
	p.image(img, x + photo.x, y + photo.y, photo.w, photo.h);
	if (month) {
		p.rect(x + strip.x, y + strip.y, strip.w, strip.h, hex(monthColor(month)));
		p.centered(monthName(month), x + strip.x + strip.w / 2, y + strip.y + strip.h / 2, 8, f.italic, 90);
		WEEKDAYS.forEach((d, col) => p.centered(d, x + dayX(col), y + grid.head, 5, f.font));
		p.line(x + grid.left, y + grid.line, x + grid.right, y + grid.line, 0.4);
		monthWeeks(month).forEach((week, row) =>
			week.forEach((day, col) => day && p.centered(String(day), x + dayX(col), y + grid.row0 + row * grid.step, 5, f.font))
		);
	}
	// Numéro de commande dans le coin coupé en bas à droite (chute après découpe).
	p.centered(`#${formatNumber(c.orderNumber)}`, x + CAL.w - 3.2, y + CAL.h - 1.6, 4, f.font, 45, GREY);
}

/**
 * Planche A4 à 300 dpi, en taille réelle, formats mélangés : chaque case contient l'image avec son fond perdu.
 * Traits de coupe aux coins des carrés et rectangles (les ronds et cœurs sont découpés à l'emporte-pièce).
 */
export async function sheetPdf(opts: { title: string; settings: Settings; cells: SheetCell[]; caption?: string | null }) {
	const { settings } = opts;
	const doc = await PDFDocument.create();
	doc.setTitle(opts.title);
	const page = doc.addPage([A4.w * PT, A4.h * PT]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const serif = opts.caption ? await doc.embedFont(StandardFonts.TimesRomanItalic) : null;
	const p = mmPage(page, A4.h);
	const calFonts = opts.cells.some((c) => c.template === 'calendar')
		? { font, bold: await doc.embedFont(StandardFonts.HelveticaBold), italic: await doc.embedFont(StandardFonts.TimesRomanItalic) }
		: null;

	const images = new Map<string, PDFImage>();
	const markGap = 0.4; // mm entre la case et le trait
	const markLen = Math.max(0, Math.min(2, settings.spacing_mm / 2 - markGap - 0.1));

	for (const c of opts.cells) {
		let img = images.get(c.image);
		if (!img) {
			img = await doc.embedJpg(await readFile(c.image));
			images.set(c.image, img);
		}
		if (c.template === 'calendar' && calFonts) {
			drawCalendar(p, c, img, calFonts);
			continue;
		}
		p.image(img, c.x, c.y, c.w, c.h);
		if (opts.caption && serif) captionBand(page, serif, opts.caption, c);

		// Numéro de commande en petit sous la case, pour trier les magnets après découpe.
		if (settings.spacing_mm >= 1.5) {
			const size = Math.min(5, settings.spacing_mm * PT * 0.6);
			const label = `#${formatNumber(c.orderNumber)}`;
			const x = c.x + c.w / 2 - font.widthOfTextAtSize(label, size) / PT / 2;
			p.text(label, x, c.y + c.h + size / PT + 0.3, size, font, GREY);
		}

		if (settings.crop_marks && markLen > 0.3 && (c.shape === 'square' || c.shape === 'rect')) {
			const b = c.bleed_mm;
			const [l, r, t, bt] = [c.x + b, c.x + c.w - b, c.y + b, c.y + c.h - b]; // ligne de coupe
			for (const y of [t, bt]) {
				p.line(c.x - markGap - markLen, y, c.x - markGap, y);
				p.line(c.x + c.w + markGap, y, c.x + c.w + markGap + markLen, y);
			}
			for (const x of [l, r]) {
				p.line(x, c.y - markGap - markLen, x, c.y - markGap);
				p.line(x, c.y + c.h + markGap, x, c.y + c.h + markGap + markLen);
			}
		}
	}

	// Titre en tout petit au bord haut, au-dessus des cases (si la marge le permet).
	if (settings.margin_mm >= 3.5) p.text(opts.title, settings.margin_mm, Math.min(2.8, settings.margin_mm - 1.8), 5, font, GREY);
	return doc.save();
}

const CAPTION = rgb(0x70 / 255, 0x3d / 255, 0x48 / 255); // bordeaux Magnova

/**
 * Bandeau blanc en bas de la pièce avec le texte de l'événement (« Léa & Tom · 12.09.27 »).
 * Il descend jusque dans le fond perdu ; sur un rond ou un cœur, le texte reste dans la largeur utile.
 * Le cœur se termine en pointe (moins de 50 % de large sous 80 % de la hauteur) : son texte remonte
 * entre 63 et 74 % de la hauteur, où il reste plus de 59 % de large.
 */
function captionBand(page: PDFPage, font: PDFFont, caption: string, c: SheetCell) {
	const text = clean(font, caption);
	const finishedW = c.w - 2 * c.bleed_mm;
	const finishedH = c.h - 2 * c.bleed_mm;
	const heart = c.shape === 'heart';
	const curved = c.shape === 'round' || heart;
	const band = finishedH * (heart ? 0.37 : curved ? 0.24 : 0.17);
	const top = c.y + c.bleed_mm + finishedH - band; // haut du bandeau, en mm depuis le haut de la page
	const bottom = c.y + c.h; // jusqu'au bas de la case, fond perdu compris
	page.drawRectangle({ x: c.x * PT, y: (A4.h - bottom) * PT, width: c.w * PT, height: (bottom - top) * PT, color: rgb(1, 1, 1), opacity: 0.9 });
	const maxW = finishedW * (heart ? 0.5 : curved ? 0.56 : 0.88) * PT;
	const maxSize = heart ? finishedH * 0.11 * PT : band * PT * 0.5;
	const size = Math.min(maxSize, maxW / Math.max(1, font.widthOfTextAtSize(text, 1)));
	const w = font.widthOfTextAtSize(text, size);
	const center = heart ? c.y + c.bleed_mm + finishedH * 0.685 : top + band * (curved ? 0.42 : 0.5);
	const baseline = center + (size / PT) * 0.35;
	page.drawText(text, { x: (c.x + c.w / 2) * PT - w / 2, y: (A4.h - baseline) * PT, size, font, color: CAPTION });
}

/** Récapitulatif d'un événement offert, pour facturer l'hôte (mariés, entreprise). */
export async function offeredRecapPdf(opts: {
	event: string;
	date: string;
	host: string;
	rows: [label: string, value: string][];
	formats: { name: string; n: number }[];
}) {
	const doc = await PDFDocument.create();
	doc.setTitle(`Récapitulatif · ${opts.event}`);
	const page = doc.addPage([A4.w * PT, A4.h * PT]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const bold = await doc.embedFont(StandardFonts.HelveticaBold);
	const serif = await doc.embedFont(StandardFonts.TimesRoman);
	const p = mmPage(page, A4.h);
	p.text('MAGNOVA STUDIO', 20, 22, 9, bold, GREY);
	p.text(`Récapitulatif · ${opts.event}`, 20, 36, 22, serif);
	p.text(`${opts.date} · offert par ${opts.host}`, 20, 45, 11, font, GREY);
	let y = 62;
	for (const [label, value] of opts.rows) {
		p.text(label, 20, y, 11, font);
		p.text(value, 130, y, 11, bold);
		p.line(20, y + 3, 190, y + 3, 0.2);
		y += 10;
	}
	if (opts.formats.length) {
		y += 8;
		p.text('Pièces par format', 20, y, 12, bold);
		y += 9;
		for (const f of opts.formats) {
			p.text(f.name, 24, y, 10, font);
			p.text(String(f.n), 130, y, 10, font);
			y += 7;
		}
	}
	p.text('Merci ! Les photos sont supprimées après l’événement (RGPD).', 20, 280, 9, font, GREY);
	return doc.save();
}

/** Page de calibration : la règle doit mesurer exactement 100 mm une fois imprimée. */
export async function calibrationPdf() {
	const doc = await PDFDocument.create();
	doc.setTitle('Magnova – calibration');
	const page = doc.addPage([A4.w * PT, A4.h * PT]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const bold = await doc.embedFont(StandardFonts.HelveticaBold);
	const p = mmPage(page, A4.h);

	p.text('Page de calibration Magnova', 20, 25, 18, bold);
	p.text("Imprime avec le réglage « taille réelle » (noscale), puis mesure au réglet :", 20, 35, 10, font);
	p.text('chaque règle doit faire exactement 100 mm. Sinon, vérifie les préférences du pilote.', 20, 41, 10, font);

	const x0 = 55;
	const yH = 70;
	p.line(x0, yH, x0 + 100, yH, 0.5);
	for (let mm = 0; mm <= 100; mm++) {
		const h = mm % 10 === 0 ? 5 : mm % 5 === 0 ? 3 : 1.5;
		p.line(x0 + mm, yH, x0 + mm, yH + h, 0.3);
		if (mm % 10 === 0) p.text(String(mm / 10), x0 + mm - 0.8, yH + 9, 7, font);
	}
	p.text('cm', x0 + 103, yH + 3, 7, font);

	const xV = 30;
	const y0 = 100;
	p.line(xV, y0, xV, y0 + 100, 0.5);
	for (let mm = 0; mm <= 100; mm++) {
		const w = mm % 10 === 0 ? 5 : mm % 5 === 0 ? 3 : 1.5;
		p.line(xV, y0 + mm, xV + w, y0 + mm, 0.3);
		if (mm % 10 === 0) p.text(String(mm / 10), xV + 7, y0 + mm + 1, 7, font);
	}

	// Carré témoin de 50 × 50 mm avec un trait de coupe à chaque coin.
	const sx = 80;
	const sy = 120;
	page.drawRectangle({ x: sx * PT, y: (A4.h - sy - 50) * PT, width: 50 * PT, height: 50 * PT, borderColor: BLACK, borderWidth: 0.5 });
	p.text('carré 50 × 50 mm', sx + 10, sy + 56, 9, font);
	return doc.save();
}

function wrap(text: string, font: PDFFont, size: number, maxWidthMm: number) {
	const lines: string[] = [];
	for (const para of clean(font, text).split(/\n+/)) {
		let line = '';
		for (const word of para.split(/\s+/).filter(Boolean)) {
			const next = line ? `${line} ${word}` : word;
			if (font.widthOfTextAtSize(next, size) / PT > maxWidthMm && line) {
				lines.push(line);
				line = word;
			} else line = next;
		}
		if (line) lines.push(line);
	}
	return lines;
}

/** Affiche A5 du stand : nom, message, prix et QR code de l'événement. */
export async function posterPdf(opts: { name: string; welcome: string; offer: OfferProduct[]; url: string }) {
	const W = 148;
	const H = 210;
	const doc = await PDFDocument.create();
	doc.setTitle(`Affiche – ${opts.name}`);
	const page = doc.addPage([W * PT, H * PT]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const bold = await doc.embedFont(StandardFonts.HelveticaBold);
	const p = mmPage(page, H);
	const center = (s: string, top: number, size: number, f: PDFFont, color = BLACK) =>
		p.text(s, (W - f.widthOfTextAtSize(clean(f, s), size) / PT) / 2, top, size, f, color);

	let y = 22;
	let size = 24;
	while (bold.widthOfTextAtSize(clean(bold, opts.name), size) / PT > W - 20 && size > 12) size--;
	center(opts.name, y, size, bold);
	y += 10;
	const tagline = `Tes photos en ${kindsPhrase(opts.offer.map((o) => o.kind))}, en un scan`;
	let tagSize = 12;
	while (font.widthOfTextAtSize(clean(font, tagline), tagSize) / PT > W - 16 && tagSize > 8) tagSize--;
	center(tagline, y, tagSize, font, GREY);
	y += 8;
	for (const line of wrap(opts.welcome, font, 10, W - 30).slice(0, 4)) {
		y += 5;
		center(line, y, 10, font);
	}

	const qr = await doc.embedPng(await QRCode.toBuffer(opts.url, { type: 'png', width: 900, margin: 1, errorCorrectionLevel: 'M' }));
	const qrSize = 78;
	y += 8;
	p.image(qr, (W - qrSize) / 2, y, qrSize, qrSize);
	y += qrSize + 7;
	center('1. Scanne  ·  2. Choisis tes photos  ·  3. Paie au stand', y, 9, bold);
	y += 9;
	for (const prod of opts.offer) {
		const prices = prod.packs.map((k) => `${units(k.quantity, prod.kind)} ${euros(k.price_cents)}`).join('  ·  ');
		center(`${prod.name} : ${prices}`, y, 9, font);
		y += 5.5;
	}
	center(opts.url.replace(/^https?:\/\//, ''), H - 8, 7, font, GREY);
	return doc.save();
}
