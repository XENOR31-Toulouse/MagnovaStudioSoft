<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import { euros } from '#lib/pricing.ts';
	import { formatNumber } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const MESSAGES: Record<string, [string, string]> = {
		pending: ['Montre ce numéro au stand', 'Tu paies en espèces ou par carte, puis on lance l’impression.'],
		paid: ['Paiement reçu ✓', 'Ta commande attend sa planche d’impression.'],
		printing: ['En impression 🖨️', 'Tes magnets sortent de l’imprimante, encore quelques minutes.'],
		printed: ['Prête, viens la récupérer !', 'Passe au stand avec ce numéro.'],
		delivered: ['Remise ✓', 'Merci et profite bien de tes magnets !'],
		cancelled: ['Commande annulée', 'Passe au stand si c’est une erreur.']
	};
	const msg = $derived(MESSAGES[data.order.status]);
	const live = $derived(!['delivered', 'cancelled'].includes(data.order.status));

	// Statut en direct : on recharge toutes les 5 s tant que la commande n'est pas remise.
	onMount(() => {
		const t = setInterval(() => live && document.visibilityState === 'visible' && invalidateAll(), 5000);
		return () => clearInterval(t);
	});
</script>

<svelte:head><title>Commande {formatNumber(data.order.number)} · {data.event.name}</title></svelte:head>

<main class="wrap stack" style="max-width: 520px; text-align: center">
	<p class="muted">{data.event.name}</p>
	<div class="card stack" class:ready={data.order.status === 'printed'}>
		<p class="muted" style="margin: 0">Commande de {data.order.first_name}</p>
		<p class="number">{formatNumber(data.order.number)}</p>
		<p style="font-size: 1.3rem; margin: 0"><strong>{euros(data.order.total_cents)}</strong></p>
		<h2 style="margin-top: 12px">{msg[0]}</h2>
		<p class="muted">{msg[1]}</p>
	</div>
	{#if data.photos.length}
		<div class="photos">
			{#each data.photos as ph, i (i)}
				<figure><img src={ph.url} alt="" loading="lazy" />{#if ph.copies > 1}<figcaption>× {ph.copies}</figcaption>{/if}</figure>
			{/each}
		</div>
	{/if}
	<p><a href="/e/{data.event.code}">Commander d’autres magnets</a></p>
</main>

<style>
	.number {
		font-size: clamp(4rem, 25vw, 7rem);
		font-weight: 800;
		letter-spacing: 0.04em;
		line-height: 1;
		margin: 0;
		font-variant-numeric: tabular-nums;
	}
	.ready {
		border-color: var(--ok);
		box-shadow: 0 0 0 3px var(--ok);
	}
	.photos {
		display: grid;
		gap: 8px;
		grid-template-columns: repeat(auto-fill, minmax(80px, 1fr));
	}
	figure {
		margin: 0;
		position: relative;
	}
	img {
		width: 100%;
		aspect-ratio: 1;
		object-fit: cover;
		border-radius: 6px;
		display: block;
	}
	figcaption {
		position: absolute;
		right: 4px;
		bottom: 4px;
		background: rgb(0 0 0 / 0.65);
		color: #fff;
		font-size: 0.8rem;
		padding: 0 6px;
		border-radius: 6px;
	}
</style>
