<script lang="ts">
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	// Pages sans barre : connexion et écran tourné vers les clients.
	const bare = $derived(page.url.pathname === '/pro/login' || page.url.pathname.startsWith('/pro/ecran/'));
	const event = $derived(page.data.event as { id: number; name: string; date: string; status: string } | undefined);
	const path = $derived(page.url.pathname);
	const base = $derived(event ? `/pro/evenements/${event.id}` : '');

	const eventLinks = $derived(
		event
			? [
					[`${base}/commandes`, 'Direct'],
					[`${base}/planches`, 'Planches'],
					[`${base}/bilan`, 'Bilan'],
					[base, 'Réglages de l’événement']
				]
			: []
	);
	const globalLinks = [
		['/pro', 'Événements'],
		['/pro/saison', 'Saison'],
		['/pro/produits', 'Produits'],
		['/pro/fournitures', 'Fournitures'],
		['/pro/reglages', 'Réglages']
	];

	let now = $state(Date.now());
	let dark = $state(false);
	const agentOk = $derived(data.agentSeen > 0 && now - data.agentSeen < 30_000);
	const ago = $derived(Math.max(0, Math.round((now - data.agentSeen) / 1000)));

	onMount(() => {
		dark = document.documentElement.dataset.theme === 'dark';
		const t = setInterval(() => (now = Date.now()), 5000);
		return () => clearInterval(t);
	});

	function toggleTheme() {
		dark = !dark;
		document.documentElement.dataset.theme = dark ? 'dark' : '';
		try {
			localStorage.setItem('magnova:theme', dark ? 'dark' : 'light');
		} catch {
			/* stockage indisponible */
		}
	}
</script>

{#if bare}
	{@render children()}
{:else}
	<div class="shell">
		<aside>
			<a class="mark" href="/pro"><span>Magnova</span><small>Studio · pro</small></a>

			{#if event}
				<div class="event">
					<span class="eyebrow">Événement</span>
					<strong>{event.name}</strong>
					<span>{new Date(event.date).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' })}</span>
				</div>
				<nav aria-label="Événement">
					{#each eventLinks as [href, label] (href)}
						<a {href} aria-current={path === href || (href !== base && path.startsWith(href + '/')) ? 'page' : undefined}>{label}</a>
					{/each}
					<a href="/pro/ecran/{event.id}" target="_blank">Écran clients ↗</a>
				</nav>
				<hr />
			{/if}

			<nav aria-label="Général">
				{#each globalLinks as [href, label] (href)}
					<a {href} aria-current={(href === '/pro' ? path === '/pro' : path.startsWith(href)) ? 'page' : undefined}>{label}</a>
				{/each}
			</nav>

			<div class="foot">
				<div class="agent" title="L’agent d’impression du PC du stand">
					<i class:on={agentOk}></i>
					<span>
						<strong>{agentOk ? 'Imprimante connectée' : 'Imprimante déconnectée'}</strong>
						<small>{data.agentSeen ? (agentOk ? `vue il y a ${ago} s` : `vue à ${new Date(data.agentSeen).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`) : 'jamais vue'}</small>
					</span>
				</div>
				<div class="tools">
					<button type="button" onclick={toggleTheme} aria-pressed={dark}>{dark ? '☀ Clair' : '☾ Sombre'}</button>
					<form method="POST" action="/pro/logout"><button>Quitter</button></form>
				</div>
			</div>
		</aside>
		<main class="stack">
			{#if data.supplyAlerts.length && !path.startsWith('/pro/fournitures')}
				<a class="supply-alert" href="/pro/fournitures">
					⚠ {data.supplyAlerts
						.map((s) => `${s.name} : ${s.out ? 'épuisé' : `plus que ${s.stock}${s.hoursLeft !== null ? `, ≈ ${s.hoursLeft < 1 ? `${Math.max(5, Math.round(s.hoursLeft * 12) * 5)} min` : `${Math.round(s.hoursLeft)} h`}` : ''}`}`)
						.join(' · ')}
				</a>
			{/if}
			{#if data.legalMissing && !path.startsWith('/pro/reglages')}
				<a class="supply-alert" href="/pro/reglages#legal">
					⚖ Informations légales à compléter ({data.legalMissing}) : elles s’affichent dans les mentions légales et les CGV.
				</a>
			{/if}
			{#if data.backupDue && !path.startsWith('/pro/reglages')}
				<a class="supply-alert" href="/pro/reglages#sauvegarde">
					💾 Pense à télécharger une copie de la base : des commandes ne sont sauvées que sur le serveur.
				</a>
			{/if}
			{@render children()}
		</main>
	</div>
{/if}

<style>
	.shell {
		display: grid;
		grid-template-columns: 232px minmax(0, 1fr);
		min-height: 100vh;
	}
	aside {
		position: sticky;
		top: 0;
		height: 100vh;
		display: flex;
		flex-direction: column;
		gap: 18px;
		padding: 26px 16px 16px;
		background: #382729;
		color: #f3ece6;
		overflow-y: auto;
	}
	main {
		padding: 28px 28px 48px;
		max-width: 1200px;
		width: 100%;
	}
	.supply-alert {
		display: block;
		padding: 10px 16px;
		border-radius: 12px;
		background: var(--warn-soft);
		color: var(--warn);
		font-weight: 600;
		font-size: 0.9rem;
		text-decoration: none;
	}
	.mark {
		display: flex;
		flex-direction: column;
		padding: 0 12px;
		color: #fff;
		text-decoration: none;
		line-height: 1;
	}
	.mark span {
		font: 400 1.15rem var(--serif);
		letter-spacing: 0.22em;
		text-transform: uppercase;
	}
	.mark small {
		font: 500 0.5rem var(--sans);
		letter-spacing: 0.32em;
		text-transform: uppercase;
		color: #b9a9a4;
		margin-top: 6px;
	}
	.event {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 0 12px;
	}
	.event .eyebrow {
		color: #b9a9a4;
		font-size: 0.6rem;
	}
	.event strong {
		font: 400 1.1rem/1.25 var(--serif);
	}
	.event span:last-child {
		font-size: 0.78rem;
		color: #b9a9a4;
	}
	nav {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	nav a {
		padding: 10px 12px;
		border-radius: 10px;
		color: #cdbfba;
		text-decoration: none;
		font-size: 0.92rem;
	}
	nav a:hover {
		background: rgb(255 255 255 / 0.05);
	}
	nav a[aria-current='page'] {
		background: #4c3437;
		color: #fff;
		font-weight: 600;
	}
	hr {
		border: 0;
		border-top: 1px solid rgb(255 255 255 / 0.1);
		margin: 0 12px;
		width: calc(100% - 24px);
	}
	.foot {
		margin-top: auto;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.agent {
		display: flex;
		gap: 10px;
		align-items: flex-start;
		padding: 12px;
		border-radius: 12px;
		background: #4c3437;
	}
	.agent i {
		flex: none;
		width: 9px;
		height: 9px;
		border-radius: 50%;
		margin-top: 5px;
		background: #e07a7a;
	}
	.agent i.on {
		background: #7fb38e;
	}
	.agent span {
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 0.8rem;
	}
	.agent small {
		color: #cdbfba;
	}
	.tools {
		display: flex;
		gap: 8px;
	}
	.tools > * {
		flex: 1;
	}
	.tools button {
		width: 100%;
		min-height: 38px;
		padding: 0 10px;
		background: transparent;
		border-color: rgb(255 255 255 / 0.15);
		color: #f3ece6;
		font-size: 0.82rem;
	}
	/* Téléphone : la barre passe en haut, défilable. */
	@media (max-width: 860px) {
		.shell {
			grid-template-columns: 1fr;
		}
		aside {
			position: static;
			height: auto;
			flex-direction: row;
			flex-wrap: wrap;
			align-items: center;
			gap: 10px;
			padding: 12px;
		}
		.event,
		hr,
		.agent small {
			display: none;
		}
		nav {
			flex-direction: row;
			flex-wrap: wrap;
		}
		nav a {
			padding: 8px 10px;
		}
		.foot {
			margin: 0;
			flex-direction: row;
			flex-wrap: wrap;
			width: 100%;
		}
		main {
			padding: 18px 16px 40px;
		}
	}
</style>
