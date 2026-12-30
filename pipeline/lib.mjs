// Outils communs au script de collecte (Node 20+, aucune dépendance).
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { finishesOf, pricesForFinish, storedFinish, finishesOfSource } from '../src/lib/finishCore.js';
import { decodeHistory, encodeHistory } from '../src/lib/historyCodec.js';
import { keepFinishes } from './keep.mjs';

const UA = 'TCGFinder-data/1.0 (+https://github.com)';
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Pannes passagères des sources (serveur surchargé, coupure réseau, page d'erreur à la place du JSON) :
// jusqu'à 4 essais, espacés de 2 s, 8 s puis 18 s. Une page absente (404) n'est pas réessayée.
// Coupe-circuit : un site qui a échoué 5 fois de suite (tous essais épuisés) est tenu pour en panne jusqu'à la fin
// de la collecte — ses requêtes suivantes échouent tout de suite au lieu d'attendre chacune ~30 s.
const RETRIES = 4;
export const backoff = (attempt) => sleep(2000 * attempt * attempt);
const downStreak = new Map();
const hostOf = (url) => { try { return new URL(url).host; } catch { return url; } };

export async function attempts(url, retries, once) {
  const host = hostOf(url);
  if ((downStreak.get(host) || 0) >= 5) throw new Error(`${url} : ${host} en panne pendant cette collecte`);
  for (let attempt = 1; ; attempt++) {
    try {
      const out = await once();
      downStreak.set(host, 0);
      return out;
    } catch (e) {
      if (attempt >= retries) {
        downStreak.set(host, (downStreak.get(host) || 0) + 1);
        throw new Error(`${url} : ${e.message}`);
      }
      // « Trop de requêtes » : la durée demandée par le serveur, si elle est plus longue.
      await Promise.all([backoff(attempt), sleep(Math.min(60, e.retryAfter || 0) * 1000)]);
    }
  }
}

async function fetchOnce(url, accept) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, Accept: accept } });
  if (res.status === 404) return null;
  if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { retryAfter: Number(res.headers.get('retry-after')) || 0 });
  return res;
}

const request = (url, { retries = RETRIES, accept = 'application/json' } = {}) => attempts(url, retries, () => fetchOnce(url, accept));

// JSON lu dans la même boucle d'essais : une réponse 200 qui n'est pas du JSON (« no available server ») est réessayée.
export const getJSON = (url, { retries = RETRIES, accept = 'application/json' } = {}) =>
  attempts(url, retries, async () => {
    const res = await fetchOnce(url, accept);
    return res ? res.json() : null;
  });

export async function getText(url, opts) {
  const res = await request(url, { accept: 'text/html', ...opts });
  return res ? res.text() : null;
}

// Données publiées la veille (GitHub Pages) : permet de ne refaire chaque jour que ce qui manque encore.
export const PUBLISHED_URL = process.env.PUBLISHED_URL || 'https://jutezlatan.github.io/tcg-finder';
export const previousJSON = (path) => getJSON(`${PUBLISHED_URL}/${path}`).catch(() => null);

export async function writeJSON(path, data) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, JSON.stringify(data));
}

export const num = (v) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

export const clean = (rows) => rows.filter(([, v]) => v !== undefined && v !== null && v !== '' && v !== '-');

// Nom de fichier sûr pour un identifiant d'extension.
export const fileId = (id) => String(id).replace(/[^A-Za-z0-9._-]/g, '_');

// Comparaison de noms tolérante (casse, accents, ponctuation).
export const normName = (s) =>
  String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Similarité de deux textes (coefficient de Dice sur les paires de lettres), de 0 à 1.
export function similarity(a, b) {
  const pairs = (s) => {
    const f = normName(s).replace(/ /g, '');
    const m = new Map();
    for (let i = 0; i < f.length - 1; i++) m.set(f.slice(i, i + 2), (m.get(f.slice(i, i + 2)) || 0) + 1);
    return m;
  };
  const pa = pairs(a);
  const pb = pairs(b);
  let inter = 0;
  let total = 0;
  for (const n of pa.values()) total += n;
  for (const [p, n] of pb) {
    total += n;
    inter += Math.min(n, pa.get(p) || 0);
  }
  return total ? (2 * inter) / total : 0;
}

const ENTITIES ={ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export function htmlToText(html) {
  return String(html ?? '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>\s*<p>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => {
      if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
      return ENTITIES[e] ?? m;
    })
    .replace(/[ \t]+/g, ' ')
    .trim();
}

// ---------- Cardmarket : fichiers publics quotidiens (catalogue + guide des prix) ----------
const CM = 'https://downloads.s3.cardmarket.com/productCatalog';

// Caractéristiques d'un produit TCGplayer quand aucune carte de base ne les fournit (cartes ajoutées depuis TCGplayer) :
// type, rareté, couleur, coût… et texte. Le type range la carte dans l'appli (personnage, événement, lieu…).
const TCGPLAYER_FIELDS = { CardType: 'type', 'Card Type': 'type', Rarity: 'rarity', Color: 'color', Cost: 'cost', Power: 'power', Subtypes: 'subTypes', Domain: 'domain', Might: 'might' };
export function tcgplayerDetails(p) {
  const ext = Object.fromEntries((p.extendedData || []).map((e) => [e.name, htmlToText(e.value)]));
  return {
    details: clean([['number', p.number], ...Object.entries(TCGPLAYER_FIELDS).map(([k, key]) => [key, ext[k]?.replace(/;/g, ', ')])]),
    texts: ext.Description ? [{ titleKey: 'effect', body: ext.Description }] : [],
  };
}

export async function loadCardmarket(gameId) {
  const [catalog, guide] = await Promise.all([
    getJSON(`${CM}/productList/products_singles_${gameId}.json`),
    getJSON(`${CM}/priceGuide/price_guide_${gameId}.json`),
  ]);
  const prices = new Map(guide.priceGuides.map((p) => [p.idProduct, p]));
  return { products: catalog.products, prices };
}

const median = (values) => {
  const v = [...values].sort((a, b) => a - b);
  return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
};

// Prix de référence Cardmarket robuste : médiane de tendance / moyennes (une « tendance » peut rester bloquée
// à un plancher quand la carte se vend peu), relevée au prix de l'annonce la moins chère s'il est plus haut
// (dans la limite du raisonnable). `foil` : la carte n'existe qu'en foil → on lit les champs « -holo ».
// Selon le jeu, Cardmarket nomme les champs foil « -foil » (One Piece, Lorcana, Riftbound) ou « -holo » (Pokémon).
const foilSuffix = (guide) => ('trend-foil' in guide || 'avg-foil' in guide ? '-foil' : '-holo');

// Lire les prix foil seulement si Cardmarket en a : soit la carte n'existe qu'en foil (demandé par l'appelant),
// soit aucune vente « normale » n'est enregistrée alors que des ventes foil existent.
function useFoil(guide, foil) {
  const fs = foilSuffix(guide);
  const hasFoil = ['avg', 'avg7', 'avg30', 'trend'].some((k) => num(guide[k + fs]) != null);
  return hasFoil && (foil || guide.avg == null);
}

// `noFoil` : la foil est vendue comme une carte à part (Star Wars « (Foil) », « (Hyperspace Foil) ») ; les champs foil
// de Cardmarket lui reviennent, jamais à la version normale.
export function cardmarketRef(guide, { foil = false, noFoil = false } = {}) {
  if (!guide) return null;
  const fs = foilSuffix(guide);
  const read = (suffix) => {
    const all = ['trend', 'avg', 'avg7', 'avg30'].map((k) => num(guide[k + suffix])).filter(Boolean);
    if (!all.length) return null;
    // Carte qui se vend peu : une statistique peut être aberrante (tendance à 0,02 € quand les ventes sont à 150 €).
    // On écarte celles à plus de ×10 de la médiane des autres.
    const stats = all.filter((v, i) => {
      const others = all.filter((_, j) => j !== i);
      if (others.length < 2) return true;
      const m = median(others);
      return v <= m * 10 && v >= m / 10;
    });
    let ref = median(stats.length ? stats : all);
    const low = num(guide['low' + suffix]);
    if (low && low > ref && low < ref * 10) ref = low;
    return Math.round(ref * 100) / 100;
  };
  if (noFoil) return read('');
  return useFoil(guide, foil) ? read(fs) ?? read('') : read('') ?? read(fs);
}

// Offre la moins chère d'un produit Cardmarket (normale ou foil), même sans aucune vente : sert seulement à écarter
// un produit dont même l'offre la moins chère est sans commune mesure avec la carte (Seraphine Rare à 0,20 € associée
// à un produit sans vente proposé à 929 €).
export function cardmarketLow(guide) {
  if (!guide) return null;
  const lows = [num(guide.low), num(guide['low' + foilSuffix(guide)])].filter(Boolean);
  return lows.length ? Math.min(...lows) : null;
}

export function cardmarketBlock(guide, url, { foil = false, noFoil = false } = {}) {
  if (!guide) return null;
  const fs = foilSuffix(guide);
  const items = [
    ['trend'], ['avg'], ['low'], ['avg7'], ['avg30'], ['trend', 'foil', `trend${fs}`], ['avg', 'foil', `avg${fs}`], ['low', 'foil', `low${fs}`],
  ]
    .map(([label, variant, key]) => ({ label, variant, value: num(guide[key || label]), currency: 'EUR' }))
    .filter((i) => i.value)
    // Carte foil uniquement : les champs « normaux » ne reflètent aucune vente (souvent bloqués à 0,15 €).
    .filter((i) => (noFoil ? !i.variant : i.variant || !useFoil(guide, foil)));
  if (!items.length) return null;
  const ref = cardmarketRef(guide, { foil, noFoil });
  return { source: 'Cardmarket', items, ref: ref && { value: ref, currency: 'EUR' }, url };
}

// Taux USD → EUR du jour (BCE via Frankfurter).
let usdToEur = null;
let usdToEurKnown = false; // cours réellement lu (sinon 0,9 par défaut : pas enregistré dans l'historique)
export async function getUsdToEur() {
  if (usdToEur) return usdToEur;
  const res = await getJSON('https://api.frankfurter.dev/v1/latest?from=USD&to=EUR').catch(() => null);
  usdToEur = res?.rates?.EUR ?? 0.9;
  usdToEurKnown = !!res?.rates?.EUR;
  return usdToEur;
}

// Meilleure association n cartes ↔ k produits (chaque produit au plus une fois, une carte peut rester sans produit).
// Les groupes sont petits (versions d'une même carte) : recherche exhaustive avec élagage.
function bestAssignment(n, k, cost) {
  let best = Infinity;
  let bestA = null;
  const used = new Array(k).fill(false);
  const a = new Array(n).fill(-1);
  (function rec(i, acc) {
    if (acc >= best) return;
    if (i === n) { best = acc; bestA = [...a]; return; }
    for (let j = 0; j < k; j++) {
      if (used[j]) continue;
      used[j] = true; a[i] = j;
      rec(i + 1, acc + cost(i, j));
      used[j] = false;
    }
    a[i] = -1;
    rec(i + 1, acc + cost(i, -1));
  })(0, 0);
  return bestA;
}

const logGap = (a, b) => Math.abs(Math.log(a / b));

// Extension sortie il y a moins de 40 jours : peu de ventes, prix très différents d'un site à l'autre.
// On accepte alors un écart de prix 2,5 fois plus grand avant de rejeter une association.
export const RECENT_DAYS = 40;
export const RECENT_TOLERANCE = 2.5;
// Date de sortie réelle d'un groupe TCGplayer (« 2026-11-06T00:00:00 ») : TCGCSV donne la date du jour, à la seconde
// (« 2026-12-06T20:00:04.91Z »), aux groupes sans date (anciens blisters, coffrets…), qui ne sont pas des nouveautés.
export const groupDate = (g) => (/T00:00:00$/.test(g?.publishedOn || '') ? g.publishedOn.slice(0, 10) : null);
export const releasedWithin = (g, days) => { const d = groupDate(g); return !!d && Date.now() - Date.parse(d) < days * 864e5; };

export const isRecent = (date) => !!date && Date.now() - Date.parse(date) < RECENT_DAYS * 86400000;

// Associe des cartes à des produits d'un autre catalogue quand il n'existe pas d'identifiant commun.
// - Les produits sont regroupés par « extension » (groupOf) ; on essaie chaque extension qui partage
//   assez de clés (code ou nom) avec les cartes, et on garde celle dont les prix concordent le mieux.
// - À clé égale (versions alternatives d'une carte), les versions ont des prix très différents :
//   on choisit l'association qui rapproche le plus les prix (refOfCard ↔ refOfProduct, en euros),
//   et à défaut de prix, l'ordre (n-ième carte ↔ n-ième produit) ou `prior(card, product)`.
// - Une association dont les prix diffèrent de plus de `maxRatio` est rejetée (mieux vaut pas de prix qu'un faux),
//   sauf marge élargie quand `tolerant(card, product)` (extension récente : prix encore instables).
// Index « extension → clé → produits », à construire une fois quand on associe beaucoup d'extensions.
export function buildProductIndex(products, keyOfProduct, groupOf) {
  const byGroup = new Map();
  const groupsByKey = new Map();
  for (const p of products) {
    const key = keyOfProduct(p);
    if (!key) continue;
    const g = groupOf(p);
    if (!byGroup.has(g)) byGroup.set(g, new Map());
    const m = byGroup.get(g);
    if (!m.has(key)) m.set(key, []);
    m.get(key).push(p);
    if (!groupsByKey.has(key)) groupsByKey.set(key, new Set());
    groupsByKey.get(key).add(g);
  }
  return { byGroup, groupsByKey };
}

export function matchByPrice({ products, index, cards, keyOfProduct, keyOfCard, groupOf, refOfCard, refOfProduct, floorOfProduct, prior, minRatio = 0, maxRatio = 4, tolerant }) {
  const { byGroup, groupsByKey } = index || buildProductIndex(products, keyOfProduct, groupOf);
  const keys = new Set(cards.map(keyOfCard));
  // Seules les extensions qui partagent au moins une clé sont évaluées.
  const touched = new Set();
  for (const k of keys) for (const g of groupsByKey.get(k) || []) touched.add(g);
  const scores = [...touched].map((g) => {
    const m = byGroup.get(g);
    return [g, [...keys].filter((k) => m.has(k)).length];
  });
  const bestScore = Math.max(0, ...scores.map(([, s]) => s));
  if (bestScore < Math.min(3, keys.size) || bestScore < keys.size * minRatio) return new Map();
  const candidates = scores.filter(([, s]) => s >= bestScore * 0.5).map(([g]) => g);

  const cardRefs = new Map(cards.map((c) => [c, refOfCard(c)]));
  // Produit sans prix de référence (aucune vente) : écarté si même son offre la moins chère dépasse 10 fois le prix
  // de la carte (Seraphine Rare à 0,20 € et un produit sans vente à 929 €).
  const tooDear = (r, p) => {
    const floor = floorOfProduct?.(p);
    return !!floor && floor > r * 10;
  };
  let best = { quality: -1, result: new Map() };
  for (const g of candidates) {
    const m = byGroup.get(g);
    const result = new Map();
    const groups = new Map();
    for (const c of cards) {
      const k = keyOfCard(c);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(c);
    }
    for (const [k, group] of groups) {
      const prods = (m.get(k) || []).slice().sort((a, b) => (a.idProduct ?? a.productId) - (b.idProduct ?? b.productId));
      if (!prods.length) continue;
      const prodRefs = prods.map(refOfProduct);
      const cost = (i, j) => {
        if (j < 0) return 1.5;
        const r = cardRefs.get(group[i]);
        if (r && prodRefs[j]) return logGap(r, prodRefs[j]);
        if (r && tooDear(r, prods[j])) return 3; // (produit sans vente dont l'offre la moins chère est démesurée)
        return (prior ? prior(group[i], prods[j]) : 0.7) + 0.05 * Math.abs(i - j);
      };
      const assign = group.length <= 7 && prods.length <= 9
        ? bestAssignment(group.length, prods.length, cost)
        : group.map((_, i) => (i < prods.length ? i : -1));
      assign.forEach((j, i) => { if (j >= 0) result.set(group[i], prods[j]); });
    }
    let quality = 0;
    for (const [c, p] of result) {
      const r = cardRefs.get(c);
      const pr = refOfProduct(p);
      if (r && pr && logGap(r, pr) < Math.log(2.5)) quality++;
    }
    quality += result.size / 1000; // départage : plus de cartes associées
    if (quality > best.quality) best = { quality, result };
  }
  for (const [c, p] of best.result) {
    const r = cardRefs.get(c);
    const pr = refOfProduct(p);
    if (r && pr && logGap(r, pr) > Math.log(maxRatio * (tolerant?.(c, p) ? RECENT_TOLERANCE : 1))) best.result.delete(c);
    else if (r && !pr && tooDear(r, p)) best.result.delete(c);
  }
  return best.result;
}

// ---------- TCGplayer via TCGCSV (miroir quotidien gratuit des prix TCGplayer) ----------
const TCGCSV = 'https://tcgcsv.com/tcgplayer';

export async function tcgcsvCategoryId(nameIncludes) {
  const { results } = await getJSON(`${TCGCSV}/categories`);
  return results.find((c) => c.name.toLowerCase().includes(nameIncludes.toLowerCase()))?.categoryId;
}

// productId → [{ subTypeName, marketPrice, lowPrice… }]
export async function tcgcsvPrices(categoryId, groupIds) {
  if (!groupIds) groupIds = (await getJSON(`${TCGCSV}/${categoryId}/groups`)).results.map((g) => g.groupId);
  const map = new Map();
  for (const g of groupIds) {
    const res = await getJSON(`${TCGCSV}/${categoryId}/${g}/prices`);
    for (const p of res?.results || []) {
      if (!map.has(p.productId)) map.set(p.productId, []);
      map.get(p.productId).push(p);
    }
    await sleep(100);
  }
  return map;
}

export async function tcgcsvGroups(categoryId) {
  return (await getJSON(`${TCGCSV}/${categoryId}/groups`)).results;
}

// Produits d'une extension TCGplayer avec leur numéro de carte, leur image et leurs prix.
export async function tcgcsvGroupProducts(categoryId, groupId) {
  const [products, prices] = await Promise.all([
    getJSON(`${TCGCSV}/${categoryId}/${groupId}/products`),
    getJSON(`${TCGCSV}/${categoryId}/${groupId}/prices`),
  ]);
  const byId = new Map();
  for (const p of prices?.results || []) {
    if (!byId.has(p.productId)) byId.set(p.productId, []);
    byId.get(p.productId).push(p);
  }
  return (products?.results || []).map((p) => ({
    productId: p.productId,
    groupId,
    name: p.name,
    number: p.extendedData?.find((e) => e.name === 'Number')?.value,
    image: p.imageUrl ? p.imageUrl.replace(/_\d+w\.jpg$/, '_in_1000x1000.jpg') : null,
    thumb: p.imageUrl ? p.imageUrl.replace(/_\d+w\.jpg$/, '_400w.jpg') : null,
    url: p.url,
    extendedData: p.extendedData, // caractéristiques (rareté, effet, coût…) affichées sur la fiche
    prices: byId.get(p.productId) || [],
  }));
}

// La carte n'existe qu'en finition foil (pas de prix « Normal ») : à comparer au prix foil de Cardmarket.
export const isFoilOnly = (entries) => !!entries?.length && !entries.some((p) => p.subTypeName === 'Normal');

export const tcgplayerRef = (entries) => {
  const main = entries?.find((p) => p.subTypeName === 'Normal' && num(p.marketPrice)) ?? entries?.find((p) => num(p.marketPrice));
  return main ? num(main.marketPrice) : null;
};

export function tcgplayerBlock(entries, url) {
  if (!entries?.length) return null;
  const items = [];
  for (const p of entries) {
    const variant = p.subTypeName?.toLowerCase();
    if (num(p.marketPrice)) items.push({ label: 'market', variant, value: num(p.marketPrice), currency: 'USD' });
    if (num(p.lowPrice)) items.push({ label: 'low', variant, value: num(p.lowPrice), currency: 'USD' });
  }
  if (!items.length) return null;
  const ref = tcgplayerRef(entries);
  return { source: 'TCGplayer', items, ref: ref && { value: ref, currency: 'USD' }, url };
}

// ---------- Variantes connues seulement de TCGplayer ----------
// Les catalogues officiels ne listent pas tout ce qui se vend : avant-premières, promos de tournoi, SP, cartes
// numérotées, signées, cartes exclusives d'un coffret… Chaque carte TCGplayer (produit numéroté) qu'aucune carte ne
// référence devient une carte, même sans prix encore (une carte qui vient de sortir n'a souvent pas de prix de marché
// pendant plusieurs jours : elle doit pouvoir être ajoutée à la collection dès sa sortie) :
// `makeCard(product, group)` la construit (souvent à partir de la carte de base de même numéro), puis elle rejoint
// l'extension reliée à son groupe TCGplayer (`set.tcgGroupId`), ou une nouvelle extension à son nom.
// Renvoie les cartes ajoutées par extension, pour leur associer ensuite un prix Cardmarket.
export function addTcgplayerVariants({ sets, products, groups, makeCard, setIdPrefix = 'tcg-' }) {
  const linked = new Set();
  for (const s of sets) {
    for (const c of s.cards) {
      for (const m of JSON.stringify([c.links, c.prices]).matchAll(/tcgplayer\.com\/product\/(\d+)/g)) linked.add(Number(m[1]));
    }
  }
  const bySetGroup = new Map(sets.filter((s) => s.tcgGroupId).map((s) => [s.tcgGroupId, s]));
  const added = new Map(); // set → [{ card, product }]
  for (const p of products) {
    if (!p.number || linked.has(p.productId)) continue;
    const g = groups.get(p.groupId);
    const card = makeCard(p, g);
    if (!card) continue;
    card.prices = (card.prices || []).filter(Boolean); // pas encore de prix : aucun bloc vide
    let set = bySetGroup.get(p.groupId);
    if (!set) {
      const date = groupDate(g) || '';
      const code = g?.abbreviation || String(p.groupId);
      set = { id: setIdPrefix + code, name: g?.name || code, subtitle: date ? `${code} · ${date}` : code, date, cards: [], tcgGroupId: p.groupId };
      sets.push(set);
      bySetGroup.set(p.groupId, set);
    }
    set.cards.push(card);
    linked.add(p.productId);
    if (!added.has(set)) added.set(set, []);
    added.get(set).push({ card, product: p });
  }
  sets.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  return added;
}

// Visuel d'extension pour les jeux sans logo publié (One Piece, Lorcana, Riftbound, Dragon Ball) : image du booster
// (sinon de la boîte, sinon du premier produit scellé) du groupe TCGplayer relié à l'extension (`set.tcgGroupId`).
// Produit sans photo (réponse 403) : le suivant de la liste sert à la place.
const sealedCache = new Map();
export async function groupImage(categoryId, groupId) {
  if (!sealedCache.has(groupId)) {
    const sealed = (await tcgcsvGroupProducts(categoryId, groupId).catch(() => [])).filter((p) => !p.number && p.thumb);
    const plain = sealed.filter((p) => !/case|bundle|sleeved|blister/i.test(p.name));
    const ranked = [...[/booster pack/i, /booster (box|display)/i, /booster|deck/i].flatMap((re) => plain.filter((p) => re.test(p.name))), ...sealed];
    let image = null;
    for (const url of [...new Set(ranked.map((p) => p.thumb.replace(/_400w\.jpg$/, '_200w.jpg')))].slice(0, 8)) {
      if ((await imageExists(url)) !== false) { // (site injoignable : dans le doute, l'image est gardée)
        image = url;
        break;
      }
    }
    sealedCache.set(groupId, image);
  }
  return sealedCache.get(groupId);
}

export async function addSetImages(sets, categoryId) {
  for (const set of sets) {
    if (!set.logo && set.tcgGroupId) set.logo = (await groupImage(categoryId, set.tcgGroupId)) || undefined;
  }
}

// Mention entre parenthèses d'un produit TCGplayer (« Rebecca (Championship 2024) » → « (Championship 2024) »), avec
// celle entre crochets qui la suit (« Koby (Online Regional 2023) [Winner] » : Participant, Finaliste et Gagnant sont
// trois cartes différentes, à ne pas confondre sous le même nom).
export const productTag = (name) => name.match(/\s*((?:\([^)]*\)\s*)+(?:\[[^\]]*\]\s*)*|(?:\[[^\]]*\]\s*)+)$/)?.[1]?.trim();

// ---------- Écriture d'un jeu : sets.json, sets/<id>.json, search.json ----------
// Un produit TCGplayer ne correspond qu'à une carte. Les sources le relient parfois aussi à une promo de même nom
// (LorcanaJSON : promo « Stitch - Rock Star » reliée au produit de la carte de base) : le prix est alors gardé pour
// la carte dont le prix Cardmarket concorde le mieux (à défaut la carte de base, sinon la première), retiré des autres.
function dedupeTcgplayer(sets) {
  const byProduct = new Map();
  for (const s of sets) {
    for (const c of s.cards) {
      const tp = c.prices.find((p) => p.source === 'TCGplayer');
      const id = tp?.url?.match(/product\/(\d+)/)?.[1];
      if (!id) continue;
      if (!byProduct.has(id)) byProduct.set(id, []);
      byProduct.get(id).push({ c, tp });
    }
  }
  let removed = 0;
  for (const list of byProduct.values()) {
    if (list.length < 2) continue;
    const gap = ({ c, tp }) => {
      const cm = c.prices.find((p) => p.source === 'Cardmarket')?.ref?.value;
      return cm && tp.ref?.value ? Math.abs(Math.log(cm / tp.ref.value)) : 5 + (/^tcg|_/.test(c.id) ? 1 : 0);
    };
    const keep = list.reduce((a, b) => (gap(b) < gap(a) ? b : a));
    for (const x of list) {
      if (x === keep) continue;
      x.c.prices = x.c.prices.filter((p) => p !== x.tp);
      x.c.links = (x.c.links || []).filter((l) => l.url !== x.tp.url);
      removed++;
    }
  }
  return removed;
}

// ---------- Historique des prix ----------
// Un fichier par extension (history2/<chemin>.json, forme compacte : src/lib/historyCodec.js) : jours, prix
// [Cardmarket €, TCGplayer $] de chaque carte et cours USD → EUR de chaque jour (jours antérieurs à la collecte :
// pipeline/priceBackfill.mjs). Ancienne forme (history/<chemin>.json, paires par jour) relue une fois pour la reprise. Chaque jour, le prix du jour est ajouté à l'historique publié la veille ;
// on garde un point par jour sur 90 jours, puis un par semaine, sans limite (courbe depuis la sortie de la carte).
const HISTORY_DAILY = 90;
const today = () => new Date().toISOString().slice(0, 10);
const round = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);

// Prix de la version de base d'une carte, comme l'appli l'affiche (même code, src/lib/finishCore.js) :
// [Cardmarket en €, TCGplayer en $]. Un site qui ne vend qu'une autre version (Cardmarket : la foil seulement, quand
// TCGplayer vend la normale) n'y entre pas : la courbe mélangerait deux cartes.
const HISTORY_SOURCES = ['Cardmarket', 'TCGplayer'];
export function referencePrices(prices) {
  const blocks = pricesForFinish(prices, null);
  return HISTORY_SOURCES.map((source) => round(blocks.find((p) => p.source === source && p.ref?.value)?.ref.value));
}

// Points du jour d'une extension, à passer à updateHistory. `cards` : [[id, prix], …].
// `other` : { id: [colonnes dont le site ne vend qu'une autre version] } ; `own` : celles dont le site vend la normale.
export function historyOfCards(cards) {
  const values = {};
  const other = {};
  const own = {};
  for (const [id, prices] of cards) {
    values[id] = referencePrices(prices);
    Object.assign(values, versionPrices(id, prices));
    const kept = new Set(pricesForFinish(prices, null).map((p) => p.source));
    HISTORY_SOURCES.forEach((source, col) => {
      const p = (prices || []).find((x) => x.source === source && !x.versions && x.ref?.value);
      if (!p) return;
      if (!kept.has(source)) (other[id] ??= []).push(col);
      else if (finishesOfSource(p).has('normal')) (own[id] ??= []).push(col);
    });
  }
  return { values, other, own };
}

// Prix de chaque version autre que la normale (foil, reverse, motifs…) : { "carte|version": [cardmarket, tcgplayer] },
// calculés comme le prix affiché par l'appli pour cette version (même code, src/lib/finishCore.js) : la courbe
// d'évolution suit la version choisie.
export function versionPrices(id, prices) {
  const out = {};
  for (const f of finishesOf(prices)) {
    const stored = storedFinish(prices, f);
    if (!stored) continue;
    const blocks = pricesForFinish(prices, stored);
    const ref = (source) => blocks.find((p) => p.source === source && p.ref?.value)?.ref.value;
    const v = [round(ref('Cardmarket')), round(ref('TCGplayer'))];
    if (v[0] != null || v[1] != null) out[`${id}|${stored}`] = v;
  }
  return out;
}

// Jours gardés : les 90 derniers, puis le premier jour de chaque semaine (lundi).
function keptDays(days) {
  const now = Date.parse(today());
  return days.filter((d) => {
    const age = (now - Date.parse(d)) / 86400000;
    if (age < HISTORY_DAILY) return true;
    return new Date(d).getUTCDay() === 1;
  });
}

// values : { idCarte: [cardmarket, tcgplayer] } pour aujourd'hui.
// Langue d'un jeu en échec aujourd'hui (source indisponible) : la version publiée la veille est recopiée telle quelle,
// historique des prix compris, au lieu de disparaître du site. Renvoie faux s'il n'y a rien à recopier.
export async function keepPrevious(outDir, tcgId, lang) {
  const sets = await previousJSON(`${tcgId}/${lang}/sets.json`);
  if (!Array.isArray(sets)) return false;
  await writeJSON(`${outDir}/${tcgId}/${lang}/sets.json`, sets);
  const search = await previousJSON(`${tcgId}/${lang}/search.json`);
  if (search) await writeJSON(`${outDir}/${tcgId}/${lang}/search.json`, search);
  for (const f of ['aliases', 'moves']) {
    const data = await previousJSON(`${tcgId}/${lang}/${f}.json`);
    if (data) await writeJSON(`${outDir}/${tcgId}/${lang}/${f}.json`, data);
  }
  for (const s of sets) {
    const f = fileId(s.id);
    const cards = await previousJSON(`${tcgId}/${lang}/sets/${f}.json`);
    if (cards) await writeJSON(`${outDir}/${tcgId}/${lang}/sets/${f}.json`, cards);
    const history = await previousHistory(`${tcgId}/${lang}/${f}`);
    if (history) await writeJSON(`${outDir}/history2/${tcgId}/${lang}/${f}.json`, encodeHistory(history));
  }
  return true;
}

// Historique publié la veille (forme compacte, sinon l'ancienne forme), en forme de travail.
export async function previousHistory(path) {
  return decodeHistory((await previousJSON(`history2/${path}.json`)) || (await previousJSON(`history/${path}.json`)));
}

// Prix passés d'un site qui ne vend qu'une autre version de la carte : retirés de la courbe de la version de base et
// mis de côté (« carte|#0 », « carte|#1 »), jamais effacés. Si le site vend de nouveau la normale (prix manquant d'un
// jour), ils reviennent.
function setAside(cards, id, col) {
  const base = cards[id];
  if (!base?.some((p) => p?.[col] != null)) return;
  const key = `${id}|#${col}`;
  const aside = cards[key] || base.map(() => [null, null]);
  cards[key] = aside.map((p, i) => (col ? [null, p[1] ?? base[i][1]] : [p[0] ?? base[i][0], null]));
  cards[id] = base.map(([a, b]) => (col ? [a, null] : [null, b]));
}
function bringBack(cards, id, col) {
  const key = `${id}|#${col}`;
  const aside = cards[key];
  if (!aside) return;
  const base = cards[id] || aside.map(() => [null, null]);
  cards[id] = base.map(([a, b], i) => (col ? [a, b ?? aside[i][1]] : [a ?? aside[i][0], b]));
  delete cards[key];
}

// `other`, `own` : voir historyOfCards. `rebase` : { id: rapport } (Pokémon) — les prix Cardmarket passés étaient des
// « tendances », ceux d'aujourd'hui sont le prix affiché (médiane des ventes) : le passé est ramené une seule fois à la
// même mesure (m: 1 dans le fichier), pour que le changement de calcul ne ressemble pas à une hausse ou une baisse.
// `otherBase` : cartes dont les prix TCGplayer passés étaient ceux d'une autre version (voir pokemon.mjs), même fois.
export async function updateHistory(outDir, path, values, { other = {}, own = {}, rebase = null, otherBase = [], before } = {}) {
  const previous = (before !== undefined ? before : await previousHistory(path)) || { days: [], cards: {} };
  if (rebase && previous.m !== 1) {
    for (const [id, factor] of Object.entries(rebase)) {
      if (previous.cards[id]) previous.cards[id] = previous.cards[id].map(([a, b]) => [a == null ? a : round(a * factor), b]);
    }
    for (const id of otherBase) if (previous.cards[id]) previous.cards[id] = previous.cards[id].map(([a]) => [a, null]);
  }
  for (const [id, cols] of Object.entries(other)) for (const col of cols) setAside(previous.cards, id, col);
  for (const [id, cols] of Object.entries(own)) for (const col of cols) bringBack(previous.cards, id, col);
  const day = today();
  const oldDays = previous.days.filter((d) => d !== day); // relance le même jour : on remplace le point du jour
  const days = keptDays([...oldDays, day]);
  const index = new Map(oldDays.map((d, i) => [d, i]));
  const cards = {};
  for (const id of new Set([...Object.keys(previous.cards), ...Object.keys(values)])) {
    const old = previous.cards[id] || [];
    const series = days.map((d) => (d === day ? values[id] || [null, null] : old[index.get(d)] || [null, null]));
    if (series.some(([a, b]) => a != null || b != null)) cards[id] = series;
  }
  // Cours de chaque jour gardé (prix TCGplayer convertis au cours de leur jour) ; aujourd'hui : cours du jour.
  const rate = await getUsdToEur();
  const fx = days.map((d) => (d === day ? (usdToEurKnown ? Math.round(rate * 10000) / 10000 : null) : previous.fx?.[index.get(d)] ?? null));
  await writeJSON(`${outDir}/history2/${path}.json`, encodeHistory({ days, cards, fx, m: rebase ? 1 : previous.m }));
}

// ---------- Images manquantes (contrôle quotidien) ----------
// Une photo TCGplayer peut ne pas exister (produit pas encore photographié : réponse 403). Chaque jour, les photos
// TCGplayer des cartes sont vérifiées (celles déjà validées les jours précédents sont gardées sans nouvel essai) ;
// une photo absente est remplacée par l'image officielle du même numéro, sinon par celle de la même carte dans
// une autre extension, sinon retirée (l'appli affiche alors « pas d'image » au lieu d'une image cassée).
const OFFICIAL_IMAGE = {
  onepiece: (num, lang) => `https://${{ en: 'en', fr: 'fr' }[lang] || 'www'}.onepiece-cardgame.com/images/cardlist/card/${num}.png`,
  dbsmasters: (num) => `https://www.dbs-cardgame.com/images/cardlist/cardimg/${num}.png`,
  dbsfw: (num) => `https://www.dbs-cardgame.com/fw/images/cards/card/en/${num}.webp`,
};
const tcgplayerProduct = (url) => Number(String(url || '').match(/tcgplayer-cdn\.tcgplayer\.com\/product\/(\d+)_/)?.[1]) || null;
const urlChecks = new Map(); // url → Promise<true | false | null> (null : erreur réseau, on ne conclut rien)
function imageExists(url) {
  if (!urlChecks.has(url)) {
    urlChecks.set(url, (async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const res = await fetch(url, { method: 'HEAD', headers: { 'User-Agent': 'Mozilla/5.0 (TCG Finder data collector)' } });
          if (res.status === 429 || res.status >= 500) { await sleep(1000); continue; }
          return res.ok && /^image\//.test(res.headers.get('content-type') || 'image/');
        } catch {
          await sleep(500);
        }
      }
      return null;
    })());
  }
  return urlChecks.get(url);
}
async function pool(items, size, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}
const goodProducts = new Map(); // tcgId → Set des produits TCGplayer dont la photo existe (publié chaque jour)

export async function repairImages(tcgId, lang, sets) {
  if (!goodProducts.has(tcgId)) goodProducts.set(tcgId, new Set((await previousJSON(`${tcgId}/imagecheck.json`))?.good || []));
  const good = goodProducts.get(tcgId);
  const cards = sets.flatMap((s) => s.cards);
  const toCheck = [...new Set(cards.map((c) => tcgplayerProduct(c.thumb || c.image)).filter((id) => id && !good.has(id)))];
  const bad = new Set();
  await pool(toCheck, 24, async (id) => {
    const ok = await imageExists(`https://tcgplayer-cdn.tcgplayer.com/product/${id}_400w.jpg`);
    if (ok) good.add(id);
    else if (ok === false) bad.add(id);
  });
  const broken = cards.filter((c) => bad.has(tcgplayerProduct(c.thumb || c.image)));
  if (!broken.length) return { checked: toCheck.length, fixed: 0, removed: 0 };
  // Même numéro ailleurs (réédition, version de base) avec une image valable : numéro exact, puis sans préfixe
  // d'extension ni astérisque (« 051/221 » = « SFD-051/221 », « 168* » = « RAD-168 »), puis sans lettre de variante,
  // avec le même nom (jamais le nom seul : des dizaines de Luffy différents).
  const numberKeys = (n) => {
    const exact = String(n || '').trim();
    const loose = exact.replace(/^[A-Z]{2,4}-(?=\d)/i, '').replace(/\*/g, '').toUpperCase();
    return [exact, `~${loose}`, `~~${loose.replace(/^(\d+)[A-Z]+/, '$1')}`];
  };
  // Seulement pour la version de base d'une carte. Une version particulière (illustration alternative « _p1 », lettre
  // de variante « R03a », signature « 168* », mention « (Foil) », « (Alternate Art) »…) ne prend jamais l'image d'une
  // autre carte ni l'image officielle de son numéro (illustration de base) : ce serait la photo d'une autre version,
  // et deux versions à la même image se confondent au scan (rune R03a de Vendetta prise pour celle d'Unleashed).
  // Mieux vaut pas d'image qu'une image fausse.
  const sameName = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();
  const variant = (c) => /_/.test(String(c.id)) || /\d[a-z]\*?$|\*$/i.test(String(c.number || '').split('/')[0].trim()) || /[([]/.test(c.name || '');
  const byNumber = new Map();
  for (const c of cards) {
    if (!c.number || variant(c) || bad.has(tcgplayerProduct(c.thumb || c.image)) || !(c.image || c.thumb)) continue;
    for (const k of numberKeys(c.number)) byNumber.set(k, [...(byNumber.get(k) || []), c]);
  }
  let fixed = 0;
  let removed = 0;
  await pool(broken, 8, async (c) => {
    const num = String(c.number || '').split('/')[0].trim();
    const base = !variant(c);
    const official = base && OFFICIAL_IMAGE[tcgId] && /^[A-Z0-9]+-[A-Z0-9]+$/i.test(num) ? OFFICIAL_IMAGE[tcgId](num, lang) : null;
    // Jamais l'image d'une carte d'un autre nom : un même numéro dans une autre extension est une autre carte (« 1 »
    // de G26 Moff Gideon ≠ « 1 » de HMWP Eravana ; promo Lorcana Mickey ≠ Fru Fru de l'extension 14).
    const other = base ? numberKeys(c.number).flatMap((k) => byNumber.get(k) || []).find((o) => sameName(o.name, c.name)) : null;
    const url = (official && (await imageExists(official)) && official) || (other && (other.image || other.thumb));
    if (url) {
      c.image = url;
      c.thumb = other && url === (other.image || other.thumb) ? other.thumb || url : url;
      fixed++;
    } else {
      delete c.image;
      delete c.thumb;
      removed++;
    }
  });
  return { checked: toCheck.length, fixed, removed };
}

// Produit TCGplayer → carte qui le porte aujourd'hui ([extension, carte]). Une carte reprise de TCGplayer en attendant
// la source officielle a l'identifiant provisoire « tcg<produit> » ; quand la source officielle l'ajoute (ou qu'elle
// change d'extension), l'appli retrouve ainsi la carte des collections qui l'avaient enregistrée sous l'ancien.
export function productAliases(sets) {
  const out = {};
  const ambiguous = new Set();
  for (const s of sets) {
    for (const c of s.cards) {
      const own = String(c.id).match(/^tcg(\d+)$/)?.[1];
      const refs = own ? [own] : [...new Set([...JSON.stringify(c.prices || []).matchAll(/tcgplayer\.com\/product\/(\d+)/g)].map((m) => m[1]))];
      for (const n of refs) {
        if (out[n] && (out[n][0] !== s.id || out[n][1] !== c.id)) ambiguous.add(n);
        out[n] = [s.id, c.id];
      }
    }
  }
  for (const n of ambiguous) delete out[n]; // produit relié à plusieurs cartes : pas de rattachement automatique
  return out;
}

// Nom codé deux fois par la source (« Cooler&amp;#039;s Armored Squadron » → « Cooler's Armored Squadron »).
const ENTITY = /&(?:amp|quot|apos|lt|gt|nbsp|#\d+|#x[0-9a-f]+);/i;
const plainName = (s) => { for (let i = 0; i < 3 && ENTITY.test(s); i++) s = htmlToText(s); return s; };

export async function writeTcg(outDir, tcgId, lang, sets) {
  for (const s of sets) for (const c of s.cards) if (typeof c.name === 'string' && ENTITY.test(c.name)) c.name = plainName(c.name);
  const dup = dedupeTcgplayer(sets);
  if (dup) console.log(`  ${tcgId}/${lang} : ${dup} prix TCGplayer en double retirés (produit relié à plusieurs cartes)`);
  const img = await repairImages(tcgId, lang, sets);
  if (img.fixed || img.removed) console.log(`  ${tcgId}/${lang} : ${img.checked} photos TCGplayer vérifiées, ${img.fixed} images remplacées, ${img.removed} sans image`);
  await writeJSON(`${outDir}/${tcgId}/imagecheck.json`, { good: [...goodProducts.get(tcgId)].sort((a, b) => a - b) });
  const base = `${outDir}/${tcgId}/${lang}`;
  const search = [];
  // Versions déjà vendues, sans cote aujourd'hui : toujours proposées (pipeline/keep.mjs, comme les cartes : keepAll).
  let unpriced = 0;
  for (const set of sets) {
    const before = await previousHistory(`${tcgId}/${lang}/${fileId(set.id)}`);
    unpriced += keepFinishes(set.cards, Object.keys(before?.cards || {}));
    await writeJSON(`${base}/sets/${fileId(set.id)}.json`, set.cards);
    const { values, ...versions } = historyOfCards(set.cards.map((c) => [c.id, c.prices]));
    await updateHistory(outDir, `${tcgId}/${lang}/${fileId(set.id)}`, values, { ...versions, before });
    for (const c of set.cards) search.push([c.id, c.name, set.id, c.number ?? '', c.image ?? '', c.nameEn ?? '']);
  }
  await writeJSON(
    `${base}/sets.json`,
    sets.map(({ cards, tcgGroupId, ...s }) => ({ ...s, count: cards.length })),
  );
  await writeJSON(`${base}/search.json`, search);
  await writeJSON(`${base}/aliases.json`, productAliases(sets));
  if (unpriced) console.log(`  ${tcgId}/${lang} : ${unpriced} versions sans cote aujourd'hui, toujours proposées`);
  const priced = sets.reduce((n, s) => n + s.cards.filter((c) => c.prices.length).length, 0);
  const total = sets.reduce((n, s) => n + s.cards.length, 0);
  console.log(`  ${tcgId}/${lang} : ${sets.length} extensions, ${total} cartes, ${priced} avec prix`);
}

// Liste de tous les fichiers publiés (files.json) : sert le lendemain à reprendre ceux d'un jeu dont la collecte échoue.
export async function writeManifest(outDir) {
  const { readdir } = await import('node:fs/promises');
  const files = [];
  const walk = async (dir, rel) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const path = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) await walk(`${dir}/${e.name}`, path);
      else if (path !== 'files.json') files.push(path);
    }
  };
  await walk(outDir, '');
  await writeJSON(`${outDir}/files.json`, files.sort());
  return files.length;
}

// Collecte d'un jeu en échec : tous ses fichiers de la veille (catalogue, prix, historiques…) sont republiés tels quels,
// d'après files.json, pour que la panne d'une source ne bloque pas la mise à jour des autres jeux.
// Renvoie le nombre de fichiers repris (0 : pas de liste de la veille, ou rien pour ce jeu).
export async function restorePrevious(outDir, prefixes) {
  const list = await previousJSON('files.json');
  if (!Array.isArray(list)) return 0;
  const wanted = list.filter((p) => prefixes.some((x) => p === x || p.startsWith(x)));
  let next = 0;
  let done = 0;
  await Promise.all(Array.from({ length: 16 }, async () => {
    while (next < wanted.length) {
      const path = wanted[next++];
      const res = await request(`${PUBLISHED_URL}/${path}`, { accept: '*/*' });
      if (!res) continue;
      await mkdir(dirname(`${outDir}/${path}`), { recursive: true });
      await writeFile(`${outDir}/${path}`, Buffer.from(await res.arrayBuffer()));
      done++;
    }
  }));
  if (done < wanted.length) throw new Error(`${wanted.length - done} fichier(s) de la veille introuvable(s)`);
  return done;
}

// ---------- Pokémon : espèces citées dans un nom de carte (toutes langues) ----------
// « Flying Pikachu », « ピカチュウ（デルタ種） », « マチスのピカチュウ », « 皮卡丘 » → { 25 }. Sert à vérifier qu'un produit
// TCGplayer relié à une carte (par son numéro) montre bien le même Pokémon : jamais l'image ni le prix d'un autre.
let speciesNames = null;
export async function pokemonSpecies() {
  speciesNames ||= (async () => {
    const csv = await getText('https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/pokemon_species_names.csv');
    const seen = new Set();
    const list = [];
    for (const line of csv.split('\n').slice(1)) {
      const [id, , name] = line.split(',');
      const n = String(name || '').normalize('NFKC').toLowerCase().trim();
      const latin = /^[a-z0-9]/.test(n);
      if (!n || n.length < (latin ? 3 : 2) || seen.has(`${id}|${n}`)) continue;
      seen.add(`${id}|${n}`);
      list.push({ id: Number(id), n, latin, re: latin ? new RegExp(`(^|[^a-z])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[^a-z])`) : null });
    }
    if (list.length < 1000) throw new Error('liste des espèces Pokémon incomplète');
    return list.sort((a, b) => b.n.length - a.n.length);
  })();
  const list = await speciesNames;
  return (name) => {
    let s = String(name || '').normalize('NFKC').toLowerCase().replace(/[’']/g, "'");
    const out = new Set();
    for (const x of list) {
      if (x.latin ? !x.re.test(s) : !s.includes(x.n)) continue;
      out.add(x.id);
      s = x.latin ? s.replace(x.re, '$1 ') : s.split(x.n).join(' ');
    }
    return out;
  };
}
// Deux noms désignent-ils le même Pokémon ? false seulement si les deux en citent un et qu'aucun n'est commun
// (dresseurs, énergies, noms illisibles : rien à comparer → true).
export const sameSpecies = (speciesOf, a, b) => {
  const x = speciesOf(a);
  const y = speciesOf(b);
  return !x.size || !y.size || [...x].some((id) => y.has(id));
};
