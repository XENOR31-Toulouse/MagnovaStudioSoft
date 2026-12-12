import { backupDue } from '#lib/server/backup.ts';
import { legalMissing } from '#lib/server/legal.ts';
import { agent } from '#lib/server/bus.ts';
import { hasSession } from '#lib/server/security.ts';
import { supplyAlerts } from '#lib/server/supplies.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ depends, cookies }) => {
	depends('app:agent');
	// Fournitures presque épuisées : bandeau sur toutes les pages pro (pas sur la page de connexion).
	const signedIn = hasSession(cookies);
	const alerts = signedIn
		? supplyAlerts().map((s) => ({ id: s.id, name: s.name, stock: s.available, out: s.out, hoursLeft: s.hoursLeft }))
		: [];
	// Copie de la base hors du VPS : rappel tant qu'il y a des commandes pas encore sauvées ailleurs.
	return { agentSeen: agent.lastSeen, supplyAlerts: alerts, backupDue: signedIn && backupDue(),
		legalMissing: signedIn ? legalMissing().length : 0
	};
};
