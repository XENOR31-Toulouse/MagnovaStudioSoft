import { readFile } from 'node:fs/promises';
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib';
import QRCode from 'qrcode';
import { A4, sheetLayout, type Format } from '#lib/layout.ts';
import { euros } from '#lib/pricing.ts';
import type { OfferProduct } from '#lib/types.ts';
import { formatNumber } from '#lib/types.ts';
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
		}
	};
}

export type SheetSlot = { position: number; image: string; orderNumber: number };

/** Planche A4 à 300 dpi, en taille réelle : chaque case contient l'image avec son fond perdu. */
export async function sheetPdf(opts: {
	title: string;
	format: Format;
	settings: Settings;
	slots: SheetSlot[];
}) {
	const { format, settings } = opts;
	const L = sheetLayout(format, settings);
	const doc = await PDFDocument.create();
	doc.setTitle(opts.title);
	const page = doc.addPage([A4.w * PT, A4.h * PT]);
	const font = await doc.embedFont(StandardFonts.Helvetica);
	const p = mmPage(page, A4.h);

	const images = new Map<string, PDFImage>();
	for (const s of opts.slots) {
		let img = images.get(s.image);
		if (!img) {
			img = await doc.embedJpg(await readFile(s.image));
			images.set(s.image, img);
		}
		const c = L.cell(s.position);
		p.image(img, c.x, c.y, L.cellW, L.cellH);
		// Numéro de commande en petit sous la case, pour trier les magnets après découpe.
		if (settings.spacing_mm >= 1.5) {
			const size = Math.min(5, settings.spacing_mm * PT * 0.6);
			const label = `#${formatNumber(s.orderNumber)}`;
			// Centré sous la case : loin des traits de coupe alignés sur les bords.
			const x = c.x + L.cellW / 2 - font.widthOfTextAtSize(label, size) / PT / 2;
			p.text(label, x, c.y + L.cellH + size / PT + 0.3, size, font, GREY);
		}
	}

	if (settings.crop_marks && L.capacity > 0) {
		const b = format.bleed_mm;
		const gap = 1; // mm entre la grille et le trait
		const xs = Array.from({ length: L.cols }, (_, c) => {
			const x = L.cell(c).x + b;
			return [x, x + format.width_mm];
		}).flat();
		const ys = Array.from({ length: L.rows }, (_, r) => {
			const y = L.cell(r * L.cols).y + b;
			return [y, y + format.height_mm];
		}).flat();
		// En haut, on garde ~3,5 mm au bord de la page pour le titre (sinon il chevauche les traits).
		const lenV = Math.min(4, L.y0 - gap - 3.5);
		const lenH = Math.min(4, L.x0 - gap - 1);
		if (lenV > 0.5)
			for (const x of xs) {
				p.line(x, L.y0 - gap - lenV, x, L.y0 - gap);
				p.line(x, L.y0 + L.gridH + gap, x, L.y0 + L.gridH + gap + lenV);
			}
		if (lenH > 0.5)
			for (const y of ys) {
				p.line(L.x0 - gap - lenH, y, L.x0 - gap, y);
				p.line(L.x0 + L.gridW + gap, y, L.x0 + L.gridW + gap + lenH, y);
			}
	}

	// Titre en tout petit au bord haut, au-dessus des traits de coupe (si la marge le permet).
	if (L.y0 >= 3.2) p.text(opts.title, L.x0, 2.8, 5, font, GREY);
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
	center('Tes photos en magnets, en un scan', y, 12, font, GREY);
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
		const prices = prod.packs.map((k) => `${k.quantity} magnet${k.quantity > 1 ? 's' : ''} ${euros(k.price_cents)}`).join('  ·  ');
		center(`${prod.name} : ${prices}`, y, 9, font);
		y += 5.5;
	}
	center(opts.url.replace(/^https?:\/\//, ''), H - 8, 7, font, GREY);
	return doc.save();
}
