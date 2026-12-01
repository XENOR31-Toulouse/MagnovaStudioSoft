<script lang="ts">
	import { enhance } from '$app/forms';
	import { euros } from '#lib/pricing.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	type S = (typeof data.supplies)[number];

	const keep = () => ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => update({ reset: false });
	const lasts = (s: S) => {
		if (s.stock === null) return 'stock à compter';
		const gone = s.stock ? 'tout est réservé' : 'épuisé';
		if (s.out) return s.products.length ? `${gone} · masqué aux clients` : gone;
		if (s.hoursLeft === null) return 'pas encore utilisé aujourd’hui';
		if (s.hoursLeft >= 12) return 'toute la journée';
		return s.hoursLeft < 1 ? `environ ${Math.max(5, Math.round((s.hoursLeft * 60) / 5) * 5)} min` : `environ ${Math.round(s.hoursLeft)} h`;
	};
	const unit = (s: S) => (s.per === 'sheet' ? 'feuille' : 'pièce');
	const when = (t: number) => {
		const d = new Date(t);
		// L'année seulement quand ce n'est pas celle-ci.
		const year = d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' as const } : {};
		return d.toLocaleString('fr-FR', { day: 'numeric', month: 'short', ...year, hour: '2-digit', minute: '2-digit' });
	};
	const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);
	const alerts = $derived(data.supplies.filter((s) => s.low));
	const money = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');
	// Valeur du stock compté, au prix d'achat (fournitures sans prix ou pas comptées : laissées de côté).
	const value = $derived(data.supplies.reduce((t, s) => t + (s.stock ?? 0) * (s.unitCents ?? 0), 0));
	const unpriced = $derived(data.supplies.filter((s) => s.unitCents === null).length);
</script>

<svelte:head><title>Fournitures · Magnova pro</title></svelte:head>

<h1>Fournitures</h1>
<p class="muted">
	Ce qu’il faut pour monter chaque pièce. Le stock baisse tout seul quand une planche sort de l’imprimante.
	Les pièces déjà commandées mais pas encore imprimées sont mises de côté : quand il ne reste plus rien de libre,
	les formats qui en ont besoin ne sont plus proposés aux clients.
	Un papier lié à certains formats ne baisse que pour leurs planches ; lié à aucun, il sert pour tous les autres.
	Une pièce à refaire pour sa couleur ou sa photo, pas encore montée, rend son dos.
</p>
{#if form?.error}<p class="error">{form.error}</p>{/if}

{#each alerts as s (s.id)}
	<div class="alert">
		<div>
			<strong>⚠ {s.name} : {s.out ? (s.stock ? 'tout est réservé' : 'épuisé') : `plus que ${s.available} de libres`}</strong>
			<span>
				{#if s.out}{s.products.length ? `${s.products.map((p) => p.name).join(', ')} : masqué aux clients jusqu’au réassort.` : 'À racheter.'}
				{:else}Au rythme des 3 dernières heures ({s.perHour} par heure), il en reste pour {lasts(s)}.{/if}
			</span>
		</div>
		<form method="POST" action="?/restock" use:enhance class="row">
			<input type="hidden" name="id" value={s.id} />
			<input name="quantity" type="number" min="1" placeholder="Qté" required style="width: 90px" />
			{#if s.pack_size > 1}<select name="unit" aria-label="Unité"><option value="pack">lots de {s.pack_size}</option><option value="unit">{unit(s)}s</option></select>{/if}
			<button>J’en ai rajouté</button>
		</form>
	</div>
{/each}

{#if data.supplies.length}
	<div class="card list">
		{#each data.supplies as s (s.id)}
			<article class:low={s.low}>
				<div class="main">
					<strong>{s.name}</strong>
					<small>
						{#if s.per === 'sheet'}une par planche · {s.products.length ? s.products.map((p) => p.name).join(', ') : 'formats sans papier attitré'}{:else if s.products.length}{s.products.map((p) => p.name).join(', ')}{:else}<span class="error">liée à aucun format</span>{/if}
					</small>
				</div>
				<div class="stock">
					<span class="serif">{s.stock ?? '—'}</span>
					<small>{s.stock === null ? '' : `${unit(s)}${(s.stock ?? 0) > 1 ? 's' : ''}`}{s.reserved && s.stock !== null ? ` · ${s.reserved} promise${s.reserved > 1 ? 's' : ''}` : ''}</small>
				</div>
				<div class="rate">
					<span>{s.perHour ? `${s.perHour} / h` : '—'}</span>
					<small>{s.unitCents === null ? 'rythme' : `rythme · ${money(s.unitCents)} €`}</small>
					{#if s.breakage && s.breakage.pieces >= 20}<small title="Pièces ratées au montage (bulle, coupe…) sur {s.breakage.pieces} sorties">casse {Math.round(s.breakage.rate * 1000) / 10} %</small>{/if}
				</div>
				<div class="left" class:warn={s.low && !s.out} class:bad={s.out}>{lasts(s)}{#if s.reorder && !s.low}<br /><small class="warn">sous le seuil : à racheter</small>{/if}</div>
				<form method="POST" action="?/restock" use:enhance class="add">
					<input type="hidden" name="id" value={s.id} />
					{#if s.pack_size > 1}
						<!-- Acheté par lots : on compte en lots (à l'unité : « Stock compté » dans Modifier). -->
						<input type="hidden" name="unit" value="pack" />
						<input name="quantity" type="number" min="1" placeholder="+ lots" required aria-label="Lots de {s.pack_size} ajoutés" title="Lots de {s.pack_size}" />
					{:else}
						<input name="quantity" type="number" min="1" placeholder="+ Qté" required aria-label="Quantité ajoutée" />
					{/if}
					<button>Ajouter</button>
				</form>
				<details>
					<summary>Historique</summary>
					{#if data.journal[s.id]?.length}
						<ul class="journal">
							{#each data.journal[s.id] as m (m.id)}
								<li>
									<time>{when(m.at)}</time>
									<span>
										{#if m.kind === 'print'}Impression · {m.event ?? 'événement supprimé'}{m.sheets ? ` (${m.sheets} planche${m.sheets > 1 ? 's' : ''})` : ''}
										{:else if m.kind === 'count'}Inventaire
										{:else}{m.delta > 0 ? 'Réassort' : 'Retrait'}{/if}
									</span>
									<strong class:good={m.delta > 0}>{signed(m.delta)}</strong>
									{#if m.kind === 'restock'}
										<form method="POST" action="?/undo" use:enhance>
											<input type="hidden" name="move" value={m.id} />
											<button class="link" onclick={(e) => !confirm(`Annuler ce ${m.delta > 0 ? 'réassort' : 'retrait'} de ${Math.abs(m.delta)} ?`) && e.preventDefault()}>Annuler</button>
										</form>
									{/if}
								</li>
							{/each}
						</ul>
					{:else}
						<p class="muted" style="margin: 8px 0 0">Rien pour l’instant.</p>
					{/if}
				</details>
				<details>
					<summary>Modifier</summary>
					<form method="POST" action="?/update" use:enhance={keep} class="stack edit">
						<input type="hidden" name="id" value={s.id} />
						<div class="row">
							<label style="flex: 2; min-width: 200px">Nom <input name="name" value={s.name} required /></label>
							<label style="flex: 1; min-width: 160px">
								Consommée
								<select name="per" value={s.per}>
									<option value="piece">une par pièce</option>
									<option value="sheet">une par planche</option>
								</select>
							</label>
							<label style="flex: 1; min-width: 140px">Stock compté <input name="stock" type="number" min="0" value={s.stock ?? ''} placeholder="à compter" /></label>
						</div>
						<div class="row">
							<label style="flex: 1; min-width: 140px">Prix d’achat (€) <input name="pack_price" inputmode="decimal" value={s.pack_cents === null ? '' : money(s.pack_cents)} placeholder="ex. 12,90" /></label>
							<label style="flex: 1; min-width: 140px">pour (quantité) <input name="pack_size" type="number" min="1" value={s.pack_size} /></label>
							<label style="flex: 1; min-width: 140px">Racheter sous <input name="reorder_at" type="number" min="0" value={s.reorder_at ?? ''} placeholder="pas de seuil" /></label>
						</div>
						<div class="row">
							<label style="flex: 1; min-width: 160px">Fournisseur <input name="supplier" value={s.supplier ?? ''} placeholder="ex. Badge Maker" /></label>
							<label style="flex: 2; min-width: 200px">Lien de commande <input name="url" type="url" value={s.url ?? ''} placeholder="https://…" /></label>
						</div>
						<fieldset>
							<legend>Sert pour <small>(papier : rien de coché = les formats sans papier attitré)</small></legend>
							{#each data.products as p (p.id)}
								<label class="check" class:off={!p.active}><input type="checkbox" name="products" value={p.id} checked={s.products.some((x) => x.id === p.id)} />{p.name}</label>
							{/each}
						</fieldset>
						<div class="row">
							<button class="primary">Enregistrer</button>
							<button formaction="?/delete" class="danger" onclick={(e) => !confirm(`Supprimer « ${s.name} » ?`) && e.preventDefault()}>Supprimer</button>
						</div>
					</form>
				</details>
			</article>
		{/each}
	</div>
{:else}
	<form method="POST" action="?/defaults" use:enhance class="card stack">
		<h2>Commencer</h2>
		<p class="muted" style="margin: 0">
			Crée une fourniture par format actif (dos aimanté, dos à épingle, attache…) et le papier photo.
			Les stocks restent « à compter » : rien n’est masqué tant que tu ne les as pas saisis.
		</p>
		<div><button class="primary">Créer les fournitures de base</button></div>
	</form>
{/if}

<div class="grid2">
	{#if data.shopping.groups.length}
		<section class="card stack shopping">
			<span class="eyebrow">À racheter</span>
			<p class="muted" style="margin: 0">
				De quoi repasser au-dessus des seuils{data.next?.list ? ` et emporter ce qu’il faut à ${data.next.name}` : ''}, au lot entier.
			</p>
			{#each data.shopping.groups as g (g.supplier)}
				<div>
					<strong>{g.supplier ?? 'Fournisseur non renseigné'}</strong>
					<ul class="pack">
						{#each g.items as i (i.id)}
							<li>
								<span>{#if i.url}<a href={i.url} target="_blank" rel="noopener noreferrer">{i.name}</a>{:else}{i.name}{/if}</span>
								<strong>{i.packSize > 1 ? `${i.packs} × ${i.packSize}` : i.quantity}</strong>
								<em>{i.cents === null ? '—' : euros(i.cents)}</em>
							</li>
						{/each}
					</ul>
				</div>
			{/each}
			<p style="margin: 0">Total : <strong>{euros(data.shopping.total)}</strong>{data.shopping.unpriced ? ' (sans les fournitures sans prix)' : ''}</p>
			<button type="button" onclick={() => window.print()}>Imprimer</button>
		</section>
	{/if}
	{#if data.next}
		<section class="card stack">
			<span class="eyebrow">À emporter · {data.next.name}</span>
			{#if data.next.list}
				<p class="muted" style="margin: 0">
					{#if data.next.list.from.length}
						D’après {data.next.list.from.length > 1 ? 'la moyenne de ' : ''}{data.next.list.from
							.map((e) => `${e.name} (${new Date(e.date).toLocaleDateString('fr-FR', { dateStyle: 'medium' })})`)
							.join(', ')}{data.next.list.items.some((i) => i.preorders) ? ' et les précommandes' : ''}, plus 10 % de marge :
					{:else}
						D’après les précommandes reçues, plus 10 % de marge :
					{/if}
				</p>
				<ul class="pack">
					{#each data.next.list.items as i (i.id)}
						<li>
							<span>{i.name}{#if i.preorders}<small> · dont {i.preorders} précommandée{i.preorders > 1 ? 's' : ''}</small>{/if}</span>
							<strong>{i.need}</strong>
							{#if i.missing}<em class="bad">il en manque {i.missing}</em>{:else if i.missing === 0}<em class="good">en stock</em>{/if}
						</li>
					{/each}
				</ul>
				<button type="button" onclick={() => window.print()}>Imprimer la liste</button>
			{:else}
				<p class="muted" style="margin: 0">La liste se calcule à partir des événements passés et des précommandes : elle apparaîtra après le premier.</p>
			{/if}
		</section>
	{/if}
	{#if data.supplies.length}
		<section class="card stack">
			<span class="eyebrow">Valeur du stock</span>
			<span class="serif big">{euros(Math.round(value))}</span>
			<p class="muted" style="margin: 0">
				Au prix d’achat. Le coût matière de chaque format en découle (page Produits), sauf si tu l’y as saisi à la main.
				{#if unpriced}{unpriced} fourniture{unpriced > 1 ? 's' : ''} sans prix.{/if}
			</p>
		</section>
	{/if}
	<form method="POST" action="?/alert" use:enhance={keep} class="card stack">
		<span class="eyebrow">Alerte</span>
		<label>Prévenir quand il reste moins de (minutes de vente) <input name="minutes" type="number" min="0" max="600" value={data.alertMin} /></label>
		<div><button>Enregistrer</button></div>
	</form>
</div>

<details class="card">
	<summary>Nouvelle fourniture</summary>
	<form method="POST" action="?/create" use:enhance class="stack" style="margin-top: 12px">
		<div class="row">
			<label style="flex: 2; min-width: 200px">Nom <input name="name" required placeholder="Film brillant 50 mm" /></label>
			<label style="flex: 1; min-width: 160px">
				Consommée
				<select name="per">
					<option value="piece">une par pièce</option>
					<option value="sheet">une par planche</option>
				</select>
			</label>
			<label style="flex: 1; min-width: 140px">Stock <input name="stock" type="number" min="0" placeholder="à compter" /></label>
		</div>
		<div class="row">
			<label style="flex: 1; min-width: 140px">Prix d’achat (€) <input name="pack_price" inputmode="decimal" placeholder="ex. 12,90" /></label>
			<label style="flex: 1; min-width: 140px">pour (quantité) <input name="pack_size" type="number" min="1" value="1" /></label>
			<label style="flex: 1; min-width: 140px">Racheter sous <input name="reorder_at" type="number" min="0" placeholder="pas de seuil" /></label>
		</div>
		<div class="row">
			<label style="flex: 1; min-width: 160px">Fournisseur <input name="supplier" placeholder="ex. Badge Maker" /></label>
			<label style="flex: 2; min-width: 200px">Lien de commande <input name="url" type="url" placeholder="https://…" /></label>
		</div>
		<fieldset>
			<legend>Sert pour <small>(papier : rien de coché = les formats sans papier attitré)</small></legend>
			{#each data.products as p (p.id)}
				<label class="check" class:off={!p.active}><input type="checkbox" name="products" value={p.id} />{p.name}</label>
			{/each}
		</fieldset>
		<div><button class="primary">Ajouter</button></div>
	</form>
</details>

<style>
	.alert {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 16px;
		flex-wrap: wrap;
		padding: 14px 18px;
		border-radius: 16px;
		background: var(--warn-soft);
	}
	.alert strong {
		color: var(--warn);
		display: block;
	}
	.alert span {
		font-size: 0.85rem;
	}
	.list {
		padding: 0;
	}
	article {
		display: grid;
		grid-template-columns: minmax(180px, 2fr) 90px 80px minmax(130px, 1.2fr) auto;
		gap: 12px 16px;
		align-items: center;
		padding: 14px 18px;
		border-top: 1px solid var(--line);
	}
	article:first-child {
		border-top: 0;
	}
	@media (max-width: 860px) {
		article {
			grid-template-columns: 1fr 1fr;
		}
	}
	.main,
	.stock,
	.rate {
		display: flex;
		flex-direction: column;
	}
	small {
		color: var(--muted);
		font-size: 0.78rem;
	}
	.stock .serif {
		font: 400 1.4rem var(--serif);
		line-height: 1.1;
	}
	.low .stock .serif {
		color: var(--warn);
	}
	.left {
		font-size: 0.9rem;
	}
	.warn {
		color: var(--warn);
		font-weight: 600;
	}
	.bad {
		color: var(--danger);
		font-weight: 600;
	}
	.good {
		color: var(--ok);
	}
	.add {
		display: flex;
		gap: 6px;
	}
	.add input {
		width: 80px;
		margin: 0;
	}
	details:not(.card) {
		grid-column: 1 / -1;
		min-width: 0;
	}
	summary {
		cursor: pointer;
		font-size: 0.85rem;
		color: var(--accent);
	}
	.journal {
		list-style: none;
		padding: 0;
		margin: 8px 0 0;
		font-size: 0.85rem;
	}
	.journal li {
		display: flex;
		flex-wrap: wrap;
		gap: 4px 12px;
		align-items: center;
		padding: 4px 0;
		border-bottom: 1px solid var(--line);
	}
	.journal time {
		color: var(--muted);
		min-width: 120px;
	}
	.journal span {
		flex: 1;
		min-width: 160px;
	}
	.journal form {
		margin: 0;
	}
	.link {
		background: none;
		border: 0;
		padding: 0;
		min-height: 0;
		color: var(--accent);
		font-size: 0.8rem;
		text-decoration: underline;
		cursor: pointer;
	}
	.edit {
		margin-top: 10px;
		padding: 14px;
		background: var(--sand);
		border-radius: 12px;
	}
	fieldset {
		border: 1px solid var(--line);
		border-radius: 12px;
		display: flex;
		flex-wrap: wrap;
		gap: 4px 16px;
	}
	.check {
		display: flex;
		align-items: center;
		gap: 6px;
		font-weight: 400;
	}
	.check.off {
		opacity: 0.6;
	}
	.grid2 {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
		gap: 16px;
	}
	.big {
		font: 400 1.8rem var(--serif);
	}
	.pack {
		list-style: none;
		padding: 0;
		margin: 0;
	}
	.pack li {
		display: flex;
		gap: 10px;
		align-items: baseline;
		padding: 6px 0;
		border-bottom: 1px solid var(--line);
	}
	.pack li span {
		flex: 1;
	}
	.pack em {
		font-style: normal;
		font-size: 0.8rem;
	}
</style>
