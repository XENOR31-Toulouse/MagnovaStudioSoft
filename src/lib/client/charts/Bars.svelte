<script lang="ts">
	// Histogramme vertical, une seule série. Le pic porte une étiquette directe ; les autres valeurs au survol.
	type Props = { data: { label: string; value: number }[]; unit: string; height?: number };
	let { data, unit, height = 220 }: Props = $props();

	let width = $state(560);
	let hover = $state<number | null>(null);
	const pad = { top: 24, right: 8, bottom: 26, left: 30 };
	const max = $derived(Math.max(1, ...data.map((d) => d.value)));
	const step = $derived(niceStep(max));
	const top = $derived(Math.ceil(max / step) * step);
	const ticks = $derived(Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step));
	const iw = $derived(width - pad.left - pad.right);
	const ih = $derived(height - pad.top - pad.bottom);
	const band = $derived(iw / Math.max(1, data.length));
	const bw = $derived(Math.max(6, Math.min(44, band - 2 - band * 0.25)));
	const peak = $derived(data.reduce((b, d, i) => (d.value > data[b].value ? i : b), 0));
	const y = (v: number) => pad.top + ih - (v / top) * ih;

	function niceStep(m: number) {
		const raw = m / 4;
		const p = 10 ** Math.floor(Math.log10(raw || 1));
		return [1, 2, 5, 10].map((k) => k * p).find((s) => s >= raw) ?? p * 10;
	}
	// Barre aux bouts arrondis (4 px) du côté de la valeur, posée sur la ligne de base.
	function bar(x: number, v: number) {
		const h = Math.max(0, y(0) - y(v));
		const r = Math.min(4, bw / 2, h);
		const t = y(v);
		return `M${x},${y(0)}V${t + r}Q${x},${t} ${x + r},${t}H${x + bw - r}Q${x + bw},${t} ${x + bw},${t + r}V${y(0)}Z`;
	}
</script>

<div class="chart" bind:clientWidth={width}>
	<svg {width} {height} role="img" aria-label="Histogramme">
		{#each ticks as t (t)}
			<line x1={pad.left} x2={width - pad.right} y1={y(t)} y2={y(t)} class="grid" />
			<text x={pad.left - 8} y={y(t) + 4} class="axis" text-anchor="end">{t}</text>
		{/each}
		{#each data as d, i (d.label)}
			{@const x = pad.left + i * band + (band - bw) / 2}
			<path d={bar(x, d.value)} class="mark" class:dim={hover !== null && hover !== i} />
			<text x={x + bw / 2} y={height - 8} class="axis" text-anchor="middle">{d.label}</text>
			{#if i === peak && d.value > 0}
				<text x={x + bw / 2} y={y(d.value) - 7} class="label" text-anchor="middle">{d.value}</text>
			{/if}
			<!-- Zone de survol plus large que la barre. -->
			<rect
				x={pad.left + i * band}
				y={pad.top}
				width={band}
				height={ih}
				class="hit"
				role="presentation"
				onpointerenter={() => (hover = i)}
				onpointerleave={() => (hover = null)}
			/>
		{/each}
	</svg>
	{#if hover !== null}
		{@const d = data[hover]}
		<div class="tip" style="left: {pad.left + hover * band + band / 2}px; top: {y(d.value)}px">
			<strong>{d.value} {unit}</strong><span>{d.label}</span>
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
	}
	.grid {
		stroke: var(--line);
		stroke-width: 1;
	}
	.axis {
		fill: var(--muted);
		font: 400 11px var(--sans);
	}
	.label {
		fill: var(--ink);
		font: 600 12px var(--sans);
	}
	.mark {
		fill: var(--series-1);
		transition: opacity 0.15s;
	}
	.mark.dim {
		opacity: 0.45;
	}
	.hit {
		fill: transparent;
	}
	.tip {
		position: absolute;
		transform: translate(-50%, calc(-100% - 10px));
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
