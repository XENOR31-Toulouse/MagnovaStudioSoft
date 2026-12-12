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
		/** Texte imprimé en bandeau en bas de la pièce (mariage, entreprise). */
		caption?: string | null;
	};
	let { shape, w, h, src = null, trim = { x: 0, y: 0 }, caption = null }: Props = $props();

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
			{#if caption}
				<span class="caption" style="font-size: {Math.max(2, Math.min(h * 0.075, (w * (shape === 'heart' ? 0.5 : shape === 'round' ? 0.56 : 0.88) * 1.9) / Math.max(1, caption.length)))}px">{caption}</span>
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
	.caption {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 17%;
		display: grid;
		place-items: center;
		background: rgb(255 255 255 / 0.9);
		color: #703d48;
		font-family: var(--serif);
		font-style: italic;
		white-space: nowrap;
		overflow: hidden;
	}
	.round .caption {
		height: 24%;
		padding-bottom: 6%;
	}
	/* Le cœur finit en pointe : le texte remonte là où il reste assez de largeur (comme sur la planche). */
	.heart .caption {
		height: 37%;
		padding-bottom: 23%;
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
