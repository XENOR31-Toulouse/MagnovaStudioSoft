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
