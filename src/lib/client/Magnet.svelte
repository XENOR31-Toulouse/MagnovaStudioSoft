<script lang="ts" module>
	// Cœur dans un carré 100 × 92 : étiré à la taille du produit par le masque.
	const HEART =
		'M50 92C22 72 0 52 0 29 0 12 12 0 28 0c10 0 18 5 22 14C54 5 62 0 72 0c16 0 28 12 28 29 0 23-22 43-50 63Z';
	export const HEART_MASK = `url("data:image/svg+xml,${encodeURIComponent(
		`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 92' preserveAspectRatio='none'><path d='${HEART}'/></svg>`
	)}")`;
</script>

<script lang="ts">
	import type { Shape } from '#lib/types.ts';

	type Props = {
		shape: Shape;
		/** Taille affichée, en px. */
		w: number;
		h: number;
		/** Image recadrée (fond perdu compris) ; sans image : un aplat lin. */
		src?: string | null;
		/** Part du fond perdu à masquer sur chaque bord, en fraction de la taille finie. */
		trim?: { x: number; y: number };
	};
	let { shape, w, h, src = null, trim = { x: 0, y: 0 } }: Props = $props();

	const edge = $derived(Math.max(2, Math.round(Math.min(w, h) * 0.045)));
</script>

<!-- Aperçu « vrai magnet » : la forme du produit, un bord blanc, la photo telle qu'elle sera coupée. -->
<span class="magnet {shape}" style="width: {w}px; height: {h}px; --edge: {edge}px; --mask: {HEART_MASK}" aria-hidden="true">
	<span class="edge">
		<span class="photo">
			{#if src}
				<img
					{src}
					alt=""
					style="width: {100 * (1 + 2 * trim.x)}%; height: {100 * (1 + 2 * trim.y)}%; left: {-100 * trim.x}%; top: {-100 * trim.y}%"
				/>
			{/if}
		</span>
	</span>
</span>

<style>
	.magnet {
		display: inline-block;
		flex: none;
		/* L'ombre suit la forme, même découpée par un masque. */
		filter: drop-shadow(0 1px 1px rgb(56 39 41 / 0.12)) drop-shadow(0 4px 8px rgb(56 39 41 / 0.1));
	}
	.edge {
		display: block;
		width: 100%;
		height: 100%;
		background: #fff;
		padding: var(--edge);
		border-radius: 8%;
	}
	.photo {
		display: block;
		position: relative;
		width: 100%;
		height: 100%;
		overflow: hidden;
		border-radius: 6%;
		background: linear-gradient(135deg, var(--linen), var(--peach-soft));
	}
	img {
		position: absolute;
		max-width: none;
		object-fit: cover;
		display: block;
	}
	.round .edge,
	.round .photo {
		border-radius: 50%;
	}
	.heart .edge,
	.heart .photo {
		border-radius: 0;
		-webkit-mask: var(--mask) center / 100% 100% no-repeat;
		mask: var(--mask) center / 100% 100% no-repeat;
	}
</style>
