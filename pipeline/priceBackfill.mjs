// Historique des prix depuis la sortie de chaque carte (au plus tôt le 8 février 2024, début des archives TCGCSV),
// et non depuis le premier jour de collecte de l'appli (29 octobre 2026).
// Source : archives quotidiennes TCGCSV de tous les prix TCGplayer (https://tcgcsv.com/faq, « price archive »),
// une archive 7z par jour (2 à 4 Mo). Cardmarket ne publie aucun historique : avant le début de la collecte, seul le
// prix TCGplayer est connu (colonne Cardmarket vide, signalée dans l'appli).
// Chaque courbe (carte ou version) est reliée à SON produit et à SA finition TCGplayer d'après les données du jour :
// parmi les produits de la carte, celui dont le prix archivé est exactement celui déjà collecté par l'appli les mêmes
// jours (collecte du jour d = archive de la veille). Aucun produit sûr (aucun ou plusieurs qui conviennent) : la courbe
// n'est pas complétée — jamais de prix au hasard.
// Points ajoutés : un par semaine (lundi) jusqu'à 90 jours, puis un par jour (comme pipeline/lib.mjs keptDays).
// Cours USD → EUR de chaque jour (BCE, via Frankfurter) : `fx`, aligné sur `days` (l'appli convertit chaque point au
// cours de son jour).
// Fichiers : history2/<chemin>.json (forme compacte, src/lib/historyCodec.js).
// État (history2/backfill.json) : produit retenu pour chaque courbe déjà complétée ; seules les nouvelles courbes (ou
// celles dont le produit a changé) sont refaites. Archives gardées en cache (TCGCSV_ARCHIVE_DIR).
// node pipeline/priceBackfill.mjs <dossier publié>
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { getJSON, PUBLISHED_URL, sleep } from './lib.mjs';
import { decodeHistory, encodeHistory } from '../src/lib/historyCodec.js';

const VERSION = 1;
const ARCHIVE = 'https://tcgcsv.com/archive/tcgplayer';
const FIRST_ARCHIVE = '2024-02-08';
const COLLECT_START = '2026-10-29'; // premier jour de collecte de l'appli
const DAILY = 90;
// Catégories TCGplayer des jeux dont l'historique est collecté (Yu-Gi-Oh!, Pokémon, Dragon Ball Super Masters, One
// Piece, Lorcana, Star Wars Unlimited, Dragon Ball Fusion World, Pokémon Japon, Riftbound, Cyberpunk, Naruto).
const CATEGORIES = [2, 3, 27, 68, 71, 79, 80, 85, 89, 92, 93];
const CACHE = process.env.TCGCSV_ARCHIVE_DIR || path.join(os.homedir(), '.cache', 'tcgcsv-archive');
const SEVENZIP = process.env.SEVENZIP || '7z';
const UA = 'TCGFinder-data/1.0 (+https://github.com)';
const BUDGET_MIN = Number(process.env.BACKFILL_BUDGET_MIN || 30);

const DAY = 86400000;
const iso = (t) => new Date(t).toISOString().slice(0, 10);
const addDays = (d, n) => iso(Date.parse(d) + n * DAY);
const isMonday = (d) => new Date(d).getUTCDay() === 1;
const num = (v) => (Number.isFinite(v) && v > 0 ? Math.round(v * 100) / 100 : null);

// ---------- Fichiers d'historique ----------
async function historyFiles(dir, base = '') {
  const out = [];
  for (const e of await readdir(path.join(dir, base), { withFileTypes: true }).catch(() => [])) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...(await historyFiles(dir, rel)));
    else if (e.name.endsWith('.json') && rel !== 'backfill.json') out.push(rel.slice(0, -5));
  }
  return out;
}
const readLocal = async (file) => JSON.parse(await readFile(file, 'utf8'));
// Écriture d'un seul tenant (fichier temporaire puis renommé) : un arrêt en cours d'écriture ne laisse jamais un
// fichier à moitié écrit, qui ferait perdre l'historique le lendemain.
async function writeWhole(file, data) {
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  await writeFile(tmp, JSON.stringify(data));
  await rename(tmp, file);
}

// ---------- Produits TCGplayer de chaque courbe ----------
// Candidat : [productId, finition (sous-type TCGplayer en minuscules), 'm' (prix du marché) | 'l' (prix bas)].
const fromRows = (pid, rows) => (rows || []).flatMap(([sub, market, low]) => [
  ...(market != null ? [[pid, String(sub).toLowerCase(), 'm']] : []),
  ...(low != null ? [[pid, String(sub).toLowerCase(), 'l']] : []),
]);
const productOf = (url) => Number(String(url || '').match(/tcgplayer\.com\/product\/(\d+)/)?.[1]) || null;
function fromBlocks(prices) {
  const out = [];
  for (const b of prices || []) {
    if (b.source !== 'TCGplayer') continue;
    const pid = productOf(b.url);
    if (!pid) continue;
    for (const i of b.items || []) {
      if (i.label === 'market' || i.label === 'low') out.push([pid, String(i.variant || 'normal').toLowerCase(), i.label === 'market' ? 'm' : 'l']);
    }
  }
  return out;
}

// Candidats de chaque clé d'un fichier d'historique : (clé) → [candidats].
function makeCandidates(outDir) {
  const memo = new Map();
  const load = (file) => {
    if (!memo.has(file)) memo.set(file, readLocal(path.join(outDir, file)).catch(() => null));
    return memo.get(file);
  };
  const cardOf = (key) => key.split('|')[0];
  return async (file) => {
    const [game, ...rest] = file.split('/');
    if (game === 'pokemon') {
      const [kind] = rest; // intl | ja
      const tcp = await load(kind === 'ja' ? 'pokemon/tcgplayer-ja.json' : 'pokemon/tcgplayer.json');
      const versions = kind === 'ja' ? null : await load('pokemon/tcgplayer-versions.json');
      return (key) => {
        const id = cardOf(key);
        const own = tcp?.[id] ? fromRows(tcp[id][0], tcp[id][1]) : [];
        const extra = (versions?.[id] || []).flatMap(([pid, , rows]) => fromRows(pid, rows));
        return [...own, ...extra];
      };
    }
    if (game === 'yugioh') {
      const tcg = await load('yugioh/tcgplayer.json');
      return (key) => (tcg?.[key] ? fromRows(tcg[key][0], tcg[key][1]) : []);
    }
    const [lang, set] = rest;
    const cards = await load(`${game}/${lang}/sets/${set}.json`);
    const byId = new Map((Array.isArray(cards) ? cards : []).map((c) => [String(c.id), fromBlocks(c.prices)]));
    return (key) => byId.get(key) || byId.get(cardOf(key)) || [];
  };
}

// Départage de produits qui collent tous aux jours collectés : prix du marché plutôt que prix bas, puis la finition
// de la courbe (« carte|foil » → foil / holofoil / cold foil… ; carte seule → normale, puis tirage courant, puis holo).
const ALIASES = { holofoil: 'foil', 'cold foil': 'foil', 'reverse holofoil': 'reverse', '1st edition': 'firstedition' };
const BASE = ['normal', 'unlimited', 'holofoil', '1st edition'];
// (Yu-Gi-Oh! : « code|rareté » est une impression, pas une finition.)
function rank(cand, key, file) {
  const [, sub, f] = cand;
  const finish = !file.startsWith('yugioh/') && key.includes('|') ? key.slice(key.indexOf('|') + 1).toLowerCase() : null;
  let score = f === 'm' ? 10 : 0;
  if (finish) score += sub === finish || ALIASES[sub] === finish.replace(/\s/g, '') || ALIASES[sub] === finish ? 5 : 0;
  else score += BASE.includes(sub) ? 4 - BASE.indexOf(sub) : 0;
  return score;
}

// ---------- Archives TCGCSV ----------
// TCGCSV est un service gratuit : une archive toutes les 3 s au plus ; « 429 » (trop de demandes) ou panne : attente
// demandée (Retry-After, sinon 1 puis 2 min), 3 essais, puis arrêt pour la journée (reprise le lendemain là où la
// lecture s'est arrêtée). Archives gardées en cache d'une collecte à l'autre (data.yml).
const PACE_MS = 3000;
let lastDownload = 0;
async function archiveFile(date) {
  const file = path.join(CACHE, `prices-${date}.ppmd.7z`);
  if (existsSync(file)) return file;
  const url = `${ARCHIVE}/prices-${date}.ppmd.7z`;
  for (let attempt = 1; ; attempt++) {
    const wait = lastDownload + PACE_MS - Date.now();
    if (wait > 0) await sleep(wait);
    lastDownload = Date.now();
    let retry = null;
    try {
      const res = await fetch(url, { headers: { 'User-Agent': UA } });
      if (res.status === 404) return null;
      if (res.status === 429 || res.status >= 500) {
        const after = Number(res.headers.get('retry-after'));
        retry = [`HTTP ${res.status}`, Number.isFinite(after) && after > 0 ? Math.min(after * 1000, 300000) : 60000 * attempt];
      } else if (!res.ok) throw new Error(`HTTP ${res.status}`);
      else {
        const buf = Buffer.from(await res.arrayBuffer());
        await mkdir(CACHE, { recursive: true });
        await writeFile(file, buf);
        return file;
      }
    } catch (e) {
      if (/^HTTP \d+$/.test(e.message)) throw new Error(`${url} : ${e.message}`);
      retry = [e.message, 30000 * attempt]; // coupure réseau (« terminated »…)
    }
    if (attempt >= 3) throw new Error(`${url} : ${retry[0]}`);
    console.log(`  ${date} : ${retry[0]}, nouvel essai dans ${Math.round(retry[1] / 1000)} s`);
    await sleep(retry[1]);
  }
}

// Prix d'une archive pour les produits voulus : `${productId}|${finition}` → [marché, bas] ; null : pas d'archive
// ce jour-là (404) ; undefined : téléchargement en échec (refait le lendemain). out.groups : groupes (extensions)
// présents dans l'archive ; out.groupOf : groupe de chaque produit voulu présent.
async function archivePrices(date, wanted) {
  let file;
  try {
    file = await archiveFile(date);
  } catch (e) {
    console.log(`  archive du ${date} en échec (${e.message})`);
    return undefined;
  }
  if (!file) return null;
  const tmp = path.join(os.tmpdir(), `tcgcsv-${date}-${process.pid}`);
  await rm(tmp, { recursive: true, force: true });
  try {
    execFileSync(SEVENZIP, ['x', '-y', `-o${tmp}`, file, ...CATEGORIES.map((c) => `${date}/${c}/*`)], { stdio: 'ignore', maxBuffer: 1 << 26 });
  } catch {
    // Catégorie absente ce jour-là (jeu pas encore vendu en février 2024) : 7z sort en erreur, le reste est extrait.
  }
  const out = new Map();
  out.groups = new Set();
  out.groupOf = new Map();
  for (const cat of CATEGORIES) {
    const dir = path.join(tmp, date, String(cat));
    for (const g of await readdir(dir).catch(() => [])) {
      out.groups.add(`${cat}/${g}`);
      const json = await readFile(path.join(dir, g, 'prices'), 'utf8').catch(() => null);
      if (!json) continue;
      let res;
      try { res = JSON.parse(json).results || []; } catch { continue; }
      for (const r of res) {
        if (!wanted.has(r.productId)) continue;
        out.groupOf.set(r.productId, `${cat}/${g}`);
        out.set(`${r.productId}|${String(r.subTypeName).toLowerCase()}`, [num(r.marketPrice), num(r.lowPrice)]);
      }
    }
  }
  await rm(tmp, { recursive: true, force: true });
  return out;
}
const valueOf = (prices, [pid, sub, f]) => prices?.get(`${pid}|${sub}`)?.[f === 'm' ? 0 : 1] ?? null;

// ---------- Cours USD → EUR ----------
async function fxSeries(to) {
  const res = await getJSON(`https://api.frankfurter.dev/v1/${FIRST_ARCHIVE}..${to}?from=USD&to=EUR`).catch(() => null);
  const rates = Object.entries(res?.rates || {}).map(([d, r]) => [d, r.EUR]).filter(([, r]) => r).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  // Cours du dernier jour ouvré au plus tard la veille (les prix du jour d sont ceux de la veille).
  return (day) => {
    const limit = addDays(day, -1);
    let lo = 0;
    let hi = rates.length - 1;
    let best = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (rates[mid][0] <= limit) { best = rates[mid][1]; lo = mid + 1; } else hi = mid - 1;
    }
    return best == null ? null : Math.round(best * 10000) / 10000;
  };
}

export async function backfill(outDir) {
  const started = Date.now();
  const deadline = started + BUDGET_MIN * 60000;
  const files = await historyFiles(path.join(outDir, 'history2'));
  // État de la veille : injoignable → rien n'est fait aujourd'hui (on ne refait pas tout pour rien) ; absent → départ.
  let previous;
  try {
    // (essai local : BACKFILL_STATE=fichier d'état d'un essai précédent)
    previous = process.env.BACKFILL_STATE
      ? JSON.parse(await readFile(process.env.BACKFILL_STATE, 'utf8'))
      : await getJSON(`${PUBLISHED_URL}/history2/backfill.json?t=${Date.now()}`);
  } catch (e) {
    console.log(`Historique depuis 2024 : état de la veille injoignable (${e.message}), rien fait aujourd'hui`);
    return;
  }
  const state = previous?.v === VERSION ? previous : { v: VERSION, from: {}, keys: {} };
  // Historiques lus fichier par fichier, jamais tous décodés en même temps (240 000 courbes depuis 2024 dépassent la
  // mémoire de la machine de collecte) : ici leurs jours seulement.
  const readHistory = async (f) => decodeHistory(await readLocal(path.join(outDir, 'history2', `${f}.json`)).catch(() => null));
  const daysOf = new Map(); // fichier → jours
  let lastDay = COLLECT_START;
  for (const f of files) {
    const raw = await readLocal(path.join(outDir, 'history2', `${f}.json`)).catch(() => null);
    if (!raw?.days?.length) continue;
    daysOf.set(f, raw.days);
    if (raw.days[raw.days.length - 1] > lastDay) lastDay = raw.days[raw.days.length - 1];
  }
  console.log(`Historique depuis 2024 : ${daysOf.size} fichiers, dernier jour ${lastDay}`);
  if (!daysOf.size) {
    // (historiques illisibles : rien fait, cache et état de la veille gardés)
    if (previous) await writeWhole(path.join(outDir, 'history2', 'backfill.json'), previous);
    return;
  }

  // Jours à compléter : un lundi par semaine depuis l'ouverture des archives, puis chaque jour sur les 90 derniers.
  const calendar = [];
  for (let d = addDays(FIRST_ARCHIVE, 1); d < lastDay; d = addDays(d, 1)) {
    const age = (Date.parse(lastDay) - Date.parse(d)) / DAY;
    if (age < DAILY || isMonday(d)) calendar.push(d);
  }
  // (essai local : BACKFILL_SAMPLE=n ne garde qu'un jour sur n)
  const sample = Number(process.env.BACKFILL_SAMPLE || 1);
  if (sample > 1) calendar.splice(0, calendar.length, ...calendar.filter((d, i) => i % sample === 0));
  // Jours de contrôle (déjà collectés) : le dernier, puis 1, 3 et 5 semaines plus tôt.
  const checks = [0, 7, 21, 35].map((n) => addDays(lastDay, -n)).filter((d) => d > COLLECT_START);

  // Courbes à faire : nouvelles, produit changé, ou fichier qui a perdu ses jours anciens.
  const candidatesOf = makeCandidates(outDir);
  const pending = []; // [fichier, clé, candidats]
  let kept = 0;
  const keysNow = {};
  const collected = new Map(); // fichier → { clé: prix TCGplayer collecté à chaque jour de contrôle (ordre de checks) }
  for (const f of daysOf.keys()) {
    const h = await readHistory(f);
    if (!h) continue;
    const at = checks.map((d) => h.days.indexOf(d));
    const mine = {};
    collected.set(f, mine);
    const cands = await candidatesOf(f);
    const done = state.keys[f] || {};
    // (jours anciens hors lundi retirés au fil du temps : jusqu'à une semaine d'écart n'est pas une perte)
    const lostPast = state.from[f] && h.days[0] > addDays(state.from[f], 7);
    keysNow[f] = {};
    for (const key of Object.keys(h.cards)) {
      const list = cands(key);
      if (!list.length) continue;
      const recipe = done[key];
      // Courbe remise à zéro (version suivie changée, pokemon.mjs) : complétée, et pourtant sans aucun prix TCGplayer
      // avant le dernier jour.
      const emptied = recipe && h.days.length > 7 && h.cards[key][h.days.length - 1]?.[1] != null && !h.cards[key].some((p, i) => i < h.days.length - 1 && p?.[1] != null);
      if (recipe && !lostPast && !emptied && list.some((c) => c.join('|') === recipe)) {
        keysNow[f][key] = recipe;
        kept++;
      } else {
        pending.push([f, key, list]);
        mine[key] = at.map((i) => (i >= 0 ? h.cards[key][i]?.[1] ?? null : null));
      }
    }
  }
  console.log(`  ${kept} courbes déjà complétées, ${pending.length} à relier à leur produit TCGplayer`);

  // 1. Produit de chaque courbe : celui dont le prix archivé égale le prix collecté, tous les jours de contrôle. Prix
  // collecté le matin (collecte prévue) : archive de la veille ; collecte refaite le soir, après la mise à jour de
  // TCGCSV (vers 20 h UTC) : archive du jour même — les deux sont admises (une collecte du soir ne fait pas écarter
  // les produits dont le prix a changé ce jour-là).
  const chosen = []; // [fichier, clé, candidat]
  const checkPrices = []; // [jour, prix de l'archive de la veille, prix de l'archive du jour (null : pas encore publiée)]
  if (pending.length) {
    const wanted = new Set(pending.flatMap(([, , l]) => l.map((c) => c[0])));
    for (const d of checks) {
      const prices = await archivePrices(addDays(d, -1), wanted);
      if (prices === undefined) {
        // (sans tous les jours de contrôle, un produit pourrait être mal choisi : rien aujourd'hui, état de la veille gardé)
        console.log('  TCGCSV indisponible : rien fait aujourd’hui');
        if (previous) await writeWhole(path.join(outDir, 'history2', 'backfill.json'), previous);
        return;
      }
      const same = await archivePrices(d, wanted);
      checkPrices.push([d, prices, same || null]);
    }
    const stats = { ok: 0, none: 0, mismatch: 0, ambiguous: 0 };
    for (const [f, key, list] of pending) {
      const at = collected.get(f)[key];
      const seen = checkPrices
        .map(([, prev, same], n) => [at[n], prev, same])
        .filter(([v, prev, same]) => v != null && (prev || same));
      if (!seen.length) { stats.none++; continue; }
      const fits = list.filter((c) => seen.every(([v, prev, same]) => (prev && valueOf(prev, c) === v) || (same && valueOf(same, c) === v)));
      if (!fits.length) { stats.mismatch++; continue; }
      const best = Math.max(...fits.map((c) => rank(c, key, f)));
      const top = [...new Map(fits.filter((c) => rank(c, key, f) === best).map((c) => [c.join('|'), c])).values()];
      if (top.length > 1) { stats.ambiguous++; continue; }
      chosen.push([f, key, top[0]]);
      stats.ok++;
    }
    console.log(`  produits retenus : ${stats.ok} ; non retenus : ${stats.mismatch} prix différents, ${stats.ambiguous} plusieurs possibles, ${stats.none} sans prix TCGplayer collecté`);
  }

  // 2. Prix archivés des produits retenus, jour par jour du calendrier.
  const recipes = new Map(); // recette → index
  for (const [, , c] of chosen) if (!recipes.has(c.join('|'))) recipes.set(c.join('|'), recipes.size);
  const recipeList = [...recipes.keys()].map((r) => { const [pid, sub, f] = r.split('|'); return [Number(pid), sub, f]; });
  const values = new Float32Array(recipeList.length * calendar.length).fill(NaN);
  // Lecture du plus récent au plus ancien. Produit dont l'extension (groupe TCGplayer) manque à 2 archives de suite :
  // l'extension n'existait pas encore, le produit n'est plus cherché plus tôt (une carte sortie ce mois-ci ne fait pas
  // relire les archives de 2024) ; plus aucun produit cherché → fini. (Le produit lui-même peut manquer des mois — une
  // version rare sans vente n'a pas de ligne — sans que cela dise rien de sa sortie.) Temps écoulé : reprise le lendemain là où la lecture s'est arrêtée (state.partial : jour le plus
  // ancien lu, produits concernés), sans relire les jours faits.
  const read = new Uint8Array(calendar.length); // jours lus (prix pris là où ils existent)
  let finished = !recipeList.length;
  if (recipeList.length) {
    const wanted = new Set(recipeList.map((c) => c[0]));
    const partial = state.partial || null;
    // (une recette reprend là où la veille s'est arrêtée si toutes ses courbes étaient de la lecture interrompue)
    const resumable = new Uint8Array(recipeList.length).fill(partial?.until ? 1 : 0);
    if (partial?.until) for (const [file, key, c] of chosen) {
      const r = c.join('|');
      if (partial.keys?.[file]?.[key] !== r) resumable[recipes.get(r)] = 0;
    }
    const resumeAt = recipeList.map((_, r) => (resumable[r] ? partial.until : null));
    const misses = new Uint8Array(recipeList.length);
    // groupe du produit : vu aux jours de contrôle (où chaque produit retenu a un prix), puis dans les archives lues
    const groupOf = recipeList.map(([pid]) => checkPrices.flatMap(([, p, q]) => [p?.groupOf?.get(pid), q?.groupOf?.get(pid)]).find(Boolean) || null);
    let count = 0;
    finished = true;
    for (let j = calendar.length - 1; j >= 0; j--) {
      const needs = recipeList.map((_, r) => misses[r] < 2 && (resumeAt[r] == null || calendar[j] < resumeAt[r]));
      if (!needs.some(Boolean)) {
        if (recipeList.every((_, r) => misses[r] >= 2)) break;
        continue;
      }
      if (Date.now() > deadline) { finished = false; console.log(`  temps écoulé (${calendar[j]}) : la suite demain`); break; }
      const prices = await archivePrices(addDays(calendar[j], -1), wanted);
      // archive indisponible (après 3 essais) : arrêt, reprise demain à ce jour (rien n'est sauté)
      if (prices === undefined) { finished = false; console.log(`  TCGCSV indisponible (${calendar[j]}) : la suite demain`); break; }
      if (prices) {
        for (let r = 0; r < recipeList.length; r++) {
          if (!needs[r]) continue;
          const g = prices.groupOf.get(recipeList[r][0]);
          if (g) groupOf[r] = g;
          // groupe jamais vu (produit absent de toutes les archives lues) : cherché tant que l'archive a des groupes
          if (!g && (groupOf[r] ? !prices.groups.has(groupOf[r]) : false)) { misses[r]++; continue; }
          misses[r] = 0;
          const v = valueOf(prices, recipeList[r]);
          if (v != null) values[r * calendar.length + j] = v;
        }
      }
      read[j] = 1;
      if (++count % 20 === 1) console.log(`  archives : ${count} lues (${calendar[j]}), produits encore cherchés : ${recipeList.filter((_, r) => misses[r] < 2).length}/${recipeList.length}`);
    }
  }
  const complete = finished;
  let oldestRead = null;
  for (let j = 0; j < calendar.length; j++) if (read[j]) { oldestRead = calendar[j]; break; }

  // 3. Fichiers réécrits : jours ajoutés, prix TCGplayer complétés (jamais un prix collecté remplacé), cours du jour.
  const fxOf = await fxSeries(lastDay);
  const byFile = new Map();
  for (const [f, key, c] of chosen) {
    if (!byFile.has(f)) byFile.set(f, []);
    byFile.get(f).push([key, recipes.get(c.join('|')), c]);
  }
  let points = 0;
  collected.clear();
  for (const f of daysOf.keys()) {
    const h = await readHistory(f);
    if (!h) continue;
    const add = byFile.get(f) || [];
    const days = new Set(h.days);
    for (const [, r] of add) for (let j = 0; j < calendar.length; j++) if (read[j] && !Number.isNaN(values[r * calendar.length + j])) days.add(calendar[j]);
    const sorted = [...days].sort();
    const old = new Map(h.days.map((d, i) => [d, i]));
    const col = new Map(calendar.map((d, j) => [d, j]));
    const fill = new Map(add.map(([key, r]) => [key, r]));
    const cards = {};
    for (const key of Object.keys(h.cards)) {
      const r = fill.get(key);
      cards[key] = sorted.map((d) => {
        const i = old.get(d);
        const v = i == null ? [null, null] : [...(h.cards[key][i] || [null, null])];
        const j = col.get(d);
        if (r != null && v[1] == null && j != null && read[j]) {
          const a = values[r * calendar.length + j];
          if (!Number.isNaN(a)) { v[1] = Math.round(a * 100) / 100; points++; }
        }
        return v;
      });
    }
    // Jours du début sans aucun prix (avant la sortie des cartes du fichier) : retirés.
    let start = 0;
    while (start < sorted.length - 1 && Object.values(cards).every((s) => s[start][0] == null && s[start][1] == null)) start++;
    const outDays = sorted.slice(start);
    for (const key of Object.keys(cards)) cards[key] = cards[key].slice(start);
    const fx = outDays.map((d) => fxOf(d));
    await writeWhole(path.join(outDir, 'history2', `${f}.json`), encodeHistory({ days: outDays, cards, fx, m: h.m }));
    if (complete) for (const [key, , c] of add) keysNow[f][key] = c.join('|');
    if (outDays[0]) state.from[f] = outDays[0];
  }
  // Lecture interrompue par le temps (sans échec) : reprise demain avant le jour le plus ancien lu.
  const partialNow = !complete && oldestRead ? { until: oldestRead, keys: Object.fromEntries([...byFile].map(([file, list]) => [file, Object.fromEntries(list.map(([key, , c]) => [key, c.join('|')]))])) } : undefined;
  await writeWhole(path.join(outDir, 'history2', 'backfill.json'), { v: VERSION, generatedAt: lastDay, from: state.from, keys: keysNow, ...(partialNow ? { partial: partialNow } : {}) });
  // Cache : seules les archives encore utiles sont gardées (lundis, 90 derniers jours, jours de contrôle).
  // (lecture finie : 100 derniers jours et jours de contrôle, pour les cartes nouvelles ; sinon tout le calendrier)
  const keepDays = complete ? calendar.filter((d) => (Date.parse(lastDay) - Date.parse(d)) / DAY < 100) : calendar;
  const useful = new Set([...keepDays, ...checks, ...checks.map((d) => addDays(d, 1))].map((d) => `prices-${addDays(d, -1)}.ppmd.7z`));
  if (sample === 1) for (const name of await readdir(CACHE).catch(() => [])) if (name.endsWith('.ppmd.7z') && !useful.has(name)) await unlink(path.join(CACHE, name)).catch(() => {});
  console.log(`Historique depuis 2024 : ${points} prix ajoutés, ${Object.values(keysNow).reduce((n, k) => n + Object.keys(k).length, 0)} courbes complétées, ${Math.round((Date.now() - started) / 1000)} s`);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('priceBackfill.mjs')) {
  const dir = process.argv[2];
  if (!dir) {
    console.error('usage : node pipeline/priceBackfill.mjs <dossier publié>');
    process.exit(1);
  }
  backfill(dir).catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
