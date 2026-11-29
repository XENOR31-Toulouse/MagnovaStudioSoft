import { createHmac, timingSafeEqual } from 'node:crypto';
import { hash, verify } from '@node-rs/argon2';
import type { Cookies } from '@sveltejs/kit';
import { getSetting, secret, setSetting } from './settings';

const SESSION_COOKIE = 'mg_session';
const SESSION_DAYS = 30;

const hmac = (data: string) => createHmac('sha256', secret('session_secret')).update(data).digest('base64url');

export function safeEqual(a: string, b: string) {
	const x = Buffer.from(a);
	const y = Buffer.from(b);
	return x.length === y.length && timingSafeEqual(x, y);
}

/** Le mot de passe pro vient de ADMIN_PASSWORD ; on garde seulement son empreinte argon2. */
export async function syncAdminPassword() {
	const pw = process.env.ADMIN_PASSWORD;
	if (!pw) return;
	const current = getSetting('admin_hash');
	if (current && (await verify(current, pw))) return;
	setSetting('admin_hash', await hash(pw));
}

export async function checkPassword(pw: string) {
	const h = getSetting('admin_hash');
	return !!h && (await verify(h, pw));
}

// La session dépend de l'empreinte du mot de passe : le changer déconnecte tout le monde.
const sessionValue = (exp: number) => `${exp}.${hmac(`session:${exp}:${getSetting('admin_hash') ?? ''}`)}`;

export function openSession(cookies: Cookies) {
	const exp = Date.now() + SESSION_DAYS * 86400_000;
	cookies.set(SESSION_COOKIE, sessionValue(exp), {
		path: '/',
		httpOnly: true,
		sameSite: 'lax',
		maxAge: SESSION_DAYS * 86400
	});
}

export function closeSession(cookies: Cookies) {
	cookies.delete(SESSION_COOKIE, { path: '/' });
}

export function hasSession(cookies: Cookies) {
	const v = cookies.get(SESSION_COOKIE);
	if (!v) return false;
	const exp = Number(v.split('.')[0]);
	return exp > Date.now() && safeEqual(v, sessionValue(exp));
}

/** Lien temporaire signé vers une photo : les photos ne sont jamais publiques. */
export function signedMediaUrl(relPath: string) {
	// Expiration arrondie à l'heure (1 à 2 h) : le lien reste identique d'un rechargement à l'autre,
	// le navigateur garde l'image en cache au lieu de la retélécharger à chaque mise à jour en direct.
	const exp = (Math.floor(Date.now() / 3600_000) + 2) * 3600;
	return `/media/${relPath}?e=${exp}&s=${hmac(`media:${relPath}:${exp}`)}`;
}

export function checkMediaSignature(relPath: string, exp: string | null, sig: string | null) {
	if (!exp || !sig || Number(exp) < Date.now() / 1000) return false;
	return safeEqual(sig, hmac(`media:${relPath}:${exp}`));
}

export function checkAgentToken(header: string | null) {
	const token = header?.replace(/^Bearer\s+/i, '') ?? '';
	return token.length > 0 && safeEqual(token, secret('agent_token'));
}

// Limite de requêtes en mémoire. Généreuse : en 4G, beaucoup de clients partagent la même IP.
const hits = new Map<string, number[]>();
export function rateLimit(key: string, max: number, windowMs = 60_000) {
	const now = Date.now();
	const list = (hits.get(key) ?? []).filter((t) => now - t < windowMs);
	if (list.length >= max) {
		hits.set(key, list);
		return false;
	}
	list.push(now);
	hits.set(key, list);
	if (hits.size > 10_000) hits.clear();
	return true;
}
