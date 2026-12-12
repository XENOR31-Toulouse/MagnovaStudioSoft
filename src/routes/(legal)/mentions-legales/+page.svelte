<script lang="ts">
	import V from '#lib/client/LegalValue.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const l = $derived(data.legal);
</script>

<svelte:head><title>Mentions légales · {l.brand || 'Magnova'}</title></svelte:head>

<h1>Mentions légales</h1>

<h2>Éditeur du site</h2>
<p>
	<strong><V value={l.brand} /></strong><br />
	<V value={l.name} /> · <V value={l.status} /><br />
	SIRET <V value={l.siret} />{#if l.rcs} · {l.rcs}{/if}<br />
	<V value={l.address} /><br />
	Email : <V value={l.email} />{#if l.phone} · Téléphone : {l.phone}{/if}<br />
	<V value={l.vat} />
</p>
<p>Directeur ou directrice de la publication : <V value={l.name} />.</p>

<h2>Hébergement</h2>
<p><V value={l.host} /></p>

<h2>Photos et contenus</h2>
<p>
	Les photos envoyées par les clients restent leur propriété : elles servent uniquement à fabriquer leur commande, ne
	sont jamais publiées et sont supprimées après l’événement (voir <a href="/confidentialite">Confidentialité</a>).
</p>
