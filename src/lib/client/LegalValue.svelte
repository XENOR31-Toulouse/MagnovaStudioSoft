<script lang="ts">
	// Une information légale, ou un repère bien visible tant qu'elle n'est pas remplie dans Réglages.
	let { value }: { value: string } = $props();
</script>

{#if value}{value}{:else}<span class="todo">[à compléter dans Réglages]</span>{/if}
