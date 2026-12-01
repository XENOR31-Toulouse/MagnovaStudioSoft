<script lang="ts">
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import Magnet, { HEART_MASK } from '#lib/client/Magnet.svelte';
	import { beep, chime, enableSound, haptic, liveEvent } from '#lib/client/live.ts';
	import { euros } from '#lib/pricing.ts';
	import { ORDER_STATUS_LABEL, PAYMENT_LABEL, formatNumber, type PaymentMethod } from '#lib/types.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	type O = (typeof data.orders)[number];

	let query = $state('');
	let sound = $state(false);
	let open = $state<number | null>(null);
	let showDone = $state(false);
	let now = $state(Date.now());

	// Encaissement au stand ; le paiement en ligne passe tout seul.
	const methods = $derived((data.event.payment_methods.split(',') as PaymentMethod[]).filter((m) => m !== 'stripe'));
	const LATE_MIN = { pending: 10, paid: 15, printing: 15, printed: 15 } as Record<string, number>;

	// Recherche par numéro (« 42 », « 042 ») ou par prénom.
	const match = (o: O) => {
		const q = query.trim().toLowerCase();
		if (!q) return true;
		return /^\d+$/.test(q) ? o.number === Number(q) || formatNumber(o.number).includes(q) : o.first_name.toLowerCase().includes(q);
	};
	const shown = $derived(data.orders.filter(match));
	const columns = $derived([
		{ key: 'todo', title: 'À encaisser', tone: 'warn', list: shown.filter((o) => o.status === 'pending' && !o.preorder) },
		{ key: 'print', title: 'En impression', tone: 'accent', list: shown.filter((o) => o.status === 'paid' || o.status === 'printing') },
		{ key: 'ready', title: 'À remettre', tone: 'ok', list: shown.filter((o) => o.status === 'printed') }
	]);
	const done = $derived(shown.filter((o) => o.status === 'delivered' || o.status === 'cancelled').reverse());
	const fillingCount = $derived(data.filling.reduce((s, f) => s + f.cells.length, 0));

	/** Depuis quand la commande attend à son étape (création, paiement, sortie d'impression). */
	function since(o: O) {
		const from = o.status === 'pending' ? o.created_at : o.status === 'printed' ? (o.printed_at ?? o.paid_at) : o.paid_at;
		return Math.max(0, Math.floor((now - (from ?? now)) / 60000));
	}
	const late = (o: O) => !(o.preorder && o.status === 'pending') && since(o) >= (LATE_MIN[o.status] ?? 999);
	// Précommandes pas encore payées : à part, en bas de « À encaisser ».
	const preorders = $derived(shown.filter((o) => o.status === 'pending' && o.preorder));
	let showPre = $state(false);

	// Son distinct quand une commande devient prête.
	let readyIds = new Set<number>();
	let first = true;
	$effect(() => {
		const ids = new Set(data.orders.filter((o) => o.status === 'printed').map((o) => o.id));
		if (!first && sound && [...ids].some((id) => !readyIds.has(id))) chime();
		readyIds = ids;
		first = false;
	});

	onMount(() => {
		const stop = liveEvent(data.event.id, () => sound && beep());
		const t = setInterval(() => (now = Date.now()), 15_000);
		return () => {
			stop();
			clearInterval(t);
		};
	});

	const submitFx = () => {
		haptic();
		return async ({ update }: { update: () => Promise<void> }) => update();
	};
	// Toutes les commandes de la planche passent « à remettre » : on le dit avant.
	function confirmSheet(e: MouseEvent, sheetId: number) {
		// Seulement les commandes encore en impression (une commande déjà remise n'est pas concernée).
		const others = data.orders.filter((x) => x.ready_sheet === sheetId && (x.status === 'paid' || x.status === 'printing')).length;
		if (others > 1 && !confirm(`La planche n° ${sheetId} contient ${others} commandes : elles passeront toutes « à remettre ». Continuer ?`))
			e.preventDefault();
	}
	function confirmCancel(e: MouseEvent, n: number, online: boolean) {
		if (!confirm(`Annuler la commande n° ${formatNumber(n)} ?${online ? ' Le client sera remboursé sur sa carte.' : ''}`)) e.preventDefault();
	}
	const minutes = (m: number) => (m < 1 ? 'à l’instant' : `${m} min`);
	// Retour d'une commande saisie au stand : on la montre.
	const created = $derived(Number(page.url.searchParams.get('nouvelle')) || null);
</script>

<svelte:head><title>En direct · {data.event.name}</title></svelte:head>

<div class="toolbar">
	<input type="search" bind:value={query} placeholder="N° de commande ou prénom…" aria-label="Rechercher une commande" inputmode="search" />
	{#if data.event.status === 'open'}
		<a class="btn" href="/e/{data.event.code}?stand" title="Pour un client sans téléphone, sans réseau ou avec une photo papier">+ Commande au stand</a>
	{/if}
	<button type="button" onclick={() => { enableSound(); sound = true; }} disabled={sound}>{sound ? '🔔 Son activé' : '🔕 Activer le son'}</button>
	<form method="POST" action="/pro/evenements/{data.event.id}/planches?/printNow" use:enhance={submitFx}>
		<button class="primary" disabled={!fillingCount}>🖨 Imprimer maintenant{fillingCount ? ` · ${fillingCount}` : ''}</button>
	</form>
</div>

{#if data.event.status === 'draft' && data.event.preorder}
	<p class="notice">Précommandes ouvertes : {preorders.length} en attente. Elles s’encaissent une fois l’événement ouvert, quand le client se présente.</p>
{:else if data.event.status !== 'open'}
	<p class="notice">Les commandes clients sont fermées pour cet événement.</p>
{/if}
{#if form?.error}<p class="error">{form.error}</p>{/if}
{#if created}
	{@const o = data.orders.find((x) => x.number === created)}
	{#if o}<p class="created">Commande {formatNumber(o.number)} de {o.first_name} enregistrée{o.status === 'pending' ? ' : à encaisser.' : ', payée : elle part à l’impression.'}</p>{/if}
{/if}

<section class="kpis" aria-label="Indicateurs">
	<div><span class="eyebrow">Encaissé</span><strong>{euros(data.stats.total)}</strong><small>Espèces {euros(data.stats.cash)} · Carte {euros(data.stats.card)}{#if data.stats.online} · En ligne {euros(data.stats.online)}{/if}</small></div>
	<div><span class="eyebrow">Commandes payées</span><strong>{data.stats.orders}</strong><small class:good={data.stats.lastHour > 0}>{data.stats.lastHour ? `+ ${data.stats.lastHour} la dernière heure` : 'aucune la dernière heure'}</small></div>
	<div><span class="eyebrow">Pièces</span><strong>{data.stats.magnets}</strong><small>{data.stats.sheets} planche{data.stats.sheets > 1 ? 's' : ''} imprimée{data.stats.sheets > 1 ? 's' : ''}</small></div>
	<div>
		<span class="eyebrow">Attente actuelle</span>
		<strong>{data.stats.waitMin ? `${data.stats.waitMin} min` : '—'}</strong>
		<small class:good={!!data.stats.waitMin && data.stats.waitMin < 10} class:bad={!!data.stats.waitMin && data.stats.waitMin >= 10}>
			{data.stats.waitMin ? 'du paiement à l’impression · objectif < 10 min' : 'pas encore assez de commandes'}
		</small>
	</div>
</section>

{#snippet card(o: O, col: string)}
	<article class="order" class:late={late(o)}>
		<header>
			<span class="num">{formatNumber(o.number)}</span>
			<span class="who">
				<strong>{o.first_name}{#if o.source === 'stand'} <em class="stand">au stand</em>{/if}{#if o.preorder} <em class="stand">précommande</em>{/if}{#if o.offered_cents} <em class="stand gift">offert</em>{/if}</strong>
				<small>{o.summary} · {o.offered_cents >= o.total_cents ? 'offerte' : euros(o.total_cents - o.offered_cents)}{o.offered_cents && o.offered_cents < o.total_cents ? ` (+ ${euros(o.offered_cents)} offerts)` : ''}</small>
			</span>
			<span class="since" title="Temps à cette étape">{late(o) ? '⚠ ' : ''}{minutes(since(o))}</span>
		</header>
		<button type="button" class="thumbs" onclick={() => (open = open === o.id ? null : o.id)} aria-expanded={open === o.id} aria-label="Voir les photos">
			{#each o.photos.slice(0, open === o.id ? 99 : 5) as ph, i (i)}
				{@const s = open === o.id ? 64 : 30}
				<Magnet shape={ph.shape} w={ph.ratio >= 1 ? s : Math.round(s * ph.ratio)} h={ph.ratio >= 1 ? Math.round(s / ph.ratio) : s} src={ph.url} trim={ph.trim} />
			{/each}
			{#if open !== o.id && o.photos.length > 5}<small>+{o.photos.length - 5}</small>{/if}
		</button>
		{#if col === 'ready' && o.sheet_id}
			<p class="state">
				<a href="/pro/evenements/{data.event.id}/planches/{o.sheet_id}">
					{o.assembled >= o.pieces ? '✓ Toutes les pièces sont montées' : `Montage · ${o.assembled}/${o.pieces} pièce${o.pieces > 1 ? 's' : ''}`}
				</a>
			</p>
		{/if}
		{#if col === 'print'}
			<p class="state">
				{o.sheets.length > 1 ? 'Planches' : 'Planche'}
				{o.sheets.map((sh) => `n° ${sh.id} ${sh.status === 'ready' ? '(à l’imprimante)' : sh.status === 'printed' ? '(imprimée)' : '(en remplissage)'}`).join(', ')}
				{#if o.payment_method}· {PAYMENT_LABEL[o.payment_method]}{/if}
			</p>
		{/if}
		<form method="POST" use:enhance={submitFx} class="actions">
			<input type="hidden" name="id" value={o.id} />
			{#if col === 'todo'}
				{#each methods as m (m)}
					<button class="ok" formaction="?/pay" name="method" value={m}>{PAYMENT_LABEL[m]}</button>
				{/each}
			{:else if col === 'ready'}
				<button class="primary" formaction="?/deliver">Remis au client</button>
			{:else if o.ready_sheet}
				<!-- La planche est sortie mais l'agent n'a rien confirmé (ou impression à la main). -->
				<button class="primary" formaction="?/sheetPrinted" name="sheet" value={o.ready_sheet} onclick={(e) => confirmSheet(e, o.ready_sheet!)}>
					✓ Planche n° {o.ready_sheet} imprimée
				</button>
			{:else if o.sheets.find((sh) => sh.status === 'filling')}
				<!-- Planche encore en remplissage : on peut l'envoyer tout de suite, le bouton « imprimée » apparaît ensuite. -->
				{@const sh = o.sheets.find((x) => x.status === 'filling')!}
				<button formaction="?/sendSheet" name="sheet" value={sh.id}>🖨 Envoyer la planche n° {sh.id} maintenant</button>
			{/if}
		</form>
		{#if col === 'print'}
			<form method="POST" action="?/deliver" use:enhance={submitFx}>
				<input type="hidden" name="id" value={o.id} />
				<button class="cancel quiet">Remettre au client sans attendre</button>
			</form>
		{/if}
		{#if o.status === 'pending' || (o.status === 'paid' && o.sheet_status === 'filling')}
			<form method="POST" action="?/cancel" use:enhance={submitFx}>
				<input type="hidden" name="id" value={o.id} />
				<button class="cancel" onclick={(e) => confirmCancel(e, o.number, !!o.stripe_payment)}>Annuler la commande</button>
			</form>
		{/if}
	</article>
{/snippet}

<div class="board">
	{#each columns as col (col.key)}
		<section class="col">
			<h2><i class={col.tone}></i>{col.title}<span>{col.list.length}</span></h2>
			{#each col.list as o (o.id)}
				{@render card(o, col.key)}
			{:else}
				<p class="empty">{col.key === 'todo' ? 'Personne à encaisser.' : col.key === 'print' ? 'Rien en impression.' : 'Rien à remettre.'}</p>
			{/each}

			{#if col.key === 'todo' && preorders.length}
				<button type="button" class="link pre" onclick={() => (showPre = !showPre)} aria-expanded={showPre || !!query}>
					{showPre || query ? '▾' : '▸'} Précommandes ({preorders.length})
				</button>
				{#if showPre || query}
					{#each preorders as o (o.id)}{@render card(o, col.key)}{/each}
				{/if}
			{/if}

			{#if col.key === 'print'}
				{#each data.filling as sh (sh.id)}
					<article class="sheet">
						<strong>Planche n° {sh.id}</strong>
						<small>
							{sh.summary} · remplie à {Math.round(sh.fill * 100)} % ·
							{sh.departAt ? (sh.departAt > now ? `part dans ${Math.ceil((sh.departAt - now) / 60000)} min ou dès qu’elle est pleine` : 'part maintenant') : 'part quand elle est pleine'}
						</small>
						<div class="a4">
							{#each sh.cells as c, i (i)}
								<span
									class="cell {c.shape}"
									style="left: {c.left}%; top: {c.top}%; width: {c.width}%; height: {c.height}%; --mask: {HEART_MASK}"
								>
									<img src={c.url} alt="" loading="lazy" />
								</span>
							{/each}
						</div>
					</article>
				{/each}
			{/if}
		</section>
	{/each}
</div>

<section class="history">
	<button type="button" class="link" onclick={() => (showDone = !showDone)} aria-expanded={showDone}>
		{showDone ? '▾' : '▸'} Remises et annulées ({done.length})
	</button>
	{#if showDone}
		<ul>
			{#each done as o (o.id)}
				<li><strong>{formatNumber(o.number)}</strong> {o.first_name} · {euros(o.total_cents)} <span class="badge {o.status}">{ORDER_STATUS_LABEL[o.status]}</span></li>
			{/each}
		</ul>
	{/if}
</section>

<style>
	.toolbar {
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
	}
	.toolbar input {
		flex: 1;
		min-width: 200px;
		margin: 0;
	}
	.created {
		background: var(--ok-soft);
		color: var(--ok);
		padding: 12px 16px;
		border-radius: 12px;
		font-weight: 600;
	}
	.stand {
		font-style: normal;
		font-weight: 500;
		font-size: 0.7rem;
		padding: 1px 7px;
		border-radius: 99px;
		background: var(--sand);
		color: var(--muted);
		vertical-align: 2px;
	}
	.stand.gift {
		background: var(--ok-soft);
		color: var(--ok);
	}
	.pre {
		align-self: flex-start;
		font-size: 0.85rem;
	}
	.notice {
		background: var(--sand);
		padding: 12px 16px;
		border-radius: 12px;
		color: var(--muted);
	}
	.kpis {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
		gap: 12px;
	}
	.kpis div {
		display: flex;
		flex-direction: column;
		gap: 2px;
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: 16px;
		padding: 14px 16px;
	}
	.kpis strong {
		font: 400 1.75rem/1.2 var(--serif);
	}
	.kpis small {
		color: var(--muted);
		font-size: 0.75rem;
	}
	.kpis .good {
		color: var(--ok);
	}
	.kpis .bad {
		color: var(--warn);
	}
	.board {
		display: grid;
		grid-template-columns: repeat(3, minmax(0, 1fr));
		gap: 14px;
		align-items: start;
	}
	@media (max-width: 980px) {
		.board {
			grid-template-columns: 1fr;
		}
	}
	.col {
		background: var(--sand);
		border-radius: 18px;
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 10px;
		min-height: 180px;
	}
	.col h2 {
		display: flex;
		align-items: center;
		gap: 8px;
		font: 600 0.95rem var(--sans);
		margin: 4px 4px 2px;
	}
	.col h2 span {
		margin-left: auto;
		color: var(--muted);
	}
	.col h2 i {
		width: 9px;
		height: 9px;
		border-radius: 50%;
	}
	i.warn {
		background: var(--warn);
	}
	i.accent {
		background: var(--accent);
	}
	i.ok {
		background: var(--ok);
	}
	.empty {
		color: var(--muted);
		font-size: 0.85rem;
		margin: 4px;
	}
	.order,
	.sheet {
		background: var(--surface);
		border: 1px solid var(--line);
		border-radius: 14px;
		padding: 12px;
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.order.late {
		border-color: var(--warn);
		box-shadow: inset 0 0 0 1px var(--warn);
	}
	.order header {
		display: flex;
		align-items: center;
		gap: 10px;
	}
	.num {
		font: 400 2rem/1 var(--serif);
		font-variant-numeric: lining-nums;
	}
	.who {
		display: flex;
		flex-direction: column;
		flex: 1;
		min-width: 0;
	}
	.who small {
		color: var(--muted);
	}
	.since {
		font-size: 0.72rem;
		font-weight: 600;
		color: var(--muted);
		background: var(--sand);
		padding: 3px 9px;
		border-radius: 999px;
		white-space: nowrap;
	}
	.late .since {
		background: var(--warn-soft);
		color: var(--warn);
	}
	.thumbs {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		align-items: center;
		justify-content: flex-start;
		min-height: 0;
		padding: 2px;
		border: 0;
		background: none;
		font-weight: 400;
	}
	.state {
		margin: 0;
		font-size: 0.78rem;
		color: var(--muted);
	}
	.actions {
		display: flex;
		gap: 8px;
	}
	.actions button {
		flex: 1;
		min-height: 48px;
	}
	button.ok {
		background: var(--ok);
		border-color: var(--ok);
		color: #fff;
	}
	.quiet {
		font-weight: 500;
		color: var(--muted);
	}
	.cancel {
		min-height: 28px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--danger);
		font-size: 0.78rem;
		font-weight: 500;
	}
.cancel.quiet {
		color: var(--muted);
	}
	.sheet small {
		color: var(--muted);
		font-size: 0.75rem;
		margin-top: -6px;
	}
	.a4 {
		position: relative;
		width: min(100%, 200px);
		align-self: center;
		background: var(--bg);
		border: 1px solid var(--line);
		aspect-ratio: 210 / 297;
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
	.history ul {
		list-style: none;
		padding: 0;
		margin: 8px 0 0;
		display: grid;
		gap: 6px;
	}
	.link {
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
		color: var(--muted);
		font-weight: 500;
	}
</style>
