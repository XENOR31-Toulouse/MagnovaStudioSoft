<script lang="ts">
	import { enhance } from '$app/forms';
	import { euros } from '#lib/pricing.ts';
	import { KINDS, KIND_LABEL, units } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const keep = () => ({ update }: { update: (o?: { reset?: boolean }) => Promise<void> }) => update({ reset: false });
</script>

<svelte:head><title>Produits · Magnova pro</title></svelte:head>

<h1>Produits et packs</h1>
<p class="muted">
	Les formats (magnets, badges, porte-clés, décapsuleurs) et leurs prix catalogue. Chaque événement reprend ces packs ;
	tu peux y ajuster les prix. Le fond perdu dépend de ta presse ou de ton emporte-pièce.
</p>
{#if form?.error}<p class="error">{form.error}</p>{/if}

{#each data.products as p (p.id)}
	<section class="card stack" class:off={!p.active}>
		<form method="POST" action="?/update" use:enhance={keep} class="row" style="align-items: flex-end">
			<input type="hidden" name="id" value={p.id} />
			<label style="flex: 2; min-width: 180px">Nom <input name="name" value={p.name} required /></label>
			<label class="num">
				Type
				<select name="kind" value={p.kind}>
					{#each KINDS as k (k)}<option value={k}>{KIND_LABEL[k].one}</option>{/each}
				</select>
			</label>
			<label class="num">Largeur (mm) <input name="width_mm" inputmode="decimal" value={p.width_mm} /></label>
			<label class="num">Hauteur (mm) <input name="height_mm" inputmode="decimal" value={p.height_mm} /></label>
			<label class="num">Fond perdu (mm) <input name="bleed_mm" inputmode="decimal" value={p.bleed_mm} /></label>
			<label class="num">
				Forme
				<select name="shape" value={p.shape}>
					<option value="square">Carré</option>
					<option value="rect">Rectangle</option>
					<option value="round">Rond</option>
					<option value="heart">Cœur</option>
				</select>
			</label>
			<label class="num" title="Dos, film, papier, encre : pour la marge dans le bilan et la Saison. Vide : calculé d'après le prix des fournitures.">Coût matière (€/pièce) <input name="cost" inputmode="decimal" value={p.cost_cents === null ? '' : (p.cost_cents / 100).toFixed(2).replace('.', ',')} placeholder={p.autoCost === null ? 'ex. 0,60' : `auto ${(p.autoCost / 100).toFixed(2).replace('.', ',')}`} /></label>
			<label style="display: flex; align-items: center; min-height: 44px"><input type="checkbox" name="active" checked={!!p.active} />Actif</label>
			<button class="primary">Enregistrer</button>
		</form>
		<p class="muted" style="margin: 0">
			{#if p.perSheet}{p.perSheet} par planche A4{:else}<span class="error">Ce format ne tient pas sur une planche A4.</span>{/if}
			{#if p.autoCost !== null}· d’après les fournitures : {euros(Math.round(p.autoCost))} la pièce{#if p.cost_cents !== null} (tu as saisi {euros(p.cost_cents)}){/if}{/if}
		</p>
		<div class="row">
			{#each p.packs as k (k.id)}
				<form method="POST" action="?/deletePack" use:enhance class="pack">
					<input type="hidden" name="id" value={k.id} />
					{units(k.quantity, p.kind)} · {euros(k.price_cents)}
					<button aria-label="Supprimer ce pack" title="Supprimer">×</button>
				</form>
			{/each}
			<form method="POST" action="?/addPack" use:enhance class="row">
				<input type="hidden" name="product_id" value={p.id} />
				<input name="quantity" type="number" min="1" max="100" placeholder="Qté" style="width: 80px" required />
				<input name="price" inputmode="decimal" placeholder="Prix €" style="width: 100px" required />
				<button>+ Pack</button>
			</form>
		</div>
	</section>
{/each}

<form method="POST" action="?/create" class="card stack" use:enhance>
	<h2>Nouveau format</h2>
	<div class="row" style="align-items: flex-end">
		<label style="flex: 2; min-width: 180px">Nom <input name="name" required placeholder="Badge rond 45 mm" /></label>
		<label class="num">
			Type
			<select name="kind">
				{#each KINDS as k (k)}<option value={k}>{KIND_LABEL[k].one}</option>{/each}
			</select>
		</label>
		<label class="num">Largeur (mm) <input name="width_mm" inputmode="decimal" required /></label>
		<label class="num">Hauteur (mm) <input name="height_mm" inputmode="decimal" required /></label>
		<label class="num">Fond perdu (mm) <input name="bleed_mm" inputmode="decimal" value="2" required /></label>
		<label class="num">Coût matière (€/pièce) <input name="cost" inputmode="decimal" placeholder="ex. 0,60" /></label>
		<label class="num">
			Forme
			<select name="shape">
				<option value="square">Carré</option>
				<option value="rect">Rectangle</option>
				<option value="round">Rond</option>
				<option value="heart">Cœur</option>
			</select>
		</label>
		<button class="primary">Ajouter</button>
	</div>
</form>

<style>
	.num {
		flex: 1;
		min-width: 110px;
	}
	.off {
		opacity: 0.6;
	}
	.pack {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		padding: 4px 4px 4px 12px;
		border: 1px solid var(--line);
		border-radius: 999px;
		background: var(--bg);
	}
	.pack button {
		min-height: 30px;
		padding: 0 10px;
		border-radius: 999px;
	}
</style>
