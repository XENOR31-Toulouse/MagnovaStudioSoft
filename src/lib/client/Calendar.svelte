<script lang="ts">
	import { CAL, WEEKDAYS, dayX, monthColor, monthName, monthWeeks, octagon } from '#lib/calendar.ts';

	type Props = {
		/** Largeur affichée, en px. */
		w: number;
		/** Photo recadrée ; sans photo : un aplat lin. */
		src?: string | null;
		/** « 2027-01 » ; sans mois : grille vide. */
		month?: string | null;
	};
	let { w, src = null, month = null }: Props = $props();

	const points = octagon().map((p) => p.join(',')).join(' ');
	const { strip, photo, grid } = CAL;
	const i = CAL.brandInset;
</script>

<!-- Aperçu du magnet calendrier : même géométrie que le PDF (unités = mm). -->
<svg class="cal" viewBox="0 0 {CAL.w} {CAL.h}" width={w} height={Math.round((w * CAL.h) / CAL.w)} aria-hidden="true">
	<polygon {points} fill="#fff" stroke="#8a8a8a" stroke-width="0.4" />
	<g class="brand">
		<text x={CAL.w / 2} y={i}>{CAL.brand}</text>
		<text transform="translate({CAL.w / 2} {CAL.h - i}) rotate(180)">{CAL.brand}</text>
		<text transform="translate({i} {CAL.h / 2}) rotate(-90)">{CAL.brand}</text>
		<text transform="translate({CAL.w - i} {CAL.h / 2}) rotate(90)">{CAL.brand}</text>
	</g>
	<rect x={photo.x} y={photo.y} width={photo.w} height={photo.h} fill="var(--linen, #f3ece4)" />
	{#if src}<image href={src} x={photo.x} y={photo.y} width={photo.w} height={photo.h} preserveAspectRatio="xMidYMid slice" />{/if}
	{#if month}
		<rect x={strip.x} y={strip.y} width={strip.w} height={strip.h} fill={monthColor(month)} />
		<text class="month" transform="translate({strip.x + strip.w / 2} {strip.y + strip.h / 2}) rotate(-90)">{monthName(month)}</text>
		<g class="grid">
			{#each WEEKDAYS as d, col (col)}<text x={dayX(col)} y={grid.head}>{d}</text>{/each}
			<line x1={grid.left} x2={grid.right} y1={grid.line} y2={grid.line} stroke="#222" stroke-width="0.15" />
			{#each monthWeeks(month) as week, row (row)}
				{#each week as day, col (col)}{#if day}<text x={dayX(col)} y={grid.row0 + row * grid.step}>{day}</text>{/if}{/each}
			{/each}
		</g>
	{/if}
</svg>

<style>
	.cal {
		display: inline-block;
		flex: none;
		filter: drop-shadow(0 1px 1px rgb(56 39 41 / 0.12)) drop-shadow(0 4px 8px rgb(56 39 41 / 0.1));
	}
	text {
		text-anchor: middle;
		dominant-baseline: central;
		fill: #222;
		font-family: Helvetica, Arial, sans-serif;
	}
	.brand text {
		font-size: 2.65px;
		font-weight: 700;
	}
	.month {
		font: italic 2.8px Georgia, 'Times New Roman', serif;
	}
	.grid text {
		font-size: 1.75px;
	}
</style>
