<script lang="ts">
	import { enhance } from '$app/forms';
	import { onMount } from 'svelte';
	import { liveEvent } from '#lib/client/live.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let now = $state(Date.now());
	const STATUS = { filling: 'En remplissage', ready: 'Envoyée à l’imprimante', printed: 'Imprimée' } as const;
	const filling = $derived(data.sheets.filter((s) => s.status === 'filling' && s.used > 0).length);
	const agentOk = $derived(data.agentSeen > 0 && now - data.agentSeen < 30_000);
	const time = (t: number | null) =>
		t ? new Date(t).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '';

	onMount(() => {
		const stop = liveEvent(data.event.id);
		const t = setInterval(() => (now = Date.now()), 5000);
		return () => {
			stop();
			clearInterval(t);
		};
	});
</script>

<svelte:head><title>Planches · {data.event.name}</title></svelte:head>

<div class="card row" style="justify-content: space-between">
	<p style="margin: 0">
		<span class="dot" class:on={agentOk}></span>
		Agent d’impression :
		{#if agentOk}<strong>connecté</strong>
		{:else if data.agentSeen}<strong class="error">pas vu depuis {time(data.agentSeen)}</strong>
		{:else}<strong class="error">jamais connecté</strong>{/if}
	</p>
	<form method="POST" action="?/printNow" use:enhance>
		<button class="primary big" disabled={!filling}>🖨️ Imprimer maintenant{filling ? ` (${filling})` : ''}</button>
	</form>
</div>
{#if form?.error}<p class="error">{form.error}</p>{/if}

{#if data.sheets.length}
	<div class="card" style="padding: 0; overflow-x: auto">
		<table>
			<thead><tr><th>Planche</th><th>Contenu</th><th>Remplissage</th><th>Statut</th><th></th></tr></thead>
			<tbody>
				{#each data.sheets as s (s.id)}
					<tr>
						<td>n° {s.id}</td>
						<td class="content">{s.summary || '—'}</td>
						<td>
							<div class="fill"><div style="width: {Math.round(s.fill * 100)}%"></div></div>
							<small>{s.used} photo{s.used > 1 ? 's' : ''} · {Math.round(s.fill * 100)} %</small>
						</td>
						<td>
							<span class="badge {s.status}">{STATUS[s.status]}</span>
							<small class="muted">{s.status === 'printed' ? time(s.printed_at) : time(s.print_requested_at)}</small>
						</td>
						<td>
							<div class="row" style="justify-content: flex-end">
								{#if s.status === 'printed'}
									<a class="btn" class:primary={s.assembled < s.pieces} href="/pro/evenements/{data.event.id}/planches/{s.id}">
										Montage · {s.assembled}/{s.pieces}{s.redo ? ` · ${s.redo} à refaire` : ''}
									</a>
								{/if}
								{#if s.pdf_path}<a class="btn" href="/pro/planches/{s.id}" target="_blank">PDF</a>{/if}
								{#if s.status === 'filling' && s.used > 0}
									<form method="POST" action="?/send" use:enhance>
										<input type="hidden" name="id" value={s.id} />
										<button>🖨 Envoyer</button>
									</form>
								{/if}
								{#if s.status === 'ready'}
									<form method="POST" action="?/printed" use:enhance>
										<input type="hidden" name="id" value={s.id} />
										<button class="primary" title="Sans agent d’impression, ou si l’agent n’a rien confirmé">✓ Marquer imprimée</button>
									</form>
								{/if}
								{#if s.status !== 'filling'}
									<form method="POST" action="?/reprint" use:enhance>
										<input type="hidden" name="id" value={s.id} />
										<button title="Toute la planche. Pour une seule pièce ratée : Montage › À refaire">Réimprimer tout</button>
									</form>
								{/if}
							</div>
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="muted">Pas encore de planche : elles se créent quand une commande est payée.</p>
{/if}

<style>
	.dot {
		display: inline-block;
		width: 10px;
		height: 10px;
		border-radius: 50%;
		background: var(--danger);
		margin-right: 4px;
	}
	.dot.on {
		background: var(--ok);
	}
	.content {
		font-size: 0.85rem;
		max-width: 260px;
	}
	.fill {
		height: 8px;
		width: 120px;
		background: var(--line);
		border-radius: 99px;
		overflow: hidden;
	}
	.fill div {
		height: 100%;
		background: var(--accent);
	}
</style>
