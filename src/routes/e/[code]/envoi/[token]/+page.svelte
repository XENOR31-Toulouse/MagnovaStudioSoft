<script lang="ts">
	import Brand from '#lib/client/Brand.svelte';
	import { loadSource, release, uploadWithProgress, withRetry } from '#lib/client/photo.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let sent = $state(0);
	let busy = $state('');
	let error = $state('');
	let picker = $state<HTMLInputElement>();

	/** Photo réduite à 2048 px sur le téléphone : l'envoi reste rapide même avec une 4G saturée. */
	async function shrink(file: File) {
		const c = await loadSource(file, 0);
		try {
			const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/jpeg', 0.9));
			if (!blob) throw new Error('Impossible de préparer la photo.');
			return blob;
		} finally {
			release(c);
		}
	}

	async function send(list: FileList | null) {
		if (!list?.length) return;
		error = '';
		const files = [...list];
		for (const [k, file] of files.entries()) {
			busy = `Envoi… ${k + 1} / ${files.length}`;
			try {
				const blob = await shrink(file);
				await withRetry(() => {
					const form = new FormData();
					form.append('file', blob, 'photo.jpg');
					return uploadWithProgress(`/api/e/${data.event.code}/drop/${data.token}`, form, () => {});
				});
				sent++;
			} catch (e: any) {
				error = `${file.name} : ${e.message}`;
				break;
			}
		}
		busy = '';
	}
</script>

<svelte:head><title>Envoyer mes photos · Magnova</title><meta name="robots" content="noindex" /></svelte:head>

<input bind:this={picker} type="file" accept="image/*" multiple hidden onchange={(e) => { send(e.currentTarget.files); e.currentTarget.value = ''; }} />

<main class="wrap page stack">
	<Brand chip={data.event.name} />
	{#if !data.open}
		<h1>Ce lien n’est plus valable.</h1>
		<p class="muted">Demande un nouveau QR code au stand, ou commande toi-même depuis le QR code de l’affiche.</p>
	{:else}
		<h1>Envoie tes photos <em>au stand</em>.</h1>
		<p class="muted">Elles arrivent directement sur la tablette Magnova : on s’occupe du recadrage et de la commande. Rien à payer ici. {data.max} photos au plus.</p>
		{#if sent}<p class="done">✓ {sent} photo{sent > 1 ? 's' : ''} envoyée{sent > 1 ? 's' : ''}. Tu peux en ajouter, ou fermer cette page.</p>{/if}
		{#if busy}<p class="muted" aria-live="polite">{busy}</p>{/if}
		{#if error}<p class="error">{error}</p>{/if}
		<button class="primary big wide" disabled={!!busy} onclick={() => picker?.click()}>{sent ? 'Envoyer d’autres photos' : 'Choisir mes photos'}</button>
		<p class="muted small">Tes photos servent uniquement à l’impression et sont supprimées après l’événement. <a href="/confidentialite" target="_blank">Confidentialité</a></p>
	{/if}
</main>

<style>
	.page {
		max-width: 520px;
		padding-top: 12px;
		padding-bottom: 40px;
	}
	h1 {
		font: 400 2rem/1.15 var(--serif);
		margin: 24px 0 0;
	}
	h1 em {
		color: var(--accent);
	}
	.done {
		background: var(--ok-soft);
		color: var(--ok);
		padding: 12px 16px;
		border-radius: 14px;
		font-weight: 600;
	}
	.small {
		font-size: 0.8rem;
	}
	.wide {
		width: 100%;
	}
</style>
