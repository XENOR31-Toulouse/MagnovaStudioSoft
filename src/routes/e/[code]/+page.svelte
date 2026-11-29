<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import Editor from '#lib/client/Editor.svelte';
	import {
		BLUR_DPI,
		defaultCrop,
		loadSource,
		release,
		renderCrop,
		uploadWithProgress,
		withRetry,
		type Crop
	} from '#lib/client/photo.ts';
	import { bestPrice, euros, missingToComplete } from '#lib/pricing.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	// svelte-ignore state_referenced_locally
	const { event, products } = data; // fixe pendant la commande : on ne recharge pas la page

	type Item = {
		key: string;
		file: File;
		productId: number;
		crop: Crop;
		copies: number;
		blob: Blob;
		thumb: string;
		dpi: number;
		uploadId?: string;
	};

	let productId = $state(products[0]?.id ?? 0);
	let items = $state<Item[]>([]);
	let step = $state<'build' | 'recap'>('build');
	let editing = $state<Item | null>(null);
	let busy = $state('');
	let progress = $state(0);
	let error = $state('');
	let firstName = $state('');
	let email = $state('');
	let previous = $state<{ token: string; number: number }[]>([]);

	const product = (id: number) => products.find((p) => p.id === id)!;
	const current = $derived(product(productId));

	// Prix par produit, recalculé à chaque changement : le serveur refait le même calcul.
	const lines = $derived(
		products
			.map((p) => {
				const n = items.filter((i) => i.productId === p.id).reduce((s, i) => s + i.copies, 0);
				const best = n ? bestPrice(n, p.packs) : null;
				return { p, n, best, missing: n && !best ? missingToComplete(n, p.packs) : null };
			})
			.filter((l) => l.n > 0)
	);
	const total = $derived(lines.reduce((s, l) => s + (l.best?.cents ?? 0), 0));
	const count = $derived(lines.reduce((s, l) => s + l.n, 0));
	const valid = $derived(lines.length > 0 && lines.every((l) => l.best));

	const storeKey = `magnova:${event.code}`;
	onMount(() => {
		try {
			previous = JSON.parse(localStorage.getItem(storeKey) ?? '[]');
		} catch {
			/* stockage indisponible */
		}
		return () => items.forEach((i) => URL.revokeObjectURL(i.thumb));
	});

	async function prepare(file: File, crop: Crop, pid: number) {
		const p = product(pid);
		const src = await loadSource(file, crop.rot);
		try {
			return await renderCrop(src, crop, p.target);
		} finally {
			release(src);
		}
	}

	async function addFiles(list: FileList | null) {
		if (!list?.length) return;
		error = '';
		const files = [...list];
		for (const [k, file] of files.entries()) {
			busy = `Préparation des photos… ${k + 1} / ${files.length}`;
			try {
				const crop = defaultCrop();
				const { blob, dpi } = await prepare(file, crop, productId);
				items.push({
					key: crypto.randomUUID(),
					file,
					productId,
					crop,
					copies: 1,
					blob,
					thumb: URL.createObjectURL(blob),
					dpi
				});
			} catch (e: any) {
				error = `${file.name} : ${e.message}`;
			}
		}
		busy = '';
	}

	async function saveCrop(item: Item, crop: Crop) {
		editing = null;
		const { blob, dpi } = await prepare(item.file, crop, item.productId);
		URL.revokeObjectURL(item.thumb);
		Object.assign(item, { crop, blob, dpi, thumb: URL.createObjectURL(blob), uploadId: undefined });
	}

	function duplicate(item: Item) {
		const i = items.indexOf(item);
		items.splice(i + 1, 0, { ...item, key: crypto.randomUUID(), copies: 1, thumb: URL.createObjectURL(item.blob) });
	}

	function remove(item: Item) {
		URL.revokeObjectURL(item.thumb);
		items.splice(items.indexOf(item), 1);
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			// Photo par photo : seules celles pas encore envoyées partent (reprise après coupure).
			const todo = items.filter((i) => !i.uploadId);
			for (const [k, item] of todo.entries()) {
				busy = `Envoi des photos… ${k + 1} / ${todo.length}`;
				const res = await withRetry(() => {
					const form = new FormData();
					form.append('file', item.blob, 'photo.jpg');
					form.append('productId', String(item.productId));
					return uploadWithProgress(`/api/e/${event.code}/upload`, form, (r) => (progress = (k + r) / todo.length));
				});
				item.uploadId = res.id;
			}
			busy = 'Validation de la commande…';
			const res = await withRetry(async () => {
				const r = await fetch(`/api/e/${event.code}/orders`, {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({
						firstName,
						email,
						items: items.map((i) => ({ upload: i.uploadId, productId: i.productId, copies: i.copies }))
					})
				});
				const body = await r.json().catch(() => ({}));
				if (!r.ok) throw Object.assign(new Error(body.message ?? `Erreur ${r.status}`), { status: r.status });
				return body as { token: string; number: number };
			});
			try {
				localStorage.setItem(storeKey, JSON.stringify([res, ...previous].slice(0, 5)));
			} catch {
				/* stockage indisponible */
			}
			await goto(`/e/${event.code}/t/${res.token}`);
		} catch (e: any) {
			error = `${e.message}. Tes photos sont gardées : réessaie.`;
		} finally {
			busy = '';
			progress = 0;
		}
	}

	const size = (p: (typeof products)[number]) =>
		`${p.width_mm} × ${p.height_mm} mm${p.shape === 'round' ? ', rond' : ''}`;
	const packText = (p: (typeof products)[number]) =>
		p.packs.map((k) => `${k.quantity} magnet${k.quantity > 1 ? 's' : ''} ${euros(k.price_cents)}`).join(' · ');
</script>

<svelte:head><title>{event.name} · Magnova</title></svelte:head>

<main class="wrap stack" style="max-width: 640px; padding-bottom: 120px">
	<header>
		<h1>{event.name}</h1>
		{#if event.welcome}<p class="muted" style="white-space: pre-line">{event.welcome}</p>{/if}
	</header>

	{#if previous.length}
		<p class="card">
			Déjà commandé ici :
			{#each previous as o, i (o.token)}{i ? ', ' : ' '}<a href="/e/{event.code}/t/{o.token}">commande n° {String(o.number).padStart(3, '0')}</a>{/each}
		</p>
	{/if}

	{#if event.status !== 'open'}
		<div class="card">
			<h2>{event.status === 'draft' ? 'Les commandes ouvrent bientôt' : 'Les commandes sont terminées'}</h2>
			<p class="muted">{event.status === 'draft' ? 'Reviens au début de l’événement.' : 'Merci et à bientôt !'}</p>
		</div>
	{:else if !products.length}
		<p class="card">Aucun produit n’est proposé pour l’instant.</p>
	{:else if step === 'build'}
		{#if products.length > 1}
			<section class="stack">
				<h2>1. Choisis ton format</h2>
				<div class="grid">
					{#each products as p (p.id)}
						<button type="button" class="choice" class:on={p.id === productId} onclick={() => (productId = p.id)}>
							<strong>{p.name}</strong>
							<span class="muted">{size(p)}</span>
							<span>{packText(p)}</span>
						</button>
					{/each}
				</div>
			</section>
		{:else}
			<p class="card"><strong>{current.name}</strong> · {size(current)}<br /><span class="muted">{packText(current)}</span></p>
		{/if}

		<section class="stack">
			<h2>{products.length > 1 ? '2. ' : ''}Ajoute tes photos</h2>
			<div class="row">
				<label class="btn primary big-label">
					📷 Prendre une photo
					<input type="file" accept="image/*" capture="environment" hidden onchange={(e) => { addFiles(e.currentTarget.files); e.currentTarget.value = ''; }} />
				</label>
				<label class="btn big-label">
					🖼️ Galerie
					<input type="file" accept="image/*" multiple hidden onchange={(e) => { addFiles(e.currentTarget.files); e.currentTarget.value = ''; }} />
				</label>
			</div>

			{#if items.length}
				<p class="muted">Touche une photo pour la recadrer.</p>
				<ul class="photos">
					{#each items as item (item.key)}
						{@const p = product(item.productId)}
						<li class="card">
							<button type="button" class="thumb" onclick={() => (editing = item)} aria-label="Recadrer">
								<img src={item.thumb} alt="" class:round={p.shape === 'round'} style="aspect-ratio: {p.target.w} / {p.target.h}" />
							</button>
							{#if products.length > 1}<small class="muted">{p.name}</small>{/if}
							{#if item.dpi < BLUR_DPI}<small class="warn">⚠️ Un peu floue</small>{/if}
							<div class="row qty">
								<button type="button" aria-label="Moins" disabled={item.copies <= 1} onclick={() => item.copies--}>−</button>
								<span>× {item.copies}</span>
								<button type="button" aria-label="Plus" onclick={() => item.copies++}>+</button>
							</div>
							<div class="row qty">
								<button type="button" onclick={() => duplicate(item)} title="Dupliquer pour un autre recadrage">⧉</button>
								<button type="button" class="danger" onclick={() => remove(item)} aria-label="Supprimer">🗑</button>
							</div>
						</li>
					{/each}
				</ul>
			{/if}
		</section>
	{:else}
		<form class="stack" onsubmit={submit}>
			<h2>Récapitulatif</h2>
			<div class="card">
				<table>
					<tbody>
						{#each lines as l (l.p.id)}
							<tr>
								<td>{l.p.name}<br /><small class="muted">{l.n} magnet{l.n > 1 ? 's' : ''}</small></td>
								<td style="text-align: right">{euros(l.best?.cents ?? 0)}</td>
							</tr>
						{/each}
						<tr><td><strong>Total</strong></td><td style="text-align: right"><strong>{euros(total)}</strong></td></tr>
					</tbody>
				</table>
			</div>
			<label>Prénom <input bind:value={firstName} required maxlength="40" autocomplete="given-name" /></label>
			<label>Email <span class="muted">(facultatif)</span><input type="email" bind:value={email} maxlength="120" autocomplete="email" /></label>
			<p class="muted" style="font-size: 0.85rem">
				Tu paieras au stand, en espèces ou par carte. Tes photos servent uniquement à imprimer ta commande et sont
				supprimées après l’événement. <a href="/confidentialite" target="_blank">Confidentialité</a>
			</p>
			{#if busy}
				<div class="progress" aria-live="polite"><div style="width: {Math.round(progress * 100)}%"></div></div>
				<p class="muted">{busy}</p>
			{/if}
			{#if error}<p class="error">{error}</p>{/if}
			<div class="row">
				<button type="button" disabled={!!busy} onclick={() => (step = 'build')}>← Modifier</button>
				<button class="primary big" style="flex: 1" disabled={!!busy || !firstName.trim()}>Valider la commande</button>
			</div>
		</form>
	{/if}

	{#if step === 'build' && busy}<p class="muted" aria-live="polite">{busy}</p>{/if}
	{#if step === 'build' && error}<p class="error">{error}</p>{/if}
</main>

{#if event.status === 'open' && step === 'build' && count > 0}
	<div class="bar">
		<div>
			<strong>{count} magnet{count > 1 ? 's' : ''} · {euros(total)}</strong>
			{#each lines.filter((l) => l.missing) as l (l.p.id)}
				<br /><small class="warn">Ajoute encore {l.missing} « {l.p.name} » pour compléter un pack</small>
			{/each}
		</div>
		<button class="primary big" disabled={!valid || !!busy} onclick={() => (step = 'recap')}>Continuer</button>
	</div>
{/if}

{#if editing}
	{@const p = product(editing.productId)}
	<Editor
		file={editing.file}
		crop={editing.crop}
		target={p.target}
		shape={p.shape}
		bleedRatio={{ x: p.bleed_mm / (p.width_mm + 2 * p.bleed_mm), y: p.bleed_mm / (p.height_mm + 2 * p.bleed_mm) }}
		onDone={(c) => saveCrop(editing!, c)}
		onCancel={() => (editing = null)}
	/>
{/if}

<style>
	.choice {
		flex-direction: column;
		align-items: flex-start;
		height: auto;
		padding: 12px 14px;
		text-align: left;
		font-weight: 400;
	}
	.choice.on {
		border-color: var(--accent);
		box-shadow: 0 0 0 2px var(--accent);
	}
	.big-label {
		flex: 1 1 200px;
		white-space: nowrap;
		min-height: 56px;
		font-size: 1.05rem;
	}
	.photos {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		gap: 10px;
		grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
	}
	.photos li {
		padding: 8px;
		display: flex;
		flex-direction: column;
		gap: 6px;
	}
	.thumb {
		padding: 0;
		border: 0;
		min-height: 0;
		background: none;
	}
	.thumb img {
		width: 100%;
		display: block;
		border-radius: 6px;
		object-fit: cover;
	}
	.thumb img.round {
		border-radius: 50%;
	}
	.qty {
		justify-content: space-between;
		flex-wrap: nowrap;
	}
	.qty button {
		min-height: 36px;
		padding: 0 12px;
	}
	.warn {
		color: var(--warn);
		font-weight: 600;
	}
	.bar {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		display: flex;
		gap: 12px;
		align-items: center;
		justify-content: space-between;
		padding: 12px 16px calc(12px + env(safe-area-inset-bottom));
		background: var(--surface);
		border-top: 1px solid var(--line);
		box-shadow: 0 -4px 16px rgb(0 0 0 / 0.06);
	}
	.progress {
		height: 10px;
		border-radius: 99px;
		background: var(--line);
		overflow: hidden;
	}
	.progress div {
		height: 100%;
		background: var(--accent);
		transition: width 0.2s;
	}
</style>
