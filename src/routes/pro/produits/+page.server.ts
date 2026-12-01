import { fail } from '@sveltejs/kit';
import { sheetLayout } from '#lib/layout.ts';
import { all, run } from '#lib/server/db.ts';
import { parseEuros } from '#lib/server/files.ts';
import { getSettings } from '#lib/server/settings.ts';
import { supplyCosts } from '#lib/server/supplies.ts';
import { KINDS, type Kind, type Product } from '#lib/types.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const settings = getSettings();
	const packs = all<{ id: number; product_id: number; quantity: number; price_cents: number }>(
		'SELECT * FROM product_packs ORDER BY quantity'
	);
	const auto = supplyCosts();
	return {
		products: all<Product>('SELECT * FROM products ORDER BY active DESC, id').map((p) => ({
			...p,
			perSheet: sheetLayout(p, settings).capacity,
			autoCost: auto.get(p.id) ?? null,
			packs: packs.filter((k) => k.product_id === p.id)
		}))
	};
};

function readProduct(f: FormData) {
	const name = String(f.get('name') ?? '').trim();
	const num = (k: string) => Number(String(f.get(k) ?? '').replace(',', '.'));
	const width = num('width_mm');
	const height = num('height_mm');
	const bleed = num('bleed_mm');
	const shape = String(f.get('shape'));
	const kind = String(f.get('kind')) as Kind;
	if (!name) return 'Nom obligatoire.';
	if (!(width > 0 && height > 0 && width <= 200 && height <= 287)) return 'Dimensions invalides.';
	if (!(bleed >= 0 && bleed <= 10)) return 'Fond perdu invalide.';
	if (!['square', 'round', 'rect', 'heart'].includes(shape)) return 'Forme invalide.';
	if (!KINDS.includes(kind)) return 'Type de produit invalide.';
	const costRaw = String(f.get('cost') ?? '').trim();
	const cost = costRaw ? parseEuros(costRaw) : null;
	if (costRaw && cost === null) return 'Coût matière invalide.';
	return { name, width, height, bleed, shape, kind, cost };
}

export const actions: Actions = {
	create: async ({ request }) => {
		const p = readProduct(await request.formData());
		if (typeof p === 'string') return fail(400, { error: p });
		run(
			'INSERT INTO products (name, width_mm, height_mm, bleed_mm, shape, kind, cost_cents) VALUES (?, ?, ?, ?, ?, ?, ?)',
			p.name,
			p.width,
			p.height,
			p.bleed,
			p.shape,
			p.kind,
			p.cost
		);
	},
	update: async ({ request }) => {
		const f = await request.formData();
		const p = readProduct(f);
		if (typeof p === 'string') return fail(400, { error: p });
		run(
			'UPDATE products SET name = ?, width_mm = ?, height_mm = ?, bleed_mm = ?, shape = ?, kind = ?, cost_cents = ?, active = ? WHERE id = ?',
			p.name,
			p.width,
			p.height,
			p.bleed,
			p.shape,
			p.kind,
			p.cost,
			f.get('active') ? 1 : 0,
			Number(f.get('id'))
		);
	},
	addPack: async ({ request }) => {
		const f = await request.formData();
		const quantity = Number(f.get('quantity'));
		const cents = parseEuros(f.get('price'));
		if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100 || cents === null)
			return fail(400, { error: 'Pack invalide : quantité et prix obligatoires.' });
		run('INSERT INTO product_packs (product_id, quantity, price_cents) VALUES (?, ?, ?)', Number(f.get('product_id')), quantity, cents);
	},
	deletePack: async ({ request }) => {
		run('DELETE FROM product_packs WHERE id = ?', Number((await request.formData()).get('id')));
	}
};
