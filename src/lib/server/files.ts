import path from 'node:path';
import { DATA_DIR } from './db';

export const eventDir = (eventId: number) => path.join(DATA_DIR, 'events', String(eventId));

/** Chemin relatif à DATA_DIR, avec des « / » (c'est ce qui est stocké en base). */
export const toRel = (abs: string) => path.relative(DATA_DIR, abs).split(path.sep).join('/');

/** Chemin absolu depuis un chemin relatif, sans jamais sortir de DATA_DIR. */
export function toAbs(rel: string) {
	const p = path.resolve(DATA_DIR, rel);
	if (!p.startsWith(DATA_DIR + path.sep)) throw new Error('chemin interdit');
	return p;
}

/** Adresse publique des liens et QR codes (PUBLIC_URL en prod, sinon l'adresse de la requête). */
export const publicUrl = (url: URL) => process.env.PUBLIC_URL?.replace(/\/$/, '') || url.origin;

/** « 3,50 » ou « 3.5 » → 350 centimes ; null si invalide. */
export function parseEuros(v: FormDataEntryValue | null) {
	const n = Number(String(v ?? '').replace(',', '.').trim());
	return Number.isFinite(n) && n >= 0 && String(v ?? '').trim() !== '' ? Math.round(n * 100) : null;
}
