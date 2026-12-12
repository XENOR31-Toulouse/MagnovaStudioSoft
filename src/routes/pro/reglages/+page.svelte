<script lang="ts">
	import { enhance } from '$app/forms';
	import { invalidateAll } from '$app/navigation';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let show = $state(false);
	const s = $derived(data.settings);
	const config = $derived(
		JSON.stringify({ server: data.serverUrl, token: data.agentToken, printer: 'EPSON L8050 Series' }, null, 2)
	);
</script>

<svelte:head><title>Réglages · Magnova pro</title></svelte:head>

<h1>Réglages</h1>
{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if form?.saved}<p style="color: var(--ok); font-weight: 600">{form.saved}</p>{/if}

<form method="POST" action="?/save" class="card stack" use:enhance={() => ({ update }) => update({ reset: false })}>
	<h2>Planches d’impression</h2>
	<div class="row">
		<label style="flex: 1; min-width: 150px">Marge de la page (mm) <input name="margin_mm" inputmode="decimal" value={s.margin_mm} /></label>
		<label style="flex: 1; min-width: 150px">Espacement entre les photos (mm) <input name="spacing_mm" inputmode="decimal" value={s.spacing_mm} /></label>
	</div>
	<label style="display: flex; align-items: center"><input type="checkbox" name="crop_marks" checked={s.crop_marks} />Traits de coupe</label>
	<p class="muted" style="margin: 0">
		L’Epson L8050 sait imprimer sans marge, mais garde quelques mm pour les traits de coupe.
		<a href="/pro/calibration.pdf" target="_blank">Page de calibration (règle de 100 mm)</a>
	</p>
	<h2>Photos</h2>
	<label style="max-width: 300px">Suppression des photos après la fin de l’événement (jours) <input type="number" name="retention_days" min="1" max="90" value={s.retention_days} /></label>
	<div><button class="primary">Enregistrer</button></div>
</form>

<form method="POST" action="?/legal" class="card stack" id="legal" use:enhance={() => ({ update }) => update({ reset: false })}>
	<h2>Informations légales</h2>
	<p class="muted" style="margin: 0">
		Affichées dans les <a href="/mentions-legales" target="_blank">mentions légales</a>, les
		<a href="/cgv" target="_blank">CGV</a> et la page <a href="/confidentialite" target="_blank">Confidentialité</a>,
		obligatoires dès qu’on vend, a fortiori en ligne. Les champs marqués * sont requis.
	</p>
	<div class="legal-grid">
		{#each data.legalFields as f (f.key)}
			<label>
				{f.label}{f.required ? ' *' : ''}
				<input name={f.key} value={data.legal[f.key]} maxlength="300" placeholder={f.hint} />
			</label>
		{/each}
	</div>
	<div><button class="primary">Enregistrer</button></div>
</form>

<section class="card stack" id="sauvegarde">
	<h2>Sauvegarde</h2>
	<p class="muted" style="margin: 0">
		Le serveur garde une copie de la base chaque jour, mais sur lui-même : s’il est perdu, elles partent avec.
		Télécharge une copie après chaque événement et range-la ailleurs (PC, clé USB, cloud). Elle contient les commandes,
		les prénoms et emails des clients, les réglages et les fournitures (pas les photos, qui sont temporaires).
	</p>
	<p style="margin: 0">
		{#if data.lastBackup}
			Dernière copie téléchargée le
			{new Date(data.lastBackup).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' })}.
		{:else}
			<strong>Aucune copie téléchargée pour l’instant.</strong>
		{/if}
	</p>
	<div><a class="btn primary" href="/pro/sauvegarde.db" download onclick={() => setTimeout(invalidateAll, 1500)}>Télécharger une copie de la base</a></div>
</section>

<section class="card stack">
	<h2>Agent d’impression</h2>
	<p class="muted" style="margin: 0">
		Copie cette configuration dans <code>agent/config.json</code> sur le PC du stand. Le nom de l’imprimante doit être
		exactement celui de Windows (Paramètres → Imprimantes).
	</p>
	{#if show}
		<pre>{config}</pre>
	{:else}
		<div><button onclick={() => (show = true)}>Afficher la configuration (contient le jeton)</button></div>
	{/if}
	<form method="POST" action="?/regenerate" use:enhance>
		<button class="danger" onclick={(e) => !confirm('Créer un nouveau jeton ? L’agent actuel sera déconnecté.') && e.preventDefault()}>Créer un nouveau jeton</button>
	</form>
</section>

<style>
	.legal-grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
		gap: 12px;
	}
	pre {
		background: var(--bg);
		padding: 12px;
		border-radius: 10px;
		overflow-x: auto;
		user-select: all;
	}
</style>
