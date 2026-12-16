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
5. Protection de la facture : quota de requêtes par jour (ex. 100) sur Cloud Vision API, budget avec alerte (ex. 5 €).

### Cloudflare
1. https://dash.cloudflare.com (compte gratuit) → Workers & Pages → Créer un Worker nommé `tcg-lens`.
2. Modifier le code : coller `lens-worker.js`, déployer.
3. Paramètres → Variables et secrets : secret **GOOGLE_KEY** = la clé Google ; déployer.
4. Adresse du Worker (`https://tcg-lens.<compte>.workers.dev`) dans `.env` : `EXPO_PUBLIC_LENS_URL=…`, puis recompiler l'appli.

Sans `EXPO_PUBLIC_LENS_URL`, l'appli fonctionne comme avant (lecture du texte seulement).

## Cote PriceCharting (cartes Topps)

Le même Worker donne la cote PriceCharting d'une carte Topps (sans grade, grades 7 à 9.5, PSA / BGS / CGC / SGC 10).
1. Abonnement payant PriceCharting (l'API en fait partie) → page Subscription → bouton « API/Download » : jeton de 40
   caractères. Le garder secret : il ne va jamais dans l'appli ni dans le code.
2. Cloudflare → le Worker → Modifier le code : recoller `lens-worker.js` (version avec PriceCharting), déployer.
3. Paramètres → Variables et secrets : secret **PRICECHARTING_TOKEN** = le jeton ; déployer.

Réponses gardées 24 h en cache par le Worker (l'API est limitée à une requête par seconde ; cotes mises à jour une fois
par jour). Licence : les données de l'API sont réservées à un usage interne ; les montrer aux utilisateurs d'une appli
publiée demande une licence commerciale et un accord écrit de PriceCharting (à demander avant la sortie sur le store).

## Mesure des lenteurs

Chaque réponse du relais porte un en-tête `Server-Timing` (et, pour les cotes, un champ `timing`) : temps total, cache
(hit / miss / shared), attente dans la file, temps de réponse de l'API, nombre d'essais. Une ligne par demande est
écrite dans les journaux du Worker (Cloudflare → le Worker → Observabilité / Logs, « Begin log stream »).
Test rapide (une recherche déjà faite répond en ~0,1 s, une nouvelle en ~1 s par site) :

    curl -s -D - -o /dev/null -X POST -H "content-type: application/json" -d '{"price":"2024 topps chrome mbappe 10","sites":["s"]}' <adresse du Worker>
