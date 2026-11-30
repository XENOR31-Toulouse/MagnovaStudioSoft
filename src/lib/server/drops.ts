// « Envoi seul » : le client scanne un QR au stand et envoie ses photos sur la tablette,
// qui les recadre et passe la commande pour lui. Un dossier par envoi, valable 30 min.
import { randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { DATA_DIR } from './db';
import { eventDir } from './files';

export class DropError extends Error {}

export const DROP_TTL = 30 * 60_000;
export const DROP_MAX = 20;
const TOKEN = /^[A-Za-z0-9_-]{16}$/;
const FILE = /^[0-9a-f-]{36}\.jpg$/;

const dropDir = (eventId: number, token: string) => {
	if (!TOKEN.test(token)) throw new DropError('Lien d’envoi invalide.');
	return path.join(eventDir(eventId), 'drops', token);
};

function createdAt(dir: string): number | null {
	try {
		return JSON.parse(fs.readFileSync(path.join(dir, 'meta.json'), 'utf8')).created;
	} catch {
		return null;
	}
}

export async function createDrop(eventId: number, now = Date.now()) {
	const token = randomBytes(12).toString('base64url');
	const dir = dropDir(eventId, token);
	await mkdir(dir, { recursive: true });
	await writeFile(path.join(dir, 'meta.json'), JSON.stringify({ created: now }));
	return token;
}

/** L'envoi existe et n'a pas expiré. */
export function dropOpen(eventId: number, token: string, now = Date.now()) {
	if (!TOKEN.test(token)) return false;
	const t = createdAt(dropDir(eventId, token));
	return t !== null && now - t < DROP_TTL;
}

/** Photos reçues, dans l'ordre d'arrivée. */
export async function listDrop(eventId: number, token: string) {
	const dir = dropDir(eventId, token);
	if (createdAt(dir) === null) throw new DropError('Envoi introuvable.');
	const names = (await readdir(dir)).filter((n) => FILE.test(n));
	const withTime = await Promise.all(names.map(async (n) => ({ n, t: (await stat(path.join(dir, n))).mtimeMs })));
	return withTime.sort((a, b) => a.t - b.t).map((x) => x.n);
}

/** Ré-encode la photo (EXIF retiré, 2048 px au plus) : la tablette la recadrera. */
export async function addToDrop(eventId: number, token: string, bytes: Buffer, now = Date.now()) {
	if (!dropOpen(eventId, token, now)) throw new DropError('Ce lien d’envoi a expiré : demande-en un nouveau au stand.');
	const dir = dropDir(eventId, token);
	if ((await listDrop(eventId, token)).length >= DROP_MAX) throw new DropError(`${DROP_MAX} photos au plus par envoi.`);
	const name = `${randomUUID()}.jpg`;
	try {
		await sharp(bytes, { limitInputPixels: 60_000_000 })
			.rotate()
			.resize(2048, 2048, { fit: 'inside', withoutEnlargement: true })
			.toColorspace('srgb')
			.jpeg({ quality: 90 })
			.toFile(path.join(dir, name));
	} catch {
		throw new DropError('Ce fichier n’est pas une image lisible.');
	}
	return name;
}

export function dropFile(eventId: number, token: string, name: string) {
	if (!FILE.test(name)) throw new DropError('Photo introuvable.');
	const file = path.join(dropDir(eventId, token), name);
	if (!fs.existsSync(file)) throw new DropError('Photo introuvable.');
	return file;
}

/** Supprime les envois de plus de 2 h (appelé par la tâche de fond). */
export async function purgeDrops(now = Date.now()) {
	const root = path.join(DATA_DIR, 'events');
	if (!fs.existsSync(root)) return;
	for (const ev of await readdir(root)) {
		const drops = path.join(root, ev, 'drops');
		if (!fs.existsSync(drops)) continue;
		for (const token of await readdir(drops)) {
			const t = createdAt(path.join(drops, token));
			if (t === null || now - t > 2 * 3600_000) await rm(path.join(drops, token), { recursive: true, force: true });
		}
	}
}
