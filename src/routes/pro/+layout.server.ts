import { agent } from '#lib/server/bus.ts';
import { hasSession } from '#lib/server/security.ts';
import { supplyAlerts } from '#lib/server/supplies.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ depends, cookies }) => {
	depends('app:agent');
	// Fournitures presque épuisées : bandeau sur toutes les pages pro (pas sur la page de connexion).
	const alerts = hasSession(cookies)
		? supplyAlerts().map((s) => ({ id: s.id, name: s.name, stock: s.available, out: s.out, hoursLeft: s.hoursLeft }))
		: [];
	return { agentSeen: agent.lastSeen, supplyAlerts: alerts };
};
