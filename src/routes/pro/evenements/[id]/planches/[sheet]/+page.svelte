<script lang="ts">
	import { enhance } from '$app/forms';
	import { onMount } from 'svelte';
	import Magnet, { HEART_MASK } from '#lib/client/Magnet.svelte';
	import { haptic, liveEvent } from '#lib/client/live.ts';
	import { FAIL_REASONS, formatNumber, type FailReason } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	type P = (typeof data.pieces)[number];

	/** Pièce dont on choisit la raison « à refaire ». */
	let picking = $state<number | null>(null);

	const printed = $derived(data.sheet.status === 'printed');
	const live = $derived(data.pieces.filter((p) => p.state !== 'redo'));
	const done = $derived(live.filter((p) => p.state === 'done').length);
	const redo = $derived(data.pieces.filter((p) => p.state === 'redo'));
	const ofOrder = (id: number) => data.pieces.filter((p) => p.orderId === id);
	const time = (t: number | null) => (t ? new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '');

	function orderState(id: number) {
		const mine = ofOrder(id);
		const r = mine.filter((p) => p.state === 'redo').length;
		if (r) return { label: `${r} à refaire`, tone: 'bad' };
		if (mine.every((p) => p.state === 'done')) return { label: 'Montée', tone: 'good' };
		return { label: 'À monter', tone: '' };
	}
	const size = (p: P, s: number) => (p.ratio >= 1 ? { w: s, h: Math.round(s / p.ratio) } : { w: Math.round(s * p.ratio), h: s });

	const submitFx = () => {
		haptic();
		picking = null;
		return async ({ update }: { update: () => Promise<void> }) => update();
	};

	onMount(() => liveEvent(data.event.id));
</script>

<svelte:head><title>Montage · planche n° {data.sheet.id}</title></svelte:head>

<div class="top">
	<div>
		<a class="back" href="/pro/evenements/{data.event.id}/planches">‹ Toutes les planches</a>
		<h2>Planche n° {data.sheet.id} · montage</h2>
		<p class="muted">
			{data.sheet.summary} ·
			{#if printed}imprimée à {time(data.sheet.printed_at)} · touche une pièce quand elle est montée{:else}pas encore imprimée{/if}
		</p>
	</div>
	{#if data.sheet.pdf_path}<a class="btn" href="/pro/planches/{data.sheet.id}" target="_blank">PDF</a>{/if}
</div>

{#if form?.error}<p class="error">{form.error}</p>{/if}

{#each redo as p (p.position)}
	<div class="banner">
		<div>
			<strong>↻ Pièce de la commande {formatNumber(p.number)} à refaire{p.reason ? ` · ${FAIL_REASONS[p.reason]}` : ''}</strong>
			<span>
				{#if p.spare?.status === 'printed'}Refaite sur la planche n° {p.spare.sheet}.
				{:else if p.spare}Elle repart sur la planche n° {p.spare.sheet}, sans être facturée. La commande reste « en impression » jusqu’à ce qu’elle sorte.
				{/if}
			</span>
		</div>
		{#if p.spare?.status === 'filling'}
			<form method="POST" action="?/undo" use:enhance={submitFx}>
				<input type="hidden" name="position" value={p.position} />
				<button>Annuler</button>
			</form>
		{/if}
	</div>
{/each}

<div class="layout">
	<section class="card sheet">
		<div class="a4">
			{#each data.pieces as p (p.position)}
				{#if p.cell}
					<span
						class="cell {p.shape} {p.state}"
						style="left: {p.cell.left}%; top: {p.cell.top}%; width: {p.cell.width}%; height: {p.cell.height}%; --mask: {HEART_MASK}"
						title="{formatNumber(p.number)} · {p.name}"
					>
						<img src={p.url} alt="" loading="lazy" />
						{#if p.state !== 'todo'}<i>{p.state === 'done' ? '✓' : '↻'}</i>{/if}
					</span>
				{/if}
			{/each}
		</div>
		<p class="legend"><span class="k done"></span>Montée <span class="k todo"></span>À monter <span class="k redo"></span>À refaire</p>
		<hr />
		<strong class="count">{done} / {live.length} montée{done > 1 ? 's' : ''}</strong>
		<div class="bar"><div style="width: {live.length ? (done / live.length) * 100 : 0}%"></div></div>
	</section>

	<section class="orders">
		{#each data.orders as o (o.id)}
			{@const st = orderState(o.id)}
			<article class="card order">
				<header>
					<span class="num">{formatNumber(o.number)}</span>
					<span class="who">
						<strong>{o.firstName}</strong>
						<small>
							{ofOrder(o.id).filter((p) => p.state === 'done').length}/{ofOrder(o.id).filter((p) => p.state !== 'redo').length} montée(s) sur cette planche
							{#if o.elsewhere}· + {o.elsewhere} sur une autre planche{/if}
						</small>
						<span class="chip {st.tone}">{st.label}</span>
					</span>
				</header>
				<div class="pieces">
					{#each ofOrder(o.id) as p (p.position)}
						{@const s = size(p, 64)}
						<div class="piece {p.state}">
							<form method="POST" action="?/assemble" use:enhance={submitFx}>
								<input type="hidden" name="position" value={p.position} />
								<input type="hidden" name="done" value={p.state === 'done' ? '0' : '1'} />
								<button
									class="thumb"
									disabled={!printed || p.state === 'redo'}
									aria-pressed={p.state === 'done'}
									aria-label={p.state === 'done' ? 'Pièce montée : toucher pour annuler' : 'Marquer la pièce montée'}
								>
									<Magnet shape={p.shape} w={s.w} h={s.h} src={p.url} trim={p.trim} />
									{#if p.state !== 'todo'}<i>{p.state === 'done' ? '✓' : '↻'}</i>{/if}
								</button>
							</form>
							{#if printed && p.state !== 'redo'}
								<button type="button" class="redo-btn" onclick={() => (picking = picking === p.position ? null : p.position)} aria-expanded={picking === p.position}>
									↻ À refaire
								</button>
							{/if}
							{#if p.remake}<small class="muted">refaite</small>{/if}
						</div>
					{/each}
				</div>
				{#each ofOrder(o.id).filter((p) => p.position === picking) as p (p.position)}
					<form method="POST" action="?/redo" use:enhance={submitFx} class="reasons">
						<input type="hidden" name="position" value={p.position} />
						<span>Pourquoi ? La pièce repart seule sur la prochaine planche, offerte.</span>
						<div class="row">
							{#each Object.entries(FAIL_REASONS) as [k, label] (k)}
								<button class="danger" name="reason" value={k as FailReason}>{label}</button>
							{/each}
						</div>
					</form>
				{/each}
			</article>
		{/each}
	</section>
</div>

<style>
	.top {
		display: flex;
		justify-content: space-between;
		align-items: flex-end;
		gap: 12px;
	}
	.top h2 {
		margin: 4px 0;
		font-family: var(--serif);
		font-weight: 400;
	}
	.top p {
		margin: 0;
	}
	.back {
		font-size: 0.85rem;
	}
	.banner {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: 16px;
		padding: 14px 18px;
		border-radius: 16px;
		background: color-mix(in srgb, var(--danger) 12%, var(--surface));
	}
	.banner strong {
		color: var(--danger);
		display: block;
	}
	.banner span {
		font-size: 0.85rem;
	}
	.layout {
		display: grid;
		grid-template-columns: minmax(220px, 340px) minmax(0, 1fr);
		gap: 20px;
		align-items: start;
	}
	@media (max-width: 860px) {
		.layout {
			grid-template-columns: 1fr;
		}
	}
	.sheet {
		position: sticky;
		top: 16px;
	}
	.a4 {
		position: relative;
		width: 100%;
		aspect-ratio: 210 / 297;
		background: #fff;
		border: 1px solid var(--linen);
	}
	.cell {
		position: absolute;
		overflow: hidden;
		border-radius: 2px;
		background: var(--linen);
	}
	.cell.round {
		border-radius: 50%;
	}
	.cell.heart {
		border-radius: 0;
		-webkit-mask: var(--mask) center / 100% 100% no-repeat;
		mask: var(--mask) center / 100% 100% no-repeat;
	}
	.cell img {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.cell.done img {
		opacity: 0.45;
	}
	.cell.redo {
		outline: 2px dashed var(--danger);
		outline-offset: 1px;
		overflow: visible;
	}
	.cell i,
	.thumb i {
		position: absolute;
		inset: 0;
		margin: auto;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		font-style: normal;
		font-weight: 700;
		font-size: 0.8rem;
		color: #fff;
		background: var(--ok);
	}
	.cell.redo i,
	.piece.redo .thumb i {
		background: var(--danger);
	}
	.legend {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
		font-size: 0.8rem;
		color: var(--muted);
	}
	.k {
		width: 10px;
		height: 10px;
		border-radius: 50%;
		margin-left: 8px;
	}
	.k.done {
		background: var(--ok);
		margin-left: 0;
	}
	.k.todo {
		background: var(--linen);
	}
	.k.redo {
		background: var(--danger);
	}
	hr {
		border: 0;
		border-top: 1px solid var(--line);
		width: 100%;
	}
	.count {
		font: 400 1.3rem var(--serif);
	}
	.bar {
		height: 8px;
		background: var(--sand);
		border-radius: 99px;
		overflow: hidden;
		margin-top: 8px;
	}
	.bar div {
		height: 100%;
		background: var(--ok);
	}
	.orders {
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.order header {
		display: flex;
		gap: 16px;
		align-items: flex-start;
	}
	.num {
		font: 400 1.9rem var(--serif);
		line-height: 1;
	}
	.who {
		display: flex;
		flex-direction: column;
		gap: 4px;
		align-items: flex-start;
	}
	.who small {
		color: var(--muted);
		font-size: 0.8rem;
	}
	.chip {
		font-size: 0.75rem;
		padding: 2px 10px;
		border-radius: 99px;
		background: var(--sand);
		color: var(--muted);
	}
	.chip.good {
		background: var(--ok-soft);
		color: var(--ok);
	}
	.chip.bad {
		background: color-mix(in srgb, var(--danger) 12%, var(--surface));
		color: var(--danger);
	}
	.pieces {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		margin-top: 12px;
	}
	.piece {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 4px;
	}
	.thumb {
		position: relative;
		padding: 6px;
		background: var(--sand);
		border: 2px solid transparent;
		border-radius: 12px;
		min-height: 0;
	}
	.piece.done .thumb {
		border-color: var(--ok);
	}
	.piece.done .thumb :global(.magnet) {
		opacity: 0.55;
	}
	.piece.redo .thumb {
		border: 2px dashed var(--danger);
	}
	.redo-btn {
		font-size: 0.72rem;
		padding: 2px 8px;
		min-height: 0;
		background: none;
		border: 0;
		color: var(--danger);
	}
	.reasons {
		margin-top: 12px;
		padding: 12px;
		border-radius: 12px;
		background: var(--sand);
		display: flex;
		flex-direction: column;
		gap: 8px;
		font-size: 0.85rem;
	}
</style>
