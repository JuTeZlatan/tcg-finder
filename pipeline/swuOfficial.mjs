// Base officielle de Star Wars: Unlimited (starwarsunlimited.com, publique) : nom, texte, image et verso de chaque
// version de carte, en anglais, français, allemand, italien et espagnol. L'ancienne adresse (admin.starwarsunlimited.com)
// a disparu le 19 décembre 2026 ; celle-ci est celle que le site lit lui-même.
// Les réponses sont lourdes (1 Mo pour 250 cartes) et changent peu : chaque extension lue est gardée dans
// swu/official/ (publié avec le reste) et n'est relue que si son nombre de cartes a changé, ou une fois par mois.
// Serveur en panne : ce qui est gardé sert encore, la collecte du jour n'est pas bloquée.
import { getJSON, htmlToText, previousJSON, sleep, writeJSON } from './lib.mjs';

const API = 'https://back.starwarsunlimited.com/api/card-database';
export const SWU_LANGS = ['en', 'fr', 'de', 'it', 'es'];
const PAGE = 250;
const MAX_AGE_DAYS = 30;
const REFRESH_PER_DAY = 8; // extensions relues chaque jour pour leur ancienneté (les autres attendent leur tour)
const today = () => new Date().toISOString().slice(0, 10);
const age = (date) => (Date.parse(today()) - Date.parse(date)) / 86400000;

// Les icônes du texte (« <i data-icon="cost_1"> ») deviennent {cost_1}, écrites en toutes lettres par `iconText`.
const textOf = (html) => htmlToText(String(html ?? '').replace(/<i\b[^>]*data-icon="([^"]+)"[^>]*>.*?<\/i>/g, '{$1}'));
const imageOf = (media) => {
  const url = media?.sizes?.w400?.url || media?.url;
  return url ? encodeURI(decodeURI(url)) : null;
};

const compact = (c) => ({
  n: Number(c.cardNumber),
  t: c.card?.title || null,
  s: c.card?.subtitle || null,
  x: [textOf(c.card?.abilityText_html), textOf(c.card?.reverse?.abilityText_html), textOf(c.card?.auxiliaryText_html)],
  i: imageOf(c.cardImage),
  b: imageOf(c.reverse?.cardImage),
  v: c.variantType?.slug || null,
  w: c.variantType?.name || null,
  y: c.card?.types?.[0]?.name || null,
  r: c.rarity?.name || null,
  u: c.url || null,
});

const pageUrl = (setId, lang, page, limit = PAGE) =>
  `${API}/cards?locale=${lang}&filters[printingType]=all&filters[sets]=${setId}&limit=${limit}&page=${page}`;

async function readSet(setId, lang) {
  const cards = [];
  let info = null;
  for (let page = 1; ; page++) {
    const d = await getJSON(pageUrl(setId, lang, page));
    const lists = Object.values(d || {}).filter((l) => Array.isArray(l?.docs));
    if (!lists.length) throw new Error(`réponse inattendue de la base officielle (${lang}, page ${page})`);
    for (const l of lists) for (const c of l.docs) {
      info ??= { code: c.set?.code, date: c.set?.releaseDate?.slice(0, 10) || null };
      if (c.cardNumber != null) cards.push(compact(c));
    }
    if (!lists.some((l) => l.hasNextPage)) break;
    await sleep(300);
  }
  return { info, cards };
}

// Extensions de la base officielle : [{ id, code, date, count, names: { langue: nom } }]. Le code n'est donné qu'avec
// une carte : repris de la veille, sinon lu sur la première carte de l'extension.
export async function officialSets() {
  const previous = (await previousJSON('swu/official/sets.json')) || [];
  const known = new Map(previous.map((s) => [s.id, s]));
  const sets = new Map();
  for (const lang of SWU_LANGS) {
    const d = await getJSON(`${API}/filters?locale=${lang}`);
    if (!Array.isArray(d?.sets)) throw new Error(`réponse inattendue de la base officielle (extensions, ${lang})`);
    for (const s of d.sets) {
      const old = known.get(s.id);
      if (!sets.has(s.id)) sets.set(s.id, { id: s.id, code: old?.code || null, date: old?.date || null, count: s.count, names: {} });
      sets.get(s.id).names[lang] = s.label;
    }
    await sleep(150);
  }
  for (const s of sets.values()) {
    if (s.code) continue;
    const d = await getJSON(pageUrl(s.id, 'en', 1, 1));
    const c = Object.values(d || {}).flatMap((l) => l?.docs || [])[0];
    Object.assign(s, { code: c?.set?.code || null, date: c?.set?.releaseDate?.slice(0, 10) || null });
    await sleep(150);
  }
  return [...sets.values()].filter((s) => s.code);
}

// Toute la base : { sets, cards: Map « langue|code » → cartes }. Ce qui manque encore (serveur en panne, première
// lecture interrompue) est simplement absent, et relu le lendemain.
export async function loadOfficial(outDir) {
  const previous = (await previousJSON('swu/official/sets.json')) || [];
  let sets;
  let down = false;
  try {
    sets = await officialSets();
  } catch (e) {
    down = true;
    sets = previous;
    console.error(`✗ swu : base officielle indisponible (${e.message}) ; ${sets.length} extensions gardées de la dernière lecture`);
  }
  const cards = new Map();
  let read = 0;
  let refreshed = 0;
  for (const s of sets) {
    for (const lang of SWU_LANGS) {
      const file = `swu/official/${s.code}-${lang}.json`;
      const kept = await previousJSON(file);
      let data = kept;
      const changed = !kept || kept.count !== s.count;
      const old = !changed && age(kept.at) > MAX_AGE_DAYS && refreshed < REFRESH_PER_DAY;
      if (!down && (changed || old)) {
        try {
          const { cards: list } = await readSet(s.id, lang);
          data = { at: today(), count: s.count, cards: list };
          read++;
          if (old) refreshed++;
        } catch (e) {
          console.error(`✗ swu/${lang} : ${s.names.en} non lue (${e.message})${kept ? ', dernière lecture gardée' : ''}`);
        }
      }
      if (!data) continue;
      cards.set(`${lang}|${s.code}`, data.cards);
      await writeJSON(`${outDir}/${file}`, data);
    }
  }
  if (sets.length) await writeJSON(`${outDir}/swu/official/sets.json`, sets);
  console.log(`  swu : base officielle, ${sets.length} extensions, ${read} lecture(s) aujourd'hui`);
  return { sets, cards };
}
