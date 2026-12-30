// Jeux servis par le script de collecte (pipeline/) :
// données du jour publiées en ligne (EXPO_PUBLIC_DATA_URL, GitHub Pages), gardées sur le téléphone, avec repli
// sur les données intégrées à l'appli au moment de la compilation (assets/data) — voir ./dataSource.js.
import { memo } from './http';
import { loadBundled } from './bundledData';
import { loadData } from './dataSource';
import { versionsOfCard } from '../lib/masterSet';
import { mainPrefix, parseNumber, sortByNumber } from '../lib/cardOrder';
import { historyFile } from '../lib/priceHistory';
import { decodeHistory } from '../lib/historyCodec';
import { childSetsOf } from '../lib/relatedSets';
import { iconKey } from '../lib/iconKey';
import { compareText } from '../lib/compare';
import { characterLinker, groupKey } from '../lib/characterLinks';

const fileId = (id) => String(id).replace(/[^A-Za-z0-9._-]/g, '_');

// Caractéristiques d'une carte pour les tris et filtres d'une extension (src/lib/cardFilters.js) : rareté, type et
// couleur, sous les noms qu'emploie chaque jeu (encre Lorcana, domaine Riftbound, aspect Star Wars…).
const FACET_KEYS = {
  rarity: ['rarity', 'Rarity'],
  type: ['type', 'Card Type'],
  color: ['color', 'ink', 'Domain', 'domain', 'Aspect', 'group'],
};
const pickDetail = (details, keys) => keys.map((k) => details?.find(([key]) => key === k)?.[1]).find((v) => v != null && v !== '' && v !== 'None');
export const facetsOf = (details) => Object.fromEntries(Object.entries(FACET_KEYS).map(([f, keys]) => [f, pickDetail(details, keys) ?? null]));

export function createStaticTcg(meta) {

  const path = (lang, p) => `${meta.id}/${lang}/${p}`;
  // (extension sans code : « · 2026-11-06 » → « 2026-11-06 »)
  const loadSets = memo(async (lang) => (await loadData(path(lang, 'sets.json'), () => loadBundled(meta.id, lang).then((d) => d.sets)))
    .map((s) => (/^\s*·/.test(s.subtitle || '') ? { ...s, subtitle: s.subtitle.replace(/^[\s·]+/, '') } : s)));

  // Cartes d'une extension, rangées par numéro (les fichiers suivent l'ordre des sources, pas toujours celui-là).
  const loadSet = memo(async (setId, lang) => sortByNumber(
    await loadData(path(lang, `sets/${fileId(setId)}.json`), () => loadBundled(meta.id, lang).then((d) => d.cards[setId] || [])),
    (c) => c.number,
    setId,
  ));

  const loadHistory = memo((setId, lang) => loadData(historyFile(`${meta.id}/${lang}`, setId), async () => null).then(decodeHistory).catch(() => null));

  // Lignes [id, nom, extension, numéro, image, nom anglais officiel si le nom est traduit]
  const loadSearch = memo(async (lang) => {
    return loadData(path(lang, 'search.json'), async () => {
      const d = await loadBundled(meta.id, lang);
      return Object.entries(d.cards).flatMap(([setId, cards]) => cards.map((c) => [c.id, c.name, setId, c.number ?? '', c.thumb || c.image, c.nameEn ?? '']));
    });
  });

  const self = {
    ...meta,
    languages: meta.languages || ['fr', 'en'],

    getSets: loadSets,

    // Promos et cartes d'événement de l'extension (séries à part : « … Release Event Cards », « … Weekly Play Promos »,
    // src/lib/relatedSets.js), chacune ouverte et ajoutée depuis sa propre série (setId de chaque carte).
    getRelatedPromos: memo(async (setId, lang) => {
      const children = childSetsOf(await loadSets(lang).catch(() => []), setId);
      const lists = await Promise.all(children.map(async (c) => (await self.getCards(c.id, lang).catch(() => [])).map((card) => ({ ...card, setId: c.id }))));
      return lists.flat();
    }),

    // Historique des prix d'une carte (null tant qu'il n'y en a pas).
    // `finish` : version choisie (foil, reverse…) ; sans historique propre, celui de la carte normale (`base: true`).
    getPriceHistory: async (cardId, setId, lang, finish = null) => {
      const h = await loadHistory(setId, lang);
      if (finish && h?.cards?.[`${cardId}|${finish}`]) return { days: h.days, fx: h.fx, points: h.cards[`${cardId}|${finish}`] };
      return h?.cards?.[cardId] ? { days: h.days, fx: h.fx, points: h.cards[cardId], base: !!finish } : null;
    },

    // Master set : chaque version de chaque carte de l'extension.
    getVersions: memo(async (setId, lang) =>
      (await loadSet(setId, lang)).flatMap((c) =>
        versionsOfCard({ id: c.id, name: c.name, number: c.number, image: c.thumb || c.image, prices: c.prices, facets: facetsOf(c.details) }, c.prices)),
    ),

    // Prix et caractéristiques joints : tris et filtres de l'extension sans charger chaque fiche.
    getCards: memo(async (setId, lang) =>
      (await loadSet(setId, lang)).map((c) => ({
        id: c.id, name: c.name, number: c.number, subtitle: c.subtitle, image: c.thumb || c.image,
        prices: c.prices, facets: facetsOf(c.details),
      })),
    ),

    searchCards: memo(async (query, lang) => {
      const q = query.trim().toLowerCase();
      const rows = await loadSearch(lang);
      return rows
        .filter(([, name, , number, , nameEn]) => name.toLowerCase().includes(q) || nameEn?.toLowerCase().includes(q) || String(number).toLowerCase() === q)
        .slice(0, 200)
        .map(([id, name, setId, number, image]) => ({ id, name, number, subtitle: setId, image, setId }));
    }),

    // Recherche par critères (utilisée par le scanner) : test(row) avec row = { id, name, setId, number }.
    findCards: async (test, lang) =>
      (await loadSearch(lang))
        .map(([id, name, setId, number, image]) => ({ id, name, setId, number: String(number), image, subtitle: setId }))
        .filter(test),

    getCard: memo(async (id, setId, lang) => {
      const card = (await loadSet(setId, lang)).find((c) => c.id === id);
      if (!card) throw new Error('Carte introuvable');
      const set = (await loadSets(lang)).find((s) => s.id === setId);
      return { ...card, setId, setName: set?.name };
    }),

    ...(meta.characters ? characterMethods(meta.characters, loadSets, loadSet, (p, compute) => loadData(path(...p), compute)) : {}),
  };
  return self;
}

// Onglet « personnages » d'un jeu collecté (One Piece, Lorcana, Riftbound, Dragon Ball) : calculé sur les cartes
// intégrées. `of(card)` donne le personnage d'une carte (ou null) ; `keyLang` : langue des noms qui servent à
// regrouper quand ceux de la langue choisie ne le permettent pas (Riftbound en chinois : noms anglais).
// Une carte peut aussi être rangée avec d'autres personnages que celui de son nom (src/lib/characterLinks.js) :
// `officialOf(card)` : noms donnés par le jeu lui-même (étiquettes Riftbound, champ « Character » de Dragon Ball) ;
// `links` : réglages de la recherche de noms dans les titres ; `titled(card)` : la carte est celle d'un vrai personnage.

// Extensions qui regroupent des cartes sorties sur des années (promos, tournois, juges, jeu organisé).
const UMBRELLA = /promo|judge|organized play|tournament cards/i;
const isUmbrella = (s) => UMBRELLA.test(s.name || '') && !/release event/i.test(s.name || '');
// N° de produit TCGplayer d'une carte (« tcg723038 » ou « 191783 »), sinon null.
const productId = (c) => {
  const m = String(c.id).match(/^(?:tcg)?(\d{5,})$/);
  return m ? Number(m[1]) : null;
};

// Type d'une carte (« Event », « LIEU », « Objet »…) → groupe de cartes non-personnages, pour qu'aucune carte ne manque
// à l'onglet des personnages. Libellés en français (traduits à l'affichage).
const TYPE_GROUPS = [
  [/event|évén|evén|événement|イベント|ereignis|evento/i, 'Événements'],
  [/stage|location|lieu|battlefield|ステージ|^ort$|luogo/i, 'Lieux et terrains'],
  [/item|objet|gear|attachment|upgrade|equipment|gegenstand|oggetto/i, 'Objets et équipements'],
  [/action|spell|program|sort|aktion|azione/i, 'Actions et sorts'],
  [/^base$/i, 'Bases'],
  [/\brunes?\b/i, 'Runes'],
  [/mission/i, 'Missions'],
  [/extra/i, 'Cartes Extra'],
  [/token|jeton/i, 'Jetons'],
  [/energy|énergie/i, 'Énergies'],
];
const OTHER_GROUP = 'Autres cartes';
const withoutTag = (name) => String(name).replace(/\s*\(.*$/, '').trim();
const typeOfCard = (c) => String(c.details?.find(([k]) => k === 'type' || k === 'Card Type')?.[1] || '');
const typeGroup = (type) => (type && TYPE_GROUPS.find(([re]) => re.test(type))?.[1]) || OTHER_GROUP;

// Fichier d'un personnage préparé par la collecte : nom court et stable (les ids peuvent être en japonais, en chinois…).
export const characterFile = (id) => `characters/${iconKey(id)}.json`;

// Lecture de toutes les extensions, 8 à la fois (une à une, l'ouverture d'un personnage attendait chaque fichier).
async function loadAll(sets, lang, loadSet) {
  const out = new Array(sets.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(8, sets.length) }, async () => {
    while (next < sets.length) {
      const i = next++;
      out[i] = await loadSet(sets[i].id, lang);
    }
  }));
  return out;
}

// `loadPublished([lang, fichier], calcul)` : liste des personnages et cartes de chacun, préparées chaque jour par la
// collecte (pipeline/characters.mjs, avec ce même code) : un seul petit fichier à lire au lieu de toutes les
// extensions. Fichier absent ou hors ligne : calcul sur l'appareil, comme avant.
function characterMethods({ label, of, keyLang, resolveSuffix, officialOf, links, titled = (c) => / - |, /.test(c.name) }, loadSets, loadSet, loadPublished) {
  // Toutes les cartes de toutes les extensions, avec leur personnage, de la plus récente à la plus ancienne.
  const allCards = memo(async (lang) => {
    const sets = [...(await loadSets(lang))].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
    // Langue de référence (noms anglais communs à toutes les langues) : rangement complet de cette langue, par carte.
    const keyById = keyLang && keyLang !== lang
      ? new Map((await allCards(keyLang)).map((x) => [x.card.id, x]))
      : null;
    const out = [];
    // Repères de dates pour les cartes des extensions « fourre-tout » (promos, tournois…), datées de leur première
    // sortie (ou d'une mise à jour TCGplayer) alors que leurs cartes s'étalent sur des années :
    // date de l'extension dont la carte porte le code (« OP06-022 » → OP06), sinon n° de produit TCGplayer
    // (attribué dans l'ordre de création) comparé au premier n° de chaque extension.
    const prefixDate = new Map();
    const productStarts = [];
    const totalDates = new Map(); // nombre de cartes → dates des extensions de cette taille
    const pending = []; // cartes non rattachées à un personnage au premier passage
    const bySet = await loadAll(sets, lang, loadSet);
    for (const [si, s] of sets.entries()) {
      const cards = bySet[si];
      // Cartes sans type (ajoutées depuis TCGplayer, versions alternatives) : type de la carte de même numéro.
      const typed = new Map();
      for (const c of cards) if (typeOfCard(c) && !typed.has(c.number)) typed.set(c.number, c);
      for (const c of cards) {
        const sibling = !typeOfCard(c) ? typed.get(c.number) : null;
        const type = typeOfCard(c) || (sibling ? typeOfCard(sibling) : '');
        const ref = keyById?.get(c.id);
        if (ref) {
          out.push({ key: ref.key, group: ref.group, also: ref.also, card: c, set: s, date: s.date || '', type });
          continue;
        }
        const key = keyById ? null : of(c) || (sibling ? of({ ...c, details: sibling.details }) : null);
        const x = { key, card: c, set: s, date: s.date || '', type };
        if (key) out.push(x);
        else pending.push(x);
      }
      if (isUmbrella(s) || !s.date) continue;
      if (s.count) totalDates.set(s.count, [...(totalDates.get(s.count) || []), s.date]);
      const prefix = mainPrefix(cards.map((c) => c.number), s.id);
      if (prefix && !(prefixDate.get(prefix) <= s.date)) prefixDate.set(prefix, s.date);
      // repère fiable seulement si l'extension vient surtout de TCGplayer (sinon n° ajoutés après coup, dans le désordre)
      const ids = cards.map(productId).filter(Boolean);
      if (ids.length >= 10 && ids.length >= cards.length / 2) productStarts.push([Math.min(...ids), s.date]);
    }
    // Cartes restantes : nom d'un personnage connu (« Nico Robin » sans type), sinon groupe de leur type
    // (Événements, Lieux…), sinon « Autres cartes » : aucune carte ne manque à l'onglet.
    const known = new Map(out.filter((x) => !x.group).map((x) => [groupKey(x.key), x.key]));
    for (const x of pending) {
      const byName = !x.type ? known.get(groupKey(withoutTag(x.card.name))) : null;
      if (byName) out.push({ ...x, key: byName });
      // sans type : le nom peut suffire (« Energy Marker (E-02) » → Énergies)
      else out.push({ ...x, key: typeGroup(x.type || withoutTag(x.card.name)), group: true });
    }
    productStarts.sort((a, b) => a[0] - b[0]);
    let latest = '';
    for (const p of productStarts) p[1] = latest = p[1] > latest ? p[1] : latest; // date atteinte à ce n° de produit
    for (const x of out) {
      if (!isUmbrella(x.set)) continue;
      const byCode = prefixDate.get(parseNumber(x.card.number)?.prefix);
      const id = productId(x.card);
      const byProduct = id ? productStarts.filter(([start]) => start <= id).pop()?.[1] : null;
      // total imprimé (« PR-066/298 ») d'une seule extension de cette taille : sortie avec elle
      const total = Number(String(x.card.number || '').match(/\/\s*(\d+)\s*$/)?.[1]);
      const byTotal = totalDates.get(total)?.length === 1 ? totalDates.get(total)[0] : null;
      x.date = byCode || byProduct || byTotal || x.date;
    }
    out.sort((a, b) => b.date.localeCompare(a.date)); // tri stable : à date égale, ordre des extensions et des numéros
    // Noms « Titre + Nom » sans séparateur (vieilles cartes Dragon Ball : « Abrupt Breakthrough Son Goku ») :
    // rattachés au nom connu le plus long qui les termine (« Son Goku »), s'il existe.
    // Noms de référence : ceux portés par au moins 3 cartes (« Son Goku », « Vegeta »…), du plus long au plus court.
    if (resolveSuffix) {
      const counts = new Map();
      for (const x of out) counts.set(x.key, (counts.get(x.key) || 0) + 1);
      // Le plus court d'au moins deux mots d'abord (« Ultra Instinct Son Goku » → « Son Goku »), puis un mot seul.
      const known = [...counts].filter(([k, n]) => n >= 3 && !out.find((x) => x.key === k)?.group).map(([k]) => k)
        .sort((a, b) => (b.includes(' ') - a.includes(' ')) || a.length - b.length);
      const knownSet = new Set(known);
      for (const x of out) {
        if (x.group) continue;
        if (knownSet.has(x.key) && x.key.split(' ').length === 2) continue; // vrai nom (« Son Goku », « Goku Black »)
        const match = known.find((k) => k !== x.key && x.key.endsWith(` ${k}`));
        if (match) x.key = match;
      }
    }
    await linkCharacters(out, lang, !!keyById);
    return out;
  });

  // Autres personnages de chaque carte (x.also), en plus de celui sous lequel elle est rangée. Les titres et les
  // étiquettes se lisent en anglais : dans une autre langue, ceux de la même carte anglaise.
  async function linkCharacters(out, lang, done) {
    if (done) return; // rangement de la langue de référence déjà repris, liens compris
    const people = new Map();
    for (const x of out) {
      if (x.group) continue;
      const id = groupKey(x.key);
      if (!people.has(id)) people.set(id, { key: x.key, name: x.key, count: 0, titled: false });
      const p = people.get(id);
      p.count++;
      p.titled ||= titled(x.card);
    }
    const english = lang === 'en' ? null : await allCards('en').catch(() => null);
    // Personnage anglais → le même dans cette langue (celui de la plupart des cartes communes).
    const enById = new Map((english || []).map((x) => [x.card.id, x]));
    const local = new Map();
    for (const x of out) {
      const en = enById.get(x.card.id);
      if (!en || en.group || x.group) continue;
      const k = groupKey(en.key);
      if (!local.has(k)) local.set(k, new Map());
      local.get(k).set(x.key, (local.get(k).get(x.key) || 0) + 1);
    }
    const localKey = (key) => [...(local.get(groupKey(key)) || [])].sort((a, b) => b[1] - a[1])[0]?.[0];
    const link = characterLinker([...people.values()], links);
    const official = new Map(); // titre → noms officiels (même carte rééditée, dont la fiche n'a pas l'étiquette)
    for (const x of out) if (officialOf && officialOf(x.card).length) official.set(groupKey(withoutTag(x.card.name)), officialOf(x.card));
    for (const x of out) {
      const en = enById.get(x.card.id);
      const own = groupKey(x.group ? '' : x.key);
      const name = withoutTag(x.card.name);
      const names = officialOf ? official.get(groupKey(name)) || [] : [];
      const found = [
        ...(en?.also || []).map(localKey),
        // (titres d'une autre langue : seulement les cartes à deux personnages)
        ...(x.group && english ? [] : link(x.group || resolveSuffix ? name : name.split(' - ')[0], { character: !x.group, official: names })),
      ].filter(Boolean);
      const also = [...new Map(found.map((k) => [groupKey(k), k])).entries()].filter(([k]) => k !== own).map(([, k]) => k);
      if (also.length) x.also = also;
    }
  }

  const allCharacterCards = memo((lang) => computeCharacterCards(lang));

  return {
    charactersLabel: label,
    // [{ id, name, image, count }] par ordre alphabétique ; image : carte la plus récente du personnage.
    precomputedCharacters: true,
    getCharacters: memo((lang) => loadPublished([lang, 'characters.json'], () => computeCharacters(lang))),
    // Toutes les cartes d'un personnage, de la plus récente à la plus ancienne.
    getCharacterCards: memo(async (id, lang) => {
      const file = await loadPublished([lang, characterFile(id)], async () => null).catch(() => null);
      return file?.id === id && Array.isArray(file.cards) ? file.cards : (await allCharacterCards(lang)).get(id) || [];
    }),
    computeCharacters,
    computeCharacterCards: allCharacterCards,
  };

  async function computeCharacters(lang) {
    const groups = new Map();
    const all = await allCards(lang);
    for (const { key, card, group } of all) {
      const id = charIdOf(key, group);
      if (!groups.has(id)) groups.set(id, { id, image: card.thumb || card.image, count: 0, spellings: new Map(), group: !!group });
      const g = groups.get(id);
      g.count++;
      g.spellings.set(key, (g.spellings.get(key) || 0) + 1);
    }
    // (après toutes les cartes à leur nom : l'image d'un personnage est toujours l'une des siennes)
    for (const { also } of all) for (const key of also || []) if (groups.has(groupKey(key))) groups.get(groupKey(key)).count++;
    // Nom affiché : l'orthographe la plus fréquente (« Monkey D. Luffy » plutôt que « Monkey.D.Luffy »).
    // Groupes de types (Événements, Lieux…) : après les personnages.
    return [...groups.values()]
      .map(({ spellings, ...g }) => ({ ...g, name: [...spellings].sort((a, b) => b[1] - a[1])[0][0] }))
      .sort((a, b) => (a.group - b.group) || compareText(a.name, b.name));
  }

  // Cartes de chaque personnage (id → cartes, de la plus récente à la plus ancienne), en un seul passage.
  async function computeCharacterCards(lang) {
    const byChar = new Map();
    for (const { key, group, also, card: c, set: s, date } of await allCards(lang)) {
      const row = {
        id: c.id, name: c.name, number: c.number, image: c.thumb || c.image, setId: s.id,
        subtitle: [s.name, date].filter(Boolean).join(' · '),
        prices: c.prices, facets: facetsOf(c.details),
      };
      for (const id of [charIdOf(key, group), ...(also || []).map((k) => groupKey(k))]) {
        if (!byChar.has(id)) byChar.set(id, []);
        byChar.get(id).push(row);
      }
    }
    return byChar;
  }
}

const charIdOf = (key, group) => (group ? `group-${groupKey(key)}` : groupKey(key));
