<script lang="ts">
	import { goto } from '$app/navigation';
	import { onMount } from 'svelte';
	import Brand from '#lib/client/Brand.svelte';
	import Calendar from '#lib/client/Calendar.svelte';
	import Editor from '#lib/client/Editor.svelte';
	import { monthName, yearMonths } from '#lib/calendar.ts';
	import Magnet from '#lib/client/Magnet.svelte';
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
	import { bestPrice, euros, missingToComplete, packNudge } from '#lib/pricing.ts';
	import { KINDS, kindsPhrase, productTitle, units, unitsSummary } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	// svelte-ignore state_referenced_locally
	const { event, products, waitMin, stand } = data; // fixe pendant la commande : on ne recharge pas la page
	type Product = (typeof products)[number];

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
		/** Magnet calendrier : « 2027-01 ». */
		month?: string;
	};

	// Un seul format : on saute l'étape du choix.
	type Step = 'format' | 'photos' | 'recap';
	const steps: Step[] = products.length > 1 ? ['format', 'photos', 'recap'] : ['photos', 'recap'];
	const STEP_LABEL: Record<Step, string> = { format: 'Format', photos: 'Photos', recap: 'Récap' };

	let step = $state<Step>(steps[0]);
	let productId = $state(products[0]?.id ?? 0);
	let items = $state<Item[]>([]);
	let editing = $state<Item | null>(null);
	let busy = $state('');
	let progress = $state(0);
	let error = $state('');
	let firstName = $state('');
	let email = $state('');
	let previous = $state<{ token: string; number: number }[]>([]);
	let picker = $state<HTMLInputElement>();
	let camera = $state<HTMLInputElement>();
	/** Envoi par QR (mode stand) : lien, QR et photos déjà reprises. */
	let drop = $state<{ token: string; qr: string; seen: string[] } | null>(null);

	const product = (id: number) => products.find((p) => p.id === id)!;
	const isCalendar = (p: Product) => p.template === 'calendar';
	const months = yearMonths(event.calendarYear);
	/** Mois proposé pour une nouvelle photo calendrier : le premier pas encore pris (janvier, février…). */
	function nextMonth(pid: number) {
		const used = new Set(items.filter((i) => i.productId === pid).map((i) => i.month));
		return months.find((m) => !used.has(m)) ?? months[0];
	}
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

	// ---- événement offert (mariage, entreprise) : quota de l'invité, compté par téléphone
	let guest = $state('');
	let left = $state<number | null>(null); // pièces encore offertes à cet invité (null = sans limite)
	const pieces = $derived(items.reduce((s, i) => s + i.copies, 0));
	const giftPieces = $derived(event.offeredBy ? (left === null ? pieces : Math.min(pieces, left)) : 0);
	/** Part offerte, comme le calcule le serveur : le prix des premières pièces de la commande. */
	const giftCents = $derived.by(() => {
		if (!giftPieces) return 0;
		if (giftPieces >= pieces) return total;
		let rest = giftPieces;
		const n = new Map<number, number>();
		for (const i of items) {
			const c = Math.min(i.copies, rest);
			rest -= c;
			if (c) n.set(i.productId, (n.get(i.productId) ?? 0) + c);
		}
		let cents = 0;
		for (const [pid, q] of n) {
			const best = bestPrice(q, product(pid).packs);
			if (!best) return Math.round((total * giftPieces) / pieces);
			cents += best.cents;
		}
		return Math.min(total, cents);
	});
	const due = $derived(total - giftCents);
	const tooMany = $derived(!!event.offeredBy && !event.offeredExtra && pieces > giftPieces);
	// « Léa & Tom offrent », « Acme offre ».
	const offerVerb = /&| et /.test(event.offeredBy ?? '') ? 'offrent' : 'offre';
	const countText = $derived(unitsSummary(lines.map((l) => ({ kind: l.p.kind, copies: l.n }))) || '0 photo');
	// Plusieurs types d'objets (magnets, badges…) : rangés par type sur l'écran du choix.
	const kinds = KINDS.filter((k) => products.some((p) => p.kind === k));
	const byKind = [...products].sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
	const valid = $derived(lines.length > 0 && lines.every((l) => l.best));
	// Une commande peut mélanger les formats : les photos sont groupées par format, chacun avec son prix.
	const groups = $derived(
		products
			.filter((p) => p.id === productId || items.some((i) => i.productId === p.id))
			.map((p) => {
				const list = items.filter((i) => i.productId === p.id);
				const line = lines.find((l) => l.p.id === p.id);
				return { p, list, line, nudge: packNudge(line?.n ?? 0, p.packs) };
			})
	);
	const countFor = (pid: number) => items.filter((i) => i.productId === pid).reduce((s, i) => s + i.copies, 0);
	// Précommande : on commande avant l'ouverture, on paie au stand le jour J.
	const canOrder = event.status === 'open' || event.preorder;
	const opensText = event.opensAt
		? new Date(event.opensAt).toLocaleString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).replace(':', ' h ').replace(' h 00', ' h')
		: null;
	const payText = $derived(
		event.preorder ? 'Tu paies au stand le jour J, on imprime aussitôt' :
		event.payOnline
			? 'Paiement en ligne juste après, ou au stand'
			: event.payment.includes('card') && event.payment.includes('cash')
				? 'Espèces ou carte, au stand'
				: event.payment.includes('card')
					? 'Paiement par carte au stand'
					: 'Paiement en espèces au stand'
	);

	const storeKey = `magnova:${event.code}`;
	onMount(() => {
		if (event.offeredBy) {
			try {
				guest = localStorage.getItem('magnova:guest') ?? '';
				if (!guest) localStorage.setItem('magnova:guest', (guest = crypto.randomUUID()));
			} catch {
				guest = crypto.randomUUID(); // navigation privée : quota pour cette visite seulement
			}
			fetch(`/api/e/${event.code}/offert?guest=${encodeURIComponent(stand ? '' : guest)}`)
				.then((r) => r.json())
				.then((r) => (left = r.left))
				.catch(() => {});
		}
		try {
			if (!stand) previous = JSON.parse(localStorage.getItem(storeKey) ?? '[]');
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

	async function addFiles(list: FileList | File[] | null) {
		if (!list?.length) return;
		error = '';
		step = 'photos';
		const files = [...list];
		for (const [k, file] of files.entries()) {
			busy = `Préparation des photos… ${k + 1} / ${files.length}`;
			try {
				const crop = defaultCrop();
				const { blob, dpi } = await prepare(file, crop, productId);
				const month = isCalendar(current) ? nextMonth(productId) : undefined;
				items.push({ key: crypto.randomUUID(), file, productId, crop, copies: 1, blob, thumb: URL.createObjectURL(blob), dpi, month });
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
		editing = null;
		items.splice(items.indexOf(item) + 1, 0, { ...item, key: crypto.randomUUID(), copies: 1, thumb: URL.createObjectURL(item.blob) });
	}

	function less(item: Item) {
		if (item.copies > 1) item.copies--;
		else {
			URL.revokeObjectURL(item.thumb);
			items.splice(items.indexOf(item), 1);
		}
	}

	async function submit(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		// Au stand : le bouton cliqué dit comment le client paie (ou « plus tard »).
		const pay = stand ? ((e.submitter as HTMLButtonElement | null)?.value ?? '') : '';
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
						email: stand ? null : email,
						guest: stand ? null : guest || null,
						...(stand ? { stand: true, pay } : {}),
						items: items.map((i) => ({ upload: i.uploadId, productId: i.productId, copies: i.copies, month: i.month }))
					})
				});
				const body = await r.json().catch(() => ({}));
				if (!r.ok) throw Object.assign(new Error(body.message ?? `Erreur ${r.status}`), { status: r.status });
				return body as { token: string; number: number; eventId?: number };
			});
			if (stand) {
				await goto(`/pro/evenements/${stand.eventId}/commandes?nouvelle=${res.number}`);
				return;
			}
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

	// ---- mode stand : le client envoie ses photos par QR, la tablette les reprend au fil de l'eau
	async function openDrop() {
		error = '';
		const r = await fetch(`/pro/evenements/${stand!.eventId}/drop`, { method: 'POST' });
		if (!r.ok) {
			error = 'Impossible de créer le lien d’envoi.';
			return;
		}
		const { token, qr } = await r.json();
		drop = { token, qr, seen: [] };
	}
	async function pullDrop() {
		if (!drop) return;
		const d = drop;
		const r = await fetch(`/pro/evenements/${stand!.eventId}/drop/${d.token}`);
		if (!r.ok) return;
		const { files } = (await r.json()) as { files: string[] };
		const fresh = files.filter((f) => !d.seen.includes(f));
		if (!fresh.length) return;
		d.seen.push(...fresh);
		const got: File[] = [];
		for (const f of fresh) {
			const b = await fetch(`/pro/evenements/${stand!.eventId}/drop/${d.token}/${f}`);
			if (b.ok) got.push(new File([await b.blob()], f, { type: 'image/jpeg' }));
		}
		await addFiles(got);
	}
	$effect(() => {
		if (!drop) return;
		const t = setInterval(pullDrop, 2500);
		return () => clearInterval(t);
	});

	// Choix du format : aperçus à l'échelle (1,25 px par mm). Ailleurs : la photo remplit la place.
	function previewSize(p: Product, box: number, toScale = false) {
		const fit = box / Math.max(p.width_mm, p.height_mm);
		const k = toScale ? Math.min(1.25, fit) : fit;
		return { w: Math.round(p.width_mm * k), h: Math.round(p.height_mm * k) };
	}
	const trimOf = (p: Product) => ({ x: p.bleed_mm / p.width_mm, y: p.bleed_mm / p.height_mm });
	const dims = (p: Product) =>
		isCalendar(p)
			? `${Math.round(p.width_mm)} mm · ${event.calendarYear}`
			: p.shape === 'round'
				? `${p.width_mm} mm`
				: `${p.width_mm} × ${p.height_mm} mm`;
	const fromPrice = (p: Product) => Math.min(...p.packs.map((k) => k.price_cents));
	const packText = (p: Product) =>
		p.packs.map((k) => `${units(k.quantity, p.kind)} ${euros(k.price_cents)}`).join(' · ');
	const sample = (pid: number) => (items.find((i) => i.productId === pid) ?? items[0])?.thumb ?? null;
	const ordinal = (n: number) => String(n).padStart(3, '0');
</script>

<svelte:head><title>{event.name} · Magnova</title></svelte:head>

{#snippet preview(p: Product, s: { w: number; h: number }, src: string | null, month?: string)}
	{#if isCalendar(p)}<Calendar w={s.w} {src} month={month ?? months[0]} />{:else}<Magnet shape={p.shape} w={s.w} h={s.h} {src} trim={trimOf(p)} caption={event.caption} />{/if}
{/snippet}

{#snippet stepper()}
	<ol class="stepper" aria-label="Étapes">
		{#each steps as s, i (s)}
			<li class:done={steps.indexOf(step) >= i} aria-current={s === step ? 'step' : undefined}>
				<span class="seg"></span>{i + 1}&nbsp;&nbsp;{STEP_LABEL[s]}
			</li>
		{/each}
	</ol>
{/snippet}

<input bind:this={picker} type="file" accept="image/*" multiple hidden onchange={(e) => { addFiles(e.currentTarget.files); e.currentTarget.value = ''; }} />
{#if stand}
	<input bind:this={camera} type="file" accept="image/*" capture="environment" hidden onchange={(e) => { addFiles(e.currentTarget.files); e.currentTarget.value = ''; }} />
{/if}

<main class="wrap page">
	<Brand chip={stand ? 'Commande au stand' : event.name} />
	{#if stand}
		<p class="standbar"><a href="/pro/evenements/{stand.eventId}/commandes">‹ Retour au direct</a><span>Pour un client sans téléphone, sans réseau, ou avec une photo papier.</span></p>
	{/if}

	{#if !canOrder}
		<section class="closed">
			<p class="eyebrow">{event.name}</p>
			<h1>{event.status === 'draft' ? 'Les commandes ouvrent bientôt.' : 'Les commandes sont terminées.'}</h1>
			<p class="muted">{event.status === 'draft' ? 'Reviens au début de l’événement : ce lien restera le même.' : 'Merci, et à bientôt !'}</p>
		</section>
	{:else if !products.length}
		<p class="card">Aucun produit n’est proposé pour l’instant.</p>
	{:else}
		{@render stepper()}

		{#if event.offeredBy && step !== 'recap'}
			<p class="gift">
				<strong>🎁 Offert par {event.offeredBy}</strong>
				<span>
					{#if event.offeredPerGuest}{units(event.offeredPerGuest, kinds[0] ?? 'magnet')} par invité{left !== null ? ` · encore ${left} pour toi` : ''}{:else}tes pièces sont offertes{/if}{event.offeredExtra && event.offeredPerGuest ? ' · au-delà, payant au stand' : ''}
				</span>
			</p>
		{/if}

		{#snippet sources()}
			<div class="sources">
				<button type="button" onclick={() => camera?.click()} disabled={!!busy}><span>📷</span><strong>Prendre la photo</strong><small>avec la tablette, même une photo papier</small></button>
				<button type="button" onclick={() => picker?.click()} disabled={!!busy}><span>🖼</span><strong>Galerie de la tablette</strong><small>clé USB, AirDrop, Bluetooth</small></button>
				<button type="button" onclick={openDrop} disabled={!!busy}><span>▦</span><strong>Le client envoie ses photos</strong><small>un QR code qui ne fait qu’envoyer</small></button>
			</div>
		{/snippet}

		{#if previous.length && step !== 'recap'}
			<p class="previous">
				{event.preorder ? 'Déjà préparé ici :' : 'Déjà commandé ici :'}
				{#each previous as o, i (o.token)}{i ? ', ' : ' '}<a href="/e/{event.code}/t/{o.token}">n° {ordinal(o.number)}</a>{/each}
			</p>
		{/if}

		{#if step === 'format'}
			<section class="stack">
				{#if event.preorder}
					<h1 class="hero">{opensText ? `Le stand ouvre ${opensText}.` : 'Le stand ouvre bientôt.'}<br /><em>Prépare tes {kindsPhrase(kinds)} dès maintenant.</em></h1>
					<p class="muted welcome">Chez toi, en Wi-Fi, c’est plus rapide qu’au marché. Tu paies au stand, on imprime aussitôt. Rien à payer en ligne.</p>
					<ol class="how">
						<li><strong>Maintenant</strong>Choisis et recadre tes photos</li>
						<li><strong>Au stand</strong>Donne ton numéro et paie</li>
						<li><strong>Quelques minutes après</strong>Tes {kindsPhrase(kinds)} sont prêts</li>
					</ol>
				{:else if !stand}
					<h1 class="hero">Vos photos en {kindsPhrase(kinds)},<br /><em>prêts en quelques minutes.</em></h1>
					{#if event.welcome}<p class="muted welcome">{event.welcome}</p>{/if}
					<div class="chips">
						{#if waitMin}<span class="chip live"><i></i>Attente actuelle ~ {waitMin} min</span>{/if}
						<span class="chip">{payText}</span>
					</div>
				{/if}
				<p class="eyebrow">Choisis ton format</p>
				<div class="formats">
					{#each byKind as p (p.id)}
						{@const s = previewSize(p, 84, true)}
						<button type="button" class="format" class:on={p.id === productId} aria-pressed={p.id === productId} onclick={() => (productId = p.id)}>
							<span class="stage">{@render preview(p, s, sample(p.id))}</span>
							<span class="info">
								<span class="fname">{productTitle(p)}</span>
								<span class="muted small">{dims(p)}</span>
								<span class="from">dès {euros(fromPrice(p))}</span>
							</span>
							{#if p.id === productId}<span class="tick" aria-hidden="true">✓</span>{/if}
							{#if countFor(p.id)}<span class="count">{countFor(p.id)} dans ta commande</span>{/if}
						</button>
					{/each}
				</div>
				<p class="muted tiny">Formats à l’échelle les uns par rapport aux autres.</p>
				{#if stand}
					<p class="eyebrow">Puis les photos</p>
					{@render sources()}
				{/if}
			</section>
		{:else if step === 'photos'}
			<section class="stack">
				<h1 class="title">
					{#if steps[0] === 'format'}<button type="button" class="back" onclick={() => (step = 'format')} aria-label="Retour aux formats">‹</button>{/if}
					Tes photos
				</h1>
				{#if steps[0] !== 'format' && event.welcome && !stand}<p class="muted welcome">{event.welcome}</p>{/if}
				{#if stand}{@render sources()}{/if}

				{#each groups as g (g.p.id)}
					<div class="group">
						<div class="ghead">
							<h2>{productTitle(g.p)} <span class="muted">{dims(g.p)}</span></h2>
							{#if g.line}
								<span class="gsum">{units(g.line.n, g.p.kind)}{g.line.best ? ` · ${euros(g.line.best.cents)}` : ''}</span>
							{/if}
						</div>

						{#if g.nudge && !event.offeredBy}
							<div class="nudge">
								<div>
									<strong>1 photo de plus = seulement +{euros(g.nudge.extra)}</strong>
									<span>{units(g.nudge.count, g.p.kind)} pour {euros(g.nudge.total)} au lieu de {euros(g.nudge.without)}</span>
								</div>
								<button type="button" class="primary" onclick={() => { productId = g.p.id; picker?.click(); }}>+ Photo</button>
							</div>
						{/if}

						<ul class="photos">
							{#each g.list as item (item.key)}
								{@const s = previewSize(g.p, 118)}
								<li>
									<button type="button" class="stage" onclick={() => (editing = item)} aria-label="Recadrer cette photo">
										{@render preview(g.p, s, item.thumb, item.month)}
										<span class="edit" aria-hidden="true">✎</span>
										{#if item.dpi < BLUR_DPI}<span class="blur">Un peu floue</span>{/if}
									</button>
									{#if isCalendar(g.p)}
										<select class="month" bind:value={item.month} aria-label="Mois du calendrier">
											{#each months as m (m)}<option value={m}>{monthName(m)} {m.slice(0, 4)}</option>{/each}
										</select>
									{/if}
									<div class="qty">
										<button type="button" onclick={() => less(item)} aria-label={item.copies > 1 ? 'Un exemplaire de moins' : 'Retirer la photo'}>
											{item.copies > 1 ? '−' : '🗑'}
										</button>
										<span>× {item.copies}</span>
										<button type="button" onclick={() => item.copies++} aria-label="Un exemplaire de plus">+</button>
									</div>
								</li>
							{/each}
							<li class="add" class:alone={!g.list.length}>
								<button type="button" onclick={() => { productId = g.p.id; picker?.click(); }} disabled={!!busy}>
									<span class="plus">+</span>
									<strong>{g.list.length ? 'Ajouter des photos' : 'Ajoute tes photos'}</strong>
									<span class="muted small">{productTitle(g.p).toLowerCase()} {dims(g.p)} · appareil ou galerie</span>
								</button>
							</li>
						</ul>
						{#if g.line?.missing}<p class="warn small">Encore {g.line.missing} photo{g.line.missing > 1 ? 's' : ''} pour compléter un pack.</p>{/if}
					</div>
				{/each}

				{#if steps[0] === 'format'}
					<button type="button" class="another" onclick={() => (step = 'format')}>
						<span class="plus">+</span> Ajouter un autre format
						<span class="muted small">{kinds.length > 1 ? 'autre objet, autre forme…' : 'rond, cœur, rectangle…'} dans la même commande</span>
					</button>
				{/if}
				{#if busy}<p class="muted" aria-live="polite">{busy}</p>{/if}
				{#if error}<p class="error">{error}</p>{/if}
			</section>
		{:else}
			<form class="stack" onsubmit={submit}>
				<h1 class="title">
					<button type="button" class="back" onclick={() => (step = 'photos')} aria-label="Retour aux photos" disabled={!!busy}>‹</button>
					Récapitulatif
				</h1>
				<div class="card recap">
					<div class="strip">
						{#each items.slice(0, 6) as item (item.key)}
							{@const p = product(item.productId)}
							{@const s = previewSize(p, 46)}
							{@render preview(p, s, item.thumb, item.month)}
						{/each}
						{#if items.length > 6}<span class="muted small">+ {items.length - 6}</span>{/if}
					</div>
					{#each lines as l (l.p.id)}
						<div class="line">
							<span>{productTitle(l.p)} {dims(l.p)}<br /><small class="muted">{units(l.n, l.p.kind)}</small></span>
							<span>{euros(l.best?.cents ?? 0)}</span>
						</div>
					{/each}
					{#if giftCents}
						<div class="line gift-line"><span>Offert par {event.offeredBy}<br /><small class="muted">{units(giftPieces, kinds[0] ?? 'magnet')}</small></span><span>− {euros(giftCents)}</span></div>
					{/if}
					<div class="line total"><span>{giftCents ? 'À payer au stand' : 'Total'}</span><span>{giftCents && !due ? 'Offert' : euros(due)}</span></div>
				</div>
				{#if stand}
					<label>Prénom du client <input bind:value={firstName} required maxlength="40" autocomplete="off" placeholder="Pour l’appeler quand c’est prêt" /></label>
				{:else}
					<label>Prénom <input bind:value={firstName} required maxlength="40" autocomplete="given-name" placeholder="Pour t’appeler au stand" /></label>
					<label>Email <span class="muted">(facultatif{event.mail ? ', pour recevoir ton ticket et savoir quand c’est prêt' : ''})</span><input type="email" bind:value={email} maxlength="120" autocomplete="email" /></label>
				{/if}
				<p class="muted small" hidden={!!stand}>
					{giftCents && !due ? `Rien à payer : c’est offert par ${event.offeredBy}.` : `${payText}, une fois ta commande validée.`} Tes photos servent uniquement à l’impression et sont supprimées
					après l’événement. En commandant, tu acceptes les <a href="/cgv" target="_blank">conditions de vente</a>.
					<a href="/confidentialite" target="_blank">Confidentialité</a> · <a href="/mentions-legales" target="_blank">Mentions légales</a>
				</p>
				{#if busy}
					<div class="progress" aria-live="polite"><div style="width: {Math.round(progress * 100)}%"></div></div>
					<p class="muted">{busy}</p>
				{/if}
				{#if error}<p class="error">{error}</p>{/if}
				{#if stand}
					<p class="eyebrow">Encaisser {euros(due)}{giftCents ? ` (${euros(giftCents)} offerts)` : ''}</p>
					<div class="paynow">
						{#each event.payment.filter((m) => m === 'cash' || m === 'card') as m (m)}
							<button class="ok big" name="pay" value={m} disabled={!!busy || !firstName.trim()}>{m === 'cash' ? 'Espèces' : 'Carte'}</button>
						{/each}
						<button class="big" name="pay" value="" disabled={!!busy || !firstName.trim()}>Plus tard</button>
					</div>
					<p class="muted small">Payée tout de suite, elle part à l’impression comme les autres. « Plus tard » : elle attend dans « À encaisser » du Direct.</p>
				{:else}
					{#if tooMany}<p class="error">{event.offeredBy} {offerVerb} {left} pièce{(left ?? 0) > 1 ? 's' : ''} : retires-en {pieces - giftPieces}.</p>{/if}
					<button class="primary big wide" disabled={!!busy || !firstName.trim() || tooMany}>{event.preorder ? 'Enregistrer ma précommande' : 'Valider la commande'} · {giftCents && !due ? 'offerte' : euros(due)}</button>
				{/if}
			</form>
		{/if}
	{/if}
</main>

{#if canOrder && products.length && step !== 'recap'}
	<div class="bar">
		{#if step === 'format'}
			<p class="muted small center">{packText(current)}</p>
			{#if countFor(productId)}
				<button class="primary big wide" onclick={() => (step = 'photos')}>Voir mes photos</button>
			{:else}
				<button class="primary big wide" onclick={() => picker?.click()}>
					Ajouter des photos · {productTitle(current).toLowerCase()} {dims(current)}
				</button>
			{/if}
		{:else}
			<div class="sum">
				<span class="muted small">{countText}</span>
				<strong class="serif">{giftCents && !due ? 'Offert' : euros(due)}</strong>
				{#if giftCents && due}<small class="muted">dont {euros(giftCents)} offerts</small>{/if}
				{#if lines.some((l) => l.missing)}<small class="warn">Un pack est incomplet</small>{/if}
			</div>
			<button class="primary big" disabled={!valid || !!busy} onclick={() => (step = 'recap')}>Continuer</button>
		{/if}
	</div>
{/if}

{#if drop}
	<div class="qr-overlay" role="dialog" aria-modal="true" aria-label="Le client envoie ses photos">
		<div class="qr-box">
			<p class="eyebrow">Envoi des photos du client</p>
			<div class="qr">{@html drop.qr}</div>
			<p>Le client scanne ce code et choisit ses photos : elles arrivent ici, en {productTitle(current).toLowerCase()}. Rien à payer en ligne.</p>
			<p class="got">{drop.seen.length ? `✓ ${drop.seen.length} photo${drop.seen.length > 1 ? 's' : ''} reçue${drop.seen.length > 1 ? 's' : ''}` : 'En attente des photos…'}</p>
			<button class="primary big wide" onclick={() => (drop = null)}>{drop.seen.length ? 'Continuer avec ces photos' : 'Fermer'}</button>
		</div>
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
		onDuplicate={() => duplicate(editing!)}
		onCancel={() => (editing = null)}
	/>
{/if}

<style>
	.how {
		list-style: none;
		counter-reset: how;
		margin: 0;
		padding: 16px 18px;
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: 18px;
		display: flex;
		flex-direction: column;
		gap: 12px;
	}
	.how li {
		counter-increment: how;
		display: grid;
		grid-template-columns: 28px 1fr;
		column-gap: 12px;
		font-size: 0.95rem;
	}
	.how li::before {
		content: counter(how);
		grid-row: span 2;
		width: 26px;
		height: 26px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--sand);
		color: var(--muted);
		font-size: 0.8rem;
		font-weight: 700;
	}
	.how li:first-child::before {
		background: var(--accent);
		color: var(--accent-ink);
	}
	.how strong {
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--muted);
	}
	.gift {
		display: flex;
		flex-direction: column;
		gap: 2px;
		margin: 0;
		padding: 12px 16px;
		border-radius: 14px;
		background: var(--ok-soft);
	}
	.gift strong {
		color: var(--ok);
	}
	.gift span {
		font-size: 0.85rem;
	}
	.gift-line {
		color: var(--ok);
	}
	.standbar {
		display: flex;
		gap: 12px;
		flex-wrap: wrap;
		align-items: baseline;
		margin: 4px 0 0;
		font-size: 0.85rem;
		color: var(--muted);
	}
	.sources {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 8px;
	}
	.sources button {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
		text-align: left;
		padding: 12px;
		font-size: 0.85rem;
		background: var(--surface);
		border: 1px solid var(--linen);
		border-radius: 16px;
		color: var(--ink);
	}
	.sources span {
		font-size: 1.3rem;
		color: var(--accent);
	}
	.sources small {
		color: var(--muted);
		font-weight: 400;
		font-size: 0.72rem;
	}
	.paynow {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
		gap: 10px;
	}
	.qr-overlay {
		position: fixed;
		inset: 0;
		z-index: 100;
		display: grid;
		place-items: center;
		padding: 16px;
		background: rgb(56 39 41 / 0.55);
	}
	.qr-box {
		background: var(--bg);
		border-radius: 22px;
		padding: 24px;
		max-width: 380px;
		width: 100%;
		display: flex;
		flex-direction: column;
		gap: 12px;
		text-align: center;
	}
	.qr-box .qr {
		background: #fff;
		border-radius: 14px;
		padding: 12px;
	}
	.qr-box .qr :global(svg) {
		width: 100%;
		height: auto;
		display: block;
	}
	.qr-box .got {
		font-weight: 600;
		color: var(--ok);
		margin: 0;
	}
	.page {
		max-width: 560px;
		padding-bottom: 150px;
	}
	.stepper {
		list-style: none;
		display: flex;
		gap: 8px;
		padding: 0;
		margin: 14px 0 18px;
	}
	.stepper li {
		flex: 1;
		font-size: 0.72rem;
		color: var(--muted);
	}
	.stepper .seg {
		display: block;
		height: 4px;
		border-radius: 2px;
		background: var(--linen);
		margin-bottom: 6px;
	}
	.stepper li.done {
		color: var(--accent);
	}
	.stepper li.done .seg {
		background: var(--accent);
	}
	.stepper li[aria-current] {
		font-weight: 600;
	}
	.hero {
		font-size: clamp(1.75rem, 7.5vw, 2.3rem);
		margin: 0;
	}
	.hero em,
	.closed h1 {
		color: var(--accent);
	}
	.closed {
		padding: 12vh 0;
	}
	.welcome {
		white-space: pre-line;
		margin: 0;
	}
	.title {
		display: flex;
		align-items: baseline;
		gap: 8px;
		font-size: 1.35rem;
		margin: 0;
	}
	.back {
		min-height: 0;
		padding: 0 6px 0 0;
		border: 0;
		background: none;
		font: 400 1.8rem/1 var(--serif);
		color: var(--ink);
	}
	.previous {
		font-size: 0.85rem;
		color: var(--muted);
		margin: 0 0 12px;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		padding: 8px 14px;
		border-radius: 999px;
		background: var(--sand);
		color: var(--muted);
		font-size: 0.78rem;
		font-weight: 500;
	}
	.chip.live {
		background: var(--ok-soft);
		color: var(--ok);
	}
	.chip.live i {
		width: 8px;
		height: 8px;
		border-radius: 50%;
		background: var(--ok);
	}
	.formats {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}
	.format {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: stretch;
		padding: 0;
		min-height: 0;
		overflow: hidden;
		border-radius: var(--radius);
		border: 1px solid var(--line);
		background: var(--surface);
		font-weight: 400;
		text-align: left;
	}
	.format.on {
		border-color: var(--accent);
		box-shadow: inset 0 0 0 1px var(--accent);
	}
	.stage {
		position: relative;
		display: grid;
		place-items: center;
		height: 112px;
		background: var(--sand);
	}
	.info {
		display: flex;
		flex-direction: column;
		padding: 12px 14px 14px;
	}
	.fname {
		font: 400 1.15rem var(--serif);
	}
	.from {
		color: var(--accent);
		font-weight: 600;
		font-size: 0.8rem;
		margin-top: 2px;
	}
	.tick {
		position: absolute;
		top: 10px;
		right: 10px;
		width: 22px;
		height: 22px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: var(--accent);
		color: #fff;
		font-size: 0.75rem;
	}
	.small {
		font-size: 0.8rem;
	}
	.tiny {
		font-size: 0.72rem;
		margin: 0;
	}
	.center {
		text-align: center;
		margin: 0 0 8px;
	}
	.group {
		display: flex;
		flex-direction: column;
		gap: 12px;
		padding-bottom: 8px;
	}
	.group + .group {
		padding-top: 16px;
		border-top: 1px solid var(--line);
	}
	.ghead {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
	}
	.ghead h2 {
		font-size: 1.2rem;
		margin: 0;
	}
	.ghead h2 .muted {
		font: 400 0.78rem var(--sans);
	}
	.gsum {
		font-size: 0.85rem;
		font-weight: 600;
		white-space: nowrap;
	}
	.another {
		flex-direction: column;
		gap: 2px;
		width: 100%;
		min-height: 72px;
		border: 1px dashed var(--accent);
		background: var(--accent-soft);
		color: var(--accent);
		border-radius: var(--radius);
	}
	.another .plus {
		font-size: 1.4rem;
	}
	.count {
		position: absolute;
		top: 10px;
		left: 10px;
		padding: 3px 9px;
		border-radius: 999px;
		background: var(--surface);
		color: var(--accent);
		font-size: 0.68rem;
		font-weight: 600;
	}
	.nudge {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 14px 16px;
		border-radius: 16px;
		background: var(--peach-soft);
	}
	.nudge div {
		display: flex;
		flex-direction: column;
		gap: 2px;
		font-size: 0.9rem;
	}
	.nudge span {
		color: var(--muted);
		font-size: 0.8rem;
	}
	.nudge button {
		min-height: 38px;
		flex: none;
	}
	.photos {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}
	.photos li {
		display: flex;
		flex-direction: column;
		border-radius: var(--radius);
		border: 1px solid var(--line);
		background: var(--surface);
		overflow: hidden;
	}
	.photos .stage {
		height: 150px;
		width: 100%;
		border: 0;
		border-radius: 0;
		padding: 0;
	}
	.edit {
		position: absolute;
		top: 10px;
		right: 10px;
		width: 34px;
		height: 34px;
		border-radius: 50%;
		display: grid;
		place-items: center;
		background: #fff;
		border: 1px solid var(--line);
		font-size: 0.95rem;
	}
	.blur {
		position: absolute;
		top: 12px;
		left: 10px;
		padding: 3px 10px;
		border-radius: 999px;
		font-size: 0.7rem;
		font-weight: 600;
		background: var(--warn-soft);
		color: var(--warn);
	}
	.month {
		display: block;
		width: calc(100% - 20px);
		margin: 10px 10px 0;
		min-height: 38px;
		font-size: 0.9rem;
	}
	.qty {
		display: flex;
		align-items: center;
		justify-content: space-between;
		margin: 10px;
		border-radius: 999px;
		background: var(--sand);
		font-weight: 600;
		font-size: 0.9rem;
	}
	.qty button {
		min-height: 38px;
		width: 44px;
		padding: 0;
		border: 0;
		background: none;
		font-size: 1.1rem;
	}
	.add {
		border-style: dashed !important;
		border-color: var(--muted) !important;
		background: none !important;
	}
	.add.alone {
		grid-column: 1 / -1;
	}
	.add button {
		flex: 1;
		flex-direction: column;
		gap: 4px;
		min-height: 200px;
		border: 0;
		background: none;
		font-weight: 400;
	}
	.add.alone button {
		min-height: 240px;
	}
	.plus {
		font: 400 2.4rem/1 var(--serif);
		color: var(--accent);
	}
	.recap {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.strip {
		display: flex;
		gap: 10px;
		align-items: center;
		flex-wrap: wrap;
		padding-bottom: 6px;
	}
	.line {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		padding-top: 10px;
		border-top: 1px solid var(--line);
	}
	.line.total {
		font: 400 1.25rem var(--serif);
	}
	.bar {
		position: fixed;
		left: 0;
		right: 0;
		bottom: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		align-items: center;
		justify-content: space-between;
		padding: 12px max(16px, calc((100vw - 528px) / 2)) calc(14px + env(safe-area-inset-bottom));
		background: var(--surface);
		border-top: 1px solid var(--line);
	}
	.bar .center {
		width: 100%;
	}
	.wide {
		width: 100%;
	}
	.sum {
		display: flex;
		flex-direction: column;
	}
	.sum strong {
		font-size: 1.5rem;
		font-weight: 400;
		line-height: 1.1;
	}
	.sum + button {
		min-width: 170px;
	}
	.warn {
		color: var(--warn);
		font-weight: 600;
	}
	.progress {
		height: 8px;
		border-radius: 99px;
		background: var(--linen);
		overflow: hidden;
	}
	.progress div {
		height: 100%;
		background: var(--accent);
		transition: width 0.2s;
	}
</style>
