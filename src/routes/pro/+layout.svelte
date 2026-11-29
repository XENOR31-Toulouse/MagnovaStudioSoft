<script lang="ts">
	import { page } from '$app/state';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
	const links = [
		['/pro', 'Événements'],
		['/pro/produits', 'Produits'],
		['/pro/reglages', 'Réglages']
	];
</script>

{#if page.url.pathname === '/pro/login'}
	{@render children()}
{:else}
	<nav>
		<div class="wrap row">
			<strong>Magnova pro</strong>
			{#each links as [href, label] (href)}
				<a {href} class:on={href === '/pro' ? page.url.pathname === '/pro' || page.url.pathname.startsWith('/pro/evenements') : page.url.pathname.startsWith(href)}>{label}</a>
			{/each}
			<form method="POST" action="/pro/logout" style="margin-left: auto"><button>Déconnexion</button></form>
		</div>
	</nav>
	<main class="wrap stack">{@render children()}</main>
{/if}

<style>
	nav {
		background: var(--surface);
		border-bottom: 1px solid var(--line);
	}
	nav .wrap {
		padding-top: 8px;
		padding-bottom: 8px;
	}
	nav a {
		padding: 8px 10px;
		border-radius: 8px;
		text-decoration: none;
		color: var(--ink);
	}
	nav a.on {
		background: var(--bg);
		font-weight: 700;
	}
</style>
