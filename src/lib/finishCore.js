// Calcul des versions et de leurs prix, sans texte affiché : partagé par l'appli et par la collecte quotidienne
// (historique des prix de chaque version, pipeline/lib.mjs).
// Versions d'une carte : normale, foil, holo, reverse, 1re édition, motifs (Master Ball…), tampons…
// Chaque version est une carte distincte à collectionner : toutes celles qu'un site vend doivent pouvoir être ajoutées,
// même quand leur prix est peu fiable (signalé, jamais masqué).
// Déduites des lignes de prix des connecteurs : chaque prix porte sa variante (sans variante = version normale).
// Un bloc `versions: true` liste des versions vendues comme produits séparés (Pokémon : motifs, tampons, Shadowless…),
// avec un prix chacune ; il n'entre pas dans le prix des autres versions.

const ORDER = ['normal', 'holo', 'reverse', 'foil', 'cold foil', 'holofoil', 'etched', 'firstEdition', 'firstEditionHolo', 'unlimited', 'unlimitedHolo', 'limited'];

// Prix qui ne correspondent pas à une version physique (tickets MTGO…).
const isPhysical = (item) => item.currency === 'EUR' || item.currency === 'USD';
const SALES = new Set(['market', 'price', 'trend', 'avg', 'avg1', 'avg7', 'avg30']);
const median = (v) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)];

// Noms bruts des sites (sous-types TCGplayer) → versions communes : « Holofoil » / « Cold Foil » sont en général
// le foil de la carte (Lorcana, Dragon Ball…). Mais si un même site en cote deux qui tomberaient sur le même nom,
// ce sont deux cartes différentes : on garde alors leurs noms d'origine.
const ALIASES = { holofoil: 'foil', 'cold foil': 'foil', 'reverse holofoil': 'reverse', '1st edition': 'firstEdition' };
function finishMap(p) {
  const raws = [...new Set((p.items || []).filter(isPhysical).map((i) => i.variant || 'normal'))];
  const target = (r) => ALIASES[r] || r;
  const count = new Map();
  for (const r of raws) count.set(target(r), (count.get(target(r)) || 0) + 1);
  return new Map(raws.map((r) => [r, count.get(target(r)) > 1 ? r : target(r)]));
}
export const finishesOfSource = (p) => new Set(finishMap(p).values());
const itemsOf = (p, finish) => {
  const m = finishMap(p);
  return (p.items || []).filter((i) => isPhysical(i) && m.get(i.variant || 'normal') === finish);
};
const mainSources = (prices) => (prices || []).filter((p) => !p.versions);
const versionItems = (prices) => (prices || []).filter((p) => p.versions).flatMap((p) => p.items || []);

// Site qui nomme chacun de ses prix (« normal », « foil »…) : on sait de quelle version il parle. Sans nom de version
// (Cardmarket en One Piece, ou carte vendue comme produit à part), c'est simplement le prix de la carte.
const named = (p) => (p.items || []).filter(isPhysical).every((i) => i.variant);

// Versions proposées. Un site qui ne cote qu'une version sans la nommer ne crée pas de choix (One Piece : prix sans
// version chez l'un, « foil » chez l'autre pour la même carte). Mais deux sites qui nomment chacun une version
// différente (Star Wars, Dragon Ball Masters : « foil » chez l'un, « normal » chez l'autre) cotent deux cartes.
export function finishesOf(prices) {
  const set = new Set();
  const single = new Set();
  for (const p of mainSources(prices)) {
    const own = finishesOfSource(p);
    if (own.size > 1) for (const f of own) set.add(f);
    else if (own.size === 1 && named(p)) single.add([...own][0]);
  }
  if (single.size > 1 || (set.size && single.size)) for (const f of single) set.add(f);
  const rank = (f) => (ORDER.includes(f) ? ORDER.indexOf(f) : ORDER.length);
  const list = [...set].sort((a, b) => rank(a) - rank(b));
  const extra = versionItems(prices).map((i) => i.variant);
  if (!extra.length) return list.length > 1 ? list : [];
  // Versions vendues à part : la carte « principale » d'abord, puis chacune d'elles.
  const main = list.length ? list : [[...finishesOfSource(mainSources(prices)[0] || {})][0] || 'normal'];
  return [...main, ...extra];
}

// Version de référence (celle des prix « principaux » de chaque site) : la normale si elle existe,
// sinon le tirage courant (Unlimited) plutôt que la 1re édition, sinon la première.
const DEFAULTS = ['normal', 'unlimited', 'unlimitedHolo'];
export const defaultFinish = (finishes) => DEFAULTS.find((f) => finishes.includes(f)) || finishes[0];

// Nom de la version de référence du jour (celle d'un exemplaire enregistré sans version), quand les sites la nomment.
export function baseFinish(prices) {
  const finishes = finishesOf(prices);
  if (finishes.length > 1) return defaultFinish(finishes);
  const main = mainSources(prices).filter((p) => (p.items || []).some(isPhysical));
  const names = new Set(main.flatMap((p) => [...finishesOfSource(p)]));
  return main.length && main.every(named) && names.size === 1 ? [...names][0] : null;
}

// Version d'un exemplaire possédé (`finish`, sinon `base` : version de référence au moment de l'ajout), telle que les
// sites la vendent aujourd'hui. Les versions changent : cote absente un jour, produit devenu une carte à part, version
// normale vendue après coup… Un exemplaire ne doit jamais prendre pour autant la version (ni le prix) d'un autre.
// → { finish : clé enregistrée aujourd'hui (null = référence), missing : plus aucune cote pour cette version }.
const FOILS = ['foil', 'holofoil', 'cold foil'];
export function currentFinish(prices, finish, base = null) {
  const wanted = finish || base || null;
  if (!wanted) return { finish: null, missing: false };
  const main = mainSources(prices).filter((p) => (p.items || []).some(isPhysical));
  const finishes = finishesOf(prices);
  if (!main.length && !finishes.length) return { finish: finish || null, missing: true };
  const several = finishes.length > 1;
  const list = several ? finishes : [...new Set(main.flatMap((p) => [...finishesOfSource(p)]))];
  const only = (l) => (l.length === 1 ? l[0] : null);
  const hit = list.includes(wanted) ? wanted
    : /^v\d+/.test(wanted) ? list.find((f) => f.split('-')[0] === wanted.split('-')[0]) // tirage ajouté ou retiré du même produit
      : FOILS.includes(wanted) ? only(list.filter((f) => FOILS.includes(f))) : null;
  if (hit) return { finish: several && hit !== defaultFinish(finishes) ? hit : null, missing: false };
  // Sites qui ne nomment pas la version : c'est la carte elle-même.
  if (!finish && !several && !main.some(named)) return { finish: null, missing: false };
  return { finish: wanted, missing: true };
}

// Exemplaires d'une même carte (`items`) → [{ item, finish, missing }]. Référence jamais notée (cartes ajoutées avant),
// et sa version cotée est aussi possédée à part : l'exemplaire sans version est l'autre, la normale.
export function ownedVersions(prices, items) {
  const rows = items.map((item) => ({ item, ...currentFinish(prices, item.finish, item.base) }));
  const explicit = rows.some((r) => r.item.finish && r.item.finish !== 'normal' && r.finish === null);
  return explicit ? rows.map((r) => (!r.item.finish && r.finish === null ? { ...r, finish: 'normal', missing: true } : r)) : rows;
}

// Version à enregistrer : rien pour la version de référence (identique aux cartes déjà en collection).
export const storedFinish = (prices, finish) => {
  const finishes = finishesOf(prices);
  return finishes.length > 1 && finish && finish !== defaultFinish(finishes) ? finish : null;
};

// Prix peu fiable pour cette version : aucun prix de marché ni deux statistiques de ventes sur aucun site, ou
// version spéciale cotée à moins de la moitié de la normale (ventes isolées, ex. foil à 0,02 €).
export function isThinPrice(prices, finish) {
  const def = defaultFinish(finishesOf(prices));
  // Version vendue à part : peu fiable si seule l'annonce la moins chère est connue (aucune vente récente).
  const version = versionItems(prices).find((i) => i.variant === finish);
  if (version) return version.label === 'low';
  if (!finish || finish === def) return false;
  const level = (f) => {
    let weight = 0;
    const values = [];
    for (const p of mainSources(prices)) {
      for (const i of itemsOf(p, f)) {
        if (!SALES.has(i.label)) continue;
        if (i.value != null) weight += i.label === 'market' || i.label === 'price' ? 2 : 1;
        if (i.value != null) values.push(i.currency === 'USD' ? i.value * 0.9 : i.value);
      }
    }
    return { weight, value: values.length ? median(values) : null };
  };
  const mine = level(finish);
  const ref = level(def);
  return mine.weight < 2 || (ref.value && mine.value != null && mine.value < ref.value * 0.5);
}

// Ordre de préférence des prix quand une version n'a ni prix de marché ni statistiques de ventes.
const PREF = ['market', 'trend', 'avg', 'price', 'avg30', 'avg7', 'low', 'lowestListing'];

// Lignes de prix ramenées à une version : chaque site garde son prix pour cette version (ou est écarté).
export function pricesForFinish(prices, finish) {
  const finishes = finishesOf(prices);
  const main = mainSources(prices);
  // Version que plus aucun site ne vend : aucun prix, jamais celui d'une autre version.
  if (finishes.length < 2) return finish && currentFinish(prices, finish).missing ? [] : main;
  const version = versionItems(prices).find((i) => i.variant === finish);
  if (version) {
    const block = prices.find((p) => p.versions);
    return [{ ...block, ref: { value: version.value, currency: version.currency } }];
  }
  const def = defaultFinish(finishes);
  if (!finish || finish === def) {
    // Version de référence : un site qui ne cote qu'une autre version proposée (ex. seulement la foil) en est exclu.
    return main.filter((p) => {
      const own = finishesOfSource(p);
      return own.size !== 1 || own.has(def) || !finishes.includes([...own][0]);
    });
  }
  return main
    .map((p) => {
      // Site qui ne cote qu'une version sans la nommer : on ne sait pas laquelle, il n'entre que dans le prix de
      // référence. S'il la nomme, il n'entre que dans le prix de cette version.
      const own = finishesOfSource(p);
      if (own.size < 2 && !(own.has(finish) && named(p))) return null;
      const items = itemsOf(p, finish);
      // Prix de marché s'il existe, sinon médiane des statistiques de ventes (une tendance isolée peut être aberrante),
      // sinon le premier prix disponible (ex. 1re édition sans vente récente : l'annonce la moins chère).
      const market = items.find((i) => (i.label === 'market' || i.label === 'price') && i.value != null);
      const sales = items.filter((i) => SALES.has(i.label) && i.value != null);
      const value = market?.value ?? (sales.length ? median(sales.map((i) => i.value)) : null);
      const pick = value != null ? { value, currency: (market || sales[0]).currency }
        : PREF.map((l) => items.find((i) => i.label === l)).find(Boolean) || items[0];
      return pick ? { ...p, ref: { value: pick.value, currency: pick.currency } } : null;
    })
    .filter(Boolean);
}
