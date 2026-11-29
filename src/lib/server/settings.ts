import { randomBytes } from 'node:crypto';
import { all, run } from './db';

export type Settings = {
	margin_mm: number;
	spacing_mm: number;
	crop_marks: boolean;
	retention_days: number;
};

const DEFAULTS: Record<string, string> = {
	margin_mm: '5',
	spacing_mm: '3',
	crop_marks: '1',
	retention_days: '7'
};

function raw(): Record<string, string> {
	const rows = all<{ key: string; value: string }>('SELECT key, value FROM settings');
	return { ...DEFAULTS, ...Object.fromEntries(rows.map((r) => [r.key, r.value])) };
}

export function getSettings(): Settings {
	const r = raw();
	return {
		margin_mm: Number(r.margin_mm),
		spacing_mm: Number(r.spacing_mm),
		crop_marks: r.crop_marks === '1',
		retention_days: Number(r.retention_days)
	};
}

export function setSetting(key: string, value: string) {
	run(
		'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
		key,
		value
	);
}

export function getSetting(key: string): string | undefined {
	return raw()[key];
}

/** Secret généré une fois puis gardé en base (signature des sessions et des liens photo). */
export function secret(key: 'session_secret' | 'agent_token'): string {
	let v = getSetting(key);
	if (!v) {
		v = randomBytes(32).toString('base64url');
		setSetting(key, v);
	}
	return v;
}

export function regenerateAgentToken() {
	setSetting('agent_token', randomBytes(32).toString('base64url'));
}
