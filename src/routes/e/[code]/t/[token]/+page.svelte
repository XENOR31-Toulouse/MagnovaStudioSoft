<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { onMount } from 'svelte';
	import Brand from '#lib/client/Brand.svelte';
	import Magnet from '#lib/client/Magnet.svelte';
	import { euros } from '#lib/pricing.ts';
	import { PAYMENT_LABEL, formatNumber } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	const o = $derived(data.order);
	const live = $derived(!['delivered', 'cancelled'].includes(o.status));
	const ready = $derived(o.status === 'printed');

	const time = (t: number | null) => (t ? new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '');
	// Index de l'étape en cours dans la frise (0 envoyée, 1 paiement, 2 impression, 3 prête).
	const RANK = { pending: 1, paid: 2, printing: 2, printed: 3, delivered: 4, cancelled: -1 } as const;
	const rank = $derived(RANK[o.status]);

	// Étapes du suivi : faites, en cours, à venir.
	const timeline = $derived([
		{ label: 'Commande envoyée', sub: time(o.created_at) },
		{
			label:
				rank >= 2
					? o.offered_cents >= o.total_cents && data.event.offeredBy
						? `Offerte par ${data.event.offeredBy}`
						: `Payée${o.payment_method ? ` · ${PAYMENT_LABEL[o.payment_method]}` : ''}`
					: o.payOnline
						? 'Paiement'
						: 'Paiement au stand',
			sub: rank >= 2 ? time(o.paid_at) : o.payOnline ? 'En ligne ci-dessus, ou au stand' : 'Montre ton numéro, en espèces ou par carte'
		},
		{
			label: 'Impression',
			sub:
				rank > 2
					? 'Terminée'
					: o.status === 'printing' || data.sheet?.status === 'ready'
						? 'Ta commande sort de l’imprimante'
						: data.sheet?.etaMin
							? `Ta planche part dans ~ ${data.sheet.etaMin} min`
							: rank === 2
								? 'Ta planche part dès qu’elle est pleine'
								: 'Après le paiement'
		},
		{ label: o.status === 'delivered' ? 'Remise, merci !' : 'Prête, viens la récupérer', sub: o.status === 'delivered' ? time(o.delivered_at) : ready ? 'Passe au stand avec ce numéro' : 'On te prévient' }
	]);
	const stateOf = (i: number) => (rank > i ? 'done' : rank === i ? 'now' : 'todo');

	// « Me prévenir » : vibration + notification quand la commande passe à « prête ».
	const notifyKey = $derived(`magnova:notify:${data.event.code}:${o.number}`);
	let notify = $state(false);
	let notifyNote = $state('');
	let lastStatus = '';

	function toggleNotify() {
		notify = !notify;
		notifyNote = '';
		try {
			localStorage.setItem(notifyKey, notify ? '1' : '');
		} catch {
			/* stockage indisponible */
		}
		if (notify && 'Notification' in window && Notification.permission === 'default') {
			Notification.requestPermission().then((p) => {
				if (p === 'denied') notifyNote = 'Notifications refusées : garde cette page ouverte, le téléphone vibrera.';
			});
		}
		if (notify) navigator.vibrate?.(60);
	}

	function alertReady() {
		navigator.vibrate?.([300, 120, 300, 120, 300]);
		if ('Notification' in window && Notification.permission === 'granted' && document.visibilityState !== 'visible') {
			new Notification(`Commande n° ${formatNumber(o.number)} prête`, { body: 'Viens la récupérer au stand Magnova.', tag: notifyKey });
		}
	}

	$effect(() => {
		if (lastStatus && lastStatus !== 'printed' && o.status === 'printed' && notify) alertReady();
		lastStatus = o.status;
	});

	onMount(() => {
		try {
			notify = localStorage.getItem(notifyKey) === '1';
		} catch {
			/* stockage indisponible */
		}
		// Statut en direct : toutes les 5 s (aussi en arrière-plan si « me prévenir » est actif).
		const t = setInterval(() => live && (notify || document.visibilityState === 'visible') && invalidateAll(), 5000);
		return () => clearInterval(t);
	});
</script>

<svelte:head><title>Commande {formatNumber(o.number)} · {data.event.name}</title></svelte:head>

<main class="wrap page stack">
	<Brand chip={data.event.name} />

	<section class="ticket" class:ready class:cancelled={o.status === 'cancelled'}>
		<p class="eyebrow">{ready ? 'Prête, viens la récupérer !' : o.status === 'cancelled' ? 'Commande annulée' : o.preorder && o.status === 'pending' ? 'Ta précommande' : 'Ton numéro'}</p>
		<p class="number">{formatNumber(o.number)}</p>
		<p class="who">
			{o.first_name} · {o.summary} ·
			{#if o.offered_cents && data.event.offeredBy}{o.offered_cents >= o.total_cents ? `offert par ${data.event.offeredBy}` : `${euros(o.total_cents - o.offered_cents)} à payer (le reste est offert)`}{:else}{euros(o.total_cents)}{/if}
		</p>
		<p class="muted small">
			{o.status === 'pending'
				? o.preorder
					? 'Le jour J, montre ce numéro au stand et paie : on l’imprime aussitôt. Garde cette page (ou fais une capture).'
					: o.payOnline
						? 'Paie en ligne maintenant, ou montre ce numéro au stand'
						: 'Montre ce numéro au stand pour payer'
				: o.status === 'cancelled'
					? 'Passe au stand si c’est une erreur'
					: 'Montre ce numéro au stand'}
		</p>
		{#if o.payOnline}
			<form method="POST" action="?/pay" class="pay">
				<button class="primary big">Payer en ligne · {euros(o.total_cents - o.offered_cents)}</button>
				<span class="muted small">Carte, Apple Pay ou Google Pay, paiement sécurisé par Stripe</span>
			</form>
		{/if}
		{#if form?.error}<p class="error">{form.error}</p>{/if}
	</section>

	{#if o.status !== 'cancelled'}
		<ol class="timeline">
			{#each timeline as step, i (i)}
				{@const st = stateOf(i)}
				<li class={st}>
					<span class="dot" aria-hidden="true">{st === 'done' ? '✓' : ''}</span>
					<div>
						<strong>{step.label}</strong>
						<span class="sub">{step.sub}</span>
						{#if i === 2 && st === 'now' && data.sheet && data.sheet.status === 'filling'}
							<span class="fill"><span style="width: {Math.round(data.sheet.fill * 100)}%"></span></span>
							<span class="sub">Planche en cours remplie à {Math.round(data.sheet.fill * 100)} % ({data.sheet.magnets} photo{data.sheet.magnets > 1 ? 's' : ''})</span>
						{/if}
					</div>
				</li>
			{/each}
		</ol>

		{#if live}
			<button type="button" class="notify" onclick={toggleNotify} aria-pressed={notify}>
				<span>
					<strong>Me prévenir quand c’est prêt</strong>
					<span class="muted small">Vibration et notification sur ce téléphone</span>
				</span>
				<span class="switch" class:on={notify} aria-hidden="true"><i></i></span>
			</button>
			{#if notifyNote}<p class="muted small">{notifyNote}</p>{/if}
		{/if}
	{/if}

	{#if data.photos.length}
		<p class="eyebrow">Tes photos</p>
		<div class="photos">
			{#each data.photos as ph, i (i)}
				{@const w = ph.ratio >= 1 ? 64 : Math.round(64 * ph.ratio)}
				{@const h = ph.ratio >= 1 ? Math.round(64 / ph.ratio) : 64}
				<span class="ph">
					<Magnet shape={ph.shape} {w} {h} src={ph.url} trim={ph.trim} />
					{#if ph.copies > 1}<span class="copies">× {ph.copies}</span>{/if}
				</span>
			{/each}
		</div>
	{/if}

	<p class="center"><a href="/e/{data.event.code}">Commander à nouveau</a></p>
</main>

<style>
	.page {
		max-width: 520px;
		padding-bottom: 40px;
	}
	.ticket {
		text-align: center;
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: 24px;
		padding: 22px 16px 18px;
	}
	.pay {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-top: 14px;
	}
	.ticket .eyebrow {
		margin: 0;
	}
	.ticket.ready {
		border-color: var(--ok);
		box-shadow: 0 0 0 3px var(--ok-soft);
	}
	.ticket.ready .eyebrow {
		color: var(--ok);
		font-weight: 600;
	}
	.ticket.cancelled .number {
		color: var(--muted);
		text-decoration: line-through;
	}
	.number {
		font: 400 clamp(4.5rem, 26vw, 6.5rem) / 1 var(--serif);
		color: var(--accent);
		margin: 8px 0 10px;
		font-variant-numeric: lining-nums;
	}
	.who {
		margin: 0;
		font-weight: 500;
	}
	.small {
		font-size: 0.8rem;
	}
	.ticket .small {
		margin: 4px 0 0;
	}
	.timeline {
		list-style: none;
		padding: 4px 0 0;
		margin: 0;
	}
	.timeline li {
		position: relative;
		display: flex;
		gap: 14px;
		padding-bottom: 18px;
	}
	.timeline li:not(:last-child)::before {
		content: '';
		position: absolute;
		left: 10px;
		top: 24px;
		bottom: 2px;
		width: 2px;
		background: var(--linen);
	}
	.timeline li.done:not(:last-child)::before {
		background: var(--accent);
	}
	.dot {
		flex: none;
		width: 22px;
		height: 22px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		font-size: 0.7rem;
		color: #fff;
		border: 2px solid var(--linen);
		background: var(--bg);
	}
	.done .dot {
		background: var(--accent);
		border-color: var(--accent);
	}
	.now .dot {
		border: 6px solid var(--accent-soft);
		background: var(--accent);
		box-shadow: 0 0 0 0 var(--accent-soft);
		animation: pulse 1.6s infinite;
	}
	@keyframes pulse {
		50% {
			box-shadow: 0 0 0 6px transparent;
		}
		0% {
			box-shadow: 0 0 0 0 rgb(112 61 72 / 0.35);
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.now .dot {
			animation: none;
		}
	}
	.timeline div {
		display: flex;
		flex-direction: column;
		gap: 2px;
		flex: 1;
	}
	.todo strong {
		font-weight: 400;
		color: var(--muted);
	}
	.sub {
		font-size: 0.82rem;
		color: var(--muted);
	}
	.now .sub:first-of-type {
		color: var(--accent);
	}
	.fill {
		display: block;
		height: 6px;
		border-radius: 3px;
		background: var(--linen);
		margin: 8px 0 2px;
		max-width: 260px;
		overflow: hidden;
	}
	.fill span {
		display: block;
		height: 100%;
		background: var(--accent);
	}
	.notify {
		width: 100%;
		justify-content: space-between;
		text-align: left;
		gap: 12px;
		padding: 14px 16px;
		border: 0;
		border-radius: 18px;
		background: var(--sand);
		font-weight: 400;
	}
	.notify > span:first-child {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.switch {
		flex: none;
		width: 50px;
		height: 28px;
		border-radius: 14px;
		background: var(--linen);
		position: relative;
		transition: background-color 0.2s;
	}
	.switch i {
		position: absolute;
		top: 3px;
		left: 3px;
		width: 22px;
		height: 22px;
		border-radius: 50%;
		background: #fff;
		transition: transform 0.2s;
	}
	.switch.on {
		background: var(--accent);
	}
	.switch.on i {
		transform: translateX(22px);
	}
	.photos {
		display: flex;
		flex-wrap: wrap;
		gap: 14px;
	}
	.ph {
		position: relative;
	}
	.copies {
		position: absolute;
		right: -6px;
		bottom: -6px;
		background: var(--ink);
		color: #fff;
		font-size: 0.7rem;
		font-weight: 600;
		padding: 1px 7px;
		border-radius: 999px;
	}
	.center {
		text-align: center;
	}
</style>
