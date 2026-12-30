# Relais « à la Google Lens » (reconnaissance d'une carte par recherche de son image sur le web)

Le scan (mode une carte) envoie la photo d'une carte non reconnue à ce relais. Le relais la soumet à
Google Cloud Vision (« Web Detection ») et renvoie le titre le plus probable, les entités reconnues et les titres
des pages où l'image a été trouvée. L'appli s'en sert pour :
- pré-remplir la fiche d'une carte Topps (joueur ou personnage, série, année, numéro, parallèle, numérotation) ;
- retrouver une carte des autres jeux quand ni son code ni son nom n'ont été lus.

La clé Google reste dans le relais (secret Cloudflare), jamais dans l'appli.

## Mise en place

### Google Cloud
1. https://console.cloud.google.com : nouveau projet (ex. « TCG Finder Lens »).
2. Facturation activée (1 000 recherches gratuites par mois, puis environ 3,50 $ les 1 000).
3. API et services → Bibliothèque → **Cloud Vision API** → Activer.
4. API et services → Identifiants → Créer des identifiants → **Clé API** ; restriction d'API : Cloud Vision API seulement.
5. Budget avec alerte (Facturation → Budgets et alertes, ex. 1 €) ; la limite des photos est tenue par le relais (plus bas).

### Cloudflare
1. https://dash.cloudflare.com (compte gratuit) → Workers & Pages → Créer un Worker nommé `tcg-lens`.
2. Modifier le code : coller `lens-worker.js`, déployer.
3. Paramètres → Variables et secrets : secret **GOOGLE_KEY** = la clé Google ; déployer.
4. Adresse du Worker (`https://tcg-lens.<compte>.workers.dev`) dans `.env` : `EXPO_PUBLIC_LENS_URL=…`, puis recompiler l'appli.

Sans `EXPO_PUBLIC_LENS_URL`, l'appli fonctionne comme avant (lecture du texte seulement).

## Protection contre les abus et dépenses

L'adresse du relais est publique : tout est donc vérifié par le relais lui-même.
- **Photos (payantes)** : compte TCG Finder obligatoire, adresse e-mail confirmée. Le relais vérifie la preuve de connexion
  de Firebase ; 60 photos par compte et par jour.
- **Limite de toute l'appli** : 3 000 photos par mois (1 000 gratuites, puis environ 7 $ au plus), un cinquième par jour au
  plus. Au-delà : reconnaissance en pause jusqu'au mois suivant, l'appli lit seulement le texte de la carte. À changer
  dans Cloudflare : le Worker → Paramètres → Variables et secrets → variable **PHOTO_MONTH_MAX** (texte, ex. `10000` ;
  `0` arrête tout).
- **Recherches de prix** : 1 000 par jour et par compte (ou par adresse sans compte) ; 120 demandes par minute et par
  adresse. Une panne des compteurs ne bloque jamais un prix, mais arrête les photos (jamais de dépense non comptée).
- Comptes et adresses : empreintes seulement, effacées au bout de deux jours.

Alertes : `GET <adresse du Worker>/etat` donne le niveau du mois (0 : gratuit ; 1 : 80 % du gratuit ; 2 : payant ; 3 : moitié
de la part payante ; 4 : en pause). `.github/workflows/relay-watch.yml` le lit deux fois par jour et ouvre un ticket GitHub
(donc un e-mail) quand il monte. En plus, côté Google : Facturation → **Budgets et alertes** (e-mail de Google selon la
dépense réelle, avec quelques heures de retard ; une alerte n'arrête rien, c'est la limite du relais qui arrête).

Les données de la base D1 sont obligatoires pour les photos : sans la liaison **DB**, la reconnaissance est en pause.
Essais : `C:/tcgb/essais-serveur/relais-abus.mjs` et `relais-cotes.mjs` (simulateur Miniflare, aucun appel réel).

## Cote PriceCharting (cartes Topps)

Le même Worker donne la cote PriceCharting d'une carte Topps (sans grade, grades 7 à 9.5, PSA / BGS / CGC / SGC 10).
1. Abonnement payant PriceCharting (l'API en fait partie) → page Subscription → bouton « API/Download » : jeton de 40
   caractères. Le garder secret : il ne va jamais dans l'appli ni dans le code.
2. Cloudflare → le Worker → Modifier le code : recoller `lens-worker.js` (version avec PriceCharting), déployer.
3. Paramètres → Variables et secrets : secret **PRICECHARTING_TOKEN** = le jeton ; déployer.

Recherches gardées 24 h en cache par le Worker (l'API est limitée à une requête par seconde, pour toute l'appli).
Licence (réponse de PriceCharting du 11/12/2026) : affichage dans l'appli permis avec l'abonnement Legendary, avec un lien
vers la page de la carte, tant que l'appli rapporte moins de 1 000 $ par mois ; au-delà, accord commercial.

## Base commune des cotes (prix des cartes Hobby mis à jour chaque jour)

Beaucoup d'utilisateurs, une seule requête par seconde : les cotes sont donc gardées dans une base commune (Cloudflare D1).
Chaque téléphone demande en une fois les cotes de toutes ses cartes, lues dans la base sans appeler PriceCharting ; le
Worker redemande lui-même chaque carte suivie une fois par jour, une seule fois pour tout le monde (20 par minute au plus,
soit 28 800 cartes différentes par jour ; au-delà, chacune est mise à jour un peu moins souvent). La base règle aussi la
file d'attente commune à toutes les copies du Worker ; les scans passent avant les mises à jour.
1. Cloudflare → Stockage et bases de données → **D1** → Créer une base nommée `tcg-cotes` (rien à y mettre : les tables
   sont créées toutes seules).
2. Le Worker → Paramètres → **Liaisons** → Ajouter → Base de données D1 : nom de variable **DB**, base `tcg-cotes`.
3. Le Worker → Modifier le code : recoller `lens-worker.js`, déployer.
4. Le Worker → Paramètres → **Déclencheurs** → Cron → Ajouter : `* * * * *` (chaque minute).
Sans la base, les prix des cartes Hobby ne se mettent pas à jour tout seuls et la reconnaissance des photos est en pause.
Limites gratuites par jour : 100 000 requêtes, 5 millions de lignes lues (2 par carte demandée), 100 000 écrites (2 par
cote mise à jour). Plus de 28 800 cartes suivies : passer aux fichiers CSV de PriceCharting (un fichier par jour, compris
dans l'abonnement Legendary), à importer dans la même table `quotes`.

## Mesure des lenteurs

Chaque réponse du relais porte un en-tête `Server-Timing` (et, pour les cotes, un champ `timing`) : temps total, cache
(hit / miss / shared), attente dans la file, temps de réponse de l'API, nombre d'essais. Une ligne par demande est
écrite dans les journaux du Worker (Cloudflare → le Worker → Observabilité / Logs, « Begin log stream »).
Test rapide (une recherche déjà faite répond en ~0,1 s, une nouvelle en ~1 s par site) :

    curl -s -D - -o /dev/null -X POST -H "content-type: application/json" -d '{"price":"2024 topps chrome mbappe 10","sites":["s"]}' <adresse du Worker>
