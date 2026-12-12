<script lang="ts">
	import V from '#lib/client/LegalValue.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const l = $derived(data.legal);
</script>

<svelte:head><title>Confidentialité · {l.brand || 'Magnova'}</title></svelte:head>

<h1>Confidentialité</h1>
<p>
	<V value={l.brand} /> fabrique des magnets, badges et porte-clés à partir des photos que tu envoies. Voici ce que
	nous faisons de tes données.
</p>

<h2>Qui en est responsable</h2>
<p><V value={l.name} />, <V value={l.address} />. Contact : <V value={l.email} />.</p>

<h2>Ce que nous gardons, et pourquoi</h2>
<ul>
	<li>Tes photos recadrées, uniquement pour imprimer ta commande.</li>
	<li>Ton prénom, pour retrouver ta commande au stand.</li>
	<li>Ton email si tu le donnes (facultatif) : seulement pour t’envoyer ton ticket et te prévenir quand ta commande est prête.</li>
	<li>Le contenu, le montant et le mode de paiement de ta commande, pour notre comptabilité.</li>
	<li>
		Sur ton téléphone, un identifiant anonyme et tes dernières commandes (stockage local du navigateur), pour retrouver
		ton ticket. Aucun cookie publicitaire ni de mesure d’audience.
	</li>
</ul>
<p>Ces traitements servent à exécuter ta commande et à respecter nos obligations comptables.</p>

<h2>Pendant combien de temps</h2>
<p>
	Les photos ne sont jamais publiques. Leurs métadonnées (lieu, appareil…) sont retirées dès l’envoi, et elles sont
	supprimées automatiquement {data.retentionDays} jour{data.retentionDays > 1 ? 's' : ''} après la fin de
	l’événement, en même temps que ton email. Le prénom et le détail de la commande restent dans notre comptabilité
	(10 ans au plus, durée légale de conservation des pièces comptables).
</p>

<h2>Qui y a accès</h2>
<p>
	Personne d’autre que nous, et nos prestataires techniques : l’hébergeur du site (<V value={l.host} />), Stripe
	pour les paiements en ligne (il reçoit ton email si tu l’as donné) et notre service d’envoi d’emails. Rien n’est
	vendu ni utilisé pour de la publicité.
</p>

<h2>Tes droits</h2>
<p>
	Tu peux demander à consulter, corriger ou supprimer tes données, ou t’opposer à leur traitement : au stand pendant
	l’événement, ou à <V value={l.email} />. Si tu estimes que ce n’est pas respecté, tu peux saisir la CNIL
	(cnil.fr).
</p>
