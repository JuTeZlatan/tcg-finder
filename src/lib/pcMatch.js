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
  const number = p.name.match(/#\s*([A-Za-z0-9-]+)\s*$/)?.[1] || '';
  const player = p.name.replace(/\[.*?\]/g, ' ').replace(/#\s*[A-Za-z0-9-]+\s*$/, '').replace(/\s+/g, ' ').trim();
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
export function catalogFields(p) {
  const x = parseProduct(p);
  const series = p.set.replace(/^(soccer|baseball|basketball|football|hockey|racing|wrestling)\s+cards\s+/i, '')
    .replace(/\b(19|20)\d{2}(\s?[-/]\s?\d{2})?\b/, '').replace(/\s+/g, ' ').trim();
  return { series, year: x.year, number: x.number, sport: SET_SPORTS.find(([, re]) => re.test(p.set))?.[0] || '' };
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
  return {
    ranked: ordered.flat().map((x) => x.p),
    scored,
    // Champs de la fiche en désaccord avec la carte la plus proche du catalogue (vérification de la fiche).
    closestWhy: best ? best[0].cardWhy : [],
    // Carte non identifiée mais plusieurs concordent avec la fiche (séries différentes, même joueur, même numéro…) :
    // chacune avec ses versions (base d'abord), pour que l'utilisateur désigne la sienne d'un toucher.
    choices: card ? [] : ordered.filter((g) => clean(g) && !OTHER_BRANDS.test(g[0].p.set)).slice(0, 10)
      .map((g) => g.slice().sort((a, b) => (parseProduct(a.p).parallel ? 1 : 0) - (parseProduct(b.p).parallel ? 1 : 0) || b.score - a.score).map((x) => x.p)),
    card,
    auto: card && card.length === 1 && wantNum ? card[0] : null,
  };
}

// Recherches à essayer, de la plus précise à la plus large (PriceCharting cherche dans le nom et l'extension).
export function pcQueries(form) {
  const year = String(form.year || '').match(/(19|20)\d{2}/)?.[0] || '';
  const num = form.number ? `#${String(form.number).replace(/^#/, '')}` : '';
  return [...new Set([
    [year, form.series, form.name, form.parallel, num].filter(Boolean).join(' '),
    [form.name, num, year].filter(Boolean).join(' '),
    [form.name, year, form.series].filter(Boolean).join(' '),
  ].map((q) => q.replace(/\s+/g, ' ').trim()).filter((q) => q.length >= 3))];
}
