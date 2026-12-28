// Rien ne disparaît des collections : chaque jour, les cartes et les versions publiées la veille sont comparées à
// celles du jour. Une carte (ou une version) absente aujourd'hui est
// - redirigée vers celle qui la remplace (moves.json : « carte » ou « carte|version » → [extension, carte, version]),
//   que l'appli suit pour la collection, les souhaits et les alertes ;
// - sinon gardée telle quelle dans le catalogue, avec son dernier prix connu.
// Les redirections sont définitives : reprises de jour en jour, même quand le lien qui les a fait trouver a disparu.
// Exemple : la version « 30th Celebration » vendue avec Palkia 106/106 (dp4-106|v716203), devenue la carte 30th-c-022.
import { readdir, readFile } from 'node:fs/promises';
import { finishesOf, finishesOfSource } from '../src/lib/finishCore.js';
import { fileId, normName, previousJSON, writeJSON } from './lib.mjs';

// Disparues avant la mise en place de ce contrôle (retrouvées dans les historiques de prix).
const seed = JSON.parse(await readFile(new URL('./moves-seed.json', import.meta.url), 'utf8'));
const report = []; // { tcg, lang, moved, kept, examples }, publié dans report.json

const productsOf = (card) => {
  const own = String(card.id).match(/^tcg(\d+)$/)?.[1];
  return [...new Set([own, ...[...JSON.stringify(card.prices || []).matchAll(/tcgplayer\.com\/product\/(\d+)/g)].map((m) => m[1])].filter(Boolean))];
};
const only = (list) => (list.length === 1 ? list[0] : null);

// Redirections suivies jusqu'au bout (A → B puis B → C : A → C), sans celles des cartes revenues à leur place.
export function settle(moves, exists) {
  const out = {};
  for (const [from, to] of Object.entries(moves)) {
    let target = to;
    for (let i = 0; i < 5 && !exists(target[1], target[0]); i++) {
      const next = moves[target[2] ? `${target[1]}|${target[2]}` : target[1]] || moves[target[1]];
      if (!next) break;
      target = next.length > 2 && next[2] !== undefined ? next : [next[0], next[1], target[2] ?? null];
    }
    const [id, finish] = [from.split('|')[0], from.slice(from.split('|')[0].length + 1)];
    if (!finish && exists(id, null) && target[1] !== id) continue; // carte revenue
    if (exists(target[1], target[0])) out[from] = target;
  }
  return out;
}

// Jeux entièrement collectés : `sets` ([{ id, cards }]) complété sur place ; renvoie les redirections à publier et les
// extensions modifiées.
async function keepCards(tcgId, lang, sets, aliases) {
  const at = new Map(); // carte → extensions
  const byProduct = new Map();
  const byNumber = new Map();
  const numberKey = (c) => `${normName(String(c.number ?? ''))}|${normName(c.name) || c.name}`;
  const push = (map, k, v) => map.set(k, [...(map.get(k) || []), v]);
  for (const s of sets) for (const c of s.cards) {
    push(at, c.id, String(s.id));
    for (const p of productsOf(c)) push(byProduct, p, [s.id, c.id]);
    if (c.number) push(byNumber, numberKey(c), [s.id, c.id]);
  }
  const moves = { ...seed[tcgId], ...seed[`${tcgId}/${lang}`], ...((await previousJSON(`${tcgId}/${lang}/moves.json`)) || {}) };
  const search = (await previousJSON(`${tcgId}/${lang}/search.json`)) || [];
  const gone = search.filter(([id, , setId]) => !at.get(id)?.includes(String(setId)) && !moves[id]);
  const oldSets = gone.length ? (await previousJSON(`${tcgId}/${lang}/sets.json`)) || [] : [];
  const files = new Map();
  let moved = 0;
  const kept = [];
  const changed = new Set();
  for (const [id, name, setId, number] of gone) {
    if (at.has(id)) { moves[id] = [only(at.get(id)) ?? at.get(id)[0], id]; moved++; continue; } // même carte, autre extension
    const f = fileId(setId);
    if (!files.has(f)) files.set(f, (await previousJSON(`${tcgId}/${lang}/sets/${f}.json`)) || []);
    const card = files.get(f).find((c) => c.id === id);
    const same = (byNumber.get(numberKey({ number, name })) || []);
    // (seulement vers une carte présente aujourd'hui)
    const here = (to) => (to && at.get(to[1])?.includes(String(to[0])) ? to : null);
    const target = productsOf(card || { id }).map((p) => here(aliases[p]) || only(byProduct.get(p) || [])).find(Boolean)
      || (number ? only(same.filter(([s]) => String(s) === String(setId))) || only(same) : null);
    if (target) { moves[id] = target; moved++; continue; }
    if (!card) continue;
    let set = sets.find((s) => String(s.id) === String(setId));
    if (!set) {
      const { count, ...old } = oldSets.find((s) => String(s.id) === String(setId)) || { id: setId, name: String(setId) };
      set = { ...old, cards: [] };
      sets.push(set);
    }
    set.cards.push({ ...card, kept: card.kept || new Date().toISOString().slice(0, 10) });
    push(at, id, String(set.id));
    changed.add(set);
    kept.push(id);
  }
  const lost = gone.length - moved - kept.length; // ni remplaçante, ni fiche publiée hier (ne devrait jamais arriver)
  if (lost) console.log(`::warning::${tcgId}/${lang} : ${lost} cartes disparues sans remplaçante ni fiche`);
  if (moved || kept.length) {
    console.log(`  ${tcgId}/${lang} : ${moved} cartes déplacées suivies, ${kept.length} disparues de la source gardées : ${kept.slice(0, 8).join(' ')}`);
    report.push({ tcg: tcgId, lang, moved, kept: kept.length, examples: kept.slice(0, 20) });
  }
  return { moves: settle(moves, (id, setId) => at.has(id) && (setId == null || at.get(id).includes(String(setId)))), changed };
}

// Dernière étape de la collecte, une fois le catalogue du jour complet (cartes reprises d'une autre langue comprises,
// pipeline/audit.mjs) : jeux et langues écrits dans `outDir`. Complète report.json.
const GAMES = ['onepiece', 'riftbound', 'lorcana', 'dbsfw', 'dbsmasters', 'swu', 'cyberpunk', 'naruto'];
export async function keepAll(outDir) {
  const read = async (path) => JSON.parse(await readFile(`${outDir}/${path}`, 'utf8'));
  for (const tcgId of GAMES) {
    for (const lang of (await readdir(`${outDir}/${tcgId}`).catch(() => [])).filter((l) => /^[a-z]{2}$/.test(l))) {
      const base = `${tcgId}/${lang}`;
      const list = await read(`${base}/sets.json`).catch(() => null);
      if (!list) continue;
      const sets = [];
      for (const s of list) sets.push({ ...s, cards: await read(`${base}/sets/${fileId(s.id)}.json`).catch(() => []) });
      const { moves, changed } = await keepCards(tcgId, lang, sets, await read(`${base}/aliases.json`).catch(() => ({})));
      await writeJSON(`${outDir}/${base}/moves.json`, moves);
      if (!changed.size) continue;
      const search = await read(`${base}/search.json`).catch(() => []);
      const known = new Set(search.map(([id, , setId]) => `${id}|${setId}`));
      for (const set of changed) {
        set.count = set.cards.length;
        await writeJSON(`${outDir}/${base}/sets/${fileId(set.id)}.json`, set.cards);
        for (const c of set.cards) if (!known.has(`${c.id}|${set.id}`)) search.push([c.id, c.name, set.id, c.number ?? '', c.image ?? '', c.nameEn ?? '']);
      }
      await writeJSON(`${outDir}/${base}/sets.json`, sets.map(({ cards, ...s }) => s));
      await writeJSON(`${outDir}/${base}/search.json`, search);
    }
  }
  const day = await read('report.json').catch(() => null);
  if (day) await writeJSON(`${outDir}/report.json`, { ...day, kept: report });
}

// Version déjà vendue (elle a sa courbe de prix) qu'aucun site ne cote aujourd'hui : toujours proposée, sans prix.
// `known` : clés de l'historique de l'extension (« carte|version »).
export function keepFinishes(cards, known) {
  const byCard = new Map();
  for (const key of known) {
    const i = key.indexOf('|');
    if (i > 0 && key[i + 1] !== '#') byCard.set(key.slice(0, i), [...(byCard.get(key.slice(0, i)) || []), key.slice(i + 1)]);
  }
  let n = 0;
  for (const c of cards) {
    for (const f of byCard.get(c.id) || []) {
      const main = (c.prices || []).filter((p) => !p.versions && p.items?.length);
      if (!main.length || finishesOf(c.prices).includes(f) || main.some((p) => finishesOfSource(p).has(f))) continue;
      const block = main.find((p) => p.source === 'TCGplayer') || main[0];
      block.items.push({ label: 'market', variant: f, value: null, currency: block.items[0].currency });
      n++;
    }
  }
  return n;
}

// Pokémon : cartes lues chez TCGdex par l'appli ; seuls les versions vendues à part (`versions` : { carte: [[produit,
// nom, prix]] }) et les cartes reprises de TCGplayer (`completions` : { langue: { extension: [cartes] } }) peuvent être
// gardées ici. `linked` : { carte: [produit, prix] } ; `setOf(carte)` : son extension.
export async function keepVersions(versions, linked, setOf) {
  const owner = new Map(Object.entries(linked).map(([id, [p]]) => [String(p), [setOf(id), id, null]]));
  for (const [id, list] of Object.entries(versions)) for (const [p] of list) if (!owner.has(String(p))) owner.set(String(p), [setOf(id), id, `v${p}`]);
  const moves = { ...seed.pokemon, ...((await previousJSON('pokemon/moves.json')) || {}) };
  const previous = { ...seed['pokemon-versions'] };
  for (const [id, list] of Object.entries((await previousJSON('pokemon/tcgplayer-versions.json')) || {})) previous[id] = [...(previous[id] || []).filter(([p]) => !list.some(([q]) => q === p)), ...list];
  let [moved, kept] = [0, 0];
  for (const [id, list] of Object.entries(previous)) {
    for (const entry of list) {
      const now = owner.get(String(entry[0]));
      if (now?.[1] === id && now[2]) continue;
      if (now) { moves[`${id}|v${entry[0]}`] = now; moved++; continue; }
      (versions[id] ||= []).push(entry);
      kept++;
    }
  }
  console.log(`  pokemon : versions vendues à part : ${moved} devenues une autre carte (suivies), ${kept} disparues de TCGplayer gardées`);
  if (moved || kept) report.push({ tcg: 'pokemon', lang: 'intl', moved, kept, examples: [] });
  return moves;
}

// `linked` : [{ carte: [produit, prix] }, …] ; `known(id)` : la carte existe toujours ; `setOf(id)` : son extension.
export async function keepPokemonCards(moves, { completions, extraSets, aliases, linked, setOf, known }) {
  const byProduct = new Map(linked.flatMap((l) => Object.entries(l).map(([id, [p]]) => [String(p), [setOf(id), id]])));
  const now = new Map();
  for (const sets of Object.values(completions)) for (const [setId, cards] of Object.entries(sets)) for (const c of cards) now.set(c.id, setId);
  const targetOf = (id) => {
    const p = id.match(/^tcg(\d+)$/)?.[1];
    return p ? aliases[p] || byProduct.get(p) : null;
  };
  const previous = (await previousJSON('pokemon/completions.json')) || {};
  const previousSets = (await previousJSON('pokemon/extra-sets.json')) || {};
  let kept = 0;
  for (const [lang, sets] of Object.entries(previous)) for (const [setId, cards] of Object.entries(sets)) {
    const today = new Set(Object.values(completions[lang] || {}).flat().map((c) => c.id));
    for (const c of cards) {
      if (today.has(c.id) || known(c.id)) continue;
      const found = targetOf(c.id);
      const target = found && (known(found[1]) || now.has(found[1])) ? found : null;
      if (target) { moves[c.id] = target; aliases[c.id.slice(3)] ||= target; continue; }
      if (!/^tcg\d+$/.test(c.id)) continue;
      ((completions[lang] ||= {})[setId] ||= []).push({ ...c, kept: c.kept || new Date().toISOString().slice(0, 10) });
      now.set(c.id, setId);
      kept++;
      const key = lang === 'ja' ? 'ja' : 'intl';
      const old = (previousSets[key] || []).find((s) => s.id === setId);
      if (old && !extraSets[key].some((s) => s.id === setId)) extraSets[key].push(old);
    }
  }
  // Carte renommée par TCGdex : même produit TCGplayer sous un autre identifiant.
  let renamed = 0;
  for (const file of ['tcgplayer', 'tcgplayer-ja']) {
    for (const [id, [p]] of Object.entries((await previousJSON(`pokemon/${file}.json`)) || {})) {
      const target = !known(id) && byProduct.get(String(p));
      if (target && target[1] !== id) { moves[id] = target; renamed++; }
    }
  }
  console.log(`  pokemon : ${kept} cartes disparues de TCGplayer gardées, ${renamed} cartes renommées par TCGdex suivies`);
  if (kept || renamed) report.push({ tcg: 'pokemon', lang: 'cartes', moved: renamed, kept, examples: [] });
  return settle(moves, (id) => known(id) || now.has(id));
}
