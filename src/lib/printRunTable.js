// Tirages des parallèles par série (collecte quotidienne : pipeline/printRuns.mjs → hobby/printruns/<année>-<marque>.json),
// pour reconnaître la version d'une carte numérotée : « 02/25 » sur une 2026 Topps Neon Marvel → Orange Foil,
// Orange Sparkle Foil, Orange Diamante Foil, Neon Orange Refractor (et rien d'autre parmi les 43 versions).
//   findSet(entries, { set | series, year, sport }, versions) : fiche de la série (même année, mêmes mots de marque et
//     de gamme ; versions du catalogue : la fiche où elles se retrouvent l'emporte)
//   runsOfVersion(found, 'Orange Chrome Etch') : tirages possibles de cette version du catalogue (Set) ou null
//   parallelsWithRun(found, 25, numéro) : noms des parallèles tirés à 25 exemplaires (rubriques de ce numéro d'abord)
// Fonctions pures (testables dans Node) ; printRunSet() charge les fichiers de l'année.
import { loadData } from '../api/dataSource';
import { onRenew } from '../api/http';
import { brandOf } from './printRunBrand';

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
// Mots, possessifs et pluriels ramenés au singulier (« Guardians' » → guardian, « Autographs » → autograph).
const stem = (w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
export const tokens = (s) => fold(s).replace(/['’]s\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean).map(stem);

// Mots de titre sans valeur pour reconnaître une série.
const TITLE_NOISE = new Set(['card', 'checklist', 'trading', 'set', 'the', 'of', 'and', 'odd', 'detail', 'review', 'hobby', 'box', 'info', 'guide', 'edition']);
// Catégories : présentes dans certains titres seulement (« Topps Chrome UEFA … Soccer ») — ni exigées ni gênantes.
const CATEGORY = new Set(['soccer', 'football', 'baseball', 'basketball', 'hockey', 'racing', 'wrestling', 'nascar', 'golf', 'tennis', 'ufc', 'mma', 'formula', 'f1', 'nfl', 'nba', 'mlb', 'nhl', 'wwe', 'aew', 'entertainment', 'non', 'sport', 'multi']);
const SPORT_WORDS = {
  Football: ['soccer'], 'Football américain': ['football'], Basketball: ['basketball'], Baseball: ['baseball'], Hockey: ['hockey'],
  'Formule 1': ['formula', '1'], 'Catch (WWE)': ['wwe'], Marvel: ['marvel'], Disney: ['disney'], 'Star Wars': ['star', 'war'],
  'Garbage Pail Kids': ['garbage', 'pail', 'kid'],
};
const BRANDS = new Set(['topps', 'panini', 'bowman', 'upper', 'deck', 'leaf', 'donruss', 'fleer', 'score', 'futera', 'sage', 'onyx', 'parkside', 'rittenhouse', 'cryptozoic', 'skybox', 'pacific', 'playoff', 'select', 'optic', 'prizm', 'mosaic', 'chrome']);

const yearsOf = (s) => {
  const m = String(s || '').match(/\b(19[4-9]\d|20[0-4]\d)(?:[-/](\d{2}))?\b/);
  return m ? [Number(m[1]), ...(m[2] ? [Number(m[1]) + 1] : [])] : [];
};
const setWords = (s) => tokens(s).filter((w) => !TITLE_NOISE.has(w) && !/^(19|20)\d{2}$/.test(w) && !/^\d{2}$/.test(w));

// Fiche de la série. Les mots de la série cherchée (hors catégorie) doivent tous être dans le titre, sauf ceux d'un
// insert présent dans la fiche (« … Disney Future Stars » → fiche « Topps Chrome Disney », rubrique « Future Stars ») ;
// à égalité, le titre le plus court (pas « … Sapphire » pour « Topps Chrome »).
export function findSet(entries, { set = '', series = '', year = '', sport = '' } = {}, versions = []) {
  const text = set || series;
  const y = yearsOf(set)[0] || yearsOf(year)[0] || yearsOf(series)[0];
  const want = [...new Set(setWords(text))];
  const wantCore = want.filter((w) => !CATEGORY.has(w));
  if (!y || wantCore.length < 1) return null;
  const sportWords = SPORT_WORDS[sport] || [];
  let best = null;
  for (const e of entries || []) {
    if (!e.y?.includes(y)) continue;
    const have = new Set(setWords(e.t));
    const missing = wantCore.filter((w) => !have.has(w));
    const common = wantCore.length - missing.length;
    if (common < Math.min(2, wantCore.length)) continue;
    // Marque : celle de la série cherchée doit être celle de la fiche.
    if (wantCore.some((w) => BRANDS.has(w) && !have.has(w) && ['topps', 'panini', 'upper', 'leaf', 'futera'].includes(w))) continue;
    let insert = [];
    if (missing.length) {
      const inSections = (e.s || []).some((s) => {
        const st = new Set(tokens(s));
        return missing.every((w) => st.has(w));
      });
      if (!inSections || missing.length > 3) continue;
      insert = missing;
    }
    const extra = [...have].filter((w) => !want.includes(w) && !CATEGORY.has(w)).length;
    const catBonus = [...have].some((w) => CATEGORY.has(w) && (want.includes(w) || sportWords.includes(w))) ? 1 : 0;
    const catClash = [...have].some((w) => CATEGORY.has(w) && sportWords.length && !sportWords.includes(w) && !want.includes(w)) ? 1 : 0;
    // Versions du catalogue retrouvées dans la fiche (« 2025 Topps Chrome UEFA » : la fiche Club Competitions, où ses
    // 38 versions sont, plutôt que l'édition LogoFractor au titre plus proche).
    const linked = versions.length ? versions.filter((v) => runsOfVersion({ ...e, insert }, v)).length : 0;
    const score = common * 10 - insert.length * 6 - extra * 2 + catBonus * 3 - catClash * 8 + linked * 4;
    if (!best || score > best.score || (score === best.score && e.p.length > best.entry.p.length)) best = { entry: e, score, insert };
  }
  return best && { ...best.entry, insert: best.insert };
}

// Mots qui décrivent la technique sans distinguer une version d'une autre (« Orange » = « Orange Foil »).
const WEAK = new Set(['foil', 'refractor', 'parallel', 'variation', 'var', 'image', 'version', 'prizm', 'ink', 'die', 'cut', 'base', 'exclusive', 'hobby', 'retail', 'jumbo', 'blaster', 'mega', 'checklist', 'set', 'list', 'breakdown', 'detail', 'card', 'and', 'the', 'of']);
const COLORS = new Set(['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'black', 'white', 'gold', 'silver', 'bronze', 'aqua', 'teal', 'magenta', 'platinum', 'copper', 'ruby', 'emerald', 'navy', 'maroon', 'lime', 'sky', 'gray', 'grey', 'brown', 'tan', 'violet', 'turquoise', 'sepia', 'rose', 'amber', 'cyan', 'fuchsia', 'peach', 'lavender', 'mint']);
const colorsOf = (ws) => ws.filter((w) => COLORS.has(w)).sort().join(' ');

// Rubrique « de base » (liste des parallèles de la série, cartes de base) ou rubrique d'un insert.
const isBaseSection = (s) => !s || /\b(base|parallels?|details?|refractors?|foils?)\b/i.test(s) && !/\b(autograph|auto|relic|insert|patch)s?\b/i.test(s);
// Rubrique d'un insert dont les initiales sont le préfixe du numéro (« Future Stars » → FS-9, « Glow Up » → GU-5).
const initialsOf = (s) => tokens(String(s).replace(/\b(checklist|set|parallels?|autographs?)\b/gi, '')).map((w) => w[0]).join('');

// Rubriques où chercher : celles de l'insert de la série (« … Autograph » → rubriques d'autographes), sinon celles des
// cartes de base (pas les tirages des autographes ni des inserts) ; toutes si aucune ne convient.
function sectionFilter(found) {
  const insert = found.insert || [];
  const ok = (si) => (insert.length ? insert.every((w) => tokens(found.s[si] || '').includes(w)) : isBaseSection(found.s[si]));
  return found.p.some(([, , si]) => ok(si)) ? ok : () => true;
}

// Tirages possibles d'une version du catalogue (« Orange Chrome Etch », « Jubilee Yellow Pink », « Orange Rivals Image
// Variation »). Ses mots doivent se retrouver dans le nom du parallèle ou dans sa rubrique (« Base Chrome Neon Etch »
// + « Neon Orange Refractor »), mêmes couleurs ; le nom du parallèle ne doit pas avoir d'autre mot (au plus un quand
// les deux noms ont deux mots en commun : « Jubilee's Yellow & Pink Fireworks Foil »). null : version inconnue.
export function runsOfVersion(found, versionName) {
  if (!found) return null;
  const title = new Set(setWords(found.t));
  const v = tokens(versionName);
  const vStrong = v.filter((w) => !WEAK.has(w));
  const vColors = colorsOf(v);
  let bestScore = -Infinity;
  let runs = null;
  const inSection = sectionFilter(found);
  for (const [name, run, si] of found.p) {
    if (!inSection(si)) continue;
    const n = tokens(name);
    if (colorsOf(n) !== vColors) continue;
    const nSet = new Set(n);
    const s = si >= 0 ? new Set(tokens(found.s[si])) : new Set();
    const nStrong = n.filter((w) => !WEAK.has(w) && !title.has(w));
    if (!vStrong.length) {
      // Version sans mot distinctif : « Refractor », « Foil » (pas la carte de base, sans tirage).
      if (nStrong.length || !v.length || !v.some((w) => nSet.has(w))) continue;
    } else if (!vStrong.every((w) => nSet.has(w) || s.has(w) || title.has(w))) continue;
    const shared = vStrong.filter((w) => nSet.has(w)).length;
    const missing = nStrong.filter((w) => !v.includes(w)).length;
    if (missing > (shared >= 2 ? 1 : 0)) continue;
    const fromSection = vStrong.filter((w) => !nSet.has(w)).length;
    const score = shared * 3 - missing * 2 - fromSection + (isBaseSection(found.s[si]) ? 0.5 : 0);
    if (score > bestScore) { bestScore = score; runs = new Set([run]); } else if (score === bestScore) runs.add(run);
  }
  return runs;
}

// Parallèles tirés à `run` exemplaires : ceux des rubriques qui vont avec le numéro de la carte (base pour « 3 »,
// insert « Future Stars » pour « FS-9 »), sinon tous ; un nom par version (« Orange Foil » une seule fois).
export function parallelsWithRun(found, run, number = '') {
  if (!found || !run) return [];
  const prefix = fold(String(number).match(/^([a-z&]+)[-\s]?\d/i)?.[1] || '').replace(/[^a-z]/g, '');
  const insert = found.insert || [];
  const fits = (si) => {
    const s = found.s[si] || '';
    if (insert.length) return insert.every((w) => tokens(s).includes(w));
    if (prefix) return initialsOf(s) === prefix || initialsOf(s).endsWith(prefix);
    return isBaseSection(s);
  };
  const all = found.p.filter(([, r]) => r === Number(run));
  const chosen = all.some(([, , si]) => fits(si)) ? all.filter(([, , si]) => fits(si)) : all;
  const seen = new Set();
  const out = [];
  for (const [name] of chosen) {
    // (mêmes mots dans un autre ordre : « Blue Choice » = « Choice Blue »)
    const k = tokens(name).filter((w) => !WEAK.has(w)).sort().join(' ') || fold(name);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(name);
  }
  return out;
}

// Forme publiée → forme de travail : { t, y, u, s: [rubriques], p: [[parallèle, tirage, n° de rubrique]] }.
// Parallèles de la série tirés au nombre de la carte, face aux versions du catalogue des cotes (`versions` : noms) :
// → { boxOf(version) : boîtes où elle se trouve (« Mega », « Hobby »), others : [{ name, box }] absents du catalogue }.
export function matchParallels(found, run, number, versions) {
  const box = (si) => String(found.s[si] || '').match(/([\p{L}& ]+?)\s+Exclusives?\b/iu)?.[1]?.split('›').pop().trim() || '';
  const rows = parallelsWithRun(found, run, number).map((name) => {
    const all = found.p.filter(([n, r]) => n === name && Number(r) === Number(run));
    const boxes = [...new Set(all.map(([, , si]) => box(si)).filter(Boolean))];
    return { name, all, box: boxes.length === 1 ? boxes[0] : '' };
  });
  const has = (row, v) => !!runsOfVersion({ ...found, p: row.all }, v)?.has(Number(run));
  return {
    boxOf: (v) => rows.filter((row) => has(row, v)).map((row) => row.box).find(Boolean) || '',
    others: rows.filter((row) => !versions.some((v) => has(row, v))).map(({ name, box: b }) => ({ name, box: b })),
  };
}

export function expand(e) {
  const s = [];
  const p = [];
  for (const [sections, list] of e.l || []) {
    for (const section of sections) {
      const si = s.push(section) - 1;
      for (const item of list.split('|')) {
        const cut = item.lastIndexOf('/');
        if (cut > 0) p.push([item.slice(0, cut), Number(item.slice(cut + 1)), si]);
      }
    }
  }
  return { t: e.t, y: e.y, u: e.u, s, p };
}

const files = new Map();
onRenew(() => { files.clear(); index = null; }); // (tableau complété chaque jour)
const readFile = (name) => {
  if (!files.has(name)) files.set(name, loadData(`hobby/printruns/${name}.json`, () => []).then((l) => (Array.isArray(l) ? l.map(expand) : [])).catch(() => []));
  return files.get(name);
};
let index = null;
const readIndex = () => {
  if (!index) index = loadData('hobby/printruns/index.json', () => ({ files: [] })).catch(() => ({ files: [] }));
  return index;
};
// Fiche de la série d'une carte : { set } (série du catalogue des cotes) ou { series, year, sport } (fiche Hobby) ;
// versions : noms des versions de la carte au catalogue (choix de la bonne fiche). Saisons à cheval (« 2024-25 ») :
// rangées sous la première année, donc l'année d'avant est lue aussi. Marque non nommée : toutes celles de l'année.
export async function printRunSet(query, versions = []) {
  const y = yearsOf(query.set)[0] || yearsOf(query.year)[0] || yearsOf(query.series)[0];
  if (!y) return null;
  const brand = brandOf(query.set || query.series);
  const wanted = ((await readIndex())?.files || []).filter((name) => {
    const [fy, fb] = name.split('-');
    return (Number(fy) === y || Number(fy) === y - 1) && (!brand || fb === brand);
  });
  const lists = await Promise.all(wanted.map(readFile));
  return findSet(lists.flat(), query, versions);
}
