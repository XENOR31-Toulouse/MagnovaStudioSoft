// Copie de la base à télécharger depuis l'espace pro : les sauvegardes quotidiennes restent sur le VPS,
// celle-ci part ailleurs (le PC, une clé USB) et survit si le VPS est perdu.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, db, get } from './db';
import { getSetting, setSetting } from './settings';

const REMIND_AFTER = 7 * 86400_000;

/** Instantané cohérent de la base (même pendant un événement), puis le fichier temporaire est effacé. */
export function snapshot(now = Date.now()) {
	const dir = path.join(DATA_DIR, 'backups');
	fs.mkdirSync(dir, { recursive: true });
	const tmp = path.join(dir, `telechargement-${randomUUID()}.db`);
	try {
		db().exec(`VACUUM INTO '${tmp.replaceAll("'", "''")}'`);
		const bytes = fs.readFileSync(tmp);
		setSetting('backup_downloaded_at', String(now));
		return bytes;
	} finally {
		fs.rmSync(tmp, { force: true });
	}
}

export function lastDownload(): number | null {
	const v = Number(getSetting('backup_downloaded_at'));
	return v > 0 ? v : null;
}

/** Rappel : des commandes ont été prises depuis la dernière copie, et elle date de plus de 7 jours. */
export function backupDue(now = Date.now()) {
	const last = lastDownload() ?? 0;
	if (now - last < REMIND_AFTER) return false;
	return !!get('SELECT 1 AS x FROM orders WHERE created_at > ? LIMIT 1', last);
}
