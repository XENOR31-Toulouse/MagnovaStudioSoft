// Agent d'impression Magnova : tourne sur le PC Windows du stand.
// Il récupère les planches payées, les imprime en taille réelle sans boîte de dialogue,
// puis prévient le serveur. Aucune dépendance : Node 20 ou plus suffit.

import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const configPath = process.argv[2] ?? path.join(here, 'config.json');
if (!existsSync(configPath)) {
	console.error(`Config introuvable : ${configPath}\nCopie config.example.json en config.json et remplis-le (Espace pro → Réglages).`);
	process.exit(1);
}
let fromFile;
try {
	fromFile = JSON.parse(readFileSync(configPath, 'utf8'));
} catch (e) {
	console.error(
		`Config illisible : ${configPath}\n${e.message}\n` +
			'Astuce : dans un chemin Windows, double chaque barre : "C:\\\\Program Files\\\\SumatraPDF\\\\SumatraPDF.exe".'
	);
	process.exit(1);
}
const config = {
	sumatra: 'C:\\Program Files\\SumatraPDF\\SumatraPDF.exe',
	intervalMs: 3000,
	dryRun: false,
	...fromFile
};
const server = config.server.replace(/\/$/, '');
const spool = path.join(here, 'spool');
mkdirSync(spool, { recursive: true });

// Planches déjà imprimées (id:demande) : évite une double impression si le serveur n'a pas reçu la confirmation.
const donePath = path.join(spool, 'done.json');
let done = existsSync(donePath) ? JSON.parse(readFileSync(donePath, 'utf8')) : {};
const saveDone = () => {
	const weekAgo = Date.now() - 7 * 86400_000;
	done = Object.fromEntries(Object.entries(done).filter(([, t]) => t > weekAgo));
	writeFileSync(donePath, JSON.stringify(done));
};

const log = (...a) => console.log(new Date().toLocaleTimeString('fr-FR'), ...a);

async function api(p, init = {}) {
	const res = await fetch(`${server}${p}`, {
		...init,
		headers: { authorization: `Bearer ${config.token}`, ...init.headers },
		signal: AbortSignal.timeout(30_000)
	});
	if (!res.ok) throw new Error(`${p} → HTTP ${res.status}`);
	return res;
}

function print(file) {
	if (config.dryRun) {
		log(`(essai) impression simulée de ${path.basename(file)}`);
		return Promise.resolve();
	}
	// noscale = taille réelle : c'est ce qui garantit des magnets aux bonnes dimensions.
	const args = ['-print-to', config.printer, '-print-settings', 'noscale', '-silent', file];
	return new Promise((resolve, reject) =>
		execFile(config.sumatra, args, { timeout: 120_000 }, (err) => (err ? reject(err) : resolve()))
	);
}

async function cycle() {
	const { sheets } = await (await api('/api/agent/sheets')).json();
	for (const s of sheets) {
		const key = `${s.id}:${s.requestedAt}`;
		if (!done[key]) {
			const file = path.join(spool, `planche-${String(s.id).padStart(3, '0')}-${s.requestedAt}.pdf`);
			if (!existsSync(file)) writeFileSync(file, Buffer.from(await (await api(`/api/agent/sheets/${s.id}/pdf`)).arrayBuffer()));
			log(`Impression planche n° ${s.id} (${s.title})…`);
			await print(file);
			done[key] = Date.now();
			saveDone();
		}
		await api(`/api/agent/sheets/${s.id}/printed`, {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ requestedAt: s.requestedAt })
		});
		log(`Planche n° ${s.id} imprimée ✓`);
	}
}

let offline = false;
async function loop() {
	try {
		await cycle();
		if (offline) log('Connexion rétablie ✓');
		offline = false;
	} catch (e) {
		// Coupure réseau : on garde la file et on réessaie au prochain tour.
		if (!offline) log(`Problème : ${e.message}. Nouvel essai automatique…`);
		offline = true;
	}
	setTimeout(loop, config.intervalMs);
}

if (!config.dryRun && !existsSync(config.sumatra)) {
	console.error(`SumatraPDF introuvable : ${config.sumatra}\nInstalle-le ou corrige "sumatra" dans config.json.`);
	process.exit(1);
}
log(`Agent Magnova démarré → ${server}, imprimante « ${config.printer} »${config.dryRun ? ' (mode essai)' : ''}`);
loop();
