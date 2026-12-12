<script lang="ts">
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
</script>

<main class="wrap stack legal">
	{@render children()}
	<nav class="muted">
		<a href="/mentions-legales">Mentions légales</a> · <a href="/cgv">Conditions générales de vente</a> ·
		<a href="/confidentialite">Confidentialité</a>
	</nav>
</main>

<style>
	.legal {
		max-width: 680px;
		padding-bottom: 48px;
		line-height: 1.55;
	}
	.legal :global(h2) {
		margin-bottom: 0;
	}
	.legal :global(.todo) {
		background: var(--warn-soft);
		color: var(--warn);
		padding: 0 4px;
		border-radius: 4px;
		font-weight: 600;
	}
	nav {
		margin-top: 24px;
		font-size: 0.9rem;
	}
</style>
