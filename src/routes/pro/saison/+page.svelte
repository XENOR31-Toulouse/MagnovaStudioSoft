<script lang="ts">
	import { euros } from '#lib/pricing.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const r = $derived(data.report);
	const t = $derived(r.totals);
	const top = $derived(Math.max(1, ...r.events.map((e) => e.margin)));
	const pct = (n: number, d: number) => (d ? Math.round((n / d) * 100) : 0);
	const day = (d: string) => new Date(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
</script>

<svelte:head><title>Saison {r.year} · Magnova pro</title></svelte:head>

<div class="head">
	<div>
		<h1>Saison {r.year}</h1>
		<p class="muted">
			{r.events.length} événement{r.events.length > 1 ? 's' : ''} avec des ventes{r.events.length ? ` · du ${day(r.events.at(-1)!.date)} au ${day(r.events[0].date)}` : ''}
		</p>
	</div>
	{#if r.years.length > 1}
		<nav class="years" aria-label="Année">
			{#each r.years as y (y)}<a href="?annee={y}" aria-current={y === r.year ? 'page' : undefined}>{y}</a>{/each}
		</nav>
	{/if}
</div>

{#if !r.events.length}
	<p class="empty">Pas encore de vente cette année : la saison se remplit avec les événements.</p>
{:else}
	<section class="kpis">
		<div><span class="eyebrow">Chiffre d’affaires</span><strong>{euros(t.revenue)}</strong><small>{t.pieces} pièces imprimées</small></div>
		<div><span class="eyebrow">Frais</span><strong>{euros(t.fee + t.material)}</strong><small>emplacements {euros(t.fee)} · matière {euros(t.material)}</small></div>
		<div><span class="eyebrow">Marge</span><strong>{euros(t.margin)}</strong><small class="good">{pct(t.margin, t.revenue)} % du chiffre d’affaires</small></div>
		<div>
			<span class="eyebrow">Par heure de stand</span><strong>{t.perHour === null ? '—' : euros(t.perHour)}</strong>
			<small>{t.hours ? `${String(t.hours).replace('.', ',')} h de stand en tout` : 'heures de stand à saisir'}</small>
		</div>
	</section>

	{#if r.incomplete}
		<p class="hint">
			Certains chiffres sont incomplets : saisis le prix de l’emplacement et les heures dans chaque événement (Réglages de l’événement),
			et le coût matière par pièce dans <a href="/pro/produits">Produits</a>.
		</p>
	{/if}

	<div class="layout">
		<section class="panel">
			<h2>Ce que rapporte chaque événement</h2>
			<p class="note">Marge = chiffre d’affaires − emplacement − matière</p>
			<table>
				<thead><tr><th>Événement</th><th class="n">CA</th><th class="n">Empl.</th><th class="n">Matière</th><th>Marge</th><th class="n">€ / h</th></tr></thead>
				<tbody>
					{#each r.events as e (e.id)}
						{@const weak = r.worst && e.id === r.worst.id}
						<tr>
							<td>
								<a href="/pro/evenements/{e.id}/bilan">{e.name}</a>
								<small>{day(e.date)}{e.hours ? ` · ${String(e.hours).replace('.', ',')} h` : ''}</small>
							</td>
							<td class="n">{euros(e.revenue)}</td>
							<td class="n muted">{e.missing.fee ? '?' : euros(e.fee)}</td>
							<td class="n muted">{euros(e.material)}{e.missing.cost ? ' ?' : ''}</td>
							<td>
								<span class="bar"><i class:weak style="width: {Math.max(2, (Math.max(0, e.margin) / top) * 100)}%"></i></span>
								<span class="val" class:bad={e.margin < 0}>{euros(e.margin)}</span>
							</td>
							<td class="n strong" class:warn={weak}>{e.perHour === null ? '—' : euros(e.perHour)}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</section>

		<aside class="stack">
			{#if r.best && r.worst}
				<section class="panel">
					<span class="eyebrow good">À refaire</span>
					<p class="big">{r.best.name} : {euros(r.best.perHour!)} par heure de stand.</p>
					<p class="note">Marge {euros(r.best.margin)} pour {euros(r.best.revenue)} de chiffre d’affaires.</p>
					<hr />
					<span class="eyebrow warn">À revoir</span>
					<p class="big">{r.worst.name} : {euros(r.worst.perHour!)} / h.</p>
					<p class="note">
						{#if r.worst.revenue && r.worst.fee}L’emplacement ({euros(r.worst.fee)}) a pris {pct(r.worst.fee, r.worst.revenue)} % du chiffre d’affaires.
						{:else}Marge {euros(r.worst.margin)}.{/if}
					</p>
				</section>
			{/if}
			<section class="panel">
				<span class="eyebrow">Où ça se règle</span>
				<p><strong>Dans l’événement</strong><br /><span class="note">Prix de l’emplacement, heures de stand</span></p>
				<p><strong>Dans Produits</strong><br /><span class="note">Coût matière par pièce : dos, film, papier, encre</span></p>
				<p><strong>Tout seul</strong><br /><span class="note">Pièces imprimées, refaites comprises</span></p>
			</section>
		</aside>
	</div>
{/if}

<style>
	.head {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 12px;
		flex-wrap: wrap;
	}
	.head h1 {
		margin: 0;
	}
	.head p {
		margin: 4px 0 0;
	}
	.years {
		display: flex;
		gap: 6px;
	}
	.years a {
		padding: 6px 12px;
		border-radius: 99px;
		background: var(--sand);
		color: var(--ink);
		text-decoration: none;
	}
	.years a[aria-current] {
		background: var(--accent);
		color: var(--accent-ink);
	}
	.empty,
	.hint {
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
		font: 400 1.8rem var(--serif);
	}
	small {
		color: var(--muted);
		font-size: 0.78rem;
	}
	.good {
		color: var(--ok);
	}
	.warn {
		color: var(--warn);
	}
	.bad {
		color: var(--danger);
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(0, 2.3fr) minmax(240px, 1fr);
		gap: 16px;
		align-items: start;
	}
	@media (max-width: 900px) {
		.layout {
			grid-template-columns: 1fr;
		}
	}
	h2 {
		font: 400 1.2rem var(--serif);
		margin: 0;
	}
	.note {
		color: var(--muted);
		font-size: 0.82rem;
		margin: 4px 0;
	}
	table {
		width: 100%;
		margin-top: 8px;
	}
	td small {
		display: block;
	}
	.n {
		text-align: right;
		white-space: nowrap;
	}
	.strong {
		font-weight: 650;
	}
	td a {
		color: var(--ink);
		font-weight: 600;
		text-decoration: none;
	}
	.bar {
		display: inline-block;
		width: 64px;
		height: 14px;
		vertical-align: middle;
	}
	.bar i {
		display: block;
		height: 100%;
		border-radius: 3px;
		background: var(--series-1);
	}
	.bar i.weak {
		background: var(--series-2);
	}
	.val {
		font-size: 0.85rem;
		font-weight: 600;
		margin-left: 6px;
		white-space: nowrap;
	}
	.big {
		font: 400 1.1rem/1.35 var(--serif);
		margin: 6px 0 0;
	}
	hr {
		border: 0;
		border-top: 1px solid var(--line);
		margin: 14px 0;
	}
	aside p {
		margin: 8px 0 0;
	}
</style>
