<script lang="ts">
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const STATUS = { draft: 'Pas commencé', open: 'En cours', closed: 'Terminé' } as const;
	const TITLES: Record<string, string> = {
		'': 'Réglages de l’événement',
		commandes: 'En direct',
		planches: 'Planches',
		bilan: 'Bilan de la journée'
	};
	const section = $derived(page.url.pathname.split('/')[4] ?? '');
</script>

<header class="head">
	<div>
		<p class="eyebrow">{data.event.name} · {new Date(data.event.date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
		<h1>{TITLES[section] ?? data.event.name}</h1>
	</div>
	<span class="badge {data.event.status}">{#if data.event.status === 'open'}<i></i>{/if}{STATUS[data.event.status]}</span>
</header>

{@render children()}

<style>
	.head {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 12px;
		flex-wrap: wrap;
	}
	.head .eyebrow {
		margin: 0 0 6px;
	}
	h1 {
		font-size: 2rem;
		margin: 0;
	}
	.badge {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.badge i {
		width: 7px;
		height: 7px;
		border-radius: 50%;
		background: currentColor;
	}
</style>
