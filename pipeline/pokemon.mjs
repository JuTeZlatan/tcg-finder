// Pokémon : prix TCGplayer (via TCGCSV) pour chaque carte TCGdex, que TCGdex ne fournit plus pour la plupart des extensions.
// Les extensions sont reliées par les numéros de cartes qu'elles partagent (« 004/084 ») et la ressemblance des noms
// ou codes d'extension, puis les cartes par leur numéro.
// Sorties (clé = id TCGdex) : pipeline/out/pokemon/tcgplayer.json (international, catégorie 3)
//                             pipeline/out/pokemon/tcgplayer-ja.json (japonais, catégorie 85 « Pokemon Japan »)
// Format : { [id]: [productId, [[finition, marché, plus bas], …]] }
import { buildSeries } from './pokemonSeries.mjs';
import {
  getJSON, getText, sleep, writeJSON, similarity, normName, tcgcsvGroups, tcgcsvGroupProducts, productTag, groupImage,
  historyOfCards, pokemonSpecies, sameSpecies, loadCardmarket, cardmarketRef, cardmarketLow, buildProductIndex, matchByPrice, getUsdToEur, previousJSON, updateHistory, fileId, attempts, releasedWithin, groupDate,
} from './lib.mjs';
import { officialImages } from './pokemonOfficial.mjs';
import { keepPokemonCards, keepVersions } from './keep.mjs';
import { prices as cardPrices, variantOf, versionsBlock } from '../src/api/pokemonPrices.js';

const TCGDEX = 'https://api.tcgdex.net/v2';

// « 004 », « TG05 », « SV001 » : on compare les numéros sans les zéros de tête.
const normNum = (s) => String(s).toUpperCase().replace(/^([A-Z]*)0*(\d)/, '$1$2');
const normCode = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '').replace(/([a-z])0+(\d)/g, '$1$2');

export async function internationalSets() {
  let sets;
  try {
    // Une seule requête GraphQL pour toutes les extensions, réessayée en cas de panne passagère.
    const data = await attempts(`${TCGDEX}/graphql`, 4, async () => {
      const res = await fetch(`${TCGDEX}/graphql`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: '{ sets { id name serie { id } cardCount { official } cards { id localId name image } } }' }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      if (!Array.isArray(json?.data?.sets)) throw new Error('réponse sans liste d’extensions');
      return json.data;
    });
    sets = data.sets;
  } catch (e) {
    // Secours (GraphQL de TCGdex en panne les 16/11/2026 : « no available server », puis connexion coupée) :
    // mêmes informations par l'API classique, extension par extension.
    console.log(`  GraphQL TCGdex indisponible (${e.message}) : extensions lues une par une`);
    sets = [];
    const list = (await getJSON(`${TCGDEX}/en/sets`)) || [];
    let next = 0;
    await Promise.all(Array.from({ length: 6 }, async () => {
      while (next < list.length) {
        const id = list[next++].id;
        const full = await getJSON(`${TCGDEX}/en/sets/${encodeURIComponent(id)}`);
        if (full) sets.push({ id: full.id, name: full.name, serie: full.serie, cardCount: { official: full.cardCount?.official }, cards: (full.cards || []).map((c) => ({ id: c.id, localId: c.localId, name: c.name, image: c.image ?? null })) });
      }
    }));
    const order = new Map(list.map((x, i) => [x.id, i]));
    sets.sort((x, y) => order.get(x.id) - order.get(y.id));
  }
  // Sans les extensions de Pokémon TCG Pocket (jeu mobile, cartes numériques sans prix).
  return sets.filter((s) => s.serie?.id !== 'tcgp');
}

export async function japaneseSets() {
  const list = (await getJSON(`${TCGDEX}/ja/sets`)) || [];
  const out = [];
  for (const s of list) {
    const full = await getJSON(`${TCGDEX}/ja/sets/${encodeURIComponent(s.id)}`).catch(() => null);
    if (full?.cards?.length) out.push({ id: full.id, name: full.name, releaseDate: full.releaseDate, cardCount: full.cardCount, cards: full.cards });
    await sleep(40);
  }
  return out;
}

// Nom de tous les produits lus (numérotés ou non) : vérification « même Pokémon » des photos reprises.
const PRODUCT_NAMES = new Map();
export async function catalog(categoryId) {
  const groups = await tcgcsvGroups(categoryId);
  const byGroup = new Map();
  for (const g of groups) {
    const byNumber = new Map();
    for (const p of await tcgcsvGroupProducts(categoryId, g.groupId)) {
      PRODUCT_NAMES.set(p.productId, p.name);
      if (!p.number) continue;
      const [n, total] = p.number.split('/');
      const key = normNum(n);
      if (!byNumber.has(key)) byNumber.set(key, []);
      byNumber.get(key).push({ ...p, total });
    }
    byGroup.set(g.groupId, { group: g, byNumber });
    await sleep(60);
  }
  return byGroup;
}

// Pour chaque extension TCGdex : extension TCGplayer qui contient le plus de ses numéros avec le même total,
// départagée par la ressemblance des noms (« Darkness Ablaze » ↔ « SWSH03: Darkness Ablaze ») ou des codes (« SV7 »).
// Total imprimé comparé sans préfixe ni zéros : « SV94 » (Shiny Vault) ↔ 94. Promos : pas de total chez TCGplayer.
const sameTotal = (p, official) => !official || !p.total || normNum(String(p.total).replace(/^[A-Z]+/i, '')) === normNum(official);

// speciesOf (pokemonSpecies) : chaque carte n'est reliée qu'à un produit du même Pokémon (jamais l'image ni le prix
// d'un autre : promos Wizards reliées par erreur aux promos Écarlate et Violet, PMCG1 à une extension récente…) ;
// une extension dont les Pokémon ne concordent pas (plus de 2 cartes et 10 %) est entièrement déliée.
export function matchSets(sets, byGroup, { compareNames, speciesOf }) {
  const out = {};
  const rejected = [];
  const groupOfSet = {}; // id TCGdex → groupe TCGplayer (pour le visuel de l'extension)
  let matchedSets = 0;
  let matchedCards = 0;
  let totalCards = 0;
  for (const set of sets) {
    const cards = set.cards || [];
    totalCards += cards.length;
    if (!cards.length) continue;
    let best = null;
    for (const { group, byNumber } of byGroup.values()) {
      let hits = 0;
      for (const c of cards) {
        const list = byNumber.get(normNum(c.localId));
        if (list?.some((p) => sameTotal(p, set.cardCount?.official))) hits++;
      }
      if (!hits) continue;
      const sameCode = normCode(group.abbreviation) === normCode(set.id) ? 0.5 : 0;
      const rawSim = similarity(set.name, group.name.replace(/^[^:]*:\s*/, ''));
      const nameSim = compareNames ? 0.3 * rawSim : 0;
      // Numéros sans total chez TCGplayer (« 15 ») : ils correspondent à toutes les extensions ; il faut alors
      // que le code ou le nom concorde (sinon « Majestic Dawn » se retrouvait reliée à « Supreme Victors »).
      const withTotal = cards.some((c) => byNumber.get(normNum(c.localId))?.some((p) => p.total));
      const bothPromos = /promo/i.test(set.name) && /promo/i.test(group.name);
      if (compareNames && !withTotal && set.cardCount?.official && !sameCode && !bothPromos && rawSim < 0.5) continue;
      const score = hits / cards.length + sameCode + nameSim;
      if (!best || score > best.score) best = { score, hits, byNumber, group };
    }
    // Rééditions numérotées autrement chez TCGdex (« Celebrations Classic Collection » : CC001 chez TCGdex,
    // 2/102 chez TCGplayer) : extension de même nom, puis cartes par nom. Sans cela, ces rééditions passaient
    // pour des versions des cartes d'origine, ou l'extension était reliée par ses numéros à un autre groupe.
    const byName = compareNames && matchByName(set, cards, byGroup);
    const nameWins = byName && byName.pairs.length >= cards.length * 0.8 && byName.groupId !== best?.group.groupId;
    if (!best || best.hits < Math.min(5, cards.length * 0.5) || nameWins) {
      const pairs = byName ? byName.pairs.filter(([c, p]) => sameSpecies(speciesOf, c.name, p.name)) : [];
      if (pairs.length) {
        matchedSets++;
        groupOfSet[set.id] = byName.groupId;
        for (const [c, p] of pairs) {
          out[c.id] = [p.productId, p.prices.map((x) => [x.subTypeName, x.marketPrice ?? null, x.lowPrice ?? null])];
          matchedCards++;
        }
      }
      continue;
    }
    // Sous-ensembles vendus à part chez TCGplayer : « Crown Zenith: Galarian Gallery », « Hidden Fates: Shiny Vault »…
    const subGroups = [...byGroup.values()].filter(({ group }) => group !== best.group && group.name.startsWith(`${best.group.name}:`));
    const found = [];
    let wrong = 0;
    for (const c of cards) {
      const all = [best, ...subGroups].map((g) => g.byNumber.get(normNum(c.localId)) || []).find((l) => l.length) || [];
      // Même Pokémon seulement ; plusieurs produits au même numéro : celui dont le nom ressemble le plus
      // (cartes internationales seulement).
      const list = all.filter((x) => sameSpecies(speciesOf, c.name, x.name));
      if (all.length && !list.length) {
        wrong++;
        rejected.push(`${c.id} ${c.name} ≠ ${all[0].name}`);
      }
      const p = list.length > 1 && compareNames
        ? list.slice().sort((a, b) => similarity(c.name, b.name) - similarity(c.name, a.name))[0]
        : list[0];
      if (!p || !p.prices.length) continue;
      found.push([c, p]);
    }
    if (wrong > 2 && wrong > cards.length * 0.1) {
      rejected.push(`extension ${set.id} déliée de « ${best.group.name} » (${wrong} Pokémon différents)`);
      continue;
    }
    matchedSets++;
    groupOfSet[set.id] = best.group.groupId;
    for (const [c, p] of found) {
      out[c.id] = [p.productId, p.prices.map((x) => [x.subTypeName, x.marketPrice ?? null, x.lowPrice ?? null])];
      matchedCards++;
    }
  }
  return { out, groupOfSet, matchedSets, matchedCards, totalCards, rejected };
}

// Extension TCGplayer au nom quasi identique (« Celebrations: Classic Collection »), cartes associées par leur nom.
function matchByName(set, cards, byGroup) {
  const plain = (s) => s.replace(/[:\s]+/g, ' ').trim();
  const g = [...byGroup.values()]
    .map((x) => ({ x, sim: similarity(plain(set.name), plain(x.group.name.replace(/^(SWSH|SV|SM|XY|ME|BW):\s*/, ''))) }))
    .filter(({ sim }) => sim >= 0.75)
    .sort((a, b) => b.sim - a.sim)[0]?.x;
  if (!g) return null;
  const products = [...g.byNumber.values()].flat().filter((p) => p.prices.length);
  const used = new Set();
  const pairs = [];
  const nameOf = (p) => p.name.replace(/\s*\(.*$/, '').replace(/\s+-\s+.*$/, '');
  for (const c of cards) {
    const best = products
      .filter((p) => !used.has(p.productId))
      // (nom d'une seule lettre, « N » : la ressemblance ne sait pas le comparer)
      .map((p) => ({ p, sim: normName(c.name) === normName(nameOf(p)) ? 1 : similarity(c.name, nameOf(p)) }))
      .sort((a, b) => b.sim - a.sim)[0];
    if (best && best.sim >= 0.8) {
      used.add(best.p.productId);
      pairs.push([c, best.p]);
    }
  }
  // Cartes restantes d'une extension presque entièrement reliée : nom complété chez TCGplayer (« Palkia » ↔
  // « Palkia LV.X »), si un seul produit restant commence ainsi et pour une seule carte.
  if (pairs.length >= cards.length * 0.8) {
    const left = cards.filter((c) => !pairs.some(([x]) => x === c));
    const starts = (c, p) => normName(nameOf(p)).startsWith(`${normName(c.name)} `);
    for (const c of left) {
      const own = products.filter((p) => !used.has(p.productId) && starts(c, p));
      if (own.length !== 1 || left.filter((x) => starts(x, own[0])).length !== 1) continue;
      used.add(own[0].productId);
      pairs.push([c, own[0]]);
    }
  }
  return pairs.length >= Math.min(3, cards.length) ? { groupId: g.group.groupId, pairs } : null;
}

// Produit Cardmarket de chaque carte internationale. TCGdex relie parfois plusieurs versions au même produit
// (Lysandre XY2-90 et son Full Art XY2-104 → le Lysandre normal à 0,44 €). On associe nous-mêmes, comme pour
// One Piece : même nom (sans les attaques « [..] » que Cardmarket ajoute), extension la plus concordante,
// puis version au prix le plus proche du prix TCGplayer. L'appli préfère ce produit à celui de TCGdex.
// Sortie : { [id TCGdex]: [idProduct, { trend, avg, low, avg7, avg30, trend-holo, … }] }
const CM_FIELDS = ['trend', 'avg', 'low', 'avg7', 'avg30', 'trend-holo', 'avg-holo', 'low-holo', 'avg7-holo', 'avg30-holo'];
const cardmarketFields = (g) => Object.fromEntries(CM_FIELDS.map((k) => [k, g[k] ?? null]).filter(([, v]) => v));
function matchCardmarket(sets, tcgOut, cm, fx) {
  const index = buildProductIndex(cm.products, (p) => normName(p.name.replace(/\s*\[.*\]\s*$/, '')), (p) => p.idExpansion);
  const usd = (id) => {
    const entries = tcgOut[id]?.[1] || [];
    // Version normale, sinon tirage courant (Unlimited) : celle que Cardmarket cote sans distinction d'édition.
    const main = ['Normal', 'Unlimited', 'Unlimited Holofoil'].map((v) => entries.find(([s, m]) => s === v && m)).find(Boolean);
    return (main || entries.find(([, m]) => m))?.[1] || null;
  };
  const out = {};
  for (const set of sets) {
    const cards = (set.cards || []).filter((c) => usd(c.id));
    if (cards.length < 3) continue;
    const match = matchByPrice({
      index,
      cards,
      keyOfCard: (c) => normName(c.name),
      refOfCard: (c) => usd(c.id) * fx,
      refOfProduct: (p) => cardmarketRef(cm.prices.get(p.idProduct)),
      floorOfProduct: (p) => cardmarketLow(cm.prices.get(p.idProduct)),
      minRatio: 0.4,
      maxRatio: 3,
    });
    for (const [c, p] of match) {
      const g = cm.prices.get(p.idProduct);
      if (!g) continue; // produit sans ligne dans le guide des prix Cardmarket du jour (plantage du 14/11/2026)
      out[c.id] = [p.idProduct, cardmarketFields(g)];
    }
  }
  return out;
}

// Versions d'une carte vendues comme produits séparés : tampons (avant-première, League, Prize Pack), motif Master Ball,
// Shadowless, cartes de decks ou blisters… Reliées à la carte TCGdex de même numéro, même total et nom proche.
// Sortie : { [id TCGdex]: [[productId, mention, [[finition, marché, plus bas], …]], …] }
function matchVersions(sets, byGroup, linked) {
  const cardsByKey = new Map();
  for (const set of sets) {
    for (const c of set.cards || []) {
      const key = `${normNum(c.localId)}|${normNum(set.cardCount?.official ?? '')}`;
      if (!cardsByKey.has(key)) cardsByKey.set(key, []);
      cardsByKey.get(key).push(c);
    }
  }
  const out = {};
  let n = 0;
  for (const { group, byNumber } of byGroup.values()) {
    for (const list of byNumber.values()) {
      for (const p of list) {
        // Même sans prix de marché encore (version qui vient de sortir) : elle doit pouvoir être ajoutée dès sa sortie.
        if (linked.has(p.productId) || !p.total) continue;
        const [num] = p.number.split('/');
        const candidates = cardsByKey.get(`${normNum(num)}|${normNum(String(p.total).replace(/^[A-Z]+/i, ''))}`) || [];
        // « Junk Arm - 87/102 (League Promo) » → « Junk Arm »
        const name = p.name.replace(/\s*\(.*$/, '').replace(/\s+-\s+.*$/, '');
        const best = candidates.map((c) => ({ c, sim: similarity(name, c.name) })).sort((a, b) => b.sim - a.sim)[0];
        if (!best || best.sim < 0.6) continue;
        const tag = productTag(p.name)?.replace(/[()[\]]/g, '').replace(/\s+/g, ' ').trim();
        (out[best.c.id] ||= []).push([p.productId, tag ? `${tag} · ${group.name}` : group.name, p.prices.map((x) => [x.subTypeName, x.marketPrice ?? null, x.lowPrice ?? null])]);
        n++;
      }
    }
  }
  return { out, n };
}

// Images de remplacement des cartes sans image TCGdex ni photo TCGplayer : la même carte dans une autre langue
// (même identifiant TCGdex ; le chinois reprend les codes japonais). Ordre de préférence par langue de cartes.
// Toutes les langues de cartes de l'appli : une carte allemande, italienne ou espagnole sans image reçoit celle de la
// même carte en anglais (sinon en français), comme le français reçoit l'anglaise.
// Sortie : { fr: { 'sv08-001': 'https://assets.tcgdex.net/en/sv/sv08/001' }, … } (l'appli ajoute la qualité).
const FALLBACK_LANGS = { en: ['fr'], fr: ['en'], de: ['en', 'fr'], it: ['en', 'fr'], es: ['en', 'fr'], ja: ['zh'], zh: ['ja', 'en'] };
const productOfUrl = (url) => Number(String(url || '').match(/tcgplayer-cdn\.tcgplayer\.com\/product\/(\d+)_/)?.[1]) || null;

async function imageFallbacks({ intlSets, jaSets, zhCards, intl, ja, zh, names, speciesOf }) {
  // Photo TCGplayer d'un autre Pokémon que la carte : refusée (produit inconnu des catalogues : nom non vérifiable → refusée).
  const sameCard = (card, url) => {
    const id = productOfUrl(url);
    if (!id) return true;
    if (!card) return false;
    return names.has(id) && sameSpecies(speciesOf, card.name, names.get(id));
  };
  const shown = new Set(intlSets.map((s) => s.id)); // sans les extensions TCG Pocket, absentes de l'appli
  const cardsIn = async (lang) => {
    const cards = [];
    for (const s of ((await getJSON(`${TCGDEX}/${lang}/sets`).catch(() => null)) || []).filter((x) => shown.has(x.id))) {
      const full = await getJSON(`${TCGDEX}/${lang}/sets/${encodeURIComponent(s.id)}`).catch(() => null);
      cards.push(...(full?.cards || []));
      await sleep(40);
    }
    return cards;
  };
  const [fr, de, it, es] = [await cardsIn('fr'), await cardsIn('de'), await cardsIn('it'), await cardsIn('es')];
  const cardsOf = { en: intlSets.flatMap((s) => s.cards), fr, de, it, es, ja: jaSets.flatMap((s) => s.cards), zh: zhCards };
  const cardById = Object.fromEntries(Object.entries(cardsOf).map(([l, cards]) => [l, new Map(cards.map((c) => [c.id, c]))]));
  const imageOf = Object.fromEntries(Object.entries(cardsOf).map(([l, cards]) => [l, new Map(cards.filter((c) => c.image).map((c) => [c.id, c.image]))]));
  const tcgplayer = { en: intl, fr: intl, de: intl, it: intl, es: intl, ja, zh }; // photos TCGplayer déjà utilisées par l'appli
  const out = {};
  const missing = {};
  for (const [lang, cards] of Object.entries(cardsOf)) {
    out[lang] = {};
    missing[lang] = new Set();
    for (const c of cards) {
      if (c.image || tcgplayer[lang][c.id]) continue;
      // (japonais ↔ chinois : même code d'extension, pas toujours la même carte au même numéro → même Pokémon exigé)
      const other = FALLBACK_LANGS[lang]
        .filter((l) => imageOf[l].has(c.id) && sameSpecies(speciesOf, c.name, cardById[l].get(c.id)?.name || ''))
        .map((l) => imageOf[l].get(c.id))[0];
      if (other) out[lang][c.id] = other;
      else missing[lang].add(c.id);
    }
  }
  // Japonais et chinois : images des sites officiels (correspondances de la veille réutilisées).
  const previous = (await previousJSON('pokemon/images.json')) || {};
  const zhSets = [...Map.groupBy(zhCards, (c) => c.id.slice(0, c.id.lastIndexOf('-')))].map(([id, cards]) => ({ id, cards }));
  for (const [lang, sets] of [['ja', jaSets], ['zh', zhSets]]) {
    const known = Object.fromEntries(Object.entries(previous[lang] || {}).filter(([id, url]) => sameCard(cardById[lang].get(id), url)));
    const found = await officialImages(lang, sets, missing[lang], known);
    Object.assign(out[lang], found);
    for (const id of Object.keys(found)) missing[lang].delete(id);
  }
  // Toujours sans image : la fiche TCGdex de la carte donne son produit TCGplayer (variants_detailed[].thirdParty),
  // même quand l'extension n'a pas pu être reliée produit par produit (Collection Classique 30ᵉ Anniversaire : N,
  // Palkia) → photo TCGplayer. Correspondances de la veille réutilisées ; 700 fiches au plus par jour.
  let asked = 0;
  const jaVintage = jaVintageMatcher();
  // Allemand, italien, espagnol en dernier : ils reprennent d'abord la photo trouvée pour l'anglais ou le français
  // (même carte, même produit TCGplayer) sans consommer les 700 fiches du jour, laissées au japonais et au chinois.
  for (const lang of ['en', 'fr', 'ja', 'zh', 'de', 'it', 'es']) {
    const ids = missing[lang];
    for (const id of [...ids]) {
      const card = cardById[lang].get(id);
      let url = previous[lang]?.[id];
      if (!url?.includes('tcgplayer-cdn') && ['de', 'it', 'es'].includes(lang)) url = [out.en[id], out.fr[id]].find((u) => u?.includes('tcgplayer-cdn'));
      if (url?.includes('tcgplayer-cdn') && !sameCard(card, url)) url = null;
      if (!url?.includes('tcgplayer-cdn') && asked < 700) {
        asked++;
        const full = await getJSON(`${TCGDEX}/${lang === 'zh' ? 'zh-tw' : lang}/cards/${encodeURIComponent(id)}`).catch(() => null);
        const product = (full?.variants_detailed || []).map((v) => v.thirdParty?.tcgplayer).find(Boolean);
        url = product ? `https://tcgplayer-cdn.tcgplayer.com/product/${product}_400w.jpg` : lang === 'ja' ? await jaVintage(full) : null;
        if (url && !sameCard(card, url)) url = null;
        await sleep(40);
      }
      if (url?.includes('tcgplayer-cdn')) {
        out[lang][id] = url;
        ids.delete(id);
      }
    }
  }
  return { images: out, missing };
}

// ---------- Complétude des extensions (toutes les langues) ----------
// Chaque extension doit avoir tous ses numéros, de 1 au nombre officiel de cartes. Un numéro absent d'une langue chez
// TCGdex est repris de la même extension dans une autre langue (pokemon/completions.json, ajouté par l'appli) ;
// ce qui reste introuvable est signalé dans le rapport du jour.
const INTL_LANGS = ['en', 'fr', 'de', 'it', 'es'];
const SOURCE_ORDER = { en: ['fr', 'de', 'it', 'es'], fr: ['en', 'de', 'it', 'es'], de: ['en', 'fr', 'it', 'es'], it: ['en', 'fr', 'es', 'de'], es: ['en', 'fr', 'it', 'de'], ja: ['zh'], zh: ['ja'] };

async function setsOfLang(lang, shown) {
  const out = [];
  for (const s of ((await getJSON(`${TCGDEX}/${lang}/sets`)) || []).filter((x) => shown.has(x.id))) {
    const full = await getJSON(`${TCGDEX}/${lang}/sets/${encodeURIComponent(s.id)}`).catch(() => null);
    if (full?.cards?.length) out.push({ id: full.id, cardCount: full.cardCount, cards: full.cards });
    await sleep(40);
  }
  return out;
}

// Numéro d'une carte : chiffres de son numéro local (« 012 » → 12, « SV001 » → 1, « TG05 » → 5).
const localNumber = (c) => Number(String(c.localId).match(/(\d+)/)?.[1]) || null;
// Séries promo « Black Star » (SVP, MEP, SWSHP… ; japonais M-P, SV-P…) : un numéro est la même carte dans toutes les
// langues → numéros connus dans une autre langue repris (jusqu'au plus grand numéro connu ; promos des coffrets du
// 30ᵉ Anniversaire, MEP 094-110, publiées en anglais et en français avant l'allemand), sans contrôle de complétude
// (trous normaux) ni reprise de TCGplayer. Langues internationales seulement : le chinois a les mêmes codes que le
// japonais (SV-P…), mais pas toujours les mêmes cartes aux mêmes numéros.
const PROMO_SERIES = /^(svp|mep|swshp|smp|xyp|bwp|hgssp|dpp)$/i;
// Promos, kits, decks de championnat, cartes géantes : numérotation libre, pas de contrôle.
const LOOSE_POKEMON = /promo|jumbo|black star|kit|deck|wcs|championship|mcdonald|futsal|poke ?card creator|^(.*p|tk-.*|wp|mcd.*|sp|np|basep)$/i;

// Carte introuvable chez TCGdex dans toutes les langues : produit TCGplayer de l'extension reliée, même numéro
// (catalogue international pour les langues occidentales, japonais pour le japonais et le chinois). Nom anglais,
// photo TCGplayer ; n° de Pokédex d'après le nom de l'espèce, catégorie d'après le type de carte.
function tcgplayerCard(tcgplayer, lang, setId, n, dexOfName, official) {
  const res = tcgplayer?.[INTL_LANGS.includes(lang) ? 'intl' : 'ja'];
  const groupId = res?.groupOfSet[setId];
  const products = groupId && res.catalog.get(groupId)?.byNumber.get(String(n));
  // Même total imprimé que l'extension (« 127/190 ») : écarte les groupes mal reliés (promos, decks…).
  const same = (products || []).filter((x) => x.total && sameTotal(x, official));
  const p = same.find((x) => !productTag(x.name)) || same[0];
  if (!p) return null;
  const name = p.name.replace(/\s*-\s*[A-Z]*\d+\/\S+$/, '').replace(/\s*\(.*\)\s*$/, '').trim();
  const type = p.extendedData?.find((e) => e.name === 'CardType')?.value || '';
  const category = /^trainer/i.test(type) ? 'Trainer' : /energy/i.test(type) ? 'Energy' : 'Pokemon';
  const dex = category === 'Pokemon' ? dexOfName(name) : null;
  return {
    id: `tcg${p.productId}`, set: setId, localId: String(p.number).split('/')[0], name, tcgplayer: p.productId,
    prices: p.prices.map((x) => [x.subTypeName, x.marketPrice ?? null, x.lowPrice ?? null]), dexId: dex ? [dex] : [], category,
    details: (p.extendedData || []).filter((e) => ['Rarity', 'CardType', 'HP', 'Stage', 'Weakness', 'Retreat Cost'].includes(e.name) && e.value !== 'None').map((e) => [e.displayName, e.value]),
    texts: (p.extendedData || []).filter((e) => /^(Attack \d|Ability|Description)$/.test(e.name))
      .map((e) => e.value.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '')),
  };
}

// Extensions récentes que TCGdex n'a pas encore (collection McDonald's 2026, coffrets, promos…) : groupes TCGplayer de
// l'année reliés à aucune extension TCGdex, avec au moins 3 cartes numérotées. Reprises de TCGplayer (nom anglais,
// photo, prix) pour être dans l'appli dès leur sortie ; remplacées d'elles-mêmes quand TCGdex les ajoute (groupe relié).
const NEW_SET_DAYS = 365;
function unknownGroups(res) {
  const linked = new Set(Object.values(res.groupOfSet).map(Number));
  return [...res.catalog.values()].filter(({ group, byNumber }) => !linked.has(Number(group.groupId))
    && releasedWithin(group, NEW_SET_DAYS)
    && [...byNumber.values()].flat().length >= 3);
}

// Nom anglais (ou japonais…) d'une espèce → n° du Pokédex national (cartes reprises de TCGplayer, images de secours).
let speciesPromise = null;
function speciesDex() {
  speciesPromise ||= (async () => {
    const speciesCsv = await getText('https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/pokemon_species_names.csv').catch(() => '');
    const dexByName = new Map();
    for (const line of speciesCsv.split('\n').slice(1)) {
      const [id, , name] = line.split(',');
      if (name && !dexByName.has(normName(name))) dexByName.set(normName(name), Number(id));
    }
    return (name) => {
      const words = normName(name).split(' ');
      for (let k = words.length; k > 0; k--) for (let i = 0; i + k <= words.length; i++) {
        const id = dexByName.get(words.slice(i, i + k).join(' '));
        if (id) return id;
      }
      return null;
    };
  })();
  return speciesPromise;
}

// Cartes japonaises anciennes (Neo, Rocket, VS, web, e-Series…) sans image ni numéro imprimé : produit du catalogue
// TCGplayer japonais de l'extension sortie le même jour, même Pokémon (n° du Pokédex de la fiche TCGdex) et même
// sorte de carte (Dark / わるい, Shining / ひかる, Light, Pokémon d'un dresseur « Brock's » / « タケシの »). Retenu
// seulement s'il est le seul à correspondre.
const CARD_KIND = [
  ['dark', /^(dark\s|わるい|闇)/i], ['shining', /^(shining\s|ひかる|光る)/i], ['light', /^(light\s|軽い|やさしい|ライト)/i],
  ['owner', /('s\s|の)/i],
];
// … et même mention de fin (ex, EX, GX, V, VMAX, VSTAR, LV.X, Star / スター / ☆, Prime, BREAK) : « Swampert ex »
// ne prend jamais l'image du Swampert normal.
const suffixOf = (name) => {
  const s = String(name).replace(/[（(][^）)]*[）)]/g, ' ').trim();
  if (/(\bstar\b|スター|☆)/i.test(s)) return 'star';
  return s.match(/(?:^|[\s-])(vmax|vstar|v-union|v|gx|ex|lv\.?\s?x|prime|break|legend)$/i)?.[1].toLowerCase().replace(/[\s.]/g, '') || '';
};
const kindOf = (name) => `${CARD_KIND.find(([, re]) => re.test(String(name)))?.[0] || 'plain'}|${suffixOf(name)}`;
function jaVintageMatcher() {
  const groups = tcgcsvGroups(85).catch(() => []);
  const setDates = new Map();
  const products = new Map();
  const dateOf = (setId) => {
    if (!setDates.has(setId)) setDates.set(setId, getJSON(`${TCGDEX}/ja/sets/${encodeURIComponent(setId)}`).then((x) => x?.releaseDate || null).catch(() => null));
    return setDates.get(setId);
  };
  const productsOf = (groupId) => {
    if (!products.has(groupId)) products.set(groupId, tcgcsvGroupProducts(85, groupId).catch(() => []));
    return products.get(groupId);
  };
  return async (card) => {
    const dex = card?.dexId?.[0];
    const date = dex && card.set?.id ? await dateOf(card.set.id) : null;
    if (!date) return null;
    const dexOfName = await speciesDex();
    // Même jour, ou à 40 jours près (dates de sortie parfois décalées d'un mois entre les deux catalogues : Rocket Gang
    // Strikes Back, Pokémon VS) ; l'unicité du Pokémon et de sa sorte écarte les autres extensions de la période.
    const day = Date.parse(date);
    const sameDay = (await groups).filter((g) => Math.abs(Date.parse(String(g.publishedOn || '').slice(0, 10)) - day) <= 40 * 86400000);
    const kind = kindOf(card.name);
    const hits = [];
    for (const g of sameDay) {
      for (const p of await productsOf(g.groupId)) {
        if (!p.image) continue;
        const name = p.name.replace(/\s*\(.*?\)\s*/g, ' ').trim();
        const base = name.replace(/^(dark|light|shining)\s+/i, '').replace(/^.*?'s\s+/i, '');
        if (dexOfName(base) === dex && kindOf(name) === kind) hits.push(p);
      }
    }
    return hits.length === 1 ? `https://tcgplayer-cdn.tcgplayer.com/product/${hits[0].productId}_400w.jpg` : null;
  };
}

async function completeness(byLang, knownSets, tcgplayer) {
  const dexOfName = await speciesDex();
  const completions = {};
  const report = {};
  const index = Object.fromEntries(Object.entries(byLang).map(([l, sets]) => [l, new Map(sets.map((s) => [s.id, s]))]));
  for (const [lang, sets] of Object.entries(byLang)) {
    completions[lang] = {};
    let added = 0;
    const incomplete = [];
    for (const s of sets) {
      const promoSeries = INTL_LANGS.includes(lang) && PROMO_SERIES.test(s.id);
      if (!promoSeries && (LOOSE_POKEMON.test(s.id) || LOOSE_POKEMON.test(s.name || index.en?.get(s.id)?.name || ''))) continue;
      // Numérotation sans chiffres (« A », « ! » : Unown) ou à suffixe (« 24a ») : pas de contrôle de 1 au total ;
      // extension vide chez TCGdex (cartes rangées dans l'extension principale) : rien à compléter.
      if (!s.cards.length || s.cards.filter((c) => /^[A-Z]*\d+$/i.test(String(c.localId))).length < s.cards.length / 2) continue;
      const official = promoSeries
        ? Math.max(0, ...(SOURCE_ORDER[lang] || []).flatMap((l) => index[l]?.get(s.id)?.cards.map(localNumber).filter(Boolean) || []))
        : s.cardCount?.official || index.en?.get(s.id)?.cardCount?.official;
      if (!official || official > 600) continue;
      const present = new Set(s.cards.map(localNumber).filter(Boolean));
      const missing = [];
      for (let n = 1; n <= official; n++) {
        if (present.has(n)) continue;
        const source = (SOURCE_ORDER[lang] || []).map((l) => index[l]?.get(s.id)).filter(Boolean)
          .map((other) => other.cards.find((c) => localNumber(c) === n)).find(Boolean);
        if (source) {
          // N° de Pokédex et catégorie (fiche complète) : la carte rejoint aussi son Pokémon, les Dresseurs ou les Énergies.
          const lang2 = Object.entries(index).find(([, m]) => m.get(s.id)?.cards.includes(source))?.[0] || 'en';
          const full = await getJSON(`${TCGDEX}/${lang2 === 'zh' ? 'zh-tw' : lang2}/cards/${encodeURIComponent(source.id)}`).catch(() => null);
          (completions[lang][s.id] ||= []).push({
            id: source.id, localId: source.localId, name: source.name, image: source.image,
            dexId: full?.dexId || [], category: full?.category || null,
          });
          added++;
        } else if (!promoSeries) {
          const fromTcgplayer = tcgplayerCard(tcgplayer, lang, s.id, n, dexOfName, official);
          if (fromTcgplayer) {
            (completions[lang][s.id] ||= []).push(fromTcgplayer);
            added++;
          } else missing.push(n);
        }
      }
      if (missing.length) incomplete.push([s.id, missing.length, missing.slice(0, 12)]);
    }
    // Nouvelle extension (inconnue la veille) encore incomplète : masquée dans l'appli jusqu'à ce qu'elle soit complète.
    const known = new Set(knownSets?.[lang] || []);
    const withheld = known.size ? incomplete.map(([id]) => id).filter((id) => !known.has(id)) : [];
    report[lang] = { added, incomplete, withheld };
    console.log(`  pokemon/${lang} : ${added} carte(s) manquante(s) reprises d'une autre langue, ${incomplete.length} extension(s) encore incomplète(s)`);
  }
  // Extensions inconnues de TCGdex : leurs cartes dans chaque langue du même catalogue TCGplayer.
  const extraSets = { intl: [], ja: [] };
  for (const key of ['intl', 'ja']) {
    const res = tcgplayer?.[key];
    if (!res) continue;
    for (const { group, byNumber } of unknownGroups(res)) {
      const setId = `tcg-${group.groupId}`;
      const products = [...byNumber.values()].flat();
      const cards = products.map((p) => {
        const name = p.name.replace(/\s*-\s*[A-Z]*\d+\/\S+$/, '').trim();
        const type = p.extendedData?.find((e) => e.name === 'CardType')?.value || '';
        const category = /^trainer/i.test(type) ? 'Trainer' : /energy/i.test(type) ? 'Energy' : 'Pokemon';
        const dex = category === 'Pokemon' ? dexOfName(name.replace(/\s*\(.*\)\s*$/, '')) : null;
        return {
          id: `tcg${p.productId}`, set: setId, localId: String(p.number).split('/')[0], name, tcgplayer: p.productId,
          prices: p.prices.map((x) => [x.subTypeName, x.marketPrice ?? null, x.lowPrice ?? null]), dexId: dex ? [dex] : [], category,
          details: (p.extendedData || []).filter((e) => ['Rarity', 'CardType', 'HP', 'Stage', 'Weakness', 'Retreat Cost'].includes(e.name) && e.value !== 'None').map((e) => [e.displayName, e.value]),
          texts: (p.extendedData || []).filter((e) => /^(Attack \d|Ability|Description)$/.test(e.name))
            .map((e) => e.value.replace(/<br\s*\/?>/g, '\n').replace(/<[^>]+>/g, '')),
        };
      });
      const total = Number(String(products.find((x) => x.total)?.total || '').replace(/^[A-Z]+/i, '')) || cards.length;
      extraSets[key].push({ id: setId, name: group.name, code: group.abbreviation || null, date: groupDate(group), count: total });
      const langs = key === 'intl' ? Object.keys(byLang).filter((l) => l !== 'ja' && l !== 'zh') : ['ja'];
      for (const lang of langs) (completions[lang] ||= {})[setId] = cards;
    }
    console.log(`  pokemon/${key} : ${extraSets[key].length} extension(s) récente(s) encore absente(s) de TCGdex reprise(s) de TCGplayer : ${extraSets[key].map((x) => x.name).join(', ')}`);
  }
  // Cartes reprises de TCGplayer (identifiant provisoire « tcg<produit> », extension « tcg-<groupe> ») que TCGdex a
  // ajoutées depuis : produit → [extension, carte] TCGdex (même extension reliée, même numéro), pour que l'appli
  // rattache d'elle-même les cartes déjà enregistrées dans les collections. Groupes des deux dernières années.
  const aliases = {};
  for (const [key, lang] of [['intl', 'en'], ['ja', 'ja']]) {
    const res = tcgplayer?.[key];
    if (!res) continue;
    for (const [setId, groupId] of Object.entries(res.groupOfSet)) {
      const entry = res.catalog.get(groupId);
      const s = index[lang]?.get(setId);
      if (!entry || !s || !releasedWithin(entry.group, 730)) continue;
      for (const [num, products] of entry.byNumber) {
        const hits = s.cards.filter((c) => localNumber(c) === Number(String(num).match(/\d+/)?.[0]));
        if (hits.length !== 1) continue;
        for (const p of products) aliases[p.productId] = [setId, hits[0].id];
      }
    }
  }
  return { completions, report, extraSets, aliases };
}

// Cartes sans produit Cardmarket sûr (nom et prix, matchCardmarket) et cartes japonaises : l'appli affiche alors le prix
// du produit donné par TCGdex. La courbe suit le même : n° de produit lu une fois sur la fiche TCGdex et gardé
// (pokemon/cm-ids.json : { carte: [n° ou 0, jour de lecture] }), prix pris dans le guide Cardmarket du jour.
const CM_IDS_DAYS = 45; // relu ensuite (TCGdex corrige parfois ses liens)
const CM_IDS_NONE_DAYS = 7; // carte sans produit : nouvel essai une semaine plus tard
const CM_IDS_MINUTES = 15;
export async function tcgdexCardmarket(outDir, wanted, cm) {
  const known = (await previousJSON('pokemon/cm-ids.json')) || {};
  const day = new Date().toISOString().slice(0, 10);
  const age = (d) => (Date.parse(day) - Date.parse(d)) / 86400000;
  const ids = {};
  const queue = [];
  for (const [id, lang] of wanted) {
    if (known[id]) ids[id] = known[id];
    if (!known[id] || age(known[id][1]) >= (known[id][0] ? CM_IDS_DAYS : CM_IDS_NONE_DAYS)) queue.push([id, lang]);
  }
  queue.sort(([a], [b]) => (known[a] ? 1 : 0) - (known[b] ? 1 : 0)); // cartes jamais lues d'abord
  const until = Date.now() + CM_IDS_MINUTES * 60000;
  let read = 0;
  let next = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (next < queue.length && Date.now() < until) {
      const [id, lang] = queue[next++];
      const card = await getJSON(`${TCGDEX}/${lang}/cards/${encodeURIComponent(id)}`).catch(() => undefined);
      if (card === undefined) continue; // panne : relue demain
      ids[id] = [card?.pricing?.cardmarket?.idProduct || 0, day];
      read++;
    }
  }));
  await writeJSON(`${outDir}/pokemon/cm-ids.json`, ids);
  const out = {};
  for (const [id, [product]] of Object.entries(ids)) {
    const g = product && cm.prices.get(product);
    if (g) out[id] = [product, cardmarketFields(g)];
  }
  console.log(`  pokemon : ${Object.keys(out).length} autres cartes suivies chez Cardmarket par le lien de TCGdex (${read} liens lus aujourd'hui)`);
  return out;
}

// Historique des prix (history2/pokemon/<intl|ja>/<extension>.json) : version de base et une série par version (reverse,
// holo, motifs vendus à part…), calculées comme le prix affiché par l'appli (mêmes lignes de prix,
// src/api/pokemonPrices.js) : la courbe suit la version choisie et finit au prix affiché.
// Avant le 23 décembre 2026, la courbe de base suivait la première finition vendue (1re édition d'une carte holo de 1999,
// quand l'appli affiche le tirage courant) : ses anciens prix TCGplayer sont ceux d'une autre version, qui a sa propre
// courbe (« carte|firstEditionHolo »). Ils en sont retirés une fois, puis repris des archives (pipeline/priceBackfill.mjs).
const OLD_BASE = ['Normal', 'Holofoil', 'Unlimited', '1st Edition'];
const oldBase = (entry) => {
  const rows = (entry?.[1] || []).filter((r) => r[1] != null);
  return (OLD_BASE.map((f) => rows.find((r) => r[0] === f)).find(Boolean) || rows[0])?.[0] ?? null;
};
export async function writeHistory(outDir, key, tcgplayer, cardmarket = {}, versions = {}) {
  const bySet = new Map();
  const rebase = {};
  const otherBase = {};
  for (const id of new Set([...Object.keys(tcgplayer), ...Object.keys(cardmarket)])) {
    const set = id.slice(0, id.lastIndexOf('-'));
    if (!bySet.has(set)) bySet.set(set, []);
    const own = cardmarket[id];
    const lines = [...cardPrices({ cardmarket: own ? { unit: 'EUR', idProduct: own[0], ...own[1] } : undefined }, tcgplayer[id]), ...versionsBlock(versions[id])];
    bySet.get(set).push([id, lines]);
    const trend = own?.[1].trend ?? own?.[1].avg;
    const shown = lines.find((p) => p.source === 'Cardmarket')?.ref?.value;
    const tcp = lines.find((p) => p.source === 'TCGplayer' && !p.versions);
    const base = new Set((tcp?.items || []).filter((i) => i.label === 'market' && i.value === tcp.ref?.value).map((i) => i.variant));
    const before = oldBase(tcgplayer[id]);
    if (base.size && before && !base.has(variantOf(before))) (otherBase[set] ??= []).push(id);
    // Rapport hors de l'ordinaire (tendance aberrante un jour) : passé laissé tel quel.
    if (trend && shown && shown / trend > 1 / 3 && shown / trend < 3) (rebase[set] ??= {})[id] = shown / trend;
  }
  for (const [set, cards] of bySet) {
    const { values, ...finishes } = historyOfCards(cards);
    await updateHistory(outDir, `pokemon/${key}/${fileId(set)}`, values, { ...finishes, rebase: rebase[set] || {}, otherBase: otherBase[set] || [] });
  }
}

// Promos rattachées à une extension : TCGplayer nomme « Pikachu ex - 107 (30th Celebration) » les promos des coffrets,
// collections et tins d'une extension, numérotées dans la série promo (MEP 107…) — sans ce lien, elles n'apparaissent
// que dans la série promo. (X) : nom de l'extension TCGplayer, avec ou sans son code (« ME: 30th Celebration »,
// « M6a: MEGA Expansion 30th Celebration » : fin du nom, si un seul groupe finit ainsi), relié à l'extension TCGdex. Sortie : { idExtension: [idCarte promo, …] }.
// La carte reste dans sa série promo (carte à part entière) ; l'extension la propose en plus. Mention ignorée quand
// les cartes du groupe nommé la portent aussi (« Delta Species » : capacité des cartes δ de toute l'époque EX, pas
// une extension d'origine), ou quand la carte est déjà de ce groupe (deux moitiés d'un kit dresseur).
const groupNorm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const withoutCode = (s) => String(s || '').replace(/^[A-Za-z0-9.]{1,8}\s*:\s*/, '');
export function promoLinks(res, byGroup) {
  const setsOfGroup = new Map();
  for (const [setId, groupId] of Object.entries(res.groupOfSet)) {
    if (!setsOfGroup.has(Number(groupId))) setsOfGroup.set(Number(groupId), []);
    setsOfGroup.get(Number(groupId)).push(setId);
  }
  const groupByName = new Map();
  const groupNames = [];
  const ownTags = new Map(); // groupe → mentions (…) portées par ses propres cartes
  for (const { group, byNumber } of byGroup.values()) {
    const tags = new Set();
    for (const list of byNumber.values()) for (const p of list) for (const m of p.name.matchAll(/\(([^()]+)\)/g)) tags.add(groupNorm(m[1]));
    ownTags.set(Number(group.groupId), tags);
    for (const n of [group.name, withoutCode(group.name)]) if (groupNorm(n).length > 3 && !groupByName.has(groupNorm(n))) groupByName.set(groupNorm(n), Number(group.groupId));
    groupNames.push([groupNorm(group.name), Number(group.groupId)]);
  }
  const bySuffix = (text) => {
    const t = groupNorm(text);
    if (t.length < 10) return null;
    const found = groupNames.filter(([n]) => n.endsWith(` ${t}`));
    return found.length === 1 ? found[0][1] : null;
  };
  const out = {};
  for (const [cardId, entry] of Object.entries(res.out)) {
    const name = PRODUCT_NAMES.get(entry?.[0]);
    if (!name) continue;
    const own = cardId.slice(0, cardId.lastIndexOf('-'));
    for (const m of name.matchAll(/\(([^()]+)\)/g)) {
      const groupId = groupByName.get(groupNorm(m[1])) ?? groupByName.get(groupNorm(withoutCode(m[1]))) ?? bySuffix(m[1]);
      if (!groupId || ownTags.get(groupId)?.has(groupNorm(m[1])) || Number(res.groupOfSet[own]) === groupId) continue;
      for (const setId of setsOfGroup.get(groupId) || []) {
        if (setId === own) continue;
        if (!out[setId]) out[setId] = [];
        if (!out[setId].includes(cardId)) out[setId].push(cardId);
      }
      break;
    }
  }
  return out;
}

export async function build(outDir) {
  console.log('Pokémon (prix TCGplayer international)…');
  const speciesOf = await pokemonSpecies();
  const [intlSets, intlCatalog] = [await internationalSets(), await catalog(3)];
  const intl = matchSets(intlSets, intlCatalog, { compareNames: true, speciesOf });
  console.log(`  pokemon : ${intl.rejected.length} liens écartés (autre Pokémon) : ${intl.rejected.slice(0, 12).join(' ; ')}`);
  await writeJSON(`${outDir}/pokemon/tcgplayer.json`, intl.out);
  console.log(`  pokemon : ${intl.matchedSets} extensions reliées, ${intl.matchedCards}/${intl.totalCards} cartes avec prix TCGplayer`);
  const [cm, fx] = await Promise.all([loadCardmarket(6), getUsdToEur()]);
  const cmOut = matchCardmarket(intlSets, intl.out, cm, fx);
  await writeJSON(`${outDir}/pokemon/cardmarket.json`, cmOut);
  console.log(`  pokemon : ${Object.keys(cmOut).length} cartes reliées à leur produit Cardmarket`);
  const versions = matchVersions(intlSets, intlCatalog, new Set(Object.values(intl.out).map((v) => v[0])));
  // Rien ne disparaît des collections (pipeline/keep.mjs) : version devenue une carte à part suivie, sinon gardée.
  const setIds = new Map(intlSets.flatMap((s) => (s.cards || []).map((c) => [c.id, s.id])));
  const setOf = (id) => setIds.get(id) ?? id.slice(0, id.lastIndexOf('-'));
  const moves = await keepVersions(versions.out, intl.out, setOf);
  await writeJSON(`${outDir}/pokemon/tcgplayer-versions.json`, versions.out);
  console.log(`  pokemon : ${versions.n} autres versions (tampons, motifs, Shadowless…) sur ${Object.keys(versions.out).length} cartes`);

  console.log('Pokémon (prix TCGplayer japonais)…');
  const jaSets = await japaneseSets();
  const jaCatalog = await catalog(85);
  const ja = matchSets(jaSets, jaCatalog, { compareNames: false, speciesOf });
  console.log(`  pokemon ja : ${ja.rejected.length} liens écartés (autre Pokémon) : ${ja.rejected.slice(0, 12).join(' ; ')}`);
  await writeJSON(`${outDir}/pokemon/tcgplayer-ja.json`, ja.out);
  // Toutes les cartes, même sans aucun prix TCGplayer : l'appli affiche alors leur seul prix Cardmarket, sa courbe aussi.
  const intlIds = new Set([...Object.keys(intl.out), ...setIds.keys()]);
  const jaIds = new Set([...Object.keys(ja.out), ...jaSets.flatMap((s) => s.cards.map((c) => c.id))].filter((id) => ja.out[id] || !intlIds.has(id)));
  const linked = await tcgdexCardmarket(outDir, [
    ...[...intlIds].filter((id) => !cmOut[id]).map((id) => [id, 'en']),
    ...[...jaIds].map((id) => [id, 'ja']),
  ], cm);
  const only = (ids) => Object.fromEntries(Object.entries(linked).filter(([id]) => ids.has(id)));
  await writeHistory(outDir, 'intl', intl.out, { ...only(intlIds), ...cmOut }, versions.out);
  await writeHistory(outDir, 'ja', ja.out, only(jaIds));
  const promos = { intl: promoLinks(intl, intlCatalog), ja: promoLinks(ja, jaCatalog) };
  await writeJSON(`${outDir}/pokemon/promos.json`, promos);
  const count = (m) => Object.values(m).reduce((n, l) => n + l.length, 0);
  console.log(`  pokemon : promos rattachées à leur extension : ${count(promos.intl)} (international), ${count(promos.ja)} (japonais) — ${Object.entries(promos.intl).map(([k, v]) => `${k}:${v.length}`).join(' ')}`);
  console.log(`  pokemon ja : ${ja.matchedSets}/${jaSets.length} extensions reliées, ${ja.matchedCards}/${ja.totalCards} cartes avec prix TCGplayer`);

  // Dates de sortie des extensions japonaises et chinoises (pour les trier de la plus récente à la plus ancienne).
  const zhDates = {};
  const zhCounts = {};
  const zhCards = [];
  for (const s of (await getJSON(`${TCGDEX}/zh-tw/sets`)) || []) {
    const full = await getJSON(`${TCGDEX}/zh-tw/sets/${encodeURIComponent(s.id)}`).catch(() => null);
    if (full?.releaseDate) zhDates[s.id] = full.releaseDate;
    if (full?.cardCount) zhCounts[s.id] = full.cardCount;
    zhCards.push(...(full?.cards || []));
    await sleep(40);
  }
  // Chinois simplifié (Chine continentale) : extensions souvent propres à la Chine, réunies au chinois dans l'appli.
  // Seulement celles dont TCGdex a les cartes (beaucoup ne sont encore que des noms) : ajoutées dès qu'elles en ont.
  const twIds = new Set(Object.keys(zhCounts));
  const zhcn = [];
  for (const s of (await getJSON(`${TCGDEX}/zh-cn/sets`).catch(() => [])) || []) {
    if (twIds.has(s.id)) continue;
    const full = await getJSON(`${TCGDEX}/zh-cn/sets/${encodeURIComponent(s.id)}`).catch(() => null);
    if (!full?.cards?.length) continue;
    zhcn.push(s.id);
    if (full.releaseDate) zhDates[s.id] = full.releaseDate;
    await sleep(40);
  }
  console.log(`  pokemon zh : ${zhcn.length} extensions de Chine continentale ajoutées au chinois`);
  const jaDates = Object.fromEntries(jaSets.filter((s) => s.releaseDate).map((s) => [s.id, s.releaseDate]));
  await writeJSON(`${outDir}/pokemon/setdates.json`, { ja: jaDates, zh: zhDates, zhcn });

  // Complétude des extensions, dans chaque langue.
  const shown = new Set(intlSets.map((s) => s.id));
  const byLang = { en: intlSets };
  for (const lang of INTL_LANGS.filter((l) => l !== 'en')) byLang[lang] = await setsOfLang(lang, shown);
  byLang.ja = jaSets;
  byLang.zh = [...Map.groupBy(zhCards, (c) => c.id.slice(0, c.id.lastIndexOf('-')))].map(([id, cards]) => ({ id, cards, cardCount: zhCounts[id] }));
  const knownSets = await previousJSON('pokemon/known-sets.json');
  const done = await completeness(byLang, knownSets, {
    intl: { catalog: intlCatalog, groupOfSet: intl.groupOfSet }, ja: { catalog: jaCatalog, groupOfSet: ja.groupOfSet },
  });
  for (const c of [...jaSets.flatMap((s) => (s.cards || []).map((x) => [x.id, s.id])), ...zhCards.map((x) => [x.id, x.id.slice(0, x.id.lastIndexOf('-'))])]) if (!setIds.has(c[0])) setIds.set(...c);
  await writeJSON(`${outDir}/pokemon/moves.json`, await keepPokemonCards(moves, {
    completions: done.completions, extraSets: done.extraSets, aliases: done.aliases, linked: [intl.out, ja.out], setOf, known: (id) => setIds.has(id),
  }));
  await writeJSON(`${outDir}/pokemon/completions.json`, done.completions);
  await writeJSON(`${outDir}/pokemon/extra-sets.json`, done.extraSets);
  await writeJSON(`${outDir}/pokemon/aliases.json`, done.aliases);
  await writeJSON(`${outDir}/pokemon/completeness.json`, done.report);
  // Extensions publiées (connues) : toutes sauf celles mises en attente ; masquées par l'appli (pokemon/withheld.json).
  const withheld = Object.fromEntries(Object.entries(done.report).map(([l, r]) => [l, r.withheld]));
  await writeJSON(`${outDir}/pokemon/withheld.json`, withheld);
  await writeJSON(`${outDir}/pokemon/known-sets.json`, Object.fromEntries(Object.entries(byLang).map(([l, sets]) => [
    l, sets.map((s) => s.id).filter((id) => !withheld[l]?.includes(id)),
  ])));

  // Chinois : mêmes codes que le japonais, mais pas toujours les mêmes cartes aux mêmes numéros → produit japonais
  // gardé seulement s'il montre le même Pokémon (pokemon/tcgplayer-zh.json, lu par l'appli pour le chinois).
  const names = PRODUCT_NAMES;
  const zhOut = {};
  let zhRejected = 0;
  for (const c of zhCards) {
    const entry = ja.out[c.id];
    if (!entry) continue;
    if (sameSpecies(speciesOf, c.name, names.get(entry[0]) || '')) zhOut[c.id] = entry;
    else zhRejected++;
  }
  await writeJSON(`${outDir}/pokemon/tcgplayer-zh.json`, zhOut);
  console.log(`  pokemon zh : ${Object.keys(zhOut).length} cartes avec prix TCGplayer japonais, ${zhRejected} écartées (autre Pokémon)`);

  const { images: fallbacks, missing } = await imageFallbacks({ intlSets, jaSets, zhCards, intl: intl.out, ja: ja.out, zh: zhOut, names, speciesOf });
  await writeJSON(`${outDir}/pokemon/images.json`, fallbacks);
  console.log(`  pokemon : images de remplacement ${Object.entries(fallbacks).map(([l, m]) => `${l} ${Object.keys(m).length}`).join(', ')}`);
  console.log(`  pokemon : encore sans image ${Object.entries(missing).map(([l, m]) => `${l} ${m.size}`).join(', ')}`);
  await writeJSON(`${outDir}/pokemon/images-missing.json`, Object.fromEntries(Object.entries(missing).map(([l, m]) => [l, m.size])));

  // Visuel des extensions sans logo TCGdex (toutes les japonaises et chinoises, quelques internationales) :
  // image du booster du groupe TCGplayer relié. Le chinois reprend les codes japonais (S9a, SV1a…).
  const logos = { intl: {}, ja: {} };
  for (const [key, res, categoryId] of [['intl', intl, 3], ['ja', ja, 85]]) {
    for (const [setId, groupId] of Object.entries(res.groupOfSet)) {
      const image = await groupImage(categoryId, groupId);
      if (image) logos[key][setId] = image;
    }
  }
  await writeJSON(`${outDir}/pokemon/setlogos.json`, logos);

  // Espèces de Pokémon (onglet « Pokémon » de l'appli) : numéro du Pokédex national et nom dans chaque langue de
  // cartes, d'après les données ouvertes de PokeAPI. Langues PokeAPI : 5 fr, 9 en, 1 ja (kana), 4 chinois traditionnel.
  const csv = await getText('https://raw.githubusercontent.com/PokeAPI/pokeapi/master/data/v2/csv/pokemon_species_names.csv');
  const LANG_IDS = { 5: 'fr', 9: 'en', 1: 'ja', 4: 'zh' };
  const species = new Map();
  for (const line of csv.split('\n').slice(1)) {
    const [id, langId, name] = line.split(',');
    const lang = LANG_IDS[langId];
    if (!lang || !name) continue;
    if (!species.has(id)) species.set(id, { id: Number(id) });
    species.get(id)[lang] = name;
  }
  const list = [...species.values()].filter((s) => s.en).sort((a, b) => a.id - b.id).map((s) => [s.id, s.fr || s.en, s.en, s.ja || s.en, s.zh || s.en]);
  await writeJSON(`${outDir}/pokemon/species.json`, list);
  console.log(`  pokemon : ${list.length} espèces (noms fr / en / ja / zh)`);
  console.log(`  pokemon : visuels de ${Object.keys(logos.intl).length} extensions internationales et ${Object.keys(logos.ja).length} japonaises`);
  console.log(`  pokemon : dates de ${Object.keys(jaDates).length} extensions japonaises et ${Object.keys(zhDates).length} chinoises`);

  // Blocs des extensions (Écarlate et Violet, Épée et Bouclier…) : sans eux, l'appli montre une liste simple.
  await buildSeries(outDir).catch((e) => console.log(`::warning::blocs Pokémon non collectés : ${e.message}`));
}
