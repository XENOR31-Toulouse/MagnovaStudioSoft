<script lang="ts">
	import { enhance } from '$app/forms';
	import { euros } from '#lib/pricing.ts';
	import { units } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const e = $derived(data.event);
	const base = $derived(`/pro/evenements/${data.event.id}`);
	const today = new Date().toISOString().slice(0, 10);
	const cents = (c: number) => (c / 100).toFixed(2).replace('.', ',');
	// datetime-local attend l'heure locale « 2026-12-06T10:00 ».
	const local = (t: number | null) => (t ? new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 16) : '');
</script>

<svelte:head><title>{e.name} · Magnova pro</title></svelte:head>

{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.saved}<p style="color: var(--ok); font-weight: 600">{form.saved}</p>{/if}

<section class="card row" style="justify-content: space-between">
	<div class="stack" style="flex: 1; min-width: 240px">
		<form method="POST" action="?/status" use:enhance class="row">
			{#if e.status === 'draft'}
				<button class="ok big" name="status" value="open">▶ Ouvrir les commandes</button>
			{:else if e.status === 'open'}
				<button class="big" name="status" value="closed" onclick={(ev) => !confirm('Terminer l’événement ? Les clients ne pourront plus commander.') && ev.preventDefault()}>■ Terminer l’événement</button>
			{:else}
				<button class="big" name="status" value="open">↺ Rouvrir</button>
			{/if}
		</form>
		<div class="stats">
			<div><strong>{data.stats.orders}</strong><span class="muted">commandes payées</span></div>
			<div><strong>{euros(data.stats.revenue)}</strong><span class="muted">chiffre d’affaires</span></div>
			<div><strong>{data.stats.magnets}</strong><span class="muted">pièces</span></div>
			<div><strong>{data.stats.pending}</strong><span class="muted">à encaisser</span></div>
			{#if data.stats.preorders}<div><strong>{data.stats.preorders}</strong><span class="muted">précommandes</span></div>{/if}
		</div>
		<p style="word-break: break-all"><a href={data.clientUrl} target="_blank">{data.clientUrl}</a></p>
		<div class="row">
			<a class="btn primary" href="{base}/affiche.pdf" target="_blank">Affiche A5 (PDF)</a>
			<a class="btn" href="{base}/qr.png" download="qr-{e.code}.png">QR code (PNG)</a>
		</div>
		{#if e.purged_at}<p class="muted">Photos supprimées le {new Date(e.purged_at).toLocaleDateString('fr-FR')} (RGPD).</p>{/if}
	</div>
	<img src="{base}/qr.png" alt="QR code de l’événement" width="180" height="180" />
</section>

<form method="POST" action="?/update" class="card stack" use:enhance={() => ({ update }) => update({ reset: false })}>
	<h2>Réglages de l’événement</h2>
	<div class="row">
		<label style="flex: 2; min-width: 200px">Nom <input name="name" value={e.name} required /></label>
		<label style="flex: 1; min-width: 150px">Date <input type="date" name="date" value={e.date} required /></label>
	</div>
	<label>Message d’accueil <textarea name="welcome" rows="2" maxlength="500">{e.welcome}</textarea></label>
	<fieldset class="row">
		<legend>Paiements acceptés</legend>
		<label><input type="checkbox" name="pay_cash" checked={e.payment_methods.includes('cash')} />Espèces</label>
		<label><input type="checkbox" name="pay_card" checked={e.payment_methods.includes('card')} />Carte au stand</label>
		<label>
			<input type="checkbox" name="pay_stripe" checked={e.payment_methods.includes('stripe')} disabled={!data.stripe} />En ligne (Stripe)
			{#if !data.stripe}<span class="muted">· clé STRIPE_SECRET_KEY à ajouter dans .env</span>{/if}
		</label>
	</fieldset>
	<div class="row">
		<label style="flex: 2; min-width: 220px">
			Lancement de l’impression
			<select name="print_mode" value={e.print_mode}>
				<option value="delay">Délai maximum (recommandé)</option>
				<option value="full">Planche pleine seulement</option>
				<option value="immediate">Immédiat, à chaque paiement</option>
			</select>
		</label>
		<label style="flex: 1; min-width: 140px">Délai (minutes) <input type="number" name="print_delay_min" min="1" max="120" value={e.print_delay_min} /></label>
	</div>
	<p class="muted" style="margin: 0">Délai maximum : la planche part dès qu’elle est pleine, ou N minutes après la première commande payée.</p>
	<div class="row">
		<label style="flex: 1; min-width: 180px">Prix de l’emplacement (€) <input name="stand_fee" inputmode="decimal" value={e.stand_fee_cents === null ? '' : cents(e.stand_fee_cents)} placeholder="0 si offert" /></label>
		<label style="flex: 1; min-width: 180px">Heures de stand <input name="stand_hours" inputmode="decimal" value={e.stand_hours ?? ''} placeholder="ex. 9" /></label>
	</div>
	<p class="muted" style="margin: 0">Pour la marge et les euros par heure de stand, dans le bilan et la page Saison.</p>
	<div><button class="primary">Enregistrer</button></div>
</form>

<form method="POST" action="?/preorder" class="card stack" use:enhance={() => ({ update }) => update({ reset: false })}>
	<h2>Précommandes</h2>
	<p class="muted" style="margin: 0">
		Avant l’ouverture, le lien et le QR code permettent déjà de préparer sa commande chez soi (en Wi-Fi). Rien ne s’imprime
		avant le paiement au stand ; une précommande payée part aussitôt à l’impression.
	</p>
	<div class="row" style="align-items: flex-end">
		<label class="inline" style="flex: 1; min-width: 220px"><input type="checkbox" name="preorder" checked={!!e.preorder} />Accepter les précommandes avant l’ouverture</label>
		<label style="flex: 1; min-width: 220px">Ouverture du stand <input type="datetime-local" name="opens_at" value={local(e.opens_at)} /></label>
		<button class="primary">Enregistrer</button>
	</div>
</form>

<form method="POST" action="?/offered" class="card stack" use:enhance={() => ({ update }) => update({ reset: false })}>
	<h2>Mariage, entreprise : pièces offertes</h2>
	<p class="muted" style="margin: 0">
		Laisse vide pour un marché (les clients paient). Sinon les invités ne passent pas à la caisse : les pièces partent
		à l’impression et un récapitulatif sert à facturer l’hôte.
	</p>
	<div class="row">
		<label style="flex: 2; min-width: 200px">Offert par <input name="offered_by" value={e.offered_by ?? ''} maxlength="60" placeholder="Léa & Tom" /></label>
		<label style="flex: 1; min-width: 140px">Pièces par invité <input name="offered_per_guest" type="number" min="1" max="50" value={e.offered_per_guest ?? ''} placeholder="sans limite" /></label>
		<label style="flex: 1; min-width: 140px">Plafond total <input name="offered_cap" type="number" min="1" value={e.offered_cap ?? ''} placeholder="sans plafond" /></label>
	</div>
	<label class="inline"><input type="checkbox" name="offered_extra" checked={!!e.offered_extra} />Au-delà, l’invité peut en prendre d’autres et les payer au stand</label>
	<label>Texte imprimé sur chaque pièce <input name="caption" value={e.caption ?? ''} maxlength="40" placeholder="Léa & Tom · 12.09.27" /></label>
	<p class="muted" style="margin: 0">Le texte s’imprime en bandeau blanc en bas de la pièce (aussi possible sur un marché, sans pièces offertes).</p>
	<div class="row">
		<button class="primary">Enregistrer</button>
		{#if e.offered_by}<a class="btn" href="{base}/recap.pdf" target="_blank">Récapitulatif pour {e.offered_by} (PDF)</a>{/if}
	</div>
</form>

<form method="POST" action="?/prices" class="card stack" use:enhance={() => ({ update }) => update({ reset: false })}>
	<h2>Produits et prix sur cet événement</h2>
	{#if data.packs.length}
		<table>
			<thead><tr><th>Proposé</th><th>Produit</th><th>Pack</th><th>Prix (€)</th></tr></thead>
			<tbody>
				{#each data.packs as p (p.pack_id)}
					<tr>
						<td><input type="checkbox" name="on_{p.pack_id}" checked={p.price_cents !== null} aria-label="Proposer ce pack" /></td>
						<td>{p.product}</td>
						<td>{units(p.quantity, p.kind)}</td>
						<td><input name="price_{p.pack_id}" inputmode="decimal" value={cents(p.price_cents ?? p.catalog_cents)} style="max-width: 110px" /></td>
					</tr>
				{/each}
			</tbody>
		</table>
		<div><button class="primary">Enregistrer les prix</button></div>
	{:else}
		<p class="muted">Aucun produit actif. <a href="/pro/produits">Ajoute un format</a>.</p>
	{/if}
</form>

<form method="POST" action="?/duplicate" class="card row" style="align-items: flex-end">
	<label style="flex: 2; min-width: 200px">Dupliquer vers un nouvel événement <input name="name" required placeholder="Nom du nouvel événement" /></label>
	<label style="flex: 1; min-width: 150px">Date <input type="date" name="date" required value={today} /></label>
	<button>Dupliquer</button>
</form>

<style>
	.stats {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(120px, 1fr));
		gap: 8px;
	}
	.stats div {
		display: flex;
		flex-direction: column;
		background: var(--bg);
		border-radius: 10px;
		padding: 10px 12px;
	}
	.stats strong {
		font-size: 1.4rem;
	}
	fieldset {
		border: 0;
		padding: 0;
		margin: 0;
	}
	legend {
		font-weight: 600;
		margin-bottom: 4px;
	}
	.inline {
		display: flex;
		align-items: center;
		gap: 6px;
		font-weight: 400;
	}
	fieldset label {
		font-weight: 400;
		display: flex;
		align-items: center;
	}
</style>
