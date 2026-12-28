// Choix de la carte PriceCharting / SportsCardsPro correspondant à une fiche Topps.
// Produits : { id, name: 'Lionel Messi [Pink Xfractor] #58', set: 'Soccer Cards 2023 Topps Chrome MLS', prices }.
// Chaque produit est noté d'après la fiche (numéro, nom, année, série, parallèle) ; la carte n'est choisie
// d'office que si elle concorde sur tout et qu'aucune autre ne la vaut (sinon : liste triée, choix à l'utilisateur).

const fold = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = (s) => fold(s).replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
// Mots d'extension qui ne disent rien (catégorie du site, marque) : ignorés dans la comparaison des séries.
const SET_NOISE = new Set(['cards', 'card', 'soccer', 'baseball', 'basketball', 'football', 'hockey', 'racing', 'wrestling', 'star', 'wars', 'the', 'of', 'and']);
const numKey = (s) => fold(s).replace(/^#/, '').replace(/[^a-z0-9]/g, '').replace(/^([a-z]*)0+(?=\d)/, '$1');

export function parseProduct(p) {
  const parallel = p.name.match(/\[(.*?)\]/)?.[1] || '';
  // (numéros à « & » ou « / » compris : « Peter Pan #I&P-9 »)
  const number = p.name.match(/#\s*([A-Za-z0-9&/.-]+)\s*$/)?.[1] || '';
  const player = p.name.replace(/\[.*?\]/g, ' ').replace(/#\s*[A-Za-z0-9&/.-]+\s*$/, '').replace(/\s+/g, ' ').trim();
  const year = p.set.match(/\b(19|20)\d{2}\b/)?.[0] || '';
  return { parallel, number, player, year, setWords: words(p.set).filter((w) => !SET_NOISE.has(w) && !/^(19|20)\d{2}$/.test(w)) };
}

// Champs de la fiche d'après une carte du catalogue (« Soccer Cards 2024 Topps Chrome UEFA », « Kylian Mbappe #1 ») :
// série, année, numéro et catégorie — la carte identifiée ou choisie complète la fiche.
const SET_SPORTS = [
  ['Star Wars', /star wars/i], ['Marvel', /marvel/i], ['Disney', /disney|pixar/i], ['Garbage Pail Kids', /garbage pail/i],
  ['Catch (WWE)', /wrestling|wwe|aew/i], ['Formule 1', /formula 1|\bf1\b/i], ['Football', /^soccer/i], ['Baseball', /^baseball/i],
  ['Basketball', /^basketball/i], ['Football américain', /^football/i], ['Hockey', /^hockey/i],
];
// Le nom lu va-t-il avec la fiche ? Une carte du catalogue porte ce nom, de la même année et de la même
// catégorie (Disney, Football…) : sinon la ligne est un texte mal lu (« Anem ») et n'est pas retenue.
// withNumber : la carte de ce nom doit aussi porter le numéro de la fiche (« Peter Pan » existe dans la série
// Disney, mais la carte FS-9 est Wendy : ce nom-là ne va pas avec le numéro).
export function nameFits(products, form, withNumber = false) {
  const want = words(form.name).filter((w) => w.length > 1);
  if (!want.length) return false;
  const wantNum = numKey(form.number);
  return products.some((p) => {
    if (!sameCardFamily(p, form)) return false;
    const x = parseProduct(p);
    const player = new Set(words(x.player));
    if (!want.every((w) => player.has(w))) return false;
    return !withNumber || !wantNum || numKey(x.number) === wantNum;
  });
}

// Même année (±1), même catégorie, pas une marque concurrente.
function sameCardFamily(p, form) {
  if (OTHER_BRANDS.test(p.set)) return false;
  const x = parseProduct(p);
  const year = String(form.year || '').match(/(19|20)\d{2}/)?.[0] || '';
  if (year && x.year && Math.abs(Number(x.year) - Number(year)) > 1) return false;
  const sport = catalogFields(p).sport;
  return !form.sport || !sport || sport === form.sport || form.sport === 'Autre';
}

// Nom écrit sur la carte scannée ? (tous ses mots, entiers : « Wendy » dans « WENDY », pas « Wen » dans « Wendy »)
export function nameInText(name, text) {
  const want = words(name).filter((w) => w.length > 1);
  const have = new Set(words(text));
  return want.length > 0 && want.every((w) => have.has(w));
}

// Ressemblance de deux écritures (0 à 1), sans espaces ni ponctuation : lettres dans le même ordre.
function closeness(a, b) {
  const [x, y] = [a, b].map((s) => fold(s).replace(/[^a-z0-9]/g, ''));
  if (x.length < 4 || y.length < 4) return 0;
  let row = Array.from({ length: y.length + 1 }, (_, i) => i);
  for (let i = 1; i <= x.length; i++) {
    const next = [i];
    for (let j = 1; j <= y.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    row = next;
  }
  return 1 - row[y.length] / Math.max(x.length, y.length);
}

// Le numéro lu désigne-t-il une seule personne au catalogue (même année, catégorie et série) ? → son nom exact.
// text (texte lu au scan) : plusieurs personnes portent ce numéro (« FS-9 » : Wendy chez Disney, Kid Venom chez
// Marvel) → celle dont le nom est écrit sur la carte, si elle est seule dans ce cas.
export function numberOwner(products, form, text = '') {
  const wantNum = numKey(form.number);
  if (!wantNum) return '';
  const series = words(form.series).filter((w) => !SET_NOISE.has(w) && !/^(19|20)\d{2}$/.test(w) && w !== 'topps');
  const rows = [];
  for (const p of products) {
    if (!sameCardFamily(p, form)) continue;
    const x = parseProduct(p);
    if (numKey(x.number) !== wantNum) continue;
    if (series.length && !series.some((w) => x.setWords.includes(w))) continue;
    rows.push(x);
  }
  // Même année que la fiche d'abord (l'année d'à côté : saisons à cheval, seulement si rien d'autre).
  const year = String(form.year || '').match(/(19|20)\d{2}/)?.[0] || '';
  const exact = rows.filter((x) => year && x.year === year);
  const named = new Map((exact.length ? exact : rows).map((x) => [fold(x.player), x.player]));
  if (named.size === 1) return [...named.values()][0];
  const all = [...named.values()];
  const written = all.filter((n) => nameInText(n, text));
  if (written.length) return written.length === 1 ? written[0] : '';
  // Nom mal lu : celui dont une ligne du texte est nettement la plus proche (« SPIOER-MAN 2O99 » → Spider-Man 2099).
  const near = all.map((n) => [n, Math.max(0, ...String(text).split('\n').map((l) => closeness(n, l)))]).sort((x, y) => y[1] - x[1]);
  return near.length && near[0][1] >= 0.6 && near[0][1] - (near[1]?.[1] || 0) >= 0.2 ? near[0][0] : '';
}
// Numéro à lettres (FS-9, RC-12) : lu sans ambiguïté, contrairement à un nombre seul (souvent une autre donnée).
export const codeNumber = (n) => /[a-z]/i.test(String(n || '')) && /\d/.test(String(n || ''));

export function catalogFields(p) {
  const x = parseProduct(p);
  const series = p.set.replace(/^(soccer|baseball|basketball|football|hockey|racing|wrestling)\s+cards\s+/i, '')
    .replace(/\b(19|20)\d{2}(\s?[-/]\s?\d{2})?\b/, '').replace(/\s+/g, ' ').trim();
  return { name: x.player, series, year: x.year, number: x.number, sport: SET_SPORTS.find(([, re]) => re.test(p.set))?.[0] || '' };
}

// → { score, sure, why } ; sure : numéro, nom, année et parallèle concordent, série sans mot en trop.
export function scoreProduct(p, form) {
  const x = parseProduct(p);
  let score = 0;
  const why = [];
  const nameWords = words(form.name).filter((w) => w.length > 1 && !['jr', 'sr', 'ii', 'iii'].includes(w));
  const playerWords = new Set(words(x.player));
  const nameHits = nameWords.filter((w) => playerWords.has(w)).length;
  const nameOk = nameWords.length > 0 && nameHits === nameWords.length;
  const lastOk = nameWords.length > 0 && playerWords.has(nameWords[nameWords.length - 1]);
  score += nameOk ? 30 : lastOk ? 18 : nameHits ? 6 : -40;
  if (!lastOk) why.push('nom');

  const wantNum = numKey(form.number);
  const numOk = !!wantNum && numKey(x.number) === wantNum;
  if (wantNum) {
    score += numOk ? 40 : -35;
    if (!numOk) why.push('numéro');
  }

  const wantYear = String(form.year || '').match(/(19|20)\d{2}/)?.[0] || '';
  // Saisons « 2023-24 » : SportsCardsPro range sous la première année (parfois la seconde).
  const yearOk = !!wantYear && (x.year === wantYear || Number(x.year) === Number(wantYear) + 1 && /-|\//.test(form.year));
  if (wantYear) {
    score += yearOk ? 20 : -30;
    if (!yearOk) why.push('année');
  }

  const seriesWords = words(form.series).filter((w) => !SET_NOISE.has(w) && !/^(19|20)\d{2}$/.test(w));
  const setWords = new Set(x.setWords);
  const seriesHits = seriesWords.filter((w) => setWords.has(w)).length;
  const extra = x.setWords.filter((w) => !seriesWords.includes(w)).length; // insert (« Golazo »), autre gamme…
  if (seriesWords.length) {
    score += 20 * (seriesHits / seriesWords.length) - 4 * extra;
    if (seriesHits < seriesWords.length) why.push('série');
  }

  const wantPar = words(form.parallel).filter((w) => !['parallel', 'refractor'].includes(w) || words(form.parallel).length === 1);
  const parWords = new Set(words(x.parallel));
  let parOk;
  if (!wantPar.length) parOk = !x.parallel;
  else parOk = wantPar.every((w) => parWords.has(w)) && words(x.parallel).every((w) => words(form.parallel).includes(w));
  score += parOk ? 25 : !wantPar.length ? -25 : wantPar.some((w) => parWords.has(w)) ? 0 : -20;
  if (!parOk) why.push('parallèle');

  const sure = lastOk && (!wantNum || numOk) && (!wantYear || yearOk) && parOk && seriesHits === seriesWords.length && extra === 0 && !!wantNum;
  return { score, sure, why, exactSeries: seriesWords.length > 0 && seriesHits === seriesWords.length && extra === 0 };
}

// Carte (joueur + extension + numéro) puis ses versions (base, Refractor, Gold…). La carte est identifiée d'office
// quand elle concorde (nom, année, série, numéro s'il est connu) et devance nettement toute autre ; la version, elle,
// n'est jamais devinée (les versions ont presque la même image) : choisie d'office seulement s'il n'y en a qu'une.
// → { ranked: produits triés, card: versions de la carte identifiée (base d'abord) | null, auto: produit | null }
// Marques concurrentes : jamais proposées pour une carte Topps scannée.
const OTHER_BRANDS = /\b(panini|donruss|upper deck|leaf|fleer|skybox|futera|score|prizm|select|mosaic|optic)\b/i;
const cardKey = (p) => { const x = parseProduct(p); return `${p.set}|${numKey(x.number)}|${fold(x.player)}`; };
export function rankProducts(products, form) {
  const noParallel = { ...form, parallel: '' };
  const scored = products.map((p) => {
    const full = scoreProduct(p, form);
    const card = scoreProduct({ ...p, name: p.name.replace(/\[.*?\]/g, ' ') }, noParallel);
    return { p, ...full, card: card.score, cardWhy: card.why.filter((w) => w !== 'parallèle'), exact: card.exactSeries };
  }).sort((a, b) => b.card - a.card || b.score - a.score);
  const groups = new Map();
  for (const x of scored) {
    const k = cardKey(x.p);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(x);
  }
  const ordered = [...groups.values()].sort((a, b) => b[0].card - a[0].card);
  const [best, next] = ordered;
  // Identifiée : concorde sur tout, et devance nettement les autres cartes — ou, à note proche, est la seule
  // dont la série est exactement celle de la fiche (« 1993 Topps » devant « 1993 Topps Gold »).
  const clean = (g) => !g[0].cardWhy.length;
  // Sans numéro sur la fiche : jamais d'office (un joueur a souvent plusieurs cartes dans une même série).
  const identified = !!best && clean(best) && !!numKey(form.number)
    && (!next || best[0].card - next[0].card >= 15 || (best[0].exact && !(clean(next) && next[0].exact)));
  // Versions : la carte identifiée, puis la même carte (joueur, numéro, année) dans les sous-séries qui ne font
  // qu'ajouter des mots à sa série (« Gold », « Tiffany », « Chrome Sapphire ») — base d'abord.
  let card = null;
  if (identified) {
    const head = parseProduct(best[0].p);
    const headWords = new Set(head.setWords);
    const same = ordered.filter((g) => g === best || (() => {
      const x = parseProduct(g[0].p);
      return numKey(x.number) === numKey(head.number) && fold(x.player) === fold(head.player) && x.year === head.year
        && [...headWords].every((w) => x.setWords.includes(w));
    })());
    const versionOrder = (x) => (parseProduct(x.p).parallel ? 1 : 0);
    card = same.flatMap((g) => g.slice().sort((a, b) => versionOrder(a) - versionOrder(b) || b.score - a.score)).map((x) => x.p);
  }
  const wantNum = numKey(form.number);
  // Résultats montrés quand la carte n'est pas identifiée : jamais une boîte ou un paquet scellé, et seulement
  // les cartes dont le nom a un mot de celui de la fiche ; sinon, celles de ce numéro et de cette catégorie.
  const nameWords = words(form.name).filter((w) => w.length >= 3);
  const related = (p) => {
    if (!/#/.test(p.name) && /\b(box|pack|case|blaster|tin|bundle|hanger)\b/i.test(p.name)) return false;
    const own = words(parseProduct(p).player);
    if (nameWords.some((w) => own.includes(w))) return true;
    const sport = catalogFields(p).sport;
    return numKey(parseProduct(p).number) === wantNum && (!form.sport || form.sport === 'Autre' || !sport || sport === form.sport);
  };
  return {
    ranked: ordered.flat().map((x) => x.p).filter(related),
    scored,
    // Champs de la fiche en désaccord avec la carte la plus proche du catalogue (vérification de la fiche).
    closestWhy: best ? best[0].cardWhy : [],
    // Carte non identifiée mais plusieurs concordent avec la fiche (séries différentes, même joueur, même numéro…) :
    // chacune avec ses versions (base d'abord), pour que l'utilisateur désigne la sienne d'un toucher.
    choices: card ? [] : (() => {
      // Ni marque concurrente, ni autre catégorie que celle de la fiche (Disney ≠ Garbage Pail Kids).
      const ok = (g) => !OTHER_BRANDS.test(g[0].p.set)
        && (!form.sport || form.sport === 'Autre' || !catalogFields(g[0].p).sport || catalogFields(g[0].p).sport === form.sport);
      const named = ordered.filter((g) => clean(g) && ok(g));
      if (named.length) return named.slice(0, 10);
      // Numéro mal lu : cartes du même joueur, même année et même série (le numéro viendra du catalogue).
      const sameCard = ordered.filter((g) => ok(g) && g[0].cardWhy.length === 1 && g[0].cardWhy[0] === 'numéro');
      if (sameCard.length) return sameCard.slice(0, 10);
      if (!numKey(form.number)) return [];
      // Nom mal lu : cartes de même numéro (et même année si connue), le nom exact viendra du catalogue.
      const wantYear = String(form.year || '').match(/(19|20)\d{2}/)?.[0] || '';
      return ordered.filter((g) => ok(g) && !g[0].cardWhy.includes('numéro') && (!wantYear || !g[0].cardWhy.includes('année'))).slice(0, 10);
    })()
      .map((g) => g.slice().sort((a, b) => (parseProduct(a.p).parallel ? 1 : 0) - (parseProduct(b.p).parallel ? 1 : 0) || b.score - a.score).map((x) => x.p)),
    card,
    auto: card && card.length === 1 && wantNum ? card[0] : null,
  };
}

// Recherches à essayer, de la plus précise à la plus large (PriceCharting cherche dans le nom et l'extension).
// Le moteur de recherche du catalogue tient compte de l'ordre des mots : « 2025 Hakimi » trouve ses cartes 2025,
// « Hakimi 2025 » rien. L'année vient donc toujours en tête. Numéro à lettres (« FS-9 ») tel quel ; numéro seul
// (« 27 ») précédé de « # » pour ne pas être pris pour autre chose.
const numQuery = (n) => { const v = String(n || '').replace(/^#/, '').trim(); return !v ? '' : /[a-z]/i.test(v) ? v : `#${v}`; };
const queries = (list) => [...new Set(list.map((q) => q.filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()).filter((q) => q.length >= 3))];
export function pcQueries(form) {
  const year = String(form.year || '').match(/(19|20)\d{2}/)?.[0] || '';
  const num = numQuery(form.number);
  return queries([
    [year, form.series, form.name, form.parallel, num],
    [year, form.name, num],
    [year, form.series, form.name],
    num ? [form.name, num] : [],
  ]);
}
// Vérification d'un nom possible : année + nom + numéro, puis année + nom (numéro peut-être mal lu).
export function pcNameQueries(form) {
  const year = String(form.year || '').match(/(19|20)\d{2}/)?.[0] || '';
  return queries([[year, form.name, numQuery(form.number)], [year, form.name]]);
}
// En secours, si la carte n'est pas trouvée par son nom (nom mal lu) : par son numéro et son année.
export function pcFallbackQueries(form) {
  const year = String(form.year || '').match(/(19|20)\d{2}/)?.[0] || '';
  const num = numQuery(form.number);
  return num ? queries([[year, form.series, num], [year, num]]) : [];
}

// Version (parallèle) d'une carte identifiée, d'après ce qui la désigne : le catalogue nomme les versions par couleur et
// finition (« Orange », « Orange Sparkle », « Gold Chrome Etch »…) sans leur tirage, et la carte ne porte souvent que sa
// numérotation (« 02/25 »). Indices, du plus sûr au moins sûr :
// - le parallèle lu sur la carte (une seule version porte exactement ce nom) ;
// - les pages trouvées sur le web pour la photo qui citent ce même tirage (« … Orange Refractor /25 ») : chacune vote
//   pour la version du catalogue la plus précise qu'elle nomme ; retenue d'office si au moins 2 pages la citent et
//   qu'aucune autre ne fait autant ;
// - la version déjà choisie pour cette série et ce tirage (rangée en tête, jamais choisie d'office : une même couleur
//   existe en plusieurs finitions).
// → { pick: version choisie d'office | null, ordered: versions, les plus probables d'abord (base en dernier si numérotée) }
// Chiffres, lettres latines et signes « / - # . » en pleine largeur (claviers chinois, japonais, coréen) → caractères
// ordinaires : « 3／25 » → « 3/25 », « FS－9 » → « FS-9 ». La ponctuation des noms chinois (（ ）、，) n'est pas touchée.
export const halfWidth = (s) => String(s ?? '').replace(/[\uFF03\uFF0D\uFF0E\uFF0F\uFF10-\uFF19\uFF21-\uFF3A\uFF41-\uFF5A]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\u3000/g, ' ');
export const printRun = (serial) => halfWidth(serial).match(/\/\s*0*(\d{1,4})\b/)?.[1] || '';
// runsOf(nom de version) : tirages possibles de la version d'après la liste des parallèles de la série
// (src/lib/printRunTable.js), null si elle n'y est pas. likely : versions tirées au nombre de la carte (02/25 → /25),
// en tête de la liste ; une seule → choisie d'office, sauf si la série a d'autres parallèles à ce tirage que le
// catalogue des cotes n'a pas (`others`) : la carte peut être l'un d'eux.
export function versionHints(versions, { parallel = '', serial = '', titles = [], remembered = '', runsOf = null, others = 0 } = {}) {
  const key = (s) => words(s).join(' ');
  const nameOf = (p) => parseProduct(p).parallel;
  const named = (want) => (want ? versions.filter((p) => key(nameOf(p)) === key(want)) : []);
  const run = printRun(serial);
  const votes = new Map();
  if (run) {
    const sameRun = new RegExp(`/\\s*0*${run}(?!\\d)`);
    const names = [...new Set(versions.map(nameOf).filter(Boolean))].map((n) => [n, key(n)]).sort((a, b) => b[1].length - a[1].length);
    for (const title of titles) {
      if (!sameRun.test(title)) continue;
      const tw = ` ${key(title)} `;
      const hit = names.find(([, k]) => tw.includes(` ${k} `));
      if (hit) votes.set(hit[0], (votes.get(hit[0]) || 0) + 1);
    }
  }
  const runs = new Map(run && runsOf ? versions.map((p) => [p, runsOf(nameOf(p) || '')]) : []);
  const likelySet = new Set(versions.filter((p) => runs.get(p)?.has(Number(run))));
  const likely = likelySet.size ? versions.filter((p) => likelySet.has(p)) : null;
  const fits = (p) => !likely || likelySet.has(p);
  // Version lue sur la carte : même nom, sinon seule version (à ce tirage) à porter son mot propre (« X-FRACTOR » au dos →
  // Green X-Fractor). « Refractor » seul est imprimé sur presque toutes : il ne départage rien.
  const own = key(parallel).replace(/\brefractors?\b/g, '').trim();
  const exact = named(parallel).filter(fits);
  const read = exact.length || !own || !likely ? exact : likely.filter((p) => ` ${key(nameOf(p))} `.includes(` ${own} `));
  let pick = read.length === 1 ? read[0] : null;
  if (!pick) {
    const [first, second] = [...votes].sort((a, b) => b[1] - a[1]);
    const voted = first && first[1] >= 2 && (!second || first[1] > second[1]) ? named(first[0]).filter(fits) : [];
    if (voted.length === 1) pick = voted[0];
  }
  if (!pick && likely?.length === 1 && !others) pick = likely[0];
  const rank = (p) => {
    const n = nameOf(p);
    if (pick && p === pick) return 1000;
    // Tirée au nombre de la carte : en tête ; connue avec un autre tirage : en fin de liste.
    const byRun = likelySet.has(p) ? 100 : runs.get(p) && likely ? -50 : 0;
    return byRun + (votes.get(n) || 0) * 10 + (remembered && key(n) === key(remembered) ? 5 : 0) - (run && !n ? 1 : 0);
  };
  const ordered = versions.map((p, i) => [p, i]).sort((a, b) => rank(b[0]) - rank(a[0]) || a[1] - b[1]).map(([p]) => p);
  return { pick, ordered, likely };
}
