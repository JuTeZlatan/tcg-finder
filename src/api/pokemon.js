// Pokémon via TCGdex (https://tcgdex.dev) : données FR/EN et prix Cardmarket.
// Les prix TCGplayer (que TCGdex ne fournit plus pour la plupart des extensions) viennent du script de collecte
// (pipeline/pokemon.mjs), intégrés à l'appli ou publiés chaque jour.
import { asianItemOf } from '../lib/characterLinks';
import { cachedJSON, fetchWithTimeout, getJSON, memo, num, clean } from './http';
import { loadBundledFile } from './bundledData';
import { loadData } from './dataSource';
import { prices, versionsBlock } from './pokemonPrices';
import { versionsOfCard } from '../lib/masterSet';
import { parseNumber, sortByNumber } from '../lib/cardOrder';
import { historyFile } from '../lib/priceHistory';
import { decodeHistory } from '../lib/historyCodec';

// Chinois : édition traditionnelle (la plus complète chez TCGdex, avec images).
const TCGDEX_LANG = { zh: 'zh-tw' };
// Chinois : cartes de Taïwan et Hong Kong (chinois traditionnel) et de Chine continentale (chinois simplifié), dont
// les extensions sont souvent propres à la Chine (« 横空出世 »…) : les deux catalogues TCGdex, réunis.
// `id` (extension ou carte) : extension seulement en chinois simplifié → catalogue zh-cn.
const CN_ONLY = new Set();
const base = (lang, id) => {
  const set = id && (CN_ONLY.has(id) ? id : id.slice(0, id.lastIndexOf('-')));
  return `https://api.tcgdex.net/v2/${lang === 'zh' && set && CN_ONLY.has(set) ? 'zh-cn' : TCGDEX_LANG[lang] || lang}`;
};
const ZH_CN = 'https://api.tcgdex.net/v2/zh-cn';
// Extensions du chinois simplifié absentes du chinois traditionnel et dont TCGdex a les cartes (liste contrôlée chaque
// jour par la collecte : pokemon/setdates.json → zhcn), une fois par session.
const cnOnly = memo(async () => {
  const [ids, cn] = await Promise.all([asianSetDates().then((d) => new Set(d?.zhcn || [])), getJSON(`${ZH_CN}/sets`).catch(() => [])]);
  const only = (cn || []).filter((x) => ids.has(x.id));
  for (const x of only) CN_ONLY.add(x.id);
  return only;
});
// Recherche dans les deux catalogues chinois (le simplifié seulement pour ses extensions propres).
async function zhJoin(lang, path, first) {
  if (lang !== 'zh') return first;
  await cnOnly();
  const more = (await getJSON(`${ZH_CN}${path}`, { allowMissing: true }).catch(() => null)) || [];
  return [...(first || []), ...more.filter((c) => CN_ONLY.has(c.id.slice(0, c.id.lastIndexOf('-'))))];
}
const img = (url, quality = 'low') => (url ? `${url}/${quality}.webp` : null);
// Image TCGdex, sinon photo TCGplayer de la même carte (beaucoup d'extensions récentes, japonaises et chinoises n'ont pas d'image TCGdex).
const tcgplayerImage = (entry, size) => (entry ? `https://tcgplayer-cdn.tcgplayer.com/product/${entry[0]}_${size}.jpg` : null);
// En dernier recours : la même carte dans une autre langue (pokemon/images.json, collecté chaque jour).
let imageFallback = {};
// Prix TCGplayer d'une carte ; carte reprise de TCGplayer (introuvable chez TCGdex) : son propre produit.
const tcgplayerOf = (c, collected) => collected?.[c.id] || (c.tcgplayer ? [c.tcgplayer, c.prices || []] : undefined);
const imageOf = (c, collected, quality = 'low', lang = null) => img(c.image, quality)
  || tcgplayerImage(tcgplayerOf(c, collected), quality === 'high' ? 'in_1000x1000' : '400w')
  || fallbackImage(imageFallback[lang]?.[c.id], quality);
// Adresse TCGdex (sans extension : on ajoute la qualité) ou image complète d'un site officiel.
const fallbackImage = (url, quality) => (url && /\.(png|jpe?g|webp)$/i.test(url) ? url : img(url, quality));


// La liste REST des extensions n'a ni dates ni série : on les récupère en une requête via l'API GraphQL de TCGdex.
// Les extensions de Pokémon TCG Pocket (série « tcgp », jeu mobile, cartes numériques sans prix) sont écartées.
// Gardée sur le téléphone (copie rafraîchie en arrière-plan) : plus de requête à attendre à chaque démarrage.
const setsMeta = memo(async () => {
  try {
    const data = await cachedJSON('tcgdex-sets-meta', async () => {
      const res = await fetchWithTimeout('https://api.tcgdex.net/v2/graphql', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: '{ sets { id releaseDate serie { id } } }' }),
      });
      const json = await res.json();
      if (!Array.isArray(json?.data?.sets)) throw new Error('réponse TCGdex incomplète');
      return json.data;
    });
    return {
      dates: new Map(data.sets.map((s) => [s.id, s.releaseDate])),
      pocket: new Set(data.sets.filter((s) => s.serie?.id === 'tcgp').map((s) => s.id)),
    };
  } catch {
    return { dates: new Map(), pocket: new Set() };
  }
});
const setIdOf = (cardId) => cardId.slice(0, cardId.lastIndexOf('-'));

// Dates de sortie des extensions japonaises et chinoises : { ja: { id: date }, zh: { … } }
const collectedSetLogos = memo(async () => {
  try {
    return await loadData(`pokemon/setlogos.json`, () => loadBundledFile('pokemon-setlogos'));
  } catch {
    return {};
  }
});

const asianSetDates = memo(async () => {
  try {
    return await loadData(`pokemon/setdates.json`, () => loadBundledFile('pokemon-setdates'));
  } catch {
    return {};
  }
});

// { [id carte TCGdex]: [productId, [[finition, marché, plus bas], …]] }
// Cartes japonaises : catalogue TCGplayer « Pokemon Japan » ; cartes chinoises : pas de prix TCGplayer.
// Cartes chinoises : même numérotation que les japonaises → prix et photo de la carte japonaise équivalente, gardés par la
// collecte seulement quand c'est le même Pokémon (pokemon/tcgplayer-zh.json).
const TCGPLAYER_FILE = { fr: 'tcgplayer', en: 'tcgplayer', de: 'tcgplayer', it: 'tcgplayer', es: 'tcgplayer', ja: 'tcgplayer-ja', zh: 'tcgplayer-zh' };
// Cartes absentes d'une extension dans une langue chez TCGdex, reprises de la même extension dans une autre langue
// (pokemon/completions.json, contrôlé chaque jour) : chaque extension est complète.
const completions = memo(async () => loadData('pokemon/completions.json', async () => ({})).catch(() => ({})));
// Extensions récentes que TCGdex n'a pas encore (collection McDonald's 2026…), reprises de TCGplayer par la collecte :
// { intl: [{ id: 'tcg-<groupe>', name, date, count }], ja: […] } ; leurs cartes sont dans completions.json.
const extraSets = memo(async () => loadData('pokemon/extra-sets.json', async () => ({})).catch(() => ({})));
const extraOf = async (lang) => (await extraSets())?.[lang === 'ja' ? 'ja' : lang === 'zh' ? 'zh' : 'intl'] || [];
// Contenu d'une extension : TCGdex, ou cartes reprises de TCGplayer pour une extension qu'il n'a pas encore.
async function setDetail(setId, lang) {
  if (setId.startsWith('tcg-')) return { id: setId, cards: [] };
  if (lang === 'zh') await cnOnly();
  return getJSON(`${base(lang, setId)}/sets/${encodeURIComponent(setId)}`);
}
// Nouvelles extensions encore incomplètes (masquées jusqu'à ce qu'elles le soient) : langue → identifiants.
const withheldSets = memo(async () => loadData('pokemon/withheld.json', async () => ({})).catch(() => ({})));
const withCompletions = async (set, lang) => {
  const extra = (await completions())?.[lang]?.[set.id] || [];
  const known = new Set((set.cards || []).map((c) => c.localId));
  return [...(set.cards || []), ...extra.filter((c) => !known.has(c.localId))];
};
// Extension connue de TCGdex dans une langue mais sans aucune carte (Destinées Occultes en italien, anciennes
// extensions espagnoles…) : cartes de la même extension dans une autre langue (mêmes identifiants, même fiche par
// getCard), plutôt qu'une page vide. Le japonais et le chinois partagent leurs codes d'extension.
const NEIGHBOURS = { fr: ['en', 'de', 'it', 'es'], en: ['fr', 'de', 'it', 'es'], de: ['en', 'fr', 'it', 'es'], it: ['en', 'fr', 'es', 'de'], es: ['en', 'fr', 'it', 'de'], ja: ['zh'], zh: ['ja'] };
async function cardsOf(setId, lang) {
  const own = await withCompletions(await setDetail(setId, lang), lang);
  if (own.length || setId.startsWith('tcg-')) return own;
  for (const other of NEIGHBOURS[lang] || []) {
    const set = await setDetail(setId, other).catch(() => null);
    const cards = set ? await withCompletions(set, other) : [];
    if (cards.length) return cards;
  }
  return own;
}
// Nombre exact de cartes de chaque extension dans chaque langue (celles que l'appli affiche, secrètes comprises),
// calculé chaque jour par la collecte avec ce même code (pipeline/setSizes.mjs) : { langue: { extension: nombre } }.
// 0 : extension sans aucune carte dans aucune langue (TCGdex n'en a que le nom) → masquée.
const setSizes = memo(async () => loadData('pokemon/set-sizes.json', async () => ({})).catch(() => ({})));
// Blocs des extensions (séries TCGdex : Écarlate et Violet, Épée et Bouclier…), dans chaque langue, collectés chaque
// jour (pipeline/pokemonSeries.mjs) : { langue: { names: { bloc: nom }, sets: { extension: bloc }, order: [bloc…] } }.
// Promos rattachées à une extension (pokemon/promos.json, collecte : pipeline/pokemon.mjs promoLinks) : promos des
// coffrets et collections d'une extension, numérotées dans la série promo (30ᵉ Anniversaire → MEP 094-110).
const promoLinks = memo(async () => loadData('pokemon/promos.json', async () => ({})).catch(() => ({})));
const seriesData = memo(async () => loadData('pokemon/series.json', () => loadBundledFile('pokemon-series')).catch(() => ({})));
// Fiche d'une carte reprise de TCGplayer (introuvable chez TCGdex dans toutes les langues) : nom anglais, photo,
// caractéristiques et prix TCGplayer.
const TCGPLAYER_DETAILS = { Rarity: 'rarity', HP: 'hp', Stage: 'stage', Weakness: 'weakness', 'Retreat Cost': 'retreat', 'Card Type': 'types' };
async function completionCard(id, lang) {
  const [all, sets] = await Promise.all([completions(), adapter.getSets(lang)]);
  const c = Object.values(all?.[lang] || {}).flat().find((x) => x.id === id);
  if (!c) throw new Error(`Carte ${id} introuvable`);
  const set = sets.find((x) => x.id === c.set);
  const entry = tcgplayerOf(c);
  return {
    name: c.name,
    setId: c.set,
    setName: set?.name,
    image: imageOf(c, null, 'high', lang),
    details: clean([
      ['set', set?.name], ['number', set?.count ? `${c.localId} / ${set.count}` : c.localId], ['category', c.category],
      ...(c.details || []).map(([k, v]) => [TCGPLAYER_DETAILS[k], v]).filter(([k]) => k),
    ]),
    variants: [],
    texts: (c.texts || []).map((body) => ({ body })),
    prices: prices(null, entry),
    versions: [],
    links: [{ label: 'TCGplayer', url: `https://www.tcgplayer.com/product/${c.tcgplayer}` }],
  };
}
const loadImageFallback = memo(async () => {
  imageFallback = await loadData('pokemon/images.json', async () => ({})).catch(() => ({}));
  return imageFallback;
});

// (charge aussi les images de remplacement, lues par imageOf)
const tcgplayerPrices = memo(async (lang) => {
  await loadImageFallback();
  const file = TCGPLAYER_FILE[lang];
  if (!file) return {};
  try {
    return await loadData(`pokemon/${file}.json`, () => loadBundledFile(`pokemon-${file}`));
  } catch {
    return {};
  }
});

// Autres versions vendues à part (tampons, motif Master Ball, Shadowless, decks…), cartes internationales.
const tcgplayerVersions = memo(async () => {
  try {
    return await loadData(`pokemon/tcgplayer-versions.json`, () => loadBundledFile('pokemon-tcgplayer-versions'));
  } catch {
    return {};
  }
});

// Produit Cardmarket de chaque carte, associé par le script de collecte (nom + prix le plus proche de TCGplayer).
// TCGdex relie parfois plusieurs versions au même produit (Lysandre normal et Full Art) : on préfère le nôtre.
const cardmarketProducts = memo(async () => {
  try {
    return await loadData(`pokemon/cardmarket.json`, () => loadBundledFile('pokemon-cardmarket'));
  } catch {
    return {};
  }
});
function withOwnCardmarket(pricing, own) {
  if (!own || own[0] === pricing?.cardmarket?.idProduct) return pricing;
  return { ...pricing, cardmarket: { unit: 'EUR', idProduct: own[0], ...own[1] } };
}

const versionsOf = (list) => (list || []).map(([productId, label, entries]) => {
  const market = entries.find(([sub, m]) => sub === 'Normal' && num(m)) ?? entries.find(([, m]) => num(m));
  return {
    label,
    price: market ? { value: num(market[1]), currency: 'USD' } : null,
    image: tcgplayerImage([productId], '400w'),
    url: `https://www.tcgplayer.com/product/${productId}`,
  };
}).sort((a, b) => (b.price?.value ?? 0) - (a.price?.value ?? 0));

// Espèces de Pokémon collectées (PokeAPI) : [n°, nom fr, en, ja, zh].
const speciesList = memo(async () => {
  try {
    return await loadData(`pokemon/species.json`, () => loadBundledFile('pokemon-species'));
  } catch {
    return [];
  }
});
const SPECIES_LANG = { fr: 1, en: 2, ja: 3, zh: 4 };
const fold = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, "'").trim();
// Recherche en lettres latines dans une langue à écriture japonaise ou chinoise : le nom français ou anglais d'une espèce
// contenu dans la recherche (mot entier) remplacé par son nom dans la langue des cartes : { name, rest } (rest : les
// autres mots, « ex », « v »…). Rien à traduire → null.
async function nativeQuery(query, lang) {
  const col = { ja: 3, zh: 4 }[lang];
  if (!col || !/[a-z]/i.test(query)) return null;
  const q = ` ${fold(query)} `;
  let best = null;
  for (const row of await speciesList()) {
    for (const name of [row[1], row[2]].map(fold)) {
      if (name.length >= 3 && q.includes(` ${name} `) && row[col] && (!best || name.length > best[0].length)) best = [name, row[col]];
    }
  }
  if (!best) return null;
  return { name: best[1], rest: q.replace(` ${best[0]} `, ' ').split(/\s+/).filter(Boolean) };
}
// Nom de la catégorie chez TCGdex, dans chaque langue (le filtre se fait sur le texte localisé).
const CATEGORY_NAMES = {
  trainer: { en: 'Trainer', fr: 'Dresseur', de: 'Trainer', it: 'Allenatore', es: 'Entrenador', ja: 'Trainer', zh: 'Trainer' },
  energy: { en: 'Energy', fr: 'Énergie', de: 'Energie', it: 'Energia', es: 'Energía', ja: 'Energy', zh: 'Energy' },
};

// Cartes d'une espèce que TCGdex n'a pas encore rattachées à leur n° de Pokédex (souvent la dernière extension) :
// recherche par nom (« Raikou » trouve « Raikou-ex », « Raikou de … »), puis fiche complète pour s'assurer que c'est
// bien un Pokémon sans n° (ou de ce n°) : « Mew » ne ramène pas « Mewtwo ». Une carte Dresseur n'entre que si elle est
// au nom de l'espèce.
async function withoutDexId(dexId, lang, already) {
  const row = (await speciesList()).find((r) => String(r[0]) === String(dexId));
  const name = row?.[SPECIES_LANG[lang] ?? 2] || row?.[2];
  if (!name) return [];
  const list = (await zhJoin(lang, `/cards?name=${encodeURIComponent(name)}`, await getJSON(`${base(lang)}/cards?name=${encodeURIComponent(name)}`, { allowMissing: true }).catch(() => null))) || [];
  // Nom entier (pas collé à une autre lettre latine : « Mew » ≠ « Mewtwo ») ; les noms japonais ou chinois sont vérifiés par la fiche.
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const whole = new RegExp(`(^|[^A-Za-zÀ-ÿ])${esc}($|[^A-Za-zà-ÿ])`, 'i');
  const candidates = list.filter((c) => !already.has(c.id) && whole.test(c.name || ''));
  // Objets et Outils à son nom (« Lien Spirituel Dracaufeu », « Poupée Ronflex ») : reconnus au nom anglais de la carte.
  const items = new Set();
  if (lang !== 'ja' && lang !== 'zh' && row[2]) {
    const inEnglish = new RegExp(`(^|[^A-Za-zÀ-ÿ])${row[2].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^A-Za-zà-ÿ])`, 'i');
    const trainers = await getJSON(`${base('en')}/cards?category=${CATEGORY_NAMES.trainer.en}&name=${encodeURIComponent(row[2])}`, { allowMissing: true }).catch(() => null);
    for (const c of trainers || []) if (inEnglish.test(c.name || '')) items.add(c.id);
    const listed = new Set(candidates.map((c) => c.id));
    for (const id of items) if (!already.has(id) && !listed.has(id)) candidates.push({ id });
  }
  const out = [];
  for (let i = 0; i < candidates.length; i += 8) {
    const full = await Promise.all(candidates.slice(i, i + 8).map((c) =>
      getJSON(`${base(lang, c.id)}/cards/${encodeURIComponent(c.id)}`, { allowMissing: true }).catch(() => null)));
    full.forEach((f, k) => {
      if (!f || f.category === CATEGORY_NAMES.energy[lang]) return;
      if (f.category === CATEGORY_NAMES.trainer[lang] && !items.has(f.id) && !((lang === 'ja' || lang === 'zh') && asianItemOf(f.name, name, lang))) return;
      if (f.dexId?.length && !f.dexId.map(String).includes(String(dexId))) return;
      out.push(candidates[i + k].name ? candidates[i + k] : { id: f.id, localId: f.localId, name: f.name, image: f.image });
    });
  }
  return out;
}

// Promos « Black Star » (SVP, SWSH…) : une seule extension datée de son début, numérotée au fil des sorties sur
// plusieurs années. Date estimée d'une carte : sa place dans la numérotation, entre le début de cette série
// et celui de la suivante (ou aujourd'hui pour la série en cours).
function promoDate(set, localId, sets) {
  if (!/promo/i.test(set.name || '') || !set.date) return null;
  const n = parseNumber(localId)?.num;
  if (!Number.isFinite(n) || !set.count) return null;
  const next = sets.filter((s) => /promo/i.test(s.name || '') && s.date > set.date).map((s) => s.date).sort()[0];
  const start = Date.parse(set.date);
  const end = next ? Date.parse(next) : Date.now();
  const at = start + Math.min(1, n / set.count) * (end - start);
  return new Date(at).toISOString().slice(0, 10);
}

// Historique des prix : fichiers par extension, internationaux (fr/en) ou japonais (ja/zh, mêmes codes).
const loadHistory = memo((key, setId) => loadData(historyFile(`pokemon/${key}`, setId), async () => null).then(decodeHistory).catch(() => null));

const adapter = {
  // `finish` : version choisie (reverse, motif…) ; sans historique propre, celui de la carte de base (`base: true`).
  getPriceHistory: async (cardId, setId, lang, finish = null) => {
    const key = lang === 'ja' || lang === 'zh' ? 'ja' : 'intl';
    const h = await loadHistory(key, cardId.slice(0, cardId.lastIndexOf('-')));
    if (finish && h?.cards?.[`${cardId}|${finish}`]) return { days: h.days, fx: h.fx, points: h.cards[`${cardId}|${finish}`] };
    return h?.cards?.[cardId] ? { days: h.days, fx: h.fx, points: h.cards[cardId], base: !!finish } : null;
  },
  id: 'pokemon',
  facetNames: { type: 'Catégorie' }, // filtres d'une extension
  name: 'Pokémon',
  tagline: 'Pokémon Trading Card Game',
  color: '#E3350D',
  // Coréen absent : TCGdex liste les extensions coréennes, mais sans leurs cartes.
  languages: ['fr', 'en', 'de', 'it', 'es', 'ja', 'zh'],
  source: { name: 'TCGdex', url: 'https://tcgdex.dev' },

  getSets: memo(async (lang) => {
    const [own, { dates: intlDates, pocket }, localDates, setLogos, withheld, cn, sizes, allSeries] = await Promise.all([
      getJSON(`${base(lang)}/sets`), setsMeta(), asianSetDates(), collectedSetLogos(), withheldSets(), lang === 'zh' ? cnOnly() : [], setSizes(), seriesData(),
    ]);
    const size = sizes?.[lang] || {};
    const series = allSeries?.[lang];
    const blockOf = (id) => {
      const serie = series?.sets?.[id];
      // rank : place du bloc dans l'ordre chronologique de TCGdex (le plus récent en premier à l'écran).
      return serie ? { id: serie, name: series.names?.[serie] || serie, rank: series.order?.indexOf(serie) ?? -1 } : null;
    };
    const sets = [...own, ...cn, ...(await extraOf(lang)).map((x) => ({ ...x, cardCount: { official: x.count }, fromTcgplayer: true }))];
    const waiting = new Set(withheld?.[lang] || []);
    // Extensions japonaises / chinoises : dates collectées chaque jour (l'API GraphQL ne couvre que l'international).
    const asian = lang === 'ja' || lang === 'zh';
    const dates = asian ? new Map(Object.entries(localDates[lang] || {})) : intlDates;
    // Sans logo ni symbole TCGdex : image du booster TCGplayer (le chinois reprend les codes japonais).
    const fallbackLogos = (asian ? setLogos.ja : setLogos.intl) || {};
    return sets
      .filter((s) => !pocket.has(s.id) && !waiting.has(s.id) && size[s.id] !== 0)
      .map((s) => ({
        id: s.id,
        name: s.name,
        logo: s.logo ? `${s.logo}.png` : s.symbol ? `${s.symbol}.png` : fallbackLogos[s.id] || null,
        // count : total imprimé sur les cartes (« 045/128 », lu par le scanner) ; size : toutes les cartes de la page.
        count: s.cardCount?.official ?? s.cardCount?.total,
        size: size[s.id] ?? (Math.max(s.cardCount?.total || 0, s.cardCount?.official || 0) || null),
        date: dates.get(s.id) || s.date || '',
        subtitle: [s.fromTcgplayer ? s.code : s.id, dates.get(s.id) || s.date].filter(Boolean).join(' · '),
        block: blockOf(s.id),
      }))
      .sort((a, b) => b.date.localeCompare(a.date)) // de la plus récente à la plus ancienne
      // Extension pas encore rangée par TCGdex (toute récente, reprise de TCGplayer) : collection McDonald's pour
      // les promos McDonald's, sinon le bloc des extensions sorties juste avant elle (ou juste après).
      .map((s, i, all) => (s.block || !series ? s : {
        ...s,
        block: (/mcdonald/i.test(s.name) && series.names?.mc ? blockOf(all.find((x) => x.block?.id === 'mc')?.id) || { id: 'mc', name: series.names.mc } : null)
          || all.slice(i + 1).find((x) => x.block)?.block || all.slice(0, i).reverse().find((x) => x.block)?.block || null,
      }));
  }),

  // Prix joints (fichiers TCGplayer / Cardmarket du jour) : tri par prix de l'extension sans charger chaque fiche.
  getCards: memo(async (setId, lang) => {
    const intl = TCGPLAYER_FILE[lang] === 'tcgplayer';
    const [set, collected, ownCm] = await Promise.all([
      cardsOf(setId, lang),
      tcgplayerPrices(lang),
      intl ? cardmarketProducts() : {},
    ]);
    return sortByNumber(set, (c) => c.localId, setId).map((c) => ({
      id: c.id, name: c.name, number: c.localId, image: imageOf(c, collected, 'low', lang),
      prices: prices(ownCm[c.id] ? { cardmarket: { unit: 'EUR', ...ownCm[c.id][1] } } : null, tcgplayerOf(c, collected)),
      facets: { rarity: null, type: c.category || null, color: null },
    }));
  }),

  // Promos de l'extension, chacune dans sa série promo (où elle reste une carte à part entière) : ouvertes et ajoutées
  // depuis leur propre série (setId de chaque carte).
  getRelatedPromos: memo(async (setId, lang) => {
    // (chinois : mêmes codes que le japonais, mais pas toujours les mêmes cartes aux mêmes numéros → rien de repris)
    const key = TCGPLAYER_FILE[lang] === 'tcgplayer' ? 'intl' : lang === 'ja' ? 'ja' : null;
    const ids = key ? (await promoLinks())?.[key]?.[setId] || [] : [];
    const bySet = new Map();
    for (const id of ids) {
      const own = id.slice(0, id.lastIndexOf('-'));
      if (!bySet.has(own)) bySet.set(own, new Set());
      bySet.get(own).add(id);
    }
    const lists = await Promise.all([...bySet].map(async ([own, wanted]) => (await adapter.getCards(own, lang).catch(() => []))
      .filter((c) => wanted.has(c.id)).map((c) => ({ ...c, setId: own }))));
    return lists.flat();
  }),

  // Master set : versions de chaque carte d'après les prix collectés (TCGplayer, Cardmarket, versions vendues à part),
  // les mêmes que la fiche propose à l'ajout — sans charger chaque carte une à une.
  getVersions: memo(async (setId, lang) => {
    const intl = TCGPLAYER_FILE[lang] === 'tcgplayer';
    const [set, collected, versions, ownCm] = await Promise.all([
      cardsOf(setId, lang),
      tcgplayerPrices(lang),
      intl ? tcgplayerVersions() : {},
      intl ? cardmarketProducts() : {},
    ]);
    return sortByNumber(set, (c) => c.localId, setId).flatMap((c) => {
      const pricing = ownCm[c.id] ? { cardmarket: { unit: 'EUR', ...ownCm[c.id][1] } } : null;
      const cardPrices = [...prices(pricing, tcgplayerOf(c, collected)), ...versionsBlock(versions[c.id])];
      return versionsOfCard({ id: c.id, name: c.name, number: c.localId, image: imageOf(c, collected, 'low', lang), prices: cardPrices }, cardPrices);
    });
  }),

  searchCards: memo(async (query, lang) => {
    const find = async (q) => {
      const path = `/cards?name=${encodeURIComponent(q)}&pagination:itemsPerPage=120`;
      return (await zhJoin(lang, path, await getJSON(`${base(lang)}${path}`, { allowMissing: true }))) || [];
    };
    // Cartes japonaises ou chinoises cherchées en lettres latines (« pikachu », « Dracaufeu ex ») : le nom de l'espèce est
    // traduit (liste des espèces : français, anglais → japonais, chinois) ; les deux recherches sont réunies.
    // (« ex », « V »… collés au nom en japonais et en chinois : recherche sur le nom seul, puis le reste exigé dans le nom)
    const native = await nativeQuery(query, lang);
    const squash = (x) => fold(x).replace(/\s+/g, '');
    const lists = await Promise.all([
      find(query),
      native ? find(native.name).then((list) => list.filter((c) => native.rest.every((w) => squash(c.name).includes(w)))) : [],
    ]);
    const seen = new Set();
    const cards = lists.flat().filter((c) => !seen.has(c.id) && seen.add(c.id));
    const [{ pocket }, collected] = await Promise.all([setsMeta(), tcgplayerPrices(lang)]);
    return cards
      .filter((c) => !pocket.has(setIdOf(c.id)))
      .map((c) => ({ id: c.id, name: c.name, number: c.localId, subtitle: c.id, image: imageOf(c, collected, 'low', lang) }));
  }),

  getCard: memo(async (id, _setId, lang) => {
    if (/^tcg\d+$/.test(id)) return completionCard(id, lang);
    const intl = TCGPLAYER_FILE[lang] === 'tcgplayer';
    if (lang === 'zh') await cnOnly();
    const cardIn = (l) => getJSON(`${base(l, id)}/cards/${encodeURIComponent(id)}`);
    const [c, collected, versions, ownCm] = await Promise.all([
      cardIn(lang).catch(() => cardIn(intl ? 'en' : 'ja')).catch(() => cardIn(intl ? 'fr' : 'zh')),
      tcgplayerPrices(lang),
      intl ? tcgplayerVersions() : {},
      intl ? cardmarketProducts() : {},
    ]);
    const total = c.set?.cardCount?.official;

    const texts = [];
    for (const a of c.abilities || []) texts.push({ title: `${a.type || ''} ${a.name}`.trim(), body: a.effect });
    for (const a of c.attacks || []) {
      const cost = a.cost?.length ? ` [${a.cost.join(', ')}]` : '';
      texts.push({ title: `${a.name}${cost}${a.damage ? ` · ${a.damage}` : ''}`, body: a.effect });
    }
    if (c.effect) texts.push({ titleKey: 'effect', body: c.effect });
    if (c.description) texts.push({ titleKey: 'description', body: c.description });

    const legal = c.legal ? [c.legal.standard && 'Standard', c.legal.expanded && 'Expanded'].filter(Boolean).join(', ') : null;

    return {
      name: c.name,
      setId: c.set?.id,
      setName: c.set?.name,
      image: imageOf(c, collected, 'high', lang),
      details: clean([
        ['set', c.set?.name],
        ['number', total ? `${c.localId} / ${total}` : c.localId],
        ['category', c.category],
        ['rarity', c.rarity],
        ['hp', c.hp],
        ['types', c.types?.join(', ')],
        ['stage', c.stage],
        ['evolveFrom', c.evolveFrom],
        ['trainerType', c.trainerType],
        ['weakness', c.weaknesses?.map((w) => `${w.type} ${w.value || ''}`.trim()).join(', ')],
        ['resistance', c.resistances?.map((w) => `${w.type} ${w.value || ''}`.trim()).join(', ')],
        ['retreat', c.retreat],
        ['illustrator', c.illustrator],
        ['format', legal],
      ]),
      variants: Object.entries(c.variants || {}).filter(([, v]) => v).map(([k]) => k),
      texts,
      prices: [...prices(withOwnCardmarket(c.pricing, ownCm[id]), collected[id], c.variants), ...versionsBlock(versions[id])],
      versions: versionsOf(versions[id]),
      links: [
        { label: 'Cardmarket', url: `https://www.cardmarket.com/${['fr', 'de', 'it', 'es'].includes(lang) ? lang : 'en'}/Pokemon/Products/Search?searchString=${encodeURIComponent(c.name)}` },
        collected[id] && { label: 'TCGplayer', url: `https://www.tcgplayer.com/product/${collected[id][0]}` },
      ].filter(Boolean),
    };
  }),

  // Onglet « Pokémon » : une entrée par espèce (n° du Pokédex national), illustration officielle, nom dans la langue des cartes.
  charactersLabel: 'Pokémon',
  characterOrder: 'Pokédex',
  // Après les espèces : les cartes Dresseur et Énergie, pour qu'aucune carte ne manque à l'onglet.
  getCharacters: memo(async (lang) => [
    ...(await speciesList()).map((row) => ({
      id: String(row[0]), number: row[0], name: row[SPECIES_LANG[lang] ?? 2] || row[2],
      image: `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${row[0]}.png`,
    })),
    { id: 'trainer', number: 100000, name: 'Dresseurs', group: true, image: null },
    { id: 'energy', number: 100001, name: 'Énergies', group: true, image: null },
  ]),
  // Toutes les cartes d'une espèce (TCGdex filtre par n° de Pokédex) ou d'une catégorie (Dresseurs, Énergies),
  // de la plus récente à la plus ancienne.
  getCharacterCards: memo(async (dexId, lang) => {
    const category = CATEGORY_NAMES[dexId]?.[lang] ?? CATEGORY_NAMES[dexId]?.en;
    const query = category ? `category=${encodeURIComponent(category)}` : `dexId=eq:${encodeURIComponent(dexId)}`;
    const intl = TCGPLAYER_FILE[lang] === 'tcgplayer';
    const [byDex, sets, collected, extra, versions, ownCm] = await Promise.all([
      getJSON(`${base(lang)}/cards?${query}`, { allowMissing: true }).then((list) => zhJoin(lang, `/cards?${query}`, list)),
      adapter.getSets(lang),
      tcgplayerPrices(lang),
      completions(),
      intl ? tcgplayerVersions() : {},
      intl ? cardmarketProducts() : {},
    ]);
    // Prix de chaque carte (comme le master set d'une extension) : ses versions (normale, reverse, motifs…).
    const pricesOfCard = (c) => [
      ...prices(ownCm[c.id] ? { cardmarket: { unit: 'EUR', ...ownCm[c.id][1] } } : null, tcgplayerOf(c, collected)),
      ...versionsBlock(versions[c.id]),
    ];
    // Cartes récentes dont TCGdex n'a pas encore renseigné le n° de Pokédex (Raikou-ex de Règne Delta) : par leur nom.
    const dexIds = new Set((byDex || []).map((c) => c.id));
    const found = [...(byDex || []), ...(category ? [] : await withoutDexId(dexId, lang, dexIds))];
    // Cartes reprises d'une autre langue (extension complétée) du même Pokémon ou de la même catégorie.
    const known = new Set(found.map((c) => c.id));
    const added = Object.values(extra?.[lang] || {}).flat().filter((c) => !known.has(c.id) && (category
      ? c.category && CATEGORY_NAMES[dexId] && Object.values(CATEGORY_NAMES[dexId]).includes(c.category)
      : (c.dexId || []).map(String).includes(String(dexId))));
    const cards = [...found, ...added];
    const setById = new Map(sets.map((s) => [s.id, s]));
    return (cards || [])
      .map((c) => ({ c, set: setById.get(c.set || c.id.slice(0, c.id.lastIndexOf('-'))) }))
      .filter(({ set }) => set) // extensions TCG Pocket et inconnues écartées
      .map((x) => ({ ...x, date: promoDate(x.set, x.c.localId, sets) || x.set.date || '' }))
      .sort((a, b) => b.date.localeCompare(a.date))
      .map(({ c, set, date }) => ({
        id: c.id, name: c.name, number: c.localId, image: imageOf(c, collected, 'low', lang), setId: set.id,
        subtitle: [set.name, date].filter(Boolean).join(' · '), prices: pricesOfCard(c),
      }));
  }),
};

export default adapter;
