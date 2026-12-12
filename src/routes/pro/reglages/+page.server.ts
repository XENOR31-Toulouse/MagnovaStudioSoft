import { fail } from '@sveltejs/kit';
import { lastDownload } from '#lib/server/backup.ts';
import { LEGAL_FIELDS, getLegal, setLegal } from '#lib/server/legal.ts';
import { getSettings, regenerateAgentToken, secret, setSetting } from '#lib/server/settings.ts';
import { publicUrl } from '#lib/server/files.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => ({
	settings: getSettings(),
	agentToken: secret('agent_token'),
	serverUrl: publicUrl(url),
	lastBackup: lastDownload(),
	legal: getLegal(),
	legalFields: LEGAL_FIELDS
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
	legal: async ({ request }) => {
		const f = await request.formData();
		const siret = String(f.get('siret') ?? '').replace(/\s/g, '');
		if (siret && !/^\d{14}$/.test(siret)) return fail(400, { error: 'Le SIRET compte 14 chiffres.' });
		const email = String(f.get('email') ?? '').trim();
		if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return fail(400, { error: 'Email de contact invalide.' });
		setLegal({ ...Object.fromEntries([...f].map(([k, v]) => [k, String(v)])), siret, email });
		return { saved: 'Informations légales enregistrées.' };
	},
	regenerate: () => {
		regenerateAgentToken();
		return { saved: 'Nouveau jeton créé : mets à jour la config de l’agent.' };
	}
};
