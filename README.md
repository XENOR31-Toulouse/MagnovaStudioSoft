# Magnova

Plateforme de commande de magnets photo pour les marchés de Noël, mariages et événements :
le client scanne le QR code du stand, recadre ses photos sur son téléphone, paie au stand,
et les planches A4 payées s'impriment toutes seules. Le plan complet est dans
`Magnova-Plan-plateforme.pdf`.

## Ce que contient le MVP (phase 1)

- **Page client** `/e/<code>` aux couleurs de Magnova, en 3 étapes (format, photos, récap) :
  formats dessinés à l'échelle (carré, rectangle, rond, cœur), aperçu de chaque photo dans la vraie forme
  du magnet, recadrage au ratio exact (glisser, pincer, zoom, rotation, duplication), alerte « photo floue »
  sous ~150 dpi, prix calculé avec les packs et incitation quand une photo de plus coûte moins cher,
  attente actuelle estimée, envoi photo par photo avec reprise.
- **Ticket** : numéro, frise de suivi (envoyée, payée, impression, prête), départ estimé de la planche
  et son remplissage, « me prévenir » (vibration + notification tant que la page reste ouverte).
- **Espace pro** `/pro` (pensé pour une tablette, mode sombre au choix) : barre latérale avec l'état de
  l'imprimante, événements (création, duplication, ouverture/fermeture), QR code et affiche A5, prix par
  événement, produits et packs, réglages (marges, traits de coupe, conservation des photos, jeton de l'agent).
- **Direct** : indicateurs (encaissé, commandes, magnets, attente), tableau en 3 colonnes À encaisser /
  En impression / À remettre, recherche par numéro ou prénom, alerte quand un client attend trop,
  aperçu de la planche en cours, encaissement Espèces/Carte en un clic, sons distincts (nouvelle commande,
  commande prête), retour haptique sur Android.
- **Bilan** : chiffre d'affaires comparé à l'événement précédent, commandes par heure, encaissements et
  caisse espèces attendue, formats vendus, temps d'attente face à l'objectif de 10 min, tableau des données,
  export CSV (Excel) et ticket de clôture de caisse imprimable.
- **Écran clients** `/pro/ecran/<id>` : à tourner vers le public, les numéros prêts en grand (le dernier
  s'illumine, avec un son), et ceux en impression.
- **Planches** : A4 à 300 dpi en taille réelle, fond perdu, traits de coupe, numéro de commande
  sous chaque magnet. Trois modes : délai maximum (par défaut), planche pleine, immédiat.
- **Montage** (Planches › Montage) : chaque pièce d'une planche imprimée se coche quand elle est montée ;
  une pièce ratée (bulle, coupe, couleur, photo) repart seule et gratuitement sur la planche suivante,
  la commande reste « en impression » jusqu'à sa sortie. Les pièces refaites ressortent dans le bilan.
- **Commande au stand** (Direct › + Commande au stand) : la page client en « mode stand » sur la tablette,
  pour un client sans téléphone ou sans réseau. Photo prise avec la tablette, galerie, ou QR « envoi seul »
  que le client scanne pour juste envoyer ses photos ; encaissée tout de suite (ou plus tard).
- **Fournitures** (dos aimantés, épingles, attaches, papier) : stock décompté à chaque planche imprimée
  (par pièce ou par planche ; papier lié à certains formats ou à tous ; une réimpression ne reprend que le
  papier ; une pièce ratée avant montage rend son dos), rythme des 3 dernières heures et « tient encore ≈ 1 h »,
  bandeau d'alerte dans l'espace pro. Les pièces commandées pas encore imprimées sont mises de côté : un format
  sans rien de libre est masqué aux clients, et une commande trop grande est refusée. Prix d'achat par lot
  (coût matière des formats, valeur du stock), fournisseur, lien et seuil de réassort : liste de courses par
  fournisseur. Liste à emporter sur la moyenne des 3 derniers événements du même nom, précommandes comprises
  (+ 10 % et la casse). Historique par fourniture, réassort annulable. Un stock vide (« à compter ») ne bloque rien.
- **Saison et rentabilité** : prix de l'emplacement et heures de stand dans l'événement, coût matière
  par pièce dans Produits. Le bilan gagne une tuile Marge ; la page Saison donne, année par année, la marge
  et les euros par heure de stand de chaque événement, avec celui à refaire et celui à revoir.
- **Mariages et entreprises** (Réglages de l'événement › Pièces offertes) : « offert par Léa & Tom »,
  quota par invité (compté par téléphone), plafond total, au-delà payant ou refusé. Les commandes offertes
  partent à l'impression sans passer par la caisse ; récapitulatif PDF pour facturer l'hôte. Un texte
  (« Léa & Tom · 12.09.27 ») peut s'imprimer en bandeau sur chaque pièce, aussi sur un marché.
- **Précommande** (Réglages de l'événement › Précommandes) : avant l'ouverture, le lien client sert déjà à
  préparer sa commande chez soi. Rien ne s'imprime avant le paiement au stand ; une précommande payée part
  tout de suite à l'impression. Dans le Direct, les précommandes attendent à part dans « À encaisser ».
- **Agent d'impression** (`agent/`) : imprime les planches payées avec SumatraPDF en `noscale`,
  garde sa file en cas de coupure réseau, n'imprime jamais deux fois la même demande.
- **Sécurité / RGPD** : mot de passe argon2, liens d'événement non devinables, photos ré-encodées
  (EXIF retiré) et servies par liens signés temporaires, limites d'envoi, suppression automatique
  des photos N jours après la fin de l'événement, sauvegarde quotidienne de la base.

Stack : SvelteKit 3 (Svelte 5), SQLite (`node:sqlite`), sharp, pdf-lib, qrcode, Caddy, Docker Compose.

## Développer

Node 24 ou plus.

```sh
npm install
cp .env.example .env      # mot de passe pro : ADMIN_PASSWORD
npm run dev               # http://localhost:5173 — espace pro sur /pro
npm test                  # calcul des planches, prix, commandes → planches → PDF
npm run check             # types
```

Au premier lancement, les 7 magnets de l'atelier sont créés (carré 50 × 50, rectangle 78 × 53, cœur 57 × 53,
ronds 25 / 32 / 45 / 58). Vérifie dans Produits leurs prix et **le fond perdu demandé par chaque presse**.

Les maquettes des propositions UX/UI sont dans `design/` (fichier FigCraft).

Pour tester sur un vrai téléphone, l'appareil photo exige HTTPS : utilise le déploiement ou un tunnel.

## Déployer sur le VPS

Le plus petit VPS OVH suffit (Ubuntu 24.04, 2 Go de mémoire ou plus).

1. **DNS** : un enregistrement A du sous-domaine (ex. `commande.magnova.fr`) vers l'IPv4 du VPS. N'ajoute un AAAA
   que vers l'IPv6 de ce même VPS : un AAAA qui pointe ailleurs fait échouer le certificat HTTPS.
2. **Le serveur** (une fois, en root) :

   ```sh
   apt update && apt -y upgrade && apt -y install unattended-upgrades ufw git
   curl -fsSL https://get.docker.com | sh
   ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443 && ufw enable
   ```

   Connecte-toi par clé SSH, puis désactive la connexion par mot de passe (`PasswordAuthentication no` dans
   `/etc/ssh/sshd_config`, puis `systemctl restart ssh`).
3. **L'application** : le dépôt est privé, il faut donc une clé de déploiement (GitHub → Settings → Deploy keys,
   lecture seule) ou un jeton d'accès pour le `git clone`.

   ```sh
   git clone git@github.com:XENOR31-Toulouse/MagnovaStudioSoft.git magnova && cd magnova
   cp .env.example .env    # remplir DOMAIN, ADMIN_PASSWORD (long), et si besoin Stripe et SMTP
   docker compose up -d --build
   ```

4. **Dans l'espace pro** : Réglages › Informations légales (elles alimentent les mentions légales, les CGV et la
   confidentialité ; un bandeau les réclame tant qu'il en manque), puis les prix et le fond perdu dans Produits.
5. Mise à jour : `git pull && docker compose up -d --build`.

Les données (base, photos, PDF, sauvegardes) sont dans le volume Docker `data`. Caddy obtient le certificat HTTPS
tout seul. Les journaux Docker sont plafonnés à 3 × 10 Mo par service.

### Sauvegardes

- **Sur le VPS** : une copie de la base par jour, les 7 dernières gardées (dans le volume `data`).
- **Hors du VPS** : Réglages › Sauvegarde › « Télécharger une copie de la base », après chaque événement ; un
  bandeau le rappelle quand des commandes ne sont sauvées que sur le serveur. Range le fichier ailleurs (PC, clé, cloud) :
  il contient les prénoms et emails des clients.
- En plus, l'option « Sauvegarde automatisée » du VPS dans l'espace client OVH garde des copies du disque entier.

Restaurer une copie : la poser dans le dossier `magnova` du VPS, puis (en remplaçant le nom du fichier)

```sh
docker compose stop app
docker compose run --rm --no-deps --user root -v "$PWD:/restore:ro" app sh -c \
  'cp /restore/magnova-2026-12-20-19h30.db /data/magnova.db && rm -f /data/magnova.db-wal /data/magnova.db-shm && chown node:node /data/magnova.db'
docker compose start app
```

## Paiements (Stripe)

- **Au stand** : espèces, ou carte sur le terminal Stripe (ou Tap to Pay) ; on clique « Carte » dans le Direct.
- **En ligne** : sur son ticket, le client paie par carte, Apple Pay ou Google Pay (Stripe Checkout) ; la commande
  passe payée toute seule et part à l'impression. À cocher dans les réglages de l'événement. Pas pour les
  précommandes (payées au stand le jour J, quand le client est là). Une commande payée en ligne puis annulée
  dans le Direct est remboursée automatiquement.

Pour l'activer : dans le tableau de bord Stripe, copier la clé secrète dans `STRIPE_SECRET_KEY` (`.env`), puis
Développeurs → Webhooks → ajouter `https://<domaine>/api/stripe/webhook` avec les événements
`checkout.session.completed` et `checkout.session.async_payment_succeeded`, et copier son secret dans
`STRIPE_WEBHOOK_SECRET`. Sans webhook, le paiement est quand même validé quand le client revient sur son ticket,
mais pas s'il ferme la page avant. Essayer d'abord avec les clés de test (`sk_test_…`, carte 4242 4242 4242 4242).

## Emails

Si le client donne son email : son ticket juste après la commande, puis « ta commande est prête » quand sa
planche est imprimée (une seule fois). Sans configuration, aucun email ne part.

Dans `.env` : `SMTP_URL` (le serveur d'envoi de ton fournisseur, ex. `smtps://utilisateur:motdepasse@ssl0.ovh.net:465`
ou Brevo, Gmail…), `MAIL_FROM` (ex. `Magnova Studio <commande@magnova.fr>`, une adresse de ce fournisseur) et
`PUBLIC_URL` (pour le lien du ticket). En dev, `SMTP_URL=log` affiche les emails dans la console sans les envoyer.

## Agent d'impression (PC du stand)

1. Installer [Node.js](https://nodejs.org) (LTS) et [SumatraPDF](https://www.sumatrapdfreader.org).
2. Dans les préférences d'impression Windows de l'Epson L8050 : A4, papier photo brillant, qualité élevée.
3. Copier le dossier `agent/`, copier `config.example.json` en `config.json` et le remplir
   (Espace pro → Réglages → Afficher la configuration). Mettre `"dryRun": true` pour un essai sans imprimer.
4. Lancer `demarrer-agent.bat`. La page Planches de l'espace pro indique si l'agent est connecté.
5. Avant le premier événement : imprimer la page de calibration (Réglages) et vérifier au réglet
   que la règle mesure 100 mm.

## Avant le premier événement

Une fois en ligne, à faire avec le vrai matériel (rien de tout ça ne se vérifie sans lui) :

- [ ] Informations légales remplies, médiateur de la consommation choisi (adhésion payante, obligatoire).
- [ ] Les vraies dimensions des magnets et le fond perdu demandé par chaque presse, dans Produits.
- [ ] Stripe avec les clés de test : un paiement en ligne (carte 4242 4242 4242 4242), le webhook reçu, une
      annulation remboursée. Puis les clés live.
- [ ] Emails : une commande avec ton adresse, le ticket reçu, puis « prête » ; vérifier qu'ils n'arrivent pas en spam.
- [ ] De vrais iPhone et Android : photos HEIC, grosses photos, appareil photo, Safari et Chrome.
- [ ] Agent sur le PC du stand en `"dryRun": true`, puis en vrai : page de calibration (100 mm au réglet),
      une planche de chaque format, découpe à l'emporte-pièce, bandeau de texte sur un cœur.
- [ ] Vérifier si la tablette du stand est en ARM (pilote Epson).
- [ ] Répétition générale : 20 commandes depuis plusieurs téléphones, réseau lent, impression, découpe, encaissement,
      bilan et export CSV, copie de la base téléchargée.
- [ ] Plan B réseau : le serveur est en ligne, sans Internet au stand plus rien ne passe (seule la file de l'agent
      tient). Un routeur 4G de secours, ou au minimum carnet et espèces.

## Reste à faire

- Empaqueter l'agent en `.exe` (pour l'instant il faut Node sur le PC du stand).
- Phase 2 : modèles d'événement, appli pro installable.
- Lancer les tests automatiquement sur chaque PR (aucune CI pour l'instant).
