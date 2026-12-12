// Informations légales du vendeur (mentions légales, CGV, confidentialité), saisies dans Réglages.
// Gardées en base pour pouvoir les corriger sans redéployer.
import { getSetting, setSetting } from './settings';

export const LEGAL_FIELDS = [
	{ key: 'brand', label: 'Nom commercial', required: true, default: 'Magnova Studio', hint: '' },
	{ key: 'name', label: 'Nom et prénom, ou raison sociale', required: true, default: '', hint: '' },
	{
		key: 'status',
		label: 'Statut',
		required: true,
		default: '',
		hint: 'ex. Entrepreneur individuel (micro-entreprise), SASU au capital de 1 000 €'
	},
	{ key: 'siret', label: 'SIRET', required: true, default: '', hint: '14 chiffres' },
	{ key: 'rcs', label: 'Immatriculation (RCS / RNE)', required: false, default: '', hint: 'ex. RCS Toulouse 123 456 789, si immatriculé' },
	{ key: 'address', label: 'Adresse', required: true, default: '', hint: 'adresse postale du siège' },
	{ key: 'email', label: 'Email de contact', required: true, default: '', hint: 'affiché aux clients' },
	{ key: 'phone', label: 'Téléphone', required: false, default: '', hint: 'facultatif' },
	{
		key: 'vat',
		label: 'TVA',
		required: true,
		default: 'TVA non applicable, art. 293 B du CGI',
		hint: 'en franchise : « TVA non applicable, art. 293 B du CGI » ; sinon : « TVA intracommunautaire FR… »'
	},
	{
		key: 'mediator',
		label: 'Médiateur de la consommation',
		required: true,
		default: '',
		hint: 'nom et site du médiateur auquel tu as adhéré (obligatoire pour vendre aux particuliers)'
	},
	{
		key: 'host',
		label: 'Hébergeur du site',
		required: true,
		default: 'OVH SAS, 2 rue Kellermann, 59100 Roubaix, France · ovhcloud.com',
		hint: ''
	}
] as const;

export type LegalKey = (typeof LEGAL_FIELDS)[number]['key'];
export type Legal = Record<LegalKey, string>;

export function getLegal(): Legal {
	return Object.fromEntries(
		LEGAL_FIELDS.map((f) => [f.key, (getSetting(`legal_${f.key}`) ?? f.default).trim()])
	) as Legal;
}

export function setLegal(values: Partial<Record<string, string>>) {
	for (const f of LEGAL_FIELDS) setSetting(`legal_${f.key}`, String(values[f.key] ?? '').trim().slice(0, 300));
}

/** Champs obligatoires encore vides (libellés). */
export function legalMissing(l = getLegal()) {
	return LEGAL_FIELDS.filter((f) => f.required && !l[f.key]).map((f) => f.label);
}
