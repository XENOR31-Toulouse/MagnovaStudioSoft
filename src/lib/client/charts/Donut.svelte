<script lang="ts">
	// Anneau à deux ou trois parts (au plus quelques catégories), légende avec valeurs : la couleur n'est jamais seule.
	type Part = { label: string; value: number; display: string };
	type Props = { parts: Part[]; center: string; centerSub: string; size?: number };
	let { parts, center, centerSub, size = 132 }: Props = $props();

	let hover = $state<number | null>(null);
	const total = $derived(parts.reduce((s, p) => s + p.value, 0));
	const r = $derived(size / 2 - 10);
	const C = $derived(2 * Math.PI * r);
	// Un petit écart (2 px) sépare les parts.
	const arcs = $derived.by(() => {
		let acc = 0;
		return parts.map((p) => {
			const len = total ? (p.value / total) * C : 0;
			const a = { len: Math.max(0, len - (parts.length > 1 && len > 0 ? 2 : 0)), offset: -acc };
			acc += len;
			return a;
		});
	});
</script>

<div class="donut">
	<svg width={size} height={size} viewBox="0 0 {size} {size}" role="img" aria-label="Répartition">
		<circle cx={size / 2} cy={size / 2} {r} class="track" />
		{#each parts as p, i (p.label)}
			{#if arcs[i].len > 0}
				<circle
					cx={size / 2}
					cy={size / 2}
					{r}
					class="arc s{i + 1}"
					class:dim={hover !== null && hover !== i}
					stroke-dasharray="{arcs[i].len} {C}"
					stroke-dashoffset={arcs[i].offset}
					transform="rotate(-90 {size / 2} {size / 2})"
					role="presentation"
					onpointerenter={() => (hover = i)}
					onpointerleave={() => (hover = null)}
				/>
			{/if}
		{/each}
		<text x="50%" y="47%" text-anchor="middle" class="center">{hover === null ? center : `${total ? Math.round((parts[hover].value / total) * 100) : 0} %`}</text>
		<text x="50%" y="62%" text-anchor="middle" class="sub">{hover === null ? centerSub : parts[hover].label.toLowerCase()}</text>
	</svg>
	<ul>
		{#each parts as p, i (p.label)}
			<li><i class="s{i + 1}"></i><span>{p.label}<strong>{p.display}</strong></span></li>
		{/each}
	</ul>
</div>

<style>
	.donut {
		display: flex;
		align-items: center;
		gap: 18px;
		flex-wrap: wrap;
	}
	.track {
		fill: none;
		stroke: var(--sand);
		stroke-width: 18;
	}
	.arc {
		fill: none;
		stroke-width: 18;
		transition: opacity 0.15s;
	}
	.arc.s1,
	i.s1 {
		stroke: var(--series-1);
		background: var(--series-1);
	}
	.arc.s2,
	i.s2 {
		stroke: var(--series-2);
		background: var(--series-2);
	}
	.arc.s3,
	i.s3 {
		stroke: var(--series-3);
		background: var(--series-3);
	}
	.dim {
		opacity: 0.4;
	}
	.center {
		fill: var(--ink);
		font: 400 22px var(--serif);
	}
	.sub {
		fill: var(--muted);
		font: 400 11px var(--sans);
	}
	ul {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		gap: 10px;
	}
	li {
		display: flex;
		gap: 10px;
		align-items: flex-start;
		font-size: 0.85rem;
	}
	li i {
		width: 10px;
		height: 10px;
		border-radius: 3px;
		margin-top: 4px;
	}
	li span {
		display: flex;
		flex-direction: column;
	}
	li strong {
		font-weight: 500;
		color: var(--muted);
	}
</style>
