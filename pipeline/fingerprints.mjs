// Empreintes visuelles des cartes pour le scanner (src/lib/imageMatch.js) : calculées ici une fois pour toutes au lieu
// d'être téléchargées et calculées sur le téléphone pendant le scan. Même calcul que le module natif card-vision
// (Vision.kt › Fingerprint) : image sans 5 % de bords, réduite à 12 × 16, luminosité et deux couleurs normalisées.
//
// Publication : fp/<jeu>/<langue>/<extension>.json = { s: 25, c: { adresse de l'image: empreinte } }, empreinte =
// 576 valeurs × 25 en octets signés (base64). L'appli charge le fichier de l'extension d'une carte trouvée et compare
// tout de suite toutes ses versions. Images non encore calculées : l'appli les calcule elle-même, comme avant.
//
// Cache d'un jour à l'autre (dossier FP_CACHE, conservé par le workflow) : seules les nouvelles cartes sont calculées,
// des extensions les plus récentes aux plus anciennes, dans la limite de FP_BUDGET_MIN minutes par passage — le
// premier remplissage (plusieurs centaines de milliers d'images) se fait donc sur quelques jours.
import { createHash } from 'node:crypto';
import { createGunzip } from 'node:zlib';
import { createInterface } from 'node:readline';
import { Readable } from 'node:stream';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import sharp from 'sharp';
import { getJSON, fileId, sleep, writeJSON, PUBLISHED_URL } from './lib.mjs';

const W = 12;
const H = 16;
const INSET = 0.05;
const SCALE = 25; // valeur normalisée × 25 → octet signé (±5 écarts-types)
const CONCURRENCY = 16;
const RETRY_FAILED_DAYS = 7; // image introuvable : nouvel essai une semaine plus tard
const UA = 'TCGFinder-data/1.0 (+https://github.com)';

// ---------- Calcul (identique à Vision.kt) ----------
function normalize(v) {
  const mean = v.reduce((s, x) => s + x, 0) / v.length;
  const sd = Math.max(4, Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / v.length));
  return v.map((x) => (x - mean) / sd);
}
export async function fingerprintOf(buffer) {
  const img = sharp(buffer, { failOn: 'none' }).flatten({ background: '#000000' });
  const { width, height } = await img.metadata();
  const ix = Math.floor(width * INSET);
  const iy = Math.floor(height * INSET);
  // Réduction en deux temps (comme sur le téléphone) : chaque case est une vraie moyenne.
  const mid = await img.extract({ left: ix, top: iy, width: Math.max(1, width - 2 * ix), height: Math.max(1, height - 2 * iy) })
    .resize(W * 4, H * 4, { fit: 'fill', kernel: 'linear' }).removeAlpha().raw().toBuffer();
  const px = await sharp(mid, { raw: { width: W * 4, height: H * 4, channels: 3 } }).resize(W, H, { fit: 'fill', kernel: 'linear' }).raw().toBuffer();
  const y = [];
  const cb = [];
  const cr = [];
  for (let i = 0; i < W * H; i++) {
    const r = px[i * 3];
    const g = px[i * 3 + 1];
    const b = px[i * 3 + 2];
    const l = 0.299 * r + 0.587 * g + 0.114 * b;
    y.push(l);
    cb.push(b - l);
    cr.push(r - l);
  }
  const all = [...normalize(y), ...normalize(cb), ...normalize(cr)];
  return Buffer.from(Int8Array.from(all.map((v) => Math.max(-127, Math.min(127, Math.round(v * SCALE)))))).toString('base64');
}

// ---------- Cache ----------
const cacheDir = () => process.env.FP_CACHE || 'pipeline/.fpcache';
const shardOf = (url) => createHash('sha1').update(url).digest('hex').slice(0, 2);
async function loadCache() {
  const cache = new Map(); // adresse → empreinte (base64) ou « -AAAA-MM-JJ » (introuvable ce jour-là)
  const dir = cacheDir();
  if (!existsSync(dir)) return cache;
  for (const f of await readdir(dir)) {
    if (!f.endsWith('.json')) continue;
    for (const [k, v] of Object.entries(JSON.parse(await readFile(`${dir}/${f}`, 'utf8')))) cache.set(k, v);
  }
  return cache;
}
async function saveCache(cache) {
  const dir = cacheDir();
  await mkdir(dir, { recursive: true });
  const shards = new Map();
  for (const [k, v] of cache) {
    const s = shardOf(k);
    if (!shards.has(s)) shards.set(s, {});
    shards.get(s)[k] = v;
  }
  for (const [s, data] of shards) await writeFile(`${dir}/${s}.json`, JSON.stringify(data));
}

// ---------- Cartes de chaque jeu : { tcg, lang, setId, date, url (clé, celle qu'utilise l'appli), dl (à télécharger) } ----------
const STATIC = { onepiece: ['fr', 'en', 'ja', 'zh'], lorcana: ['fr', 'en', 'de', 'it'], riftbound: ['en', 'zh'], dbsfw: ['en', 'ja'], dbsmasters: ['en'], swu: ['fr', 'en', 'de', 'it', 'es'], cyberpunk: ['en'], naruto: ['fr', 'en'] };
async function localOrPublished(outDir, path) {
  try {
    return JSON.parse(await readFile(`${outDir}/${path}`, 'utf8'));
  } catch {
    return getJSON(`${PUBLISHED_URL}/${path}`).catch(() => null);
  }
}
async function staticCards(outDir) {
  const out = [];
  for (const [tcg, langs] of Object.entries(STATIC)) {
    for (const lang of langs) {
      const [sets, rows] = await Promise.all([localOrPublished(outDir, `${tcg}/${lang}/sets.json`), localOrPublished(outDir, `${tcg}/${lang}/search.json`)]);
      const dates = new Map((sets || []).map((s) => [String(s.id), s.date || s.releaseDate || '']));
      // Lignes de recherche : [id, nom, extension, numéro, image] — l'image est celle que le scan compare.
      for (const [id, name, setId, number, image] of rows || []) if (image) out.push({ tcg, lang, id: String(id), name, number: String(number ?? ''), setId: String(setId), date: dates.get(String(setId)) || '', url: image, dl: image });
    }
  }
  return out;
}
const TCGDEX = 'https://api.tcgdex.net/v2';
const POKEMON_LANGS = { en: 'en', fr: 'fr', de: 'de', it: 'it', es: 'es', pt: 'pt', ja: 'ja', zh: 'zh-tw' };
async function pokemonCards() {
  const out = [];
  for (const [lang, api] of Object.entries(POKEMON_LANGS)) {
    for (const s of (await getJSON(`${TCGDEX}/${api}/sets`).catch(() => [])) || []) {
      const full = await getJSON(`${TCGDEX}/${api}/sets/${encodeURIComponent(s.id)}`).catch(() => null);
      for (const c of full?.cards || []) {
        // L'appli affiche « <image>/low.webp » (src/api/pokemon.js › img).
        if (c.image) out.push({ tcg: 'pokemon', lang, id: c.id, name: c.name, number: String(c.localId ?? ''), setId: full.id, date: full.releaseDate || '', url: `${c.image}/low.webp`, dl: `${c.image}/low.webp` });
      }
      await sleep(30);
    }
  }
  return out;
}
async function magicCards() {
  // Toutes les impressions (Scryfall, fichier « default_cards » mis à jour chaque jour).
  // Fichier JSON Lines compressé (une carte par ligne, plus de 2 Go une fois décompressé) : lu ligne par ligne au fil
  // du téléchargement, sans jamais le garder entier en mémoire.
  const bulk = await getJSON('https://api.scryfall.com/bulk-data/default-cards');
  const out = [];
  const add = (c) => {
    if (c.digital || c.lang !== 'en') return;
    const uris = c.image_uris || c.card_faces?.[0]?.image_uris;
    // Clé : l'image « normal » que compare l'appli ; téléchargement : la « small », bien plus légère (même empreinte).
    if (uris?.normal) out.push({ tcg: 'magic', lang: 'en', id: c.id, name: c.name, number: c.collector_number, setId: c.set, date: c.released_at || '', url: uris.normal, dl: uris.small || uris.normal });
  };
  const res = await fetch(bulk.jsonl_download_uri, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const lines = createInterface({ input: Readable.fromWeb(res.body).pipe(createGunzip()), crlfDelay: Infinity });
  for await (const line of lines) if (line.trim()) add(JSON.parse(line));
  return out;
}
async function yugiohCards() {
  const all = await getJSON('https://db.ygoprodeck.com/api/v7/cardinfo.php');
  const sets = await getJSON('https://db.ygoprodeck.com/api/v7/cardsets.php').catch(() => []);
  const dates = new Map((sets || []).map((s) => [s.set_name, s.tcg_date || '']));
  const out = [];
  for (const c of all?.data || []) {
    const url = `https://images.ygoprodeck.com/images/cards_small/${c.id}.jpg`;
    for (const s of c.card_sets || []) out.push({ tcg: 'yugioh', lang: 'en', id: String(c.id), name: c.name, number: s.set_code, setId: s.set_name, date: dates.get(s.set_name) || '', url, dl: url });
  }
  return out;
}

async function download(url) {
  const res = await fetch(url, { headers: { 'User-Agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return Buffer.from(await res.arrayBuffer());
}

export async function build(outDir) {
  console.log('Empreintes visuelles des cartes (scanner)…');
  const budget = Number(process.env.FP_BUDGET_MIN || 40) * 60000; // temps de calcul (listes non comprises)
  const cache = await loadCache();
  console.log(`  empreintes : ${cache.size} en cache`);
  const lists = [];
  for (const [label, fn] of [['jeux publiés', () => staticCards(outDir)], ['Pokémon', pokemonCards], ['Magic', magicCards], ['Yu-Gi-Oh!', yugiohCards]]) {
    try {
      const l = await fn();
      console.log(`  empreintes · ${label} : ${l.length} cartes`);
      lists.push(l);
    } catch (e) {
      console.log(`  empreintes · ${label} : liste indisponible (${e.message})`);
    }
  }
  const cards = lists.flat();

  // À calculer : images jamais vues, ou introuvables il y a plus d'une semaine ; les plus récentes d'abord.
  const today = new Date().toISOString().slice(0, 10);
  const retryBefore = new Date(Date.now() - RETRY_FAILED_DAYS * 86400000).toISOString().slice(0, 10);
  const todo = new Map();
  for (const c of [...cards].sort((a, b) => String(b.date).localeCompare(String(a.date)))) {
    const v = cache.get(c.url);
    if (todo.has(c.url) || (v && !(v.startsWith('-') && v.slice(1) < retryBefore))) continue;
    todo.set(c.url, c.dl);
  }
  const queue = [...todo];
  const started = Date.now();
  let done = 0;
  let failed = 0;
  const worker = async () => {
    while (queue.length && Date.now() - started < budget) {
      const [url, dl] = queue.shift();
      try {
        cache.set(url, await fingerprintOf(await download(dl)));
        done++;
      } catch {
        cache.set(url, `-${today}`);
        failed++;
      }
      if ((done + failed) % 2000 === 0) console.log(`  empreintes : ${done + failed}/${todo.size}…`);
    }
  };
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  await saveCache(cache);
  console.log(`  empreintes : ${done} calculées aujourd'hui, ${failed} images introuvables, ${queue.length} restantes (passages suivants)`);

  // Un fichier par jeu, langue et extension, avec les empreintes connues.
  const files = new Map();
  for (const c of cards) {
    const v = cache.get(c.url);
    if (!v || v.startsWith('-')) continue;
    const path = `fp/${c.tcg}/${c.lang}/${fileId(c.setId)}.json`;
    if (!files.has(path)) files.set(path, {});
    files.get(path)[c.url] = v;
  }
  for (const [path, c] of files) await writeJSON(`${outDir}/${path}`, { s: SCALE, c });
  const total = [...files.values()].reduce((n, c) => n + Object.keys(c).length, 0);
  console.log(`  empreintes : ${files.size} fichiers d'extensions publiés (${total} cartes), sur ${new Set(cards.map((c) => c.url)).size} images`);
  await writeIndexes(outDir, cards, cache);
}

// ---------- Index par jeu et par langue : reconnaissance par l'image seule (module natif card-vision) ----------
// fpi/<jeu>/<langue>.bin : une empreinte allégée par image (288 octets signés : luminosité 12 × 16, et les deux
// couleurs réduites à 6 × 8 par moyenne de 2 × 2 cases — CardIndex.kt fait la même réduction sur l'image filmée).
// fpi/<jeu>/<langue>.json : { n, dim, s, cards: [[[id, extension, nom, numéro], …], …] } — cartes de chaque image,
// dans le même ordre (une même illustration peut servir à plusieurs cartes : rééditions).
// fpi/index.json : { « jeu/langue » : empreinte du contenu } — un téléphone ne retélécharge un index (jusqu'à 24 Mo) que
// s'il a changé. Images rangées par adresse : même contenu d'un jour à l'autre tant qu'aucune carte ne s'ajoute.
export const INDEX_DIM = 192 + 48 + 48;
export function reduce(fp) {
  const out = new Int8Array(INDEX_DIM);
  out.set(fp.subarray(0, 192), 0);
  for (let c = 1; c < 3; c++) {
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 6; x++) {
        const at = (yy, xx) => fp[c * 192 + yy * 12 + xx];
        const m = (at(2 * y, 2 * x) + at(2 * y, 2 * x + 1) + at(2 * y + 1, 2 * x) + at(2 * y + 1, 2 * x + 1)) / 4;
        out[192 + (c - 1) * 48 + y * 6 + x] = Math.round(m);
      }
    }
  }
  return out;
}
async function writeIndexes(outDir, cards, cache) {
  const groups = new Map();
  for (const c of cards) {
    const v = cache.get(c.url);
    if (!v || v.startsWith('-')) continue;
    const key = `${c.tcg}/${c.lang}`;
    if (!groups.has(key)) groups.set(key, new Map());
    const byUrl = groups.get(key);
    if (!byUrl.has(c.url)) byUrl.set(c.url, { v, cards: [] });
    byUrl.get(c.url).cards.push([c.id, c.setId, c.name, c.number]);
  }
  const published = {};
  for (const [key, byUrl] of groups) {
    const entries = [...byUrl].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, e]) => e);
    const bin = Buffer.alloc(entries.length * INDEX_DIM);
    entries.forEach((e, i) => {
      const b = Buffer.from(e.v, 'base64');
      bin.set(new Uint8Array(reduce(new Int8Array(b.buffer, b.byteOffset, b.length)).buffer), i * INDEX_DIM);
    });
    await mkdir(`${outDir}/fpi/${key.split('/')[0]}`, { recursive: true });
    await writeFile(`${outDir}/fpi/${key}.bin`, bin);
    const index = { n: entries.length, dim: INDEX_DIM, s: SCALE, cards: entries.map((e) => e.cards) };
    const h = createHash('sha1').update(bin).update(JSON.stringify(index)).digest('hex').slice(0, 16);
    published[key] = h;
    await writeJSON(`${outDir}/fpi/${key}.json`, { ...index, h });
  }
  await writeJSON(`${outDir}/fpi/index.json`, published);
  console.log(`  index de reconnaissance : ${[...groups].map(([k, m]) => `${k} ${m.size}`).join(', ')}`);
}
