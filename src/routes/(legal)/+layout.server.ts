import { getLegal } from '#lib/server/legal.ts';
import { getSettings } from '#lib/server/settings.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = () => ({
	legal: getLegal(),
	retentionDays: getSettings().retention_days
});
