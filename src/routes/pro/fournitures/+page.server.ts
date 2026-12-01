import { fail } from '@sveltejs/kit';
import { all, get, run, tx } from '#lib/server/db.ts';
import { parseEuros } from '#lib/server/files.ts';
import { setSetting } from '#lib/server/settings.ts';
import {
	alertMinutes,
	createDefaultSupplies,
	packingList,
	restock,
	setStock,
	shoppingList,
	supplyJournal,
	supplyStatus,
	undoRestock
} from '#lib/server/supplies.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ depends }) => {
	depends('app:agent');
	// Prochain événement (en cours, sinon le plus proche à venir) : sa liste à emporter.
	const next = get<{ id: number; name: string; date: string }>(
		`SELECT id, name, date FROM events WHERE status != 'closed'
		 ORDER BY status = 'open' DESC, date >= date('now') DESC, ABS(julianday(date) - julianday('now')) LIMIT 1`
	);
	const list = next ? packingList(next.id) : null;
	const supplies = supplyStatus();
	return {
		supplies,
		journal: Object.fromEntries(supplies.map((s) => [s.id, supplyJournal(s.id)])),
		products: all<{ id: number; name: string; active: number }>('SELECT id, name, active FROM products ORDER BY active DESC, id'),
		alertMin: alertMinutes(),
		next: next ? { ...next, list } : null,
		shopping: shoppingList(list)
	};
};

function readSupply(f: FormData) {
	const name = String(f.get('name') ?? '').trim().slice(0, 80);
	const per = String(f.get('per'));
	const products = f.getAll('products').map(Number).filter(Number.isInteger);
	if (!name) return 'Nom obligatoire.';
	if (per !== 'piece' && per !== 'sheet') return 'Consommation invalide.';
	const priceRaw = String(f.get('pack_price') ?? '').trim();
	const packCents = priceRaw ? parseEuros(priceRaw) : null;
	if (priceRaw && packCents === null) return 'Prix d’achat invalide.';
	const packSize = Number(f.get('pack_size') || 1);
	if (!(Number.isInteger(packSize) && packSize >= 1 && packSize <= 100_000)) return 'Taille du lot invalide.';
	const supplier = String(f.get('supplier') ?? '').trim().slice(0, 60) || null;
	const url = String(f.get('url') ?? '').trim().slice(0, 500) || null;
	if (url && !/^https?:\/\/\S+$/.test(url)) return 'Le lien doit commencer par https://';
	const reorderRaw = String(f.get('reorder_at') ?? '').trim();
	const reorderAt = reorderRaw === '' ? null : Number(reorderRaw);
	if (reorderAt !== null && !(Number.isInteger(reorderAt) && reorderAt >= 0 && reorderAt <= 1_000_000)) return 'Seuil de réassort invalide.';
	return { name, per, products, packCents, packSize, supplier, url, reorderAt };
}

const link = (id: number, products: number[]) => {
	run('DELETE FROM product_supplies WHERE supply_id = ?', id);
	for (const p of products) run('INSERT OR IGNORE INTO product_supplies (product_id, supply_id) VALUES (?, ?)', p, id);
};

const int = (v: FormDataEntryValue | null) => {
	const s = String(v ?? '').trim();
	return s === '' ? null : Number(s);
};

export const actions: Actions = {
	create: async ({ request }) => {
		const f = await request.formData();
		const s = readSupply(f);
		if (typeof s === 'string') return fail(400, { error: s });
		const stock = int(f.get('stock'));
		if (stock !== null && !(Number.isInteger(stock) && stock >= 0)) return fail(400, { error: 'Stock invalide.' });
		tx(() => {
			const { id } = run(
				'INSERT INTO supplies (name, per, stock, pack_cents, pack_size, supplier, url, reorder_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
				s.name,
				s.per,
				stock,
				s.packCents,
				s.packSize,
				s.supplier,
				s.url,
				s.reorderAt
			);
			link(id, s.products);
		});
	},
	update: async ({ request }) => {
		const f = await request.formData();
		const s = readSupply(f);
		if (typeof s === 'string') return fail(400, { error: s });
		const id = Number(f.get('id'));
		const stock = int(f.get('stock'));
		try {
			tx(() => {
				run(
					'UPDATE supplies SET name = ?, per = ?, pack_cents = ?, pack_size = ?, supplier = ?, url = ?, reorder_at = ? WHERE id = ?',
					s.name,
					s.per,
					s.packCents,
					s.packSize,
					s.supplier,
					s.url,
					s.reorderAt,
					id
				);
				setStock(id, stock);
				link(id, s.products);
			});
		} catch (e) {
			return fail(400, { error: (e as Error).message });
		}
	},
	restock: async ({ request }) => {
		const f = await request.formData();
		try {
			const id = Number(f.get('id'));
			// « 2 lots » de 100 : 200 pièces.
			const size = f.get('unit') === 'pack' ? (get<{ pack_size: number }>('SELECT pack_size FROM supplies WHERE id = ?', id)?.pack_size ?? 1) : 1;
			restock(id, Number(f.get('quantity')) * size);
		} catch (e) {
			return fail(400, { error: (e as Error).message });
		}
	},
	undo: async ({ request }) => {
		try {
			undoRestock(Number((await request.formData()).get('move')));
		} catch (e) {
			return fail(400, { error: (e as Error).message });
		}
	},
	delete: async ({ request }) => {
		run('DELETE FROM supplies WHERE id = ?', Number((await request.formData()).get('id')));
	},
	defaults: () => {
		createDefaultSupplies();
	},
	alert: async ({ request }) => {
		const m = Number((await request.formData()).get('minutes'));
		if (!(Number.isInteger(m) && m >= 0 && m <= 600)) return fail(400, { error: 'Durée invalide.' });
		setSetting('supply_alert_min', String(m));
	}
};
