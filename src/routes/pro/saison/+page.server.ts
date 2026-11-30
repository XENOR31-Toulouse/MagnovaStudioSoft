import { seasonReport } from '#lib/server/stats.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const asked = Number(url.searchParams.get('annee'));
	const report = seasonReport(asked || new Date().getFullYear());
	// Sans vente cette année : on montre la dernière année qui en a.
	if (!asked && !report.events.length && report.years.length) return { report: seasonReport(report.years[0]) };
	return { report };
};
