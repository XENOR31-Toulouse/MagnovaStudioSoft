<script lang="ts">
	import Bars from '#lib/client/charts/Bars.svelte';
	import Donut from '#lib/client/charts/Donut.svelte';
	import HBars from '#lib/client/charts/HBars.svelte';
	import Line from '#lib/client/charts/Line.svelte';
	import { euros } from '#lib/pricing.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const r = $derived(data.report);
	const base = $derived(`/pro/evenements/${data.event.id}`);
	const hours = $derived(r.hourly.map((h) => ({ label: `${h.hour}h`, value: h.orders })));
	const waits = $derived(r.hourly.map((h) => ({ label: `${h.hour}h`, value: h.waitMin })));
	const peak = $derived(r.hourly.length ? r.hourly.reduce((a, b) => (b.orders > a.orders ? b : a)) : null);
	const cashShare = $derived(r.revenue ? Math.round((r.cash / r.revenue) * 100) : 0);
	const slowHours = $derived(r.hourly.filter((h) => h.waitMin !== null && h.waitMin >= 10));
	const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
	const remade = $derived(r.remakes.reduce((s, x) => s + x.n, 0));
</script>

<svelte:head><title>Bilan · {data.event.name}</title></svelte:head>

<div class="actions no-print">
	<a class="btn" href="{base}/export.csv" download>Export CSV</a>
	<button type="button" class="primary" onclick={() => window.print()}>Imprimer la clôture de caisse</button>
</div>

{#if !r.orders}
	<p class="empty">Pas encore de commande payée : les graphiques apparaîtront avec les premières ventes.</p>
{/if}

<section class="kpis">
	<div>
		<span class="eyebrow">Chiffre d’affaires</span><strong>{euros(r.revenue)}</strong>
		{#if r.prev?.delta !== null && r.prev}<small class:good={r.prev.delta! >= 0} class:bad={r.prev.delta! < 0}>{r.prev.delta! >= 0 ? '+' : ''}{r.prev.delta} % vs {r.prev.name}</small>{:else}<small>premier événement comparable</small>{/if}
	</div>
	<div>
		<span class="eyebrow">Commandes payées</span><strong>{r.orders}</strong>
		<small class:bad={r.unpaid > 0}>{r.unpaid ? `${r.unpaid} jamais payée${r.unpaid > 1 ? 's' : ''} (${pct(r.unpaid, r.total)} %)` : 'toutes payées'}</small>
		{#if r.stand.orders}<small>dont {r.stand.orders} saisie{r.stand.orders > 1 ? 's' : ''} au stand · {euros(r.stand.revenue)}</small>{/if}
		{#if r.preorders.paid || r.preorders.unpaid}<small>{r.preorders.paid} précommande{r.preorders.paid > 1 ? 's' : ''} payée{r.preorders.paid > 1 ? 's' : ''}{r.preorders.unpaid ? ` · ${r.preorders.unpaid} jamais venue${r.preorders.unpaid > 1 ? 's' : ''}` : ''}</small>{/if}
	</div>
	{#if !r.margin.missing.fee || !r.margin.missing.cost}
		<div>
			<span class="eyebrow">Marge</span><strong>{euros(r.margin.margin)}</strong>
			<small>
				emplacement {euros(r.margin.fee)} · matière {euros(r.margin.material)}{r.margin.perHour !== null ? ` · ${euros(r.margin.perHour)} / h` : ''}
				{#if r.margin.missing.cost}· coût matière à compléter{/if}
			</small>
		</div>
	{/if}
	{#if r.offered.pieces && data.event.offered_by}
		<div>
			<span class="eyebrow">Offert par {data.event.offered_by}</span><strong>{euros(r.offered.cents)}</strong>
			<small>{r.offered.pieces} pièces · {r.offered.guests} invité{r.offered.guests > 1 ? 's' : ''}{r.offered.extra ? ` · ${euros(r.offered.extra)} payés en plus` : ''} · <a href="{base}/recap.pdf" target="_blank">récapitulatif</a></small>
		</div>
	{/if}
	<div><span class="eyebrow">Panier moyen</span><strong>{euros(r.basket)}</strong><small>{String(r.perOrder).replace('.', ',')} pièces par client</small></div>
	<div>
		<span class="eyebrow">Pièces</span><strong>{r.magnets}</strong>
		<small class:bad={remade > 0}>{r.sheets} planche{r.sheets > 1 ? 's' : ''} imprimée{r.sheets > 1 ? 's' : ''}{remade ? ` · ${remade} refaite${remade > 1 ? 's' : ''}` : ''}</small>
	</div>
</section>

<div class="grid2">
	<section class="panel wide">
		<h2>Commandes payées par heure</h2>
		<p class="note">
			{#if peak && peak.orders > 1}Pic à {peak.hour} h avec {peak.orders} commandes : prévois du renfort sur ce créneau au prochain marché.{:else}Le rythme s’affiche heure par heure.{/if}
		</p>
		{#if hours.length}<Bars data={hours} unit="commandes" />{/if}
	</section>

	<section class="panel">
		<h2>Encaissements</h2>
		<Donut
			parts={[
				{ label: 'Espèces', value: r.cash, display: euros(r.cash) },
				{ label: 'Carte', value: r.card, display: euros(r.card) },
				{ label: 'En ligne', value: r.online, display: euros(r.online) }
			]}
			center="{cashShare} %"
			centerSub="espèces"
		/>
		<div class="cash">
			<span class="eyebrow">Caisse espèces attendue</span>
			<strong>{euros(r.cash)}</strong>
			<small>à ajouter au fond de caisse du matin</small>
		</div>
	</section>

	<section class="panel">
		<h2>Formats vendus</h2>
		<p class="note">En pièces : utile pour les fournitures et l’usage des presses.</p>
		<HBars data={r.formats.map((f) => ({ label: f.name, value: f.n }))} unit="pièces" />
	</section>

	{#if remade}
		<section class="panel">
			<h2>Pièces refaites</h2>
			<p class="note">Ratées au montage et réimprimées sans être facturées : {pct(remade, r.magnets)} % des pièces vendues.</p>
			<HBars data={r.remakes.map((x) => ({ label: x.label, value: x.n }))} unit="pièces" />
		</section>
	{/if}

	<section class="panel">
		<h2>Temps d’attente (min)</h2>
		<p class="note">
			Du paiement à la sortie de l’imprimante, en moyenne par heure.
			{#if slowHours.length}Au-dessus de 10 min à {slowHours.map((h) => `${h.hour} h`).join(', ')}.{/if}
		</p>
		{#if waits.some((w) => w.value !== null)}<Line data={waits} unit="min" goal={10} goalLabel="objectif 10 min" />{/if}
	</section>
</div>

<details class="panel no-print">
	<summary>Voir les données heure par heure</summary>
	<table>
		<thead><tr><th>Heure</th><th>Commandes payées</th><th>Attente moyenne</th></tr></thead>
		<tbody>
			{#each r.hourly as h (h.hour)}
				<tr><td>{h.hour} h</td><td>{h.orders}</td><td>{h.waitMin === null ? '—' : `${h.waitMin} min`}</td></tr>
			{/each}
		</tbody>
	</table>
</details>

<!-- Ticket de clôture : seulement à l'impression. -->
<section class="closing print-only">
	<h2>Clôture de caisse · {data.event.name}</h2>
	<p>{new Date(data.event.date).toLocaleDateString('fr-FR', { dateStyle: 'full' })}</p>
	<table>
		<tbody>
			<tr><td>Espèces</td><td>{euros(r.cash)}</td></tr>
			<tr><td>Carte</td><td>{euros(r.card)}</td></tr>
			{#if r.online}<tr><td>En ligne (Stripe)</td><td>{euros(r.online)}</td></tr>{/if}
			<tr><td><strong>Total encaissé</strong></td><td><strong>{euros(r.cash + r.card + r.online)}</strong></td></tr>
			{#if r.offered.cents}<tr><td>Offert (à facturer à {data.event.offered_by ?? 'l’hôte'})</td><td>{euros(r.offered.cents)}</td></tr>{/if}
			<tr><td>Commandes payées</td><td>{r.orders}</td></tr>
			<tr><td>Pièces</td><td>{r.magnets}</td></tr>
		</tbody>
	</table>
	<p>Espèces comptées : ____________ € · Écart : ____________ €</p>
</section>

<style>
	.actions {
		display: flex;
		gap: 10px;
		justify-content: flex-end;
		flex-wrap: wrap;
	}
	.empty {
		background: var(--sand);
		padding: 12px 16px;
		border-radius: 12px;
		color: var(--muted);
	}
	.kpis {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
		gap: 12px;
	}
	.kpis div,
	.panel {
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: 18px;
		padding: 16px 18px;
	}
	.kpis div {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.kpis strong {
		font: 400 1.75rem/1.2 var(--serif);
	}
	.kpis small {
		color: var(--muted);
		font-size: 0.75rem;
	}
	.good {
		color: var(--ok) !important;
	}
	.bad {
		color: var(--warn) !important;
	}
	.grid2 {
		display: grid;
		grid-template-columns: minmax(0, 1.6fr) minmax(0, 1fr);
		gap: 14px;
	}
	@media (max-width: 980px) {
		.grid2 {
			grid-template-columns: 1fr;
		}
	}
	.panel h2 {
		font: 600 0.95rem var(--sans);
		margin: 0 0 4px;
	}
	.note {
		color: var(--muted);
		font-size: 0.8rem;
		margin: 0 0 14px;
	}
	.cash {
		display: flex;
		flex-direction: column;
		margin-top: 16px;
		padding: 14px 16px;
		border-radius: 14px;
		background: var(--peach-soft);
	}
	.cash strong {
		font: 400 1.8rem/1.2 var(--serif);
	}
	.cash small {
		color: var(--muted);
		font-size: 0.75rem;
	}
	summary {
		cursor: pointer;
		font-weight: 600;
	}
	details table {
		margin-top: 12px;
	}
	.print-only {
		display: none;
	}
	@media print {
		:global(aside),
		:global(.head),
		.no-print,
		.kpis,
		.grid2,
		.empty {
			display: none !important;
		}
		.print-only {
			display: block;
		}
		.closing td:last-child {
			text-align: right;
		}
	}
</style>
