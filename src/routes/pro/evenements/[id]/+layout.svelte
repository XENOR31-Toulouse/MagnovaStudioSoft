<script lang="ts">
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();
	const STATUS = { draft: 'Pas commencé', open: 'En cours', closed: 'Terminé' } as const;
	const base = $derived(`/pro/evenements/${data.event.id}`);
	const tabs = $derived([
		[base, 'Événement'],
		[`${base}/commandes`, 'Commandes en direct'],
		[`${base}/planches`, 'Planches']
	]);
</script>

<header class="stack">
	<div class="row" style="justify-content: space-between">
		<h1 style="margin: 0">{data.event.name}</h1>
		<span class="badge {data.event.status}">{STATUS[data.event.status]}</span>
	</div>
	<nav class="row tabs">
		{#each tabs as [href, label] (href)}
			<a {href} class:on={page.url.pathname === href}>{label}</a>
		{/each}
	</nav>
</header>

{@render children()}

<style>
	.tabs a {
		padding: 8px 14px;
		border-radius: 999px;
		border: 1px solid var(--line);
		text-decoration: none;
		color: var(--ink);
		background: var(--surface);
	}
	.tabs a.on {
		background: var(--ink);
		color: #fff;
		border-color: var(--ink);
	}
</style>
