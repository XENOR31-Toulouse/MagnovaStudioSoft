export type Shape = 'square' | 'round' | 'rect' | 'heart';

export const SHAPE_LABEL: Record<Shape, string> = { square: 'Carré', rect: 'Rectangle', round: 'Rond', heart: 'Cœur' };
export type EventStatus = 'draft' | 'open' | 'closed';
export type PrintMode = 'full' | 'delay' | 'immediate';
export type OrderStatus = 'pending' | 'paid' | 'printing' | 'printed' | 'delivered' | 'cancelled';
export type PaymentMethod = 'cash' | 'sumup' | 'stripe';
export type SheetStatus = 'filling' | 'ready' | 'printed';

export type Product = {
	id: number;
	name: string;
	width_mm: number;
	height_mm: number;
	bleed_mm: number;
	shape: Shape;
	active: number;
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
};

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
export type OfferProduct = Omit<Product, 'active'> & {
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
	sumup: 'SumUp',
	stripe: 'Stripe'
};

export const formatNumber = (n: number) => String(n).padStart(3, '0');
