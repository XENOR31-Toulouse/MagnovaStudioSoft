<script lang="ts">
	// Courbe d'une série avec une ligne d'objectif ; réticule et infobulle au survol.
	type Point = { label: string; value: number | null };
	type Props = { data: Point[]; unit: string; goal?: number; goalLabel?: string; height?: number };
	let { data, unit, goal, goalLabel = 'objectif', height = 220 }: Props = $props();

	let width = $state(560);
	let hover = $state<number | null>(null);
	const pad = { top: 18, right: 14, bottom: 26, left: 30 };
	const values = $derived(data.map((d) => d.value).filter((v): v is number => v !== null));
	const top = $derived(Math.max(5, Math.ceil(Math.max(goal ?? 0, ...values) * 1.15 / 5) * 5));
	const iw = $derived(width - pad.left - pad.right);
	const ih = $derived(height - pad.top - pad.bottom);
	const x = (i: number) => pad.left + (data.length > 1 ? (i / (data.length - 1)) * iw : iw / 2);
	const y = (v: number) => pad.top + ih - (v / top) * ih;
	const ticks = $derived([0, top / 2, top].map((t) => Math.round(t)));

	// Les heures sans donnée coupent la courbe au lieu d'inventer une valeur.
	const path = $derived(
		data
			.map((d, i) => (d.value === null ? null : `${i && data[i - 1].value !== null ? 'L' : 'M'}${x(i)},${y(d.value)}`))
			.filter(Boolean)
			.join('')
	);
	function move(e: PointerEvent) {
		const r = (e.currentTarget as SVGElement).getBoundingClientRect();
		const rel = (e.clientX - r.left - pad.left) / iw;
		hover = Math.max(0, Math.min(data.length - 1, Math.round(rel * (data.length - 1))));
	}
</script>

<div class="chart" bind:clientWidth={width}>
	<svg {width} {height} role="img" aria-label="Courbe" onpointermove={move} onpointerleave={() => (hover = null)}>
		{#each ticks as t (t)}
			<line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} class="grid" />
			<text x={pad.left - 8} y={y(t) + 4} class="axis" text-anchor="end">{t}</text>
		{/each}
		{#if goal !== undefined}
			<line x1={pad.left} x2={width - pad.right} y1={y(goal)} y2={y(goal)} class="goal" />
			<text x={pad.left + 4} y={y(goal) - 6} class="goal-label">{goalLabel}</text>
		{/if}
		{#each data as d, i (d.label)}
			{#if i % Math.ceil(data.length / 8) === 0}
				<text x={x(i)} y={height - 8} class="axis" text-anchor="middle">{d.label}</text>
			{/if}
		{/each}
		<path d={path} class="line" />
		{#each data as d, i (d.label)}
			{#if d.value !== null && (hover === i || (goal !== undefined && d.value > goal))}
				<circle cx={x(i)} cy={y(d.value)} r="4.5" class="dot" />
			{/if}
		{/each}
		{#if hover !== null}
			<line x1={x(hover)} x2={x(hover)} y1={pad.top} y2={pad.top + ih} class="cross" />
		{/if}
	</svg>
	{#if hover !== null}
		{@const d = data[hover]}
		<div class="tip" style="left: {x(hover)}px; top: {d.value === null ? pad.top + ih / 2 : y(d.value)}px">
			<strong>{d.value === null ? 'Pas de donnée' : `${d.value} ${unit}`}</strong><span>{d.label}</span>
		</div>
	{/if}
</div>

<style>
	.chart {
		position: relative;
		width: 100%;
	}
	svg {
		display: block;
		overflow: visible;
		touch-action: pan-y;
	}
	.grid {
		stroke: var(--line);
	}
	.axis {
		fill: var(--muted);
		font: 400 11px var(--sans);
	}
	.goal {
		stroke: var(--warn);
		stroke-dasharray: 4 4;
	}
	.goal-label {
		fill: var(--muted);
		font: 500 11px var(--sans);
	}
	.line {
		fill: none;
		stroke: var(--series-1);
		stroke-width: 2;
		stroke-linejoin: round;
		stroke-linecap: round;
	}
	.dot {
		fill: var(--series-1);
		stroke: var(--surface);
		stroke-width: 2;
	}
	.cross {
		stroke: var(--muted);
		stroke-width: 1;
	}
	.tip {
		position: absolute;
		transform: translate(-50%, calc(-100% - 12px));
		display: flex;
		flex-direction: column;
		padding: 6px 10px;
		border-radius: 8px;
		background: var(--ink);
		color: var(--bg);
		font-size: 0.75rem;
		white-space: nowrap;
		pointer-events: none;
	}
</style>
