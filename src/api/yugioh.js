// Yu-Gi-Oh! via YGOPRODeck (https://ygoprodeck.com/api-guide/) : données FR/EN, prix Cardmarket, TCGplayer, eBay…
// Les noms d'extensions restent en anglais (c'est la clé utilisée par l'API).
import { versionsOfCard } from '../lib/masterSet';
import { finishName } from '../lib/finishes';
import { getJSON, memo, num, clean, onRenew } from './http';
import { loadBundledFile } from './bundledData';
import { loadData } from './dataSource';
import { compareNumber } from '../lib/compare';
import { historyFile } from '../lib/priceHistory';
import { decodeHistory } from '../lib/historyCodec';

const BASE = 'https://db.ygoprodeck.com/api/v7';

// Prix Cardmarket par édition, collectés chaque jour (pipeline/yugioh.mjs) :
// { "LOB-EN001|Ultra Rare": [idProduct, réf, tendance, plus bas, moy. 30 j] }
const cardmarketByEdition = memo(async () => {
  try {
    return await loadData(`yugioh/cardmarket.json`, () => loadBundledFile('yugioh-cardmarket'));
  } catch {
    return {};
  }
});
// Prix TCGplayer par impression et par tirage (1re édition, Unlimited, Limited), collectés chaque jour.
const tcgplayerByEdition = memo(async () => {
  try {
    return await loadData(`yugioh/tcgplayer.json`, () => loadBundledFile('yugioh-tcgplayer'));
  } catch {
    return {};
  }
});
const PRINTINGS = { '1st Edition': 'firstEdition', Unlimited: 'unlimited', Limited: 'limited' };
// [[tirage, marché, plus bas], …] → lignes de prix par tirage.
const printingItems = (entries) => entries.flatMap(([sub, market, low]) => [
  num(market) && { label: 'market', variant: PRINTINGS[sub] || sub, value: num(market), currency: 'USD' },
  num(low) && { label: 'low', variant: PRINTINGS[sub] || sub, value: num(low), currency: 'USD' },
]).filter(Boolean);

// Prix TCGplayer des impressions d'une carte dans une extension. Une seule impression : versions par tirage
// (1re édition, Unlimited…). Plusieurs (même carte en Ultra Rare et en Secret Rare…) : une version par rareté ET
// par tirage, chacune étant une carte différente à collectionner ; la première impression en Unlimited d'abord
// (version de référence).
async function printingsBlock(inSet) {
  const byEdition = await tcgplayerByEdition();
  const multi = inSet.length > 1;
  const rows = [];
  let productId = null;
  for (const e of inSet) {
    const entry = byEdition[`${e.set_code}|${e.set_rarity}`];
    if (!entry) {
      // Impression absente de TCGplayer (ex. LOB-E, européenne) : elle existe quand même, à collectionner,
      // avec le prix YGOPRODeck de l'impression s'il est connu.
      if (multi) rows.push({ label: 'price', variant: `${e.set_code}|${e.set_rarity}`, name: `${e.set_rarity} (${e.set_code})`, value: num(e.set_price), currency: 'USD' });
      continue;
    }
    productId ??= entry[0];
    for (const it of printingItems(entry[1])) {
      rows.push(multi ? { ...it, variant: `${e.set_code}|${e.set_rarity}|${it.variant}`, name: `${e.set_rarity} (${e.set_code}) · ${finishName(it.variant)}` } : it);
    }
  }
  const first = inSet[0] && `${inSet[0].set_code}|${inSet[0].set_rarity}|unlimited`;
  rows.sort((a, b) => Number(b.variant === first) - Number(a.variant === first));
  return { items: rows, productId };
}

// Cartes d'une requête (extension, archétype) : liste anglaise complète, avec la version traduite quand elle existe.
// YGOPRODeck ne renvoie dans une autre langue que les cartes déjà traduites (4 sur 24 pour certaines extensions).
async function queryCards(param, lang) {
  const url = (l) => `${BASE}/cardinfo.php?${param}${langParam(l)}`;
  const [en, local] = await Promise.all([
    getJSON(url('en'), { allowMissing: true }),
    lang === 'en' ? null : getJSON(url(lang), { allowMissing: true }).catch(() => null),
  ]);
  const byId = new Map((local?.data || []).map((c) => [c.id, c]));
  return (en?.data || []).map((c) => byId.get(c.id) || c);
}

const langParam = (lang) => (lang === 'en' ? '' : `&language=${lang}`);
const fullCards = new Map();
onRenew(() => fullCards.clear());

// Cartes d'une extension absentes de YGOPRODeck, retrouvées dans la base officielle Konami (yugioh/completions.json,
// contrôlé chaque jour) : nom d'extension → identifiants de cartes.
const completions = memo(async () => loadData('yugioh/completions.json', async () => ({})).catch(() => ({})));
// Toutes les cartes d'une extension, celles-là comprises (liste simple et master set : les mêmes cartes).
async function setCards(setName, lang) {
  const cards = await queryCards(`cardset=${encodeURIComponent(setName)}`, lang);
  const known = new Set(cards.map((c) => c.id));
  const extra = ((await completions())?.[setName] || []).filter((id) => !known.has(id));
  const added = extra.length ? await queryCards(`id=${extra.join(',')}`, lang).catch(() => []) : [];
  return [...cards, ...added];
}

// Prix d'une impression pour la liste d'une extension (tris et filtres) : Cardmarket de cette édition et TCGplayer
// (Unlimited, sinon le premier tirage), comme la moyenne de la fiche ; fichiers collectés chaque jour.
function editionPrices(edition, maps) {
  if (!edition || !maps) return [];
  const key = `${edition.set_code}|${edition.set_rarity}`;
  const out = [];
  const cm = maps.cm?.[key];
  if (num(cm?.[1])) out.push({ source: 'Cardmarket', items: [], ref: { value: num(cm[1]), currency: 'EUR' } });
  const items = maps.tp?.[key] ? printingItems(maps.tp[key][1]) : [];
  const market = items.find((i) => i.label === 'market' && i.variant === 'unlimited') || items.find((i) => i.label === 'market');
  const usd = market?.value || num(edition.set_price);
  if (usd) out.push({ source: 'TCGplayer', items: [], ref: { value: usd, currency: 'USD' } });
  return out;
}

// Type de carte et attribut en français (filtres de l'extension, traduits ensuite par t()).
const FRAME_NAMES = {
  normal: 'Normal', effect: 'Effet', ritual: 'Rituel', fusion: 'Fusion', synchro: 'Synchro', xyz: 'Xyz', link: 'Lien',
  spell: 'Magie', trap: 'Piège', token: 'Jeton', skill: 'Compétence',
};
const frameName = (f) => (f ? f.split('_').map((x) => (x === 'pendulum' ? 'Pendule' : FRAME_NAMES[x] || x)).join(' ') : null);
const ATTRIBUTE_NAMES = { DARK: 'Ténèbres', LIGHT: 'Lumière', EARTH: 'Terre', WATER: 'Eau', FIRE: 'Feu', WIND: 'Vent', DIVINE: 'Divin' };

function summary(c, setName, lang, maps) {
  fullCards.set(`${lang}:${c.id}`, c);
  const entry = setName ? c.card_sets?.find((s) => s.set_name === setName) : null;
  return {
    id: String(c.id),
    name: c.name,
    number: entry?.set_code,
    subtitle: entry ? entry.set_rarity : c.type,
    image: c.card_images?.[0]?.image_url_small,
    // Prix de cette impression et caractéristiques : tris et filtres de l'extension.
    prices: editionPrices(entry, maps),
    facets: { rarity: entry?.set_rarity || null, type: frameName(c.frameType) || c.type || null, color: ATTRIBUTE_NAMES[c.attribute] || c.attribute || null },
  };
}

// Archétypes collectés : [nom, id de la carte phare, nombre de cartes, autres cartes qui portent ce nom].
const archetypeList = memo(async () => {
  try {
    return await loadData(`yugioh/archetypes.json`, () => loadBundledFile('yugioh-archetypes'));
  } catch {
    return [];
  }
});

// Historique des prix collecté chaque jour (pipeline/yugioh.mjs) : un fichier par préfixe de code (LOB, MRD…).
const loadHistory = memo((prefix) => loadData(historyFile('yugioh', prefix), async () => null).then(decodeHistory).catch(() => null));

const adapter = {
  id: 'yugioh',

  // Historique de l'impression affichée (première impression de la carte dans l'extension ouverte, celle du prix
  // affiché) ; les tirages (1re édition…) suivent celui de l'impression.
  getPriceHistory: async (cardId, setName, lang, finish = null) => {
    const card = await adapter.getCard(cardId, setName, lang).catch(() => null);
    // Comme le prix affiché : Cardmarket de la première impression, TCGplayer de la première impression cotée.
    const keys = card?.editionKeys || [];
    if (!keys.length) return null;
    const h = await loadHistory(keys[0].split('|')[0].split('-')[0]);
    const cm = h?.cards?.[keys[0]];
    const tcp = keys.map((k) => h?.cards?.[k]).find((series) => series?.some(([, v]) => v != null));
    if (!cm && !tcp) return null;
    const points = h.days.map((_, i) => [cm?.[i]?.[0] ?? null, tcp?.[i]?.[1] ?? null]);
    return { days: h.days, fx: h.fx, points, base: !!finish };
  },
  facetNames: { color: 'Attribut' }, // filtres d'une extension
  name: 'Yu-Gi-Oh!',
  tagline: 'Yu-Gi-Oh! Trading Card Game',
  color: '#7B4FD6',
  languages: ['fr', 'en', 'de', 'it'],
  source: { name: 'YGOPRODeck', url: 'https://ygoprodeck.com' },

  getSets: memo(async () => {
    const sets = await getJSON(`${BASE}/cardsets.php`);
    return sets
      .filter((s) => s.num_of_cards > 0)
      .sort((a, b) => (b.tcg_date || '').localeCompare(a.tcg_date || ''))
      .map((s) => ({
        id: s.set_name,
        name: s.set_name,
        logo: s.set_image,
        count: s.num_of_cards,
        subtitle: `${s.set_code}${s.tcg_date ? ` · ${s.tcg_date}` : ''}`,
        date: s.tcg_date || '',
      }));
  }),

  getCards: memo(async (setName, lang) => {
    const [cards, cm, tp] = await Promise.all([setCards(setName, lang), cardmarketByEdition(), tcgplayerByEdition()]);
    return cards
      .map((c) => summary(c, setName, lang, { cm, tp }))
      .sort((a, b) => compareNumber(a.number || '~', b.number || '~'));
  }),

  // Master set : chaque rareté et chaque tirage (1re édition, Unlimited, Limited) des cartes de l’extension.
  getVersions: memo(async (setName, lang) => {
    const cards = await setCards(setName, lang);
    const rows = await Promise.all(cards.map(async (c) => {
      const { items } = await printingsBlock((c.card_sets || []).filter((s) => s.set_name === setName));
      return { card: summary(c, setName, lang), prices: items.length ? [{ source: 'TCGplayer', items }] : [] };
    }));
    return rows
      .sort((a, b) => compareNumber(a.card.number || '~', b.card.number || '~'))
      .flatMap(({ card, prices }) => versionsOfCard({ ...card, prices }, prices));
  }),

  searchCards: memo(async (query, lang) => {
    const res = await getJSON(`${BASE}/cardinfo.php?fname=${encodeURIComponent(query)}&num=120&offset=0${langParam(lang)}`, { allowMissing: true });
    return (res?.data || []).map((c) => summary(c, null, lang));
  }),

  // Cartes lues d'avance par paquets (mise à jour des prix de la collection : une demande par langue au lieu de 80).
  prefetch: async (ids, lang) => {
    const missing = ids.filter((id) => !fullCards.has(`${lang}:${id}`));
    for (let i = 0; i < missing.length; i += 80) {
      const cards = await queryCards(`id=${missing.slice(i, i + 80).join(',')}`, lang);
      for (const c of cards) fullCards.set(`${lang}:${c.id}`, c);
    }
  },

  getCard: memo(async (id, setName, lang) => {
    let c = fullCards.get(`${lang}:${id}`);
    // Carte pas encore traduite : version anglaise.
    if (!c) c = (await getJSON(`${BASE}/cardinfo.php?id=${encodeURIComponent(id)}${langParam(lang)}`, { allowMissing: true }).catch(() => null))?.data?.[0];
    if (!c) c = (await getJSON(`${BASE}/cardinfo.php?id=${encodeURIComponent(id)}`)).data[0];
    const p = c.card_prices?.[0] || {};
    const market = [
      ['eBay', p.ebay_price, 'USD'],
      ['Amazon', p.amazon_price, 'USD'],
      ['CoolStuffInc', p.coolstuffinc_price, 'USD'],
    ].map(([text, v, currency]) => ({ text, value: num(v), currency })).filter((i) => i.value);

    const sets = c.card_sets || [];
    const inSet = setName ? sets.filter((s) => s.set_name === setName) : [];
    const editions = (inSet.length ? inSet : sets).slice(0, 40)
      .map((s) => ({ text: `${s.set_code} · ${s.set_rarity}`, value: num(s.set_price), currency: 'USD' }))
      .filter((i) => i.value);

    // Moyenne : on compare la même chose sur les deux sites.
    // - Édition connue (ouverte depuis son extension) : prix Cardmarket de cette édition (collecté chaque jour)
    //   + prix TCGplayer de cette édition.
    // - Sinon : prix le plus bas de la carte, toutes éditions confondues, sur les deux sites.
    // Les prix eBay/Amazon de YGOPRODeck sont des annonces, pas des ventes : affichés mais exclus de la moyenne.
    const prices = [];
    const edition = inSet[0];
    const cmEdition = edition && (await cardmarketByEdition())[`${edition.set_code}|${edition.set_rarity}`];
    const tcgEdition = edition && num(edition.set_price);
    if (edition && (cmEdition || tcgEdition)) {
      if (cmEdition) {
        const [, ref, trend, low, avg30] = cmEdition;
        prices.push({
          source: 'Cardmarket',
          items: [['trend', trend], ['low', low], ['avg30', avg30]].map(([label, v]) => ({ label, value: num(v), currency: 'EUR' })).filter((i) => i.value),
          ref: { value: ref, currency: 'EUR' },
        });
      }
      // TCGplayer : prix par rareté et par tirage si collecté (référence : première impression, Unlimited).
      const { items, productId } = await printingsBlock(inSet);
      const mainMarket = items.find((i) => i.label === 'market' && /(^|\|)unlimited$/.test(i.variant)) || items.find((i) => i.label === 'market');
      if (mainMarket) {
        prices.push({ source: 'TCGplayer', items, ref: { value: mainMarket.value, currency: 'USD' }, url: `https://www.tcgplayer.com/product/${productId}` });
      } else if (tcgEdition) {
        prices.push({ source: 'TCGplayer', items: [{ label: 'price', value: tcgEdition, currency: 'USD' }], ref: { value: tcgEdition, currency: 'USD' } });
      }
      const lowest = [['Cardmarket', p.cardmarket_price, 'EUR'], ['TCGplayer', p.tcgplayer_price, 'USD']]
        .map(([text, v, currency]) => ({ text, value: num(v), currency })).filter((i) => i.value);
      if (lowest.length) prices.push({ sourceKey: 'lowestAnyEdition', items: lowest });
    } else {
      const cmPrice = num(p.cardmarket_price);
      const tcgPrice = num(p.tcgplayer_price);
      if (cmPrice) prices.push({ source: 'Cardmarket', items: [{ label: 'low', value: cmPrice, currency: 'EUR' }], ref: { value: cmPrice, currency: 'EUR' } });
      if (tcgPrice) prices.push({ source: 'TCGplayer', items: [{ label: 'low', value: tcgPrice, currency: 'USD' }], ref: { value: tcgPrice, currency: 'USD' } });
    }
    if (market.length) prices.push({ sourceKey: 'lowestMarket', items: market });
    if (editions.length) prices.push({ sourceKey: inSet.length ? 'thisEdition' : 'byEdition', items: editions });

    // Ajoutée depuis la recherche (sans extension) : on la range dans sa première édition.
    const ownSet = setName || sets[0]?.set_name || null;
    return {
      name: c.name,
      setId: ownSet,
      setName: ownSet,
      editionKeys: inSet.map((e) => `${e.set_code}|${e.set_rarity}`), // (historique des prix)
      subtitle: c.name_en && c.name_en !== c.name ? c.name_en : null,
      image: c.card_images?.[0]?.image_url,
      details: clean([
        ['set', setName],
        ['codes', inSet.map((s) => s.set_code).join(', ')],
        ['rarity', [...new Set(inSet.map((s) => s.set_rarity))].join(', ')],
        ['type', c.type],
        ['monsterType', c.race],
        ['attribute', c.attribute],
        [c.type?.includes('XYZ') ? 'rank' : 'level', c.level],
        ['pendulumScale', c.scale],
        ['link', c.linkval],
        ['atk', c.atk],
        ['def', c.def],
        ['archetype', c.archetype],
        ['editionCount', sets.length || null],
      ]),
      texts: c.desc ? [{ titleKey: 'text', body: c.desc }] : [],
      prices,
      links: [{ label: 'YGOPRODeck', url: c.ygoprodeck_url }].filter((l) => l.url),
    };
  }),

  // Onglet « Archétypes » : icône = illustration de la carte phare de l'archétype.
  charactersLabel: 'Archétypes',
  getCharacters: memo(async () =>
    (await archetypeList()).map(([name, cardId, count, others]) => ({
      id: name, name, count: count + (others?.length || 0), image: `https://images.ygoprodeck.com/images/cards_cropped/${cardId}.jpg`,
    }))),
  // Chaque impression (code, rareté) des cartes de l'archétype, de la plus récente à la plus ancienne.
  getCharacterCards: memo(async (archetype, lang) => {
    // Cartes que YGOPRODeck range dans un autre archétype mais qui portent aussi ce nom, par paquets (adresse trop longue sinon).
    const others = (await archetypeList()).find(([name]) => name === archetype)?.[3] || [];
    const packs = Array.from({ length: Math.ceil(others.length / 80) }, (_, i) => others.slice(i * 80, i * 80 + 80));
    const [own, sets, ...more] = await Promise.all([
      queryCards(`archetype=${encodeURIComponent(archetype)}`, lang),
      adapter.getSets(lang),
      ...packs.map((ids) => queryCards(`id=${ids.join(',')}`, lang)),
    ]);
    const res = [own, ...more].flat();
    const dateOf = new Map(sets.map((s) => [s.name, s.date]));
    return res
      .flatMap((c) => {
        fullCards.set(`${lang}:${c.id}`, c);
        return (c.card_sets || []).map((e) => ({
          id: String(c.id), name: c.name, number: e.set_code, image: c.card_images?.[0]?.image_url_small,
          setId: e.set_name, date: dateOf.get(e.set_name) || '', subtitle: `${e.set_rarity} · ${e.set_name}`,
        }));
      })
      .sort((a, b) => b.date.localeCompare(a.date));
  }),
  // Master set de l'archétype : pour chaque carte et chaque extension, chaque rareté et chaque tirage (1re édition,
  // Unlimited…), exactement comme dans le master set de l'extension (mêmes versions, même collection).
  getCharacterVersions: memo(async (archetype, lang) => {
    const entries = await adapter.getCharacterCards(archetype, lang);
    const seen = new Set();
    const groups = entries.filter((e) => !seen.has(`${e.id}|${e.setId}`) && seen.add(`${e.id}|${e.setId}`));
    const rows = await Promise.all(groups.map(async (e) => {
      const c = fullCards.get(`${lang}:${e.id}`);
      if (!c) return [];
      const { items } = await printingsBlock((c?.card_sets || []).filter((s) => s.set_name === e.setId));
      const prices = items.length ? [{ source: 'TCGplayer', items }] : [];
      const card = { ...summary(c, e.setId, lang), setId: e.setId, subtitle: e.setId, date: e.date, prices };
      return versionsOfCard(card, prices);
    }));
    return rows.flat();
  }),
};

export default adapter;
