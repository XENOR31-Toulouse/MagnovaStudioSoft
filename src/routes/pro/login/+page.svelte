<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head><title>Connexion · Magnova pro</title></svelte:head>

<main class="wrap" style="max-width: 400px; padding-top: 12vh">
	<form method="POST" class="card stack" use:enhance>
		<h1>Espace pro</h1>
		{#if !data.configured}
			<p class="error">Définis la variable ADMIN_PASSWORD sur le serveur pour pouvoir te connecter.</p>
		{/if}
		<label>Mot de passe <input type="password" name="password" required autocomplete="current-password" /></label>
		{#if form?.error}<p class="error">{form.error}</p>{/if}
		<button class="primary big">Se connecter</button>
	</form>
</main>
