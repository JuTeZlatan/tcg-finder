// Magic: The Gathering via Scryfall (https://scryfall.com/docs/api) : prix TCGplayer (USD), Cardmarket (EUR), MTGO.
// Les prix n'existent que sur les impressions anglaises : on liste donc l'anglais, et en français
// la fiche récupère en plus l'impression française (nom, texte, image) quand elle existe.
import { planeswalkerNameQuery } from '../lib/characterLinks';
import { versionsOfCard } from '../lib/masterSet';
import { getJSON, memo, num, clean, onRenew } from './http';
import { loadBundledFile } from './bundledData';
import { loadData } from './dataSource';

const BASE = 'https://api.scryfall.com';
// Codes de langue Scryfall : chinois simplifié = « zhs ».
const SCRYFALL_LANG = { zh: 'zhs' };
const EXCLUDED_TYPES = new Set(['token', 'memorabilia', 'minigame', 'alchemy', 'treasure_chest']);

const fullCards = new Map();
onRenew(() => fullCards.clear());
// Impressions traduites : elles ne changent presque jamais (seuls les prix changent, ceux de l'impression anglaise).
const TRANSLATION_AGE = 7 * 86400000;
const imageOf = (c, size = 'normal') => c.image_uris?.[size] ?? c.card_faces?.[0]?.image_uris?.[size] ?? null;

function summary(c, withSet) {
  fullCards.set(c.id, c);
  return { id: c.id, name: c.name, number: c.collector_number, image: imageOf(c), subtitle: withSet ? c.set_name : undefined, prices: pricesOf(c), facets: facetsOf(c) };
}

// Rareté, type principal et couleur d'une impression : tris et filtres d'une extension (src/lib/cardFilters.js).
const COLOR_NAMES = { W: 'Blanc', U: 'Bleu', B: 'Noir', R: 'Rouge', G: 'Vert' };
const MAIN_TYPES = { Creature: 'Créature', Planeswalker: 'Planeswalker', Battle: 'Bataille', Instant: 'Éphémère', Sorcery: 'Rituel', Enchantment: 'Enchantement', Artifact: 'Artefact', Land: 'Terrain' };
function facetsOf(c) {
  const colors = c.colors ?? c.card_faces?.[0]?.colors ?? [];
  const typeLine = c.type_line || c.card_faces?.[0]?.type_line || '';
  return {
    rarity: c.rarity || null, // « common », « mythic »… : traduits à l'affichage (src/lib/labels.js)
    type: MAIN_TYPES[Object.keys(MAIN_TYPES).find((m) => typeLine.includes(m))] || typeLine.split(' — ')[0] || null,
    color: colors.length > 1 ? 'Multicolore' : colors.length ? COLOR_NAMES[colors[0]] : 'Incolore',
  };
}

async function fetchAllPages(url, maxPages = 20) {
  const out = [];
  let next = url;
  for (let i = 0; next && i < maxPages; i++) {
    const page = await getJSON(next, { allowMissing: true });
    if (!page) break;
    out.push(...page.data);
    next = page.has_more ? page.next_page : null;
  }
  return out;
}

const priceItems = (rows, currency) =>
  rows.map(([variant, v]) => ({ label: 'price', variant, value: num(v), currency })).filter((i) => i.value);

// Prix Scryfall d'une impression (Cardmarket en euros, TCGplayer en dollars, par finition).
function pricesOf(c) {
  const p = c.prices || {};
  const prices = [];
  const cm = priceItems([['normal', p.eur], ['foil', p.eur_foil]], 'EUR');
  const tcg = priceItems([['normal', p.usd], ['foil', p.usd_foil], ['etched', p.usd_etched]], 'USD');
  const ref = (items) => items[0] && { value: items[0].value, currency: items[0].currency };
  if (cm.length) prices.push({ source: 'Cardmarket', items: cm, ref: ref(cm) });
  if (tcg.length) prices.push({ source: 'TCGplayer', items: tcg, ref: ref(tcg) });
  if (num(p.tix)) prices.push({ source: 'MTGO', items: [{ label: 'tickets', value: num(p.tix), currency: 'TIX' }] });
  return prices;
}

// Planeswalkers collectés (Scryfall) : [nom, illustration, nombre d'impressions, nombre d'autres cartes à son nom].
const planeswalkerList = memo(async () => {
  try {
    return await loadData(`magic/planeswalkers.json`, () => loadBundledFile('magic-planeswalkers'));
  } catch {
    return [];
  }
});

// Impressions d'une extension : Scryfall ne renvoie par défaut que l'anglais. Les cartes imprimées seulement dans une
// autre langue (planeswalkers japonais « ★ » de War of the Spark, promos propres au Japon ou à la Chine…) sont
// ajoutées pour cette langue ; une extension sans aucune carte anglaise montre ses cartes dans leur langue d'origine.
const setPrints = memo(async (setCode, lang = 'en') => {
  // Une recherche en échec (trop de requêtes, réseau) fait échouer le chargement (« Réessayer ») : jamais une
  // extension affichée vide. Seule la recherche multilingue, en complément, peut manquer.
  const search = (q, multi) => fetchAllPages(`${BASE}/cards/search?q=${encodeURIComponent(q)}&order=set&unique=prints&include_extras=true&include_variations=true${multi ? '&include_multilingual=true' : ''}`);
  const english = await search(`e:${setCode}`, false);
  const sl = SCRYFALL_LANG[lang] || lang;
  if (lang === 'en' && english.length) return english;
  const own = english.length ? await search(`e:${setCode} lang:${sl}`, true).catch(() => []) : await search(`e:${setCode}`, true);
  const known = new Set(english.map((c) => c.collector_number));
  const extra = new Map();
  for (const c of own) {
    if (known.has(c.collector_number)) continue;
    const prev = extra.get(c.collector_number);
    if (!prev || (c.lang === sl && prev.lang !== sl)) extra.set(c.collector_number, c); // la langue choisie d'abord
  }
  if (!extra.size) return english;
  const num = (c) => parseInt(c.collector_number, 10) || 0;
  return [...english, ...extra.values()].sort((a, b) => num(a) - num(b) || a.collector_number.localeCompare(b.collector_number));
});

const adapter = {
  id: 'magic',
  name: 'Magic',
  tagline: 'Magic: The Gathering',
  color: '#C77D2B',
  languages: ['fr', 'en', 'de', 'it', 'es', 'ja', 'zh', 'ko'],
  source: { name: 'Scryfall', url: 'https://scryfall.com' },

  getSets: memo(async () => {
    const { data } = await getJSON(`${BASE}/sets`);
    return data
      .filter((s) => !s.digital && s.card_count > 0 && !EXCLUDED_TYPES.has(s.set_type))
      .sort((a, b) => (b.released_at || '').localeCompare(a.released_at || '')) // plus récente d'abord
      .map((s) => ({
        id: s.code,
        name: s.name,
        count: s.card_count,
        subtitle: `${s.code.toUpperCase()} · ${s.released_at ?? ''}`,
        date: s.released_at || '',
        // Symbole officiel de l'extension (SVG noir) : recoloré à l'affichage pour le fond sombre.
        logo: s.icon_svg_uri,
        logoTint: true,
        // Bloc (Ixalan, Innistrad…) ; les extensions sans bloc (il n'y en a plus depuis 2019) sont rangées par année.
        block: s.block ? { id: `b:${s.block_code || s.block}`, name: s.block } : s.released_at ? { id: `y:${s.released_at.slice(0, 4)}`, name: s.released_at.slice(0, 4) } : null,
      }));
  }),

  // Promos de l'extension (séries promo que Scryfall rattache à l'extension), ouvertes depuis leur propre série.
  getRelatedPromos: memo(async (setCode, lang) => {
    // (liste lue directement, pas la copie de l'écran des extensions gardée sur le téléphone)
    const { data } = await getJSON(`${BASE}/sets`);
    const children = (data || []).filter((s) => s.set_type === 'promo' && s.parent_set_code === setCode && !s.digital && s.card_count > 0).map((s) => ({ id: s.code }));
    const lists = await Promise.all(children.map(async (c) => (await adapter.getCards(c.id, lang).catch(() => [])).map((card) => ({ ...card, setId: c.id }))));
    return lists.flat();
  }),

  // Master set : chaque finition (normale, foil, etched) de chaque impression de l'extension.
  getVersions: memo(async (setCode, lang) => (await setPrints(setCode, lang)).flatMap((c) => versionsOfCard(summary(c, false), pricesOf(c)))),

  getCards: memo(async (setCode, lang) => (await setPrints(setCode, lang)).map((c) => summary(c, false))),

  // Nom tapé en anglais ou dans la langue des cartes (« Foudre ») : dans ce dernier cas, Scryfall ne trouve que les
  // impressions de cette langue ; on montre toutes les impressions (anglaises, celles qui ont un prix) des mêmes cartes.
  searchCards: memo(async (query, lang) => {
    const search = (q, more = '') => fetchAllPages(`${BASE}/cards/search?q=${encodeURIComponent(q)}&order=released&unique=prints${more}`, 2);
    const sl = SCRYFALL_LANG[lang] || lang;
    const [cards, local] = await Promise.all([
      search(query),
      !lang || lang === 'en' ? [] : getJSON(`${BASE}/cards/search?q=${encodeURIComponent(`${query} lang:${sl}`)}&unique=cards&include_multilingual=true`, { allowMissing: true })
        .then((page) => page?.data || []).catch(() => []),
    ]);
    const known = new Set(cards.map((c) => c.oracle_id));
    const ids = [...new Set(local.map((c) => c.oracle_id))].filter((id) => id && !known.has(id)).slice(0, 25);
    const translated = ids.length ? await search(ids.map((id) => `oracleid:${id}`).join(' or ')).catch(() => []) : [];
    return [...cards, ...translated].map((c) => summary(c, true));
  }),

  // Cartes lues d'avance par paquets de 75 (mise à jour des prix de la collection : une demande au lieu de 75).
  prefetch: async (ids) => {
    const missing = ids.filter((id) => !fullCards.has(id));
    for (let i = 0; i < missing.length; i += 75) {
      const page = await getJSON(`${BASE}/cards/collection`, { body: { identifiers: missing.slice(i, i + 75).map((id) => ({ id })) } });
      for (const c of page?.data || []) fullCards.set(c.id, c);
    }
  },

  getCard: memo(async (id, _setId, lang) => {
    const c = fullCards.get(id) ?? (await getJSON(`${BASE}/cards/${encodeURIComponent(id)}`));
    const local = lang !== 'en'
      ? await getJSON(`${BASE}/cards/${c.set}/${encodeURIComponent(c.collector_number)}/${SCRYFALL_LANG[lang] || lang}`, { allowMissing: true, maxAge: TRANSLATION_AGE }).catch(() => null)
      : null;
    const shown = local || c;
    const faces = shown.card_faces?.length ? shown.card_faces : [shown];
    const prices = pricesOf(c);

    const power = c.power != null ? c : (c.card_faces?.[0] ?? c);

    return {
      name: shown.printed_name || c.name,
      setId: c.set,
      setName: c.set_name,
      image: imageOf(shown, 'large') || imageOf(c, 'large') || imageOf(c),
      // Cartes double face (transformables, modales…) : la seconde face sert de verso dans la carte en 3D.
      back: shown.card_faces?.[1]?.image_uris?.large || c.card_faces?.[1]?.image_uris?.large || null,
      details: clean([
        ['set', `${c.set_name} (${c.set.toUpperCase()})`],
        ['number', c.collector_number],
        ['rarity', c.rarity],
        ['type', shown.printed_type_line || c.type_line],
        ['manaCost', faces.map((f) => f.mana_cost).filter(Boolean).join(' // ')],
        ['powerToughness', power.power != null ? `${power.power} / ${power.toughness}` : null],
        ['loyalty', c.loyalty],
        ['releaseDate', c.released_at],
        ['finishes', c.finishes?.join(', ')],
        ['illustrator', c.artist],
        ['legalFormats', Object.entries(c.legalities || {}).filter(([, v]) => v === 'legal').map(([k]) => k).join(', ')],
      ]),
      translateValues: ['rarity'],
      // Traitement spécial de l'impression (galaxy, surge, textured, gilded, etched…) : rendu de la carte en 3D.
      treatment: [...(c.promo_types || []), ...(c.frame_effects || []), ...(c.finishes || [])].join(' '),
      texts: faces
        .map((f) => ({
          title: faces.length > 1 ? f.printed_name || f.name : null,
          titleKey: faces.length > 1 ? null : 'text',
          body: [f.printed_text || f.oracle_text, f.flavor_text && `« ${f.flavor_text} »`].filter(Boolean).join('\n\n'),
        }))
        .filter((t) => t.body),
      prices,
      links: [
        { label: 'Scryfall', url: c.scryfall_uri },
        c.purchase_uris?.cardmarket && { label: 'Cardmarket', url: c.purchase_uris.cardmarket },
        c.purchase_uris?.tcgplayer && { label: 'TCGplayer', url: c.purchase_uris.tcgplayer },
      ].filter(Boolean),
    };
  }),

  // Onglet « Planeswalkers » : Jace, Chandra, Liliana… ; icône = illustration de l'impression la plus récente.
  charactersLabel: 'Planeswalkers',
  getCharacters: memo(async () =>
    (await planeswalkerList()).map(([name, image, count, others]) => ({ id: name, name, image, count: count + (others || 0) }))),
  // Toutes les impressions d'un planeswalker et des autres cartes à son nom, de la plus récente à la plus ancienne.
  getCharacterCards: memo(async (name) => {
    const q = encodeURIComponent(`((t:planeswalker t:"${name}") or ${planeswalkerNameQuery(name)}) game:paper`);
    const cards = await fetchAllPages(`${BASE}/cards/search?q=${q}&unique=prints&order=released&dir=desc`);
    return cards.map((c) => ({ ...summary(c, false), setId: c.set, subtitle: [c.set_name, c.released_at].filter(Boolean).join(' · ') }));
  }),
};

export default adapter;
