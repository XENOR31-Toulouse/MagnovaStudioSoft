<script lang="ts">
	type Props = { chip?: string };
	let { chip }: Props = $props();
</script>

<header class="brand">
	<span class="mark"><span class="name">Magnova</span><span class="studio">Studio</span></span>
	{#if chip}<span class="chip">{chip}</span>{/if}
</header>

<style>
	.brand {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 8px 0 4px;
	}
	.mark {
		display: inline-flex;
		flex-direction: column;
		line-height: 1;
	}
	.name {
		font: 400 1.1rem var(--serif);
		letter-spacing: 0.22em;
		text-transform: uppercase;
	}
	.studio {
		font: 500 0.45rem var(--sans);
		letter-spacing: 0.42em;
		text-transform: uppercase;
		color: var(--muted);
		margin-top: 5px;
	}
	.chip {
		font: 500 0.72rem var(--sans);
		color: var(--muted);
		background: var(--sand);
		padding: 6px 12px;
		border-radius: 999px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		max-width: 60%;
	}
</style>
