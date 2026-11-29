<script lang="ts">
	import { enhance } from '$app/forms';
	import { onMount } from 'svelte';
	import { beep, enableSound, liveEvent } from '#lib/client/live.ts';
	import { euros } from '#lib/pricing.ts';
	import { ORDER_STATUS_LABEL, PAYMENT_LABEL, formatNumber } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let filter = $state<'todo' | 'active' | 'done' | 'all'>('todo');
	let sound = $state(false);
	let open = $state<number | null>(null);

	const methods = $derived(data.event.payment_methods.split(',') as ('cash' | 'sumup')[]);
	const FILTERS = {
		todo: { label: 'À encaisser', test: (s: string) => s === 'pending' },
		active: { label: 'Payées', test: (s: string) => ['paid', 'printing', 'printed'].includes(s) },
		done: { label: 'Remises', test: (s: string) => s === 'delivered' },
		all: { label: 'Toutes', test: () => true }
	};
	type FilterKey = keyof typeof FILTERS;
	const keys = Object.keys(FILTERS) as FilterKey[];
	const shown = $derived(data.orders.filter((o) => FILTERS[filter].test(o.status)));
	const count = (k: FilterKey) => data.orders.filter((o) => FILTERS[k].test(o.status)).length;

	onMount(() => liveEvent(data.event.id, () => sound && beep()));

	function confirmCancel(e: MouseEvent, n: number) {
		if (!confirm(`Annuler la commande #${formatNumber(n)} ?`)) e.preventDefault();
	}
</script>

<svelte:head><title>Commandes · {data.event.name}</title></svelte:head>

<div class="row" style="justify-content: space-between">
	<div class="row">
		{#each keys as k (k)}
			<button class:primary={filter === k} onclick={() => (filter = k)}>{FILTERS[k].label} ({count(k)})</button>
		{/each}
	</div>
	<button
		disabled={sound}
		onclick={() => {
			enableSound();
			sound = true;
		}}>{sound ? '🔔 Son activé' : '🔕 Activer le son'}</button
	>
</div>

{#if data.event.status !== 'open'}
	<p class="card muted">Les commandes clients sont fermées pour cet événement.</p>
{/if}
{#if form?.error}<p class="error">{form.error}</p>{/if}

{#if !shown.length}
	<p class="muted">Aucune commande ici pour l’instant.</p>
{/if}

<ul class="orders">
	{#each shown as o (o.id)}
		<li class="card">
			<div class="row head">
				<span class="num">#{formatNumber(o.number)}</span>
				<div style="flex: 1; min-width: 140px">
					<strong>{o.first_name}</strong> · {o.magnets} magnet{o.magnets > 1 ? 's' : ''} · <strong>{euros(o.total_cents)}</strong>
					<br />
					<span class="badge {o.status}"
						>{ORDER_STATUS_LABEL[o.status]}{o.payment_method ? ` (${PAYMENT_LABEL[o.payment_method]})` : ''}</span
					>
					<small class="muted">{new Date(o.created_at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}</small>
				</div>
				<form method="POST" use:enhance class="row actions">
					<input type="hidden" name="id" value={o.id} />
					{#if o.status === 'pending'}
						{#each methods as m (m)}
							<button class="ok big" formaction="?/pay" name="method" value={m}>{PAYMENT_LABEL[m]}</button>
						{/each}
					{:else if ['paid', 'printing', 'printed'].includes(o.status)}
						<button class="primary big" formaction="?/deliver">Remise au client</button>
					{/if}
				</form>
			</div>
			<div class="row" style="justify-content: space-between">
				<button class="link" onclick={() => (open = open === o.id ? null : o.id)}
					>{open === o.id ? 'Masquer' : 'Voir'} les photos ({o.photos.length})</button
				>
				{#if ['pending', 'paid'].includes(o.status)}
					<form method="POST" action="?/cancel" use:enhance>
						<input type="hidden" name="id" value={o.id} />
						<button class="danger" onclick={(e) => confirmCancel(e, o.number)}>Annuler</button>
					</form>
				{/if}
			</div>
			{#if open === o.id}
				<div class="photos">
					{#each o.photos as ph, i (i)}
						<figure><img src={ph.url} alt="" loading="lazy" /><figcaption>× {ph.copies}</figcaption></figure>
					{/each}
				</div>
			{/if}
		</li>
	{/each}
</ul>

<style>
	.orders {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		gap: 10px;
	}
	.head {
		align-items: center;
	}
	.num {
		font-size: 2rem;
		font-weight: 800;
		font-variant-numeric: tabular-nums;
		min-width: 90px;
	}
	.actions button {
		min-width: 120px;
	}
	.link {
		border: 0;
		background: none;
		color: var(--accent);
		padding: 0;
		min-height: 32px;
	}
	.photos {
		display: grid;
		gap: 8px;
		grid-template-columns: repeat(auto-fill, minmax(90px, 1fr));
		margin-top: 8px;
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
