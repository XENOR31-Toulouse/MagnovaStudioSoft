<script lang="ts">
	// Barres horizontales triées, une série : nom à gauche, valeur à droite (étiquettes directes).
	type Props = { data: { label: string; value: number }[]; unit: string };
	let { data, unit }: Props = $props();
	const max = $derived(Math.max(1, ...data.map((d) => d.value)));
</script>

<ul class="hbars">
	{#each data as d (d.label)}
		<li title="{d.value} {unit}">
			<span class="name">{d.label}</span>
			<span class="track"><span class="fill" style="width: {(d.value / max) * 100}%"></span></span>
			<strong>{d.value}</strong>
		</li>
	{:else}
		<li class="muted">Aucune vente pour l’instant.</li>
	{/each}
</ul>

<style>
	.hbars {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		gap: 14px;
	}
	li {
		display: grid;
		grid-template-columns: minmax(90px, 34%) 1fr 36px;
		align-items: center;
		gap: 12px;
		font-size: 0.85rem;
	}
	.name {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.track {
		height: 14px;
		border-radius: 4px;
		background: var(--sand);
		overflow: hidden;
	}
	.fill {
		display: block;
		height: 100%;
		border-radius: 0 4px 4px 0;
		background: var(--series-1);
	}
	strong {
		text-align: right;
		font-weight: 600;
	}
</style>
