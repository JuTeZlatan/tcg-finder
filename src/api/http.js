import { Directory, File, Paths } from 'expo-file-system';
import { ageOf } from '../lib/age';

const HEADERS = { Accept: 'application/json', 'User-Agent': 'TCGFinder/1.0' };
const TIMEOUT = 15000;
// Copie des réponses gardée sur le téléphone : réutilisée telle quelle pendant 12 h ; plus ancienne, la réponse du jour
// est demandée (4 s au plus : la copie sert si le réseau est lent ou absent, et la réponse sert la fois suivante).
const FRESH_FOR = 12 * 3600 * 1000;
const STALE_WAIT = 4000;

// Renouvellement : tout ce qui est gardé en mémoire (memo, snapshot, onRenew) est oublié, pour repartir des données du
// jour. Sans lui, une appli laissée ouverte en arrière-plan pendant des jours garderait ses prix du premier jour.
// (Appelé au retour dans l'appli et avant la mise à jour des prix : src/lib/collection.js.)
const renewers = new Set();
const listeners = new Set();
let renewedAt = Date.now();
let renewals = 0;
export const onRenew = (fn) => { renewers.add(fn); };
export const renewCount = () => renewals;
export const subscribeRenew = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
export function renewData(minAge = 0) {
  if (ageOf(renewedAt) < minAge) return false;
  renewedAt = Date.now();
  renewals++;
  for (const fn of renewers) fn();
  for (const fn of listeners) fn();
  return true;
}

// Demandes restées sans réponse à jour (réseau absent, serveur en panne) : une ancienne copie a servi, ou rien.
// `files` : fichiers publiés par la collecte (src/api/dataSource.js), `requests` : sites interrogés en direct.
export const troubles = { files: 0, requests: 0 };

// Clé de fichier courte et stable pour une adresse (empreinte djb2 + longueur).
const hashOf = (s) => {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0;
  return `${(h >>> 0).toString(36)}-${s.length}`;
};
let dir = null;
const cacheFile = (url) => {
  try {
    if (!dir) {
      dir = new Directory(Paths.cache, 'http-cache');
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
    }
    return new File(dir, `${hashOf(url)}.json`);
  } catch {
    return null;
  }
};
// Copie lue : `u` est l'adresse enregistrée avec elle — deux adresses peuvent avoir la même empreinte, la réponse de
// l'une ne doit jamais servir pour l'autre (copies d'avant cette vérification : sans `u`, acceptées).
const copyOf = (url, text) => {
  const { at, data, u } = JSON.parse(text);
  return u && u !== url ? null : { at, data };
};
async function readCopy(url) {
  try {
    const f = cacheFile(url);
    return f?.exists ? copyOf(url, await f.text()) : null;
  } catch {
    return null;
  }
}
// Lecture immédiate (copies d'écran, petites) : l'écran s'affiche dès sa première image, sans écran de chargement.
function readCopySync(url) {
  try {
    const f = cacheFile(url);
    return f?.exists ? copyOf(url, f.textSync()) : null;
  } catch {
    return null;
  }
}
// (écriture en arrière-plan ; impossible — espace disque… —, elle est sans conséquence)
function saveCopy(url, data) {
  try {
    cacheFile(url)?.write(JSON.stringify({ at: Date.now(), u: url, data }))?.catch(() => {});
  } catch {
    // copie impossible : sans conséquence
  }
}

// Requête avec délai maximum : un réseau lent ne bloque jamais un écran indéfiniment.
export async function fetchWithTimeout(url, options = {}, timeout = TIMEOUT) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Cadence demandée par les sites interrogés en direct (au-delà, l'accès est coupé) : chaque demande attend son tour, quel
// que soit l'écran qui la fait.
// - Scryfall (https://scryfall.com/docs/api/rate-limits) : 2 recherches par seconde, 10 autres demandes par seconde.
// - YGOPRODeck (https://ygoprodeck.com/api-guide/) : 20 demandes par seconde (au-delà : bloqué une heure).
const PACES = [
  [/^https:\/\/api\.scryfall\.com\/cards\/(search|named|random|collection)/, 520],
  [/^https:\/\/api\.scryfall\.com\//, 120],
  [/^https:\/\/db\.ygoprodeck\.com\//, 100],
];
const nextSlot = PACES.map(() => 0);
async function myTurn(url) {
  const n = PACES.findIndex(([re]) => re.test(url));
  if (n < 0) return;
  const now = Date.now();
  // (horloge reculée entre-temps : la file repart de maintenant)
  const at = nextSlot[n] - now > 60000 ? now : Math.max(now, nextSlot[n]);
  nextSlot[n] = at + PACES[n][1];
  if (at > Date.now()) await sleep(at - Date.now());
}

async function download(url, allowMissing, body) {
  const options = body ? { method: 'POST', headers: { ...HEADERS, 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : { headers: HEADERS };
  await myTurn(url);
  let res = await fetchWithTimeout(url, options);
  // « Trop de requêtes » (429) ou panne passagère du serveur : deux nouveaux essais, après une courte attente.
  for (const wait of [800, 2000]) {
    if (res.status !== 429 && res.status < 500) break;
    // Durée demandée par le serveur (« Retry-After », en secondes), si elle est donnée.
    const asked = res.status === 429 ? Math.min(30, Number(res.headers?.get?.('retry-after')) || 0) * 1000 : 0;
    await sleep(Math.max(wait, asked));
    await myTurn(url);
    res = await fetchWithTimeout(url, options);
  }
  if (allowMissing && (res.status === 404 || res.status === 400)) return null;
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status} (${url.split('/')[2]})`), { status: res.status });
  return res.json();
}

// Réponse absente du site (404…) : ce n'est pas une panne.
const isTrouble = (e) => !(e?.status >= 400 && e.status < 500 && e.status !== 429);

const inflight = new Map(); // adresse → demande en cours (partagée par ceux qui la font en même temps)
// `maxAge` : durée pendant laquelle la copie est réutilisée telle quelle (données qui ne changent presque jamais :
// plus longue). `body` : demande POST (JSON), jamais gardée en copie.
export async function getJSON(url, { allowMissing = false, maxAge = FRESH_FOR, body = null } = {}) {
  if (body) return download(url, allowMissing, body);
  const copy = await readCopy(url);
  if (copy && ageOf(copy.at) <= maxAge) return copy.data;
  if (!inflight.has(url)) {
    inflight.set(url, download(url, allowMissing).then((data) => {
      saveCopy(url, data);
      return data;
    }).catch((e) => {
      if (isTrouble(e)) troubles.requests++;
      throw e;
    }).finally(() => inflight.delete(url)));
  }
  const answer = inflight.get(url);
  if (!copy) return answer;
  let late = true;
  return Promise.race([
    answer.then((data) => { late = false; return data; }, () => { late = false; return copy.data; }),
    sleep(STALE_WAIT).then(() => { if (late) troubles.requests++; return copy.data; }),
  ]);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Mémorise le résultat d'une fonction asynchrone (par arguments) pour éviter les appels répétés.
// Une fois résolue, la promesse porte sa valeur (`settled`, `value`) : un écran peut l'afficher sans attendre
// (src/lib/useAsync.js), par exemple en passant à une langue déjà préchargée.
export function memo(fn) {
  const cache = new Map();
  onRenew(() => cache.clear());
  return (...args) => {
    const key = JSON.stringify(args);
    if (!cache.has(key)) {
      const p = fn(...args).catch((e) => { if (cache.get(key) === p) cache.delete(key); throw e; });
      p.then((value) => { p.settled = true; p.value = value; }, () => {});
      cache.set(key, p);
    }
    return cache.get(key);
  };
}

// Résultat prêt à afficher d'un écran (extensions d'un jeu, cartes d'une extension, fiche…), gardé sur le téléphone :
// après une fermeture de l'appli, l'écran s'affiche aussitôt avec ce résultat, sans relire ni recalculer les gros
// fichiers (prix de tout le jeu…). Le calcul à jour se fait ensuite en arrière-plan (`promise.refresh`, repris par
// useAsync, qui n'affiche la nouvelle version que si elle a changé) et remplace la copie pour la fois suivante.
// `fn.fresh` : la fonction d'origine, pour les cas où l'à-jour prime (prix enregistré à l'ajout d'une carte).
const SNAPSHOT_DELAY = 1500; // laisse l'écran s'afficher avant de lancer le calcul à jour
const SNAPSHOT_MAX = 4e6; // caractères : au-delà, pas de copie
export function snapshot(name, fn) {
  const cache = new Map();
  onRenew(() => cache.clear());
  const wrapped = (...args) => {
    const key = JSON.stringify(args);
    if (cache.has(key)) return cache.get(key);
    const id = `snapshot:${name}:${key}`;
    const settle = (p, value) => { p.settled = true; p.value = value; return value; };
    const compute = () => Promise.resolve(fn(...args)).then((value) => {
      try {
        const text = JSON.stringify(value);
        if (text && text.length < SNAPSHOT_MAX) saveCopy(id, value);
        return { value, text };
      } catch {
        return { value, text: null };
      }
    });
    const copy = readCopySync(id);
    if (!copy) {
      const p = compute().then(({ value }) => settle(p, value)).catch((e) => { if (cache.get(key) === p) cache.delete(key); throw e; });
      cache.set(key, p);
      return p;
    }
    // Copie trouvée : promesse déjà résolue (affichée sans attendre), calcul à jour en arrière-plan ; la promesse
    // suivante porte la valeur fraîche.
    const p = Promise.resolve(copy.data);
    settle(p, copy.data);
    p.refresh = new Promise((resolve) => setTimeout(resolve, SNAPSHOT_DELAY))
      .then(compute)
      .then(({ value, text }) => {
        const next = Promise.resolve(value);
        settle(next, value);
        if (cache.get(key) === p) cache.set(key, next);
        return text === JSON.stringify(copy.data) ? undefined : value;
      })
      .catch(() => undefined);
    cache.set(key, p);
    return p;
  };
  wrapped.fresh = fn;
  return wrapped;
}

// Donnée quelconque (requête POST…) gardée sur le téléphone : copie servie tout de suite, rafraîchie en arrière-plan
// au-delà de 12 h (pour la fois suivante) ; sans copie, `load()` est attendu.
const refreshing = new Set();
export async function cachedJSON(name, load) {
  const id = `cached:${name}`;
  const copy = await readCopy(id);
  if (copy) {
    if (ageOf(copy.at) > FRESH_FOR && !refreshing.has(id)) {
      refreshing.add(id);
      load().then((data) => saveCopy(id, data)).catch(() => {}).finally(() => refreshing.delete(id));
    }
    return copy.data;
  }
  const data = await load();
  saveCopy(id, data);
  return data;
}

export const num = (v) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) && n > 0 ? n : null;
};

// Retire les lignes vides d'une liste [cléDeTraduction, valeur].
export const clean = (rows) =>
  rows.filter(([, v]) => v !== undefined && v !== null && v !== '' && !(Array.isArray(v) && !v.length));

// Ménage des copies : celles qui n'ont pas servi à une mise à jour depuis longtemps sont supprimées (un dossier de copies
// sans limite finirait par remplir le téléphone). Fait par petits groupes, longtemps après l'ouverture de l'appli.
export async function cleanFolder(folder, maxAge, now = Date.now()) {
  let removed = 0;
  try {
    if (!folder.exists) return 0;
    const files = folder.list();
    for (let i = 0; i < files.length; i++) {
      if (i % 50 === 49) await sleep(30);
      const f = files[i];
      try {
        if (f instanceof File && now - (f.lastModified ?? now) > maxAge) {
          f.delete();
          removed++;
        }
      } catch {
        // fichier en cours d'utilisation : au prochain ménage
      }
    }
  } catch {
    // dossier illisible : sans conséquence
  }
  return removed;
}
export const cleanHttpCache = () => cleanFolder(new Directory(Paths.cache, 'http-cache'), 30 * 86400000);
