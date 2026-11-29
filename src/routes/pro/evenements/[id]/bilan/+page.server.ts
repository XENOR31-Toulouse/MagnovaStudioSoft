import { eventReport } from '#lib/server/stats.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => ({ report: eventReport(Number(params.id)) });
