export type Pack = { quantity: number; price_cents: number };

/**
 * Prix le plus bas pour exactement `n` magnets avec les packs proposés
 * (ex. 1 → 3 €, 2 → 5 € : 3 magnets = 2 + 1 = 8 €).
 * Renvoie null si aucune combinaison ne donne exactement n.
 */
export function bestPrice(n: number, packs: Pack[]): { cents: number; packs: Pack[] } | null {
	if (n <= 0) return null;
	const cost = new Array<number>(n + 1).fill(Infinity);
	const pick = new Array<number>(n + 1).fill(-1);
	cost[0] = 0;
	for (let i = 1; i <= n; i++) {
		packs.forEach((p, k) => {
			if (p.quantity <= i && cost[i - p.quantity] + p.price_cents < cost[i]) {
				cost[i] = cost[i - p.quantity] + p.price_cents;
				pick[i] = k;
			}
		});
	}
	if (!Number.isFinite(cost[n])) return null;
	const used: Pack[] = [];
	for (let i = n; i > 0; i -= packs[pick[i]].quantity) used.push(packs[pick[i]]);
	return { cents: cost[n], packs: used };
}

/** Plus petit nombre de magnets à ajouter pour tomber sur une combinaison valide. */
export function missingToComplete(n: number, packs: Pack[], max = 50): number | null {
	for (let extra = 1; extra <= max; extra++) if (bestPrice(n + extra, packs)) return extra;
	return null;
}

export const euros = (cents: number) =>
	(cents / 100).toLocaleString('fr-FR', { style: 'currency', currency: 'EUR' });

/**
 * Incitation au pack : si une photo de plus coûte moins cher qu'un magnet à l'unité,
 * on le dit (ex. 1 → 3 €, 2 → 5 € : avec 1 photo, « 2 magnets pour 5 € au lieu de 6 € »).
 */
export function packNudge(n: number, packs: Pack[]) {
	if (n < 1 || !packs.length) return null;
	const now = bestPrice(n, packs);
	const next = bestPrice(n + 1, packs);
	if (!now || !next) return null;
	const single = packs.find((p) => p.quantity === 1);
	const unit = single ? single.price_cents : Math.max(...packs.map((p) => p.price_cents / p.quantity));
	const extra = next.cents - now.cents;
	if (extra >= unit) return null;
	return { count: n + 1, extra, total: next.cents, without: Math.round((n + 1) * unit) };
}
