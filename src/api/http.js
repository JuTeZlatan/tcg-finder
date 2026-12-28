import { Directory, File, Paths } from 'expo-file-system';

const HEADERS = { Accept: 'application/json', 'User-Agent': 'TCGFinder/1.0' };
const TIMEOUT = 15000;
// Copie des réponses gardée sur le téléphone : réutilisée telle quelle pendant 12 h, puis affichée tout de suite
// pendant qu'une version fraîche est téléchargée en arrière-plan (pour la fois suivante).
const FRESH_FOR = 12 * 3600 * 1000;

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
async function readCopy(url) {
  try {
    const f = cacheFile(url);
    if (!f?.exists) return null;
    const { at, data } = JSON.parse(await f.text());
    return { at, data };
  } catch {
    return null;
  }
}
// Lecture immédiate (copies d'écran, petites) : l'écran s'affiche dès sa première image, sans écran de chargement.
function readCopySync(url) {
  try {
    const f = cacheFile(url);
    if (!f?.exists) return null;
    const { at, data } = JSON.parse(f.textSync());
    return { at, data };
  } catch {
    return null;
  }
}
function saveCopy(url, data) {
  try {
    cacheFile(url)?.write(JSON.stringify({ at: Date.now(), data }));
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

// Scryfall : 2 recherches par seconde au plus, sinon l'accès est coupé 30 s (https://scryfall.com/docs/api/rate-limits).
// Chaque recherche attend son tour, quel que soit l'écran qui la demande.
const PACED = /^https:\/\/api\.scryfall\.com\/cards\/(search|named|random|collection)/;
let nextSlot = 0;
async function myTurn(url) {
  if (!PACED.test(url)) return;
  const at = Math.max(Date.now(), nextSlot);
  nextSlot = at + 520;
  if (at > Date.now()) await sleep(at - Date.now());
}

async function download(url, allowMissing) {
  await myTurn(url);
  let res = await fetchWithTimeout(url, { headers: HEADERS });
  // « Trop de requêtes » (429) ou panne passagère du serveur : deux nouveaux essais, après une courte attente.
  for (const wait of [800, 2000]) {
    if (res.status !== 429 && res.status < 500) break;
    // Durée demandée par le serveur (« Retry-After », en secondes), si elle est donnée.
    const asked = res.status === 429 ? Math.min(30, Number(res.headers?.get?.('retry-after')) || 0) * 1000 : 0;
    await sleep(Math.max(wait, asked));
    await myTurn(url);
    res = await fetchWithTimeout(url, { headers: HEADERS });
  }
  if (allowMissing && (res.status === 404 || res.status === 400)) return null;
  if (!res.ok) throw new Error(`HTTP ${res.status} (${url.split('/')[2]})`);
  return res.json();
}

const refreshing = new Set();
// `fresh: true` : toujours le réseau (copie seulement en secours), pour les rares cas où l'à-jour prime.
export async function getJSON(url, { allowMissing = false, fresh = false } = {}) {
  const copy = fresh ? null : await readCopy(url);
  if (copy) {
    if (Date.now() - copy.at > FRESH_FOR && !refreshing.has(url)) {
      refreshing.add(url);
      download(url, allowMissing).then((data) => saveCopy(url, data)).catch(() => {}).finally(() => refreshing.delete(url));
    }
    return copy.data;
  }
  try {
    const data = await download(url, allowMissing);
    saveCopy(url, data);
    return data;
  } catch (e) {
    const old = fresh ? await readCopy(url) : null;
    if (old) return old.data;
    throw e;
  }
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Mémorise le résultat d'une fonction asynchrone (par arguments) pour éviter les appels répétés.
// Une fois résolue, la promesse porte sa valeur (`settled`, `value`) : un écran peut l'afficher sans attendre
// (src/lib/useAsync.js), par exemple en passant à une langue déjà préchargée.
export function memo(fn) {
  const cache = new Map();
  return (...args) => {
    const key = JSON.stringify(args);
    if (!cache.has(key)) {
      const p = fn(...args).catch((e) => { cache.delete(key); throw e; });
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
      const p = compute().then(({ value }) => settle(p, value)).catch((e) => { cache.delete(key); throw e; });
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
        cache.set(key, next);
        return text === JSON.stringify(copy.data) ? undefined : value;
      })
      .catch(() => undefined);
    cache.set(key, p);
    return p;
  };
  wrapped.fresh = fn;
  return wrapped;
}

// Donnée quelconque (requête POST…) gardée sur le téléphone comme celles de getJSON : copie servie tout de suite,
// rafraîchie en arrière-plan au-delà de 12 h ; sans copie, `load()` est attendu.
export async function cachedJSON(name, load) {
  const id = `cached:${name}`;
  const copy = await readCopy(id);
  if (copy) {
    if (Date.now() - copy.at > FRESH_FOR && !refreshing.has(id)) {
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
