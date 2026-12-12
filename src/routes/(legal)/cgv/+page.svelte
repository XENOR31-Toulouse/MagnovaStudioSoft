<script lang="ts">
	import V from '#lib/client/LegalValue.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const l = $derived(data.legal);
</script>

<svelte:head><title>Conditions générales de vente · {l.brand || 'Magnova'}</title></svelte:head>

<h1>Conditions générales de vente</h1>
<p class="muted">En vigueur au 12 décembre 2026.</p>

<h2>1. Vendeur</h2>
<p>
	<V value={l.brand} />, <V value={l.name} /> (<V value={l.status} />), SIRET <V value={l.siret} />,
	<V value={l.address} />. Contact : <V value={l.email} />{#if l.phone}, {l.phone}{/if}.
</p>

<h2>2. Produits</h2>
<p>
	Magnets, badges, porte-clés, décapsuleurs et autres objets fabriqués à partir des photos envoyées par le client,
	au format et au recadrage qu’il a choisis. Les couleurs imprimées peuvent légèrement différer de celles de l’écran.
</p>

<h2>3. Commande</h2>
<p>
	La commande se passe sur la page de l’événement (QR code du stand), éventuellement préparée à l’avance, ou
	directement au stand. Elle est confirmée par un numéro de commande. Le client garantit qu’il a le droit d’utiliser
	les photos envoyées (droit d’auteur, droit à l’image des personnes) ; une photo manifestement illicite peut être
	refusée et la commande annulée et remboursée.
</p>

<h2>4. Prix</h2>
<p>
	Les prix sont indiqués en euros, toutes taxes comprises, sur la page de l’événement et au stand ; le total est
	affiché avant la validation de la commande. <V value={l.vat} />.
</p>

<h2>5. Paiement</h2>
<p>
	Au stand, en espèces ou par carte bancaire. Lorsque l’événement le propose, en ligne par carte, Apple Pay ou
	Google Pay : le paiement est traité par Stripe, et le vendeur n’a jamais accès aux données de la carte. La
	fabrication ne commence qu’une fois la commande payée, sauf pièces offertes par l’organisateur d’un événement privé.
</p>

<h2>6. Fabrication et remise</h2>
<p>
	Les commandes sont imprimées et montées sur place pendant l’événement, puis remises en main propre au stand sur
	présentation du numéro de commande. Le délai affiché est une estimation. Si tu ne peux pas récupérer ta commande
	avant la fermeture du stand, contacte-nous pour convenir d’une solution.
</p>

<h2>7. Pas de droit de rétractation</h2>
<p>
	Chaque pièce est fabriquée à partir de tes photos et selon tes choix : conformément à l’article L221-28 3° du Code
	de la consommation, le droit de rétractation ne s’applique pas. Une commande peut toutefois être annulée tant
	qu’elle n’est pas imprimée : elle est alors remboursée (automatiquement si elle a été payée en ligne).
</p>

<h2>8. Défaut et garanties</h2>
<p>
	Vérifie ta commande en la récupérant : une pièce mal imprimée, mal coupée ou abîmée est refaite gratuitement sur
	place. Tu bénéficies en outre de la garantie légale de conformité (articles L217-3 et suivants du Code de la
	consommation) et de la garantie des vices cachés (articles 1641 et suivants du Code civil).
</p>

<h2>9. Données personnelles</h2>
<p>Voir la page <a href="/confidentialite">Confidentialité</a>.</p>

<h2>10. Litiges et médiation</h2>
<p>
	En cas de difficulté, écris-nous d’abord à <V value={l.email} />. Si aucune solution n’est trouvée, tu peux
	recourir gratuitement au médiateur de la consommation : <V value={l.mediator} />. Ces conditions sont soumises au
	droit français.
</p>
