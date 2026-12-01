import type { Template } from './layout';

export type Shape = 'square' | 'round' | 'rect' | 'heart';

export const SHAPE_LABEL: Record<Shape, string> = { square: 'Carré', rect: 'Rectangle', round: 'Rond', heart: 'Cœur' };

/** Type d'objet fabriqué à partir de la photo : même impression, autre montage. */
export type Kind = 'magnet' | 'badge' | 'keychain' | 'opener';
export const KINDS: Kind[] = ['magnet', 'badge', 'keychain', 'opener'];
export const KIND_LABEL: Record<Kind, { one: string; many: string }> = {
	magnet: { one: 'magnet', many: 'magnets' },
	badge: { one: 'badge', many: 'badges' },
	keychain: { one: 'porte-clés', many: 'porte-clés' },
	opener: { one: 'décapsuleur', many: 'décapsuleurs' }
};
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
/** « 1 badge », « 3 magnets ». */
export const units = (n: number, kind: Kind) => `${n} ${n > 1 ? KIND_LABEL[kind].many : KIND_LABEL[kind].one}`;
/** « Badge rond », « Porte-clés cœur », « Magnet calendrier ». */
export const productTitle = (p: { kind: Kind; shape: Shape; template?: Template | null }) =>
	`${cap(KIND_LABEL[p.kind].one)} ${p.template === 'calendar' ? 'calendrier' : SHAPE_LABEL[p.shape].toLowerCase()}`;
/** « 2 magnets · 1 badge » : le contenu d'une commande, type par type. */
export function unitsSummary(items: { kind: Kind; copies: number }[]) {
	const n = new Map<Kind, number>();
	for (const i of items) n.set(i.kind, (n.get(i.kind) ?? 0) + i.copies);
	return KINDS.filter((k) => n.has(k)).map((k) => units(n.get(k)!, k)).join(' · ');
}
/** « magnets », « magnets et badges », « magnets, badges et porte-clés ». */
export function kindsPhrase(kinds: Kind[]) {
	const list = KINDS.filter((k) => kinds.includes(k)).map((k) => KIND_LABEL[k].many);
	if (!list.length) return KIND_LABEL.magnet.many;
	return list.length === 1 ? list[0] : `${list.slice(0, -1).join(', ')} et ${list.at(-1)}`;
}
export type EventStatus = 'draft' | 'open' | 'closed';
export type PrintMode = 'full' | 'delay' | 'immediate';
export type OrderStatus = 'pending' | 'paid' | 'printing' | 'printed' | 'delivered' | 'cancelled';
/** cash, card : encaissés au stand (carte = terminal Stripe) ; stripe : payé en ligne par le client. */
export type PaymentMethod = 'cash' | 'card' | 'stripe';
export type SheetStatus = 'filling' | 'ready' | 'printed';

export type Product = {
	id: number;
	name: string;
	width_mm: number;
	height_mm: number;
	bleed_mm: number;
	shape: Shape;
	kind: Kind;
	template: Template | null;
	active: number;
	/** Coût matière d'une pièce (dos, film, papier, encre), en centimes ; null = pas renseigné. */
	cost_cents: number | null;
};

export type EventRow = {
	id: number;
	name: string;
	date: string;
	code: string;
	status: EventStatus;
	welcome: string;
	payment_methods: string;
	print_mode: PrintMode;
	print_delay_min: number;
	created_at: number;
	closed_at: number | null;
	purged_at: number | null;
	stand_fee_cents: number | null;
	stand_hours: number | null;
	/** « Léa & Tom » : l'hôte qui offre les pièces (null = les clients paient). */
	offered_by: string | null;
	offered_per_guest: number | null;
	offered_cap: number | null;
	/** Au-delà du quota : 1 = payant au stand, 0 = refusé. */
	offered_extra: number;
	/** Texte imprimé en bandeau sur chaque pièce (« Léa & Tom · 12.09.27 »). */
	caption: string | null;
	/** Précommandes acceptées tant que l'événement n'a pas commencé. */
	preorder: number;
	/** Ouverture annoncée du stand (horodatage), pour la page de précommande. */
	opens_at: number | null;
};

/** On peut commander : événement en cours, ou pas encore commencé avec les précommandes ouvertes. */
export const takesOrders = (e: Pick<EventRow, 'status' | 'preorder'>) => e.status === 'open' || (e.status === 'draft' && !!e.preorder);

export type Order = {
	id: number;
	event_id: number;
	number: number;
	token: string;
	first_name: string;
	email: string | null;
	total_cents: number;
	status: OrderStatus;
	payment_method: PaymentMethod | null;
	created_at: number;
	paid_at: number | null;
	delivered_at: number | null;
	source: 'stand' | null;
	/** Téléphone de l'invité (identifiant tiré au hasard), pour le quota de pièces offertes. */
	guest: string | null;
	/** Part offerte par l'hôte : le client paie total_cents − offered_cents. */
	offered_cents: number;
	offered_pieces: number;
	/** Passée avant l'ouverture du stand. */
	preorder: number;
	/** Payée en ligne : le PaymentIntent Stripe (pour rembourser). */
	stripe_payment: string | null;
	/** Emails : 1 = ticket envoyé, « prête » à envoyer ; 2 = « prête » envoyé. */
	mail_ready: number | null;
};

export type Sheet = {
	id: number;
	event_id: number;
	product_id: number;
	status: SheetStatus;
	capacity: number;
	pdf_path: string | null;
	created_at: number;
	first_paid_at: number | null;
	print_requested_at: number | null;
	printed_at: number | null;
};

/** Un produit tel que proposé sur un événement, avec ses packs au prix de l'événement. */
export type OfferProduct = Omit<Product, 'active' | 'cost_cents'> & {
	packs: { pack_id: number; quantity: number; price_cents: number }[];
};

export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
	pending: 'En attente de paiement',
	paid: 'Payée',
	printing: 'En impression',
	printed: 'Imprimée',
	delivered: 'Remise',
	cancelled: 'Annulée'
};

export const PAYMENT_LABEL: Record<PaymentMethod, string> = {
	cash: 'Espèces',
	card: 'Carte',
	stripe: 'En ligne'
};

/** Pourquoi une pièce est à refaire (montage), pour le bilan des pertes. */
export const FAIL_REASONS = { bubble: 'Bulle', cut: 'Coupe', color: 'Couleur', photo: 'Photo', other: 'Autre' } as const;
export type FailReason = keyof typeof FAIL_REASONS;

export const formatNumber = (n: number) => String(n).padStart(3, '0');
