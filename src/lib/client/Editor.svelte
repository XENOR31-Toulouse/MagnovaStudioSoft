<script lang="ts">
	import { onMount } from 'svelte';
	import {
		BLUR_DPI,
		MAX_ZOOM,
		clampCrop,
		cropRect,
		loadSource,
		release,
		type Crop,
		type Rotation
	} from './photo';
	import type { Shape } from '#lib/types.ts';

	type Props = {
		file: Blob;
		crop: Crop;
		target: { w: number; h: number };
		bleedRatio: { x: number; y: number }; // part du fond perdu sur chaque bord (0..0,5)
		shape: Shape;
		onDone: (crop: Crop) => void;
		onDuplicate?: () => void;
		onCancel: () => void;
	};
	let { file, crop: initial, target, bleedRatio, shape, onDone, onDuplicate, onCancel }: Props = $props();

	const HEART = new Path2D(
		'M50 92C22 72 0 52 0 29 0 12 12 0 28 0c10 0 18 5 22 14C54 5 62 0 72 0c16 0 28 12 28 29 0 23-22 43-50 63Z'
	);
	/** Contour de coupe du magnet dans le rectangle (x, y, w, h). */
	function cutPath(x: number, y: number, w: number, h: number) {
		const p = new Path2D();
		if (shape === 'round') p.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
		else if (shape === 'heart') p.addPath(HEART, new DOMMatrix().translate(x, y).scale(w / 100, h / 92));
		else p.rect(x, y, w, h);
		return p;
	}

	const aspect = $derived(target.w / target.h);
	// svelte-ignore state_referenced_locally
	let crop = $state<Crop>({ ...initial }); // copie de travail : la photo ne change qu'au clic sur Valider
	let src = $state<HTMLCanvasElement | null>(null);
	let canvas = $state<HTMLCanvasElement>();
	let box: HTMLDivElement;
	let size = $state({ w: 300, h: 300 });
	let error = $state('');

	const dpi = $derived(src ? Math.round(cropRect(src.width, src.height, aspect, crop).w / (target.w / 300)) : 999);

	async function load(rot: Rotation) {
		const old = src;
		src = null;
		try {
			src = await loadSource(file, rot);
		} catch (e: any) {
			error = e.message;
		}
		if (old) release(old);
	}

	function fit() {
		const max = Math.min(box.clientWidth, window.innerHeight * 0.6);
		size = aspect >= 1 ? { w: max, h: max / aspect } : { w: max * aspect, h: max };
	}

	onMount(() => {
		fit();
		load(crop.rot);
		window.addEventListener('resize', fit);
		return () => {
			window.removeEventListener('resize', fit);
			if (src) release(src);
		};
	});

	// Écouteur non passif, sinon la molette fait défiler la page au lieu de zoomer.
	$effect(() => {
		const c = canvas;
		c?.addEventListener('wheel', wheel, { passive: false });
		return () => c?.removeEventListener('wheel', wheel);
	});

	$effect(() => {
		if (!src || !canvas) return;
		const dpr = window.devicePixelRatio || 1;
		canvas.width = Math.round(size.w * dpr);
		canvas.height = Math.round(size.h * dpr);
		const ctx = canvas.getContext('2d')!;
		const r = cropRect(src.width, src.height, aspect, crop);
		ctx.imageSmoothingQuality = 'high';
		ctx.drawImage(src, r.x, r.y, r.w, r.h, 0, 0, canvas.width, canvas.height);
		// Fond perdu : la bande grisée sera coupée.
		const bx = bleedRatio.x * canvas.width;
		const by = bleedRatio.y * canvas.height;
		const cut = cutPath(bx, by, canvas.width - 2 * bx, canvas.height - 2 * by);
		const outside = new Path2D();
		outside.rect(0, 0, canvas.width, canvas.height);
		outside.addPath(cut);
		ctx.fillStyle = 'rgb(56 39 41 / 0.5)';
		ctx.fill(outside, 'evenodd');
		ctx.setLineDash([6 * dpr, 4 * dpr]);
		ctx.strokeStyle = 'rgb(255 255 255 / 0.95)';
		ctx.lineWidth = 1.5 * dpr;
		ctx.stroke(cut);
	});

	function update(next: Partial<Crop>) {
		if (!src) return;
		crop = clampCrop(src.width, src.height, aspect, { ...crop, ...next });
	}

	// Glisser pour déplacer, pincer pour zoomer.
	const pointers = new Map<number, { x: number; y: number }>();
	let pinch = 0;
	const dist = () => {
		const [a, b] = [...pointers.values()];
		return Math.hypot(a.x - b.x, a.y - b.y);
	};

	function down(e: PointerEvent) {
		canvas?.setPointerCapture(e.pointerId);
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.size === 2) pinch = dist();
	}

	function move(e: PointerEvent) {
		const prev = pointers.get(e.pointerId);
		if (!prev || !src) return;
		pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
		if (pointers.size === 1) {
			const r = cropRect(src.width, src.height, aspect, crop);
			const k = r.w / size.w; // px source par px écran
			update({ u: crop.u - ((e.clientX - prev.x) * k) / src.width, v: crop.v - ((e.clientY - prev.y) * k) / src.height });
		} else if (pointers.size === 2 && pinch > 0) {
			const d = dist();
			update({ zoom: crop.zoom * (d / pinch) });
			pinch = d;
		}
	}

	function up(e: PointerEvent) {
		pointers.delete(e.pointerId);
		pinch = pointers.size === 2 ? dist() : 0;
	}

	function wheel(e: WheelEvent) {
		e.preventDefault();
		update({ zoom: crop.zoom * Math.exp(-e.deltaY * 0.0015) });
	}

	async function rotate() {
		const rot = ((crop.rot + 90) % 360) as Rotation;
		crop = { u: 0.5, v: 0.5, zoom: 1, rot };
		await load(rot);
	}
</script>

<div class="overlay" role="dialog" aria-modal="true" aria-label="Recadrer la photo">
	<div class="panel stack">
		<div class="stage" bind:this={box}>
			{#if error}
				<p class="error">{error}</p>
			{:else}
				<canvas
					bind:this={canvas}
					style="width: {size.w}px; height: {size.h}px"
					onpointerdown={down}
					onpointermove={move}
					onpointerup={up}
					onpointercancel={up}
				></canvas>
				{#if !src}<p class="muted loading">Chargement…</p>{/if}
			{/if}
		</div>
		<p class="muted hint">Glisse pour déplacer, pince ou utilise le curseur pour zoomer. La zone assombrie sera coupée.</p>
		{#if dpi < BLUR_DPI}
			<p class="warn">⚠️ Photo un peu floue à cette taille : zoome moins ou choisis une autre photo.</p>
		{/if}
		<input
			type="range"
			min="1"
			max={MAX_ZOOM}
			step="0.01"
			value={crop.zoom}
			oninput={(e) => update({ zoom: Number(e.currentTarget.value) })}
			aria-label="Zoom"
			class="zoom"
		/>
		<div class="row tools">
			<button type="button" onclick={rotate} aria-label="Tourner de 90°">↻ Tourner</button>
			{#if onDuplicate}
				<button type="button" onclick={onDuplicate} title="Une deuxième version de la même photo, avec un autre cadrage">⧉ Dupliquer</button>
			{/if}
		</div>
		<div class="row actions">
			<button type="button" onclick={onCancel}>Annuler</button>
			<button type="button" class="primary" disabled={!src} onclick={() => onDone(crop)}>Valider</button>
		</div>
	</div>
</div>

<style>
	.overlay {
		position: fixed;
		inset: 0;
		z-index: 50;
		background: rgb(56 39 41 / 0.82);
		display: grid;
		place-items: center;
		padding: 12px;
	}
	.panel {
		width: min(100%, 480px);
		background: var(--surface);
		border-radius: var(--radius);
		padding: 16px;
	}
	.stage {
		position: relative;
		display: grid;
		place-items: center;
		min-height: 200px;
		background: var(--ink);
		border-radius: 10px;
		overflow: hidden;
	}
	canvas {
		display: block;
		touch-action: none;
		cursor: grab;
	}
	.loading {
		position: absolute;
		color: #fff;
	}
	.hint {
		font-size: 0.85rem;
		margin: 8px 0 0;
	}
	.zoom {
		accent-color: var(--accent);
		min-height: 32px;
	}
	.tools button {
		flex: 1;
	}
	.actions button {
		flex: 1;
	}
	.actions .primary {
		flex: 2;
	}
	.warn {
		color: var(--warn);
		font-weight: 600;
		margin: 8px 0 0;
	}
</style>
