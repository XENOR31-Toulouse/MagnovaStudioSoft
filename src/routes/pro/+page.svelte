<script lang="ts">
	import { enhance } from '$app/forms';
	import { euros } from '#lib/pricing.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const STATUS = { draft: 'Pas commencé', open: 'En cours', closed: 'Terminé' } as const;
	const today = new Date().toISOString().slice(0, 10);
</script>

<svelte:head><title>Événements · Magnova pro</title></svelte:head>

<h1>Événements</h1>

<form method="POST" action="?/create" class="card row" use:enhance style="align-items: flex-end">
	<label style="flex: 2; min-width: 200px">Nouvel événement <input name="name" required placeholder="Marché de Noël de Quincey" /></label>
	<label style="flex: 1; min-width: 150px">Date <input type="date" name="date" required value={today} /></label>
	<button class="primary">Créer</button>
	{#if form?.error}<p class="error" style="width: 100%">{form.error}</p>{/if}
</form>

{#if data.events.length}
	<div class="grid">
		{#each data.events as e (e.id)}
			<a class="card event" href="/pro/evenements/{e.id}">
				<div class="row" style="justify-content: space-between">
					<strong>{e.name}</strong>
					<span class="badge {e.status}">{STATUS[e.status]}</span>
				</div>
				<span class="muted">{new Date(e.date).toLocaleDateString('fr-FR', { dateStyle: 'full' })}</span>
				<span>{e.orders} commande{e.orders > 1 ? 's' : ''} · {euros(e.revenue)}</span>
			</a>
		{/each}
	</div>
{:else}
	<p class="muted">Aucun événement pour l’instant : crée le premier ci-dessus.</p>
{/if}

<style>
	.event {
		display: flex;
		flex-direction: column;
		gap: 6px;
		color: inherit;
		text-decoration: none;
	}
	.event:hover {
		border-color: var(--accent);
	}
</style>
