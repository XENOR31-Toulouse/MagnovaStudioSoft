import { fail } from '@sveltejs/kit';
import { lastDownload } from '#lib/server/backup.ts';
import { getSettings, regenerateAgentToken, secret, setSetting } from '#lib/server/settings.ts';
import { publicUrl } from '#lib/server/files.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => ({
	settings: getSettings(),
	agentToken: secret('agent_token'),
	serverUrl: publicUrl(url),
	lastBackup: lastDownload()
});

export const actions: Actions = {
	save: async ({ request }) => {
		const f = await request.formData();
		const num = (k: string) => Number(String(f.get(k) ?? '').replace(',', '.'));
		const margin = num('margin_mm');
		const spacing = num('spacing_mm');
		const retention = num('retention_days');
		if (!(margin >= 0 && margin <= 30 && spacing >= 0 && spacing <= 20)) return fail(400, { error: 'Marges invalides.' });
		if (!(Number.isInteger(retention) && retention >= 1 && retention <= 90))
			return fail(400, { error: 'Durée de conservation : entre 1 et 90 jours.' });
		setSetting('margin_mm', String(margin));
		setSetting('spacing_mm', String(spacing));
		setSetting('crop_marks', f.get('crop_marks') ? '1' : '0');
		setSetting('retention_days', String(retention));
		return { saved: 'Réglages enregistrés. Ils s’appliquent aux prochaines planches.' };
	},
	regenerate: () => {
		regenerateAgentToken();
		return { saved: 'Nouveau jeton créé : mets à jour la config de l’agent.' };
	}
};
