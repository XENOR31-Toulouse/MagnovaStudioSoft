import { agent } from '#lib/server/bus.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ depends }) => {
	depends('app:agent');
	return { agentSeen: agent.lastSeen };
};
