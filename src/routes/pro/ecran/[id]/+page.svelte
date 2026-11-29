<script lang="ts">
	import { onMount } from 'svelte';
	import { chime, enableSound, liveEvent } from '#lib/client/live.ts';
	import { formatNumber } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	let sound = $state(false);
	let fresh = $state<number[]>([]);
	let known: Set<number> | null = null;

	// Un numéro qui vient d'être prêt clignote quelques secondes (et sonne si le son est activé).
	$effect(() => {
		const now = new Set(data.ready);
		if (known) {
			const added = data.ready.filter((n) => !known!.has(n));
			if (added.length) {
				fresh = added;
				if (sound) chime();
				setTimeout(() => (fresh = []), 8000);
			}
		}
		known = now;
	});

	onMount(() => liveEvent(data.event.id));

	function start() {
		enableSound();
		sound = true;
		document.documentElement.requestFullscreen?.().catch(() => {});
	}
</script>

<svelte:head><title>Commandes prêtes · {data.event.name}</title></svelte:head>

<main class="screen">
	<header>
		<span class="mark">Magnova<small>Studio</small></span>
		<span class="event">{data.event.name}</span>
	</header>

	<section class="ready">
		<h1>Prêtes, venez les récupérer</h1>
		{#if data.ready.length}
			<ul>
				{#each data.ready as n (n)}
					<li class:fresh={fresh.includes(n)}>{formatNumber(n)}</li>
				{/each}
			</ul>
		{:else}
			<p class="wait">Les numéros prêts s’affichent ici.</p>
		{/if}
	</section>

	<section class="printing">
		<h2>En impression</h2>
		<p>{data.printing.length ? data.printing.map(formatNumber).join('   ') : '—'}</p>
	</section>

	{#if !sound}
		<button type="button" class="start" onclick={start}>Plein écran et son</button>
	{/if}
</main>

<style>
	:global(body) {
		background: #382729;
	}
	.screen {
		min-height: 100vh;
		display: flex;
		flex-direction: column;
		gap: 4vh;
		padding: 4vh 5vw;
		background: #382729;
		color: #faf7f2;
	}
	header {
		display: flex;
		justify-content: space-between;
		align-items: center;
	}
	.mark {
		display: flex;
		flex-direction: column;
		font: 400 clamp(1.2rem, 2.4vw, 2rem) / 1 var(--serif);
		letter-spacing: 0.22em;
		text-transform: uppercase;
	}
	.mark small {
		font: 500 0.35em var(--sans);
		letter-spacing: 0.4em;
		color: #b9a9a4;
		margin-top: 0.6em;
	}
	.event {
		font: 400 clamp(1rem, 2vw, 1.6rem) var(--serif);
		color: #cdbfba;
	}
	h1 {
		font: 400 clamp(1.8rem, 4.5vw, 3.6rem) var(--serif);
		font-style: italic;
		color: #e6bd9e;
		margin: 0 0 3vh;
	}
	.ready {
		flex: 1;
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 2.5vw;
	}
	li {
		font: 400 clamp(3.5rem, 11vw, 9rem) / 1 var(--serif);
		font-variant-numeric: lining-nums;
		padding: 0.15em 0.35em;
		border-radius: 0.2em;
		background: #4c3437;
	}
	li.fresh {
		background: #faf7f2;
		color: #382729;
		animation: pop 0.6s ease-out 3;
	}
	@keyframes pop {
		50% {
			transform: scale(1.06);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		li.fresh {
			animation: none;
		}
	}
	.wait {
		font-size: clamp(1.2rem, 2.5vw, 2rem);
		color: #b9a9a4;
	}
	.printing {
		border-top: 1px solid rgb(255 255 255 / 0.12);
		padding-top: 2.5vh;
	}
	h2 {
		font: 500 clamp(0.8rem, 1.4vw, 1.1rem) var(--sans);
		letter-spacing: 0.14em;
		text-transform: uppercase;
		color: #b9a9a4;
		margin: 0 0 1vh;
	}
	.printing p {
		font: 400 clamp(1.6rem, 4vw, 3rem) var(--serif);
		white-space: pre-wrap;
		margin: 0;
		color: #cdbfba;
	}
	.start {
		position: fixed;
		right: 20px;
		bottom: 20px;
		background: #4c3437;
		border-color: transparent;
		color: #faf7f2;
	}
</style>
