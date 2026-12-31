// Star Wars: Unlimited. Anglais : catalogue et prix TCGplayer (via TCGCSV), prix Cardmarket (jeu 21).
// Français, allemand, italien, espagnol : base officielle (starwarsunlimited.com, publique, voir swuOfficial.mjs) :
// noms, textes et images des cartes, reliés aux cartes anglaises par extension + numéro, nom anglais vérifié (mêmes
// prix : une carte, plusieurs langues). Pas de version japonaise, chinoise ni coréenne publiée.
// Les prix viennent toujours de la collecte du jour : si la base officielle est en panne, seuls les noms, textes et
// images traduits sont repris de la publication précédente.
import { readFile } from 'node:fs/promises';
import { normName, writeTcg, clean, fileId, previousJSON, similarity, writeJSON } from './lib.mjs';
import { buildTcgcsvGame } from './tcgcsvGame.mjs';
import { loadOfficial } from './swuOfficial.mjs';
import { decodeHistory, encodeHistory } from '../src/lib/historyCodec.js';

const SITE = 'https://www.starwarsunlimited.com';
const LOCALES = ['fr', 'de', 'it', 'es'];

// « Security Complex // Experience Token » et mentions entre parenthèses retirées : clé de nom commune.
const baseName = (s) => normName(String(s).replace(/\s*\/\/.*$/, '').replace(/\s*\([^)]*\)/g, ''));
const cmUrl = (name) => `https://www.cardmarket.com/fr/StarWarsUnlimited/Products/Search?searchString=${encodeURIComponent(name.replace(/\s*\([^)]*\)/g, ''))}`;
// Restes de mise en page dans certains titres (« Boss D'Otoh Gunga <Return> », marque invisible) retirés.
const tidy = (s) => String(s).replace(/<[^>]*>/g, ' ').replace(/[\uFEFF\u200B]/g, '').replace(/\s+/g, ' ').trim()
  .replace(/(?<=\p{Ll})[À-ÖØ-Þ](?=\p{Ll})/gu, (x) => x.toLowerCase()); // (« DorfÄlteste » dans la base allemande)
const fullName = (c) => `${tidy(c.t)}${c.s ? ` - ${tidy(c.s)}` : ''}`;
const versionTag = (name) => name.match(/\s*\([^)]*\)\s*$/)?.[0] || '';
// Numéro de base d'une carte TCGplayer : « 019/252 » → 19, « 19/264 // T01 » → 19, « 285 » → 285.
const baseNumber = (number) => parseInt(String(number || '').split('//')[0], 10) || null;
// (TCGplayer écrit parfois autrement : « K-2S0 » pour « K-2SO »)
const sameName = (a, b) => a === b || similarity(a, b) >= 0.8;

// ---------- Icônes des textes, écrites en toutes lettres ----------
const WORDS = {
  en: { cost: ['resource', 'resources'], exhaust: 'Exhaust', vigilance: 'Vigilance', command: 'Command', aggression: 'Aggression', cunning: 'Cunning', heroism: 'Heroism', villainy: 'Villainy' },
  fr: { cost: ['ressource', 'ressources'], exhaust: 'Inclinez', vigilance: 'Vigilance', command: 'Commandement', aggression: 'Agressivité', cunning: 'Ruse', heroism: 'Héroïsme', villainy: 'Infâmie' },
  de: { cost: ['Ressource', 'Ressourcen'], exhaust: 'Erschöpfe', vigilance: 'Wachsamkeit', command: 'Kommando', aggression: 'Aggression', cunning: 'Raffinesse', heroism: 'Heldentum', villainy: 'Niedertracht' },
  it: { cost: ['risorsa', 'risorse'], exhaust: 'Esaurire', vigilance: 'Vigilanza', command: 'Autorità', aggression: 'Offensiva', cunning: 'Astuzia', heroism: 'Eroismo', villainy: 'Malvagità' },
  es: { cost: ['recurso', 'recursos'], exhaust: 'Agota', vigilance: 'Vigilancia', command: 'Mando', aggression: 'Agresividad', cunning: 'Astucia', heroism: 'Heroísmo', villainy: 'Maldad' },
};
export function iconText(text, lang) {
  const words = WORDS[lang];
  return text
    .replace(/\{([^}]+)\}/g, (_, icon) => {
      const cost = icon.match(/^cost_(\w+)$/)?.[1];
      if (cost) return ` ${cost.toUpperCase()} ${words.cost[cost === '1' || cost === '0' ? 0 : 1]} `;
      return ` ${words[icon] || icon.replace(/_/g, ' ')} `;
    })
    .replace(/ {2,}/g, ' ').replace(/([[(]) /g, '$1').replace(/ ([\],.)])/g, '$1').trim();
}
const textsOf = (c, lang) => ['effect', 'deploy', 'epic'].map((titleKey, i) => ({ titleKey, body: iconText(c.x[i] || '', lang) })).filter((t) => t.body);

// ---------- Rapprochement ----------
// Extension officielle d'une extension TCGplayer : même code (« P26-2 » → P26, « JTL-WPP » → JTLWP), sinon même nom.
function officialSetOf(set, officialSets) {
  const code = String(set.id).replace(/-\d+$/, '');
  const weekly = code.replace(/-?WPP$/, 'WP');
  return officialSets.find((o) => o.code === code) || officialSets.find((o) => o.code === weekly)
    || officialSets.find((o) => normName(o.names.en) === normName(set.name).replace(/ promos?$/, '')) || null;
}

// Version officielle : identifiant propre à chaque version, le même dans toutes les langues. Le numéro ne suffit pas :
// dans les premières extensions, cartes et promos (tournois, avant-première, Weekly Play…) ont les mêmes numéros.
const idOf = (c) => c.u?.match(/printing=(\w+)/)?.[1] || null;
const slug = (s) => normName(s).replace(/ /g, '-');
const MAIN = ['standard', 'standard-foil', 'hyperspace', 'hyperspace-foil', 'showcase'];

// Pour chaque carte TCGplayer : l'identifiant de sa version officielle, et si le numéro est bien le sien (`exact` :
// l'image et le verso officiels sont alors ceux de cette version). Numéro au nom différent (jeton « 1 » contre carte
// « 1 ») ou extension sans équivalent (promos des tournois) : même titre et même sous-titre, nom et texte seulement.
function matchCards(sets, official) {
  const en = (code) => official.cards.get(`en|${code}`) || [];
  // Parmi plusieurs versions du même nom : celle de la mention « (Showcase) », sinon la version courante.
  const pick = (list, name) => {
    const tag = slug(versionTag(name));
    const rank = (c) => (c.v === tag ? -1 : MAIN.includes(c.v) ? MAIN.indexOf(c.v) : MAIN.length);
    return list.reduce((a, b) => (rank(b) < rank(a) ? b : a));
  };
  const byName = new Map();
  for (const s of official.sets) for (const c of en(s.code)) {
    if (!c.t || !idOf(c)) continue;
    const key = normName(fullName(c));
    if (!byName.has(key)) byName.set(key, []);
    byName.get(key).push(c);
  }
  const matches = new Map();
  const setMatches = new Map();
  for (const set of sets) {
    const o = officialSetOf(set, official.sets);
    const byNumber = new Map();
    for (const c of o ? en(o.code) : []) byNumber.set(c.n, [...(byNumber.get(c.n) || []), c]);
    let numbered = 0;
    let good = 0;
    for (const card of set.cards) {
      const name = baseName(card.name);
      const list = byNumber.get(baseNumber(card.number)) || [];
      if (list.length) numbered++;
      const same = list.filter((c) => c.t && idOf(c) && sameName(normName(fullName(c)), name));
      if (same.length) {
        good++;
        matches.set(card.id, { id: idOf(pick(same, card.name)), exact: true });
      } else if (byName.has(name)) matches.set(card.id, { id: idOf(pick(byName.get(name), card.name)), exact: false });
    }
    if (o) setMatches.set(set.id, { official: o, sure: numbered > 0 && good / numbered >= 0.8, numbered, good, unique: [...byNumber.values()].every((l) => l.length === 1) });
  }
  return { matches, setMatches };
}

// Cartes officielles absentes de TCGplayer (ex. versions Hyperspace pas encore listées) : ajoutées à leur extension,
// sans prix, pour que chaque extension soit complète. Seulement si les numéros des deux listes concordent. Extension
// officielle répartie en plusieurs chez TCGplayer (promos 2026 : tournois régionaux, Galactic Championship) : chaque
// carte va, une seule fois, avec celles de la même mention (« GC Top 8 » avec les « GC »).
const VARIANT = (c) => (!c.v || c.v === 'standard' ? '' : c.w || c.v.split('-').map((w) => (/^[a-z]{2}$/.test(w) ? w.toUpperCase() : w[0].toUpperCase() + w.slice(1))).join(' '));
function addOfficialMissing(sets, official, matches, setMatches) {
  let added = 0;
  const groups = new Map();
  for (const set of sets) {
    const m = setMatches.get(set.id);
    if (!m?.sure) continue;
    if (!groups.has(m.official.code)) groups.set(m.official.code, []);
    groups.get(m.official.code).push(set);
  }
  for (const [code, group] of groups) {
    const list = official.cards.get(`en|${code}`) || [];
    const family = (c) => String(c.v || '').split('-')[0];
    const familyOf = new Map(list.map((c) => [idOf(c), family(c)]));
    const homes = new Map(); // mention → { extension: nombre de cartes }
    for (const s of group) for (const c of s.cards) {
      const m = matches.get(c.id);
      if (!m?.exact) continue;
      const k = familyOf.get(m.id);
      if (!homes.has(k)) homes.set(k, new Map());
      homes.get(k).set(s, (homes.get(k).get(s) || 0) + 1);
    }
    const homeOf = (c) => [...(homes.get(family(c)) || [])].sort((a, b) => b[1] - a[1])[0]?.[0] || group[0];
    const all = group.flatMap((s) => s.cards);
    const matched = new Set(all.map((c) => matches.get(c.id)).filter((m) => m?.exact).map((m) => m.id));
    const present = new Set(all.map((c) => baseNumber(c.number)).filter(Boolean));
    const totalOf = new Map(group.map((s) => [s, Math.max(0, ...s.cards.map((c) => parseInt(String(c.number).split('//')[0].split('/')[1], 10)).filter(Boolean)) || null]));
    for (const c of list) {
      if (!c.t || matched.has(idOf(c))) continue;
      // Numéro déjà pris par une autre carte : seulement si la base officielle ne répète pas ses numéros (sinon c'est
      // une promo du même numéro, rangée ailleurs chez TCGplayer).
      if (present.has(c.n) && !setMatches.get(group[0].id).unique) continue;
      // Même carte chez TCGplayer, au titre écrit autrement.
      if (all.some((x) => baseNumber(x.number) === c.n && (baseName(x.name).startsWith(normName(tidy(c.t))) || similarity(baseName(x.name), normName(fullName(c))) >= 0.6))) continue;
      present.add(c.n);
      const variant = VARIANT(c);
      const set = homeOf(c);
      const total = totalOf.get(set);
      set.cards.push({
        id: `swu-${code}-${c.n}`,
        name: `${fullName(c)}${variant ? ` (${variant})` : ''}`,
        number: total && c.n <= total ? `${String(c.n).padStart(3, '0')}/${total}` : String(c.n),
        image: c.i, thumb: c.i, ...(c.b ? { back: c.b } : {}),
        details: clean([['set', set.name], ['number', String(c.n)], ['type', c.y], ['rarity', c.r]]),
        texts: textsOf(c, 'en'),
        prices: [],
        links: [{ label: 'Star Wars: Unlimited', url: c.u ? `${SITE}${c.u}` : `${SITE}/cards` }],
      });
      matches.set(`swu-${code}-${c.n}`, { id: idOf(c), exact: true });
      added++;
    }
    for (const s of group) s.cards.sort((a, b) => (baseNumber(a.number) || 0) - (baseNumber(b.number) || 0));
  }
  if (added) console.log(`  swu/en : ${added} carte(s) de la base officielle absentes de TCGplayer ajoutées`);
  return added;
}

// Fiches d'une langue : nom et texte de chaque version. Deux défauts de la base officielle sont rattrapés avec ses
// propres données : promo laissée en anglais alors que la même carte est traduite dans une autre version ; titre d'un
// autre personnage (« Chancellor Palpatine » nommé « Darth Sidious ») quand ses autres cartes portent le bon.
function translator(official, record) {
  const versions = new Map(); // nom anglais complet → identifiants
  for (const s of official.sets) for (const c of official.cards.get(`en|${s.code}`) || []) {
    const key = fullName(c);
    if (c.t && idOf(c)) versions.set(key, [...(versions.get(key) || []), idOf(c)]);
  }
  const most = (counts) => [...counts].sort((a, b) => b[1] - a[1])[0][0];
  const add = (map, a, b) => { if (!map.has(a)) map.set(a, new Map()); map.get(a).set(b, (map.get(a).get(b) || 0) + 1); };
  const titles = new Map(); // langue → { byEnglish, byLocal }
  const titlesOf = (lang) => {
    if (!titles.has(lang)) {
      const byEnglish = new Map();
      const byLocal = new Map();
      for (const ids of versions.values()) for (const id of ids) {
        const [e, f] = [record('en', { id }), record(lang, { id })];
        if (f?.t) { add(byEnglish, tidy(e.t), tidy(f.t)); add(byLocal, tidy(f.t), tidy(e.t)); }
      }
      titles.set(lang, { byEnglish, byLocal });
    }
    return titles.get(lang);
  };
  return (lang, m) => {
    let f = record(lang, m);
    const e = record('en', m);
    if (!f?.t || !e?.t) return f;
    if (fullName(f) === fullName(e)) {
      const other = versions.get(fullName(e)).map((id) => record(lang, { id })).find((x) => x?.t && fullName(x) !== fullName(e));
      if (other) f = { ...f, t: other.t, s: other.s, x: other.x };
    }
    const { byEnglish, byLocal } = titlesOf(lang);
    const [en, local] = [tidy(e.t), tidy(f.t)];
    const usual = byEnglish.has(en) ? most(byEnglish.get(en)) : local;
    return usual !== local && byLocal.has(local) && most(byLocal.get(local)) !== en ? { ...f, t: usual } : f;
  };
}

// Versos officiels (Leaders : face Unité ; jetons…) ajoutés aux cartes anglaises ; les autres gardent le dos commun.
function addBacks(sets, matches, record) {
  let n = 0;
  for (const set of sets) for (const card of set.cards) {
    const m = matches.get(card.id);
    const back = m?.exact && record('en', m)?.b;
    if (back) { card.back = back; n++; }
  }
  if (n) console.log(`  swu/en : ${n} carte(s) recto-verso avec leur verso officiel`);
  return n;
}

export async function build(outDir) {
  const sets = await buildTcgcsvGame(outDir, {
    id: 'swu',
    label: 'Star Wars Unlimited',
    categoryId: 79,
    cardmarketGame: 21,
    cmKey: (p) => baseName(p.name),
    cardKey: (p) => baseName(p.name),
    cmUrl,
  });

  const official = await loadOfficial(outDir);
  const index = new Map([...official.cards].flatMap(([k, list]) => list.map((c) => [`${k.split('|')[0]}|${idOf(c)}`, c])));
  const record = (lang, m) => index.get(`${lang}|${m.id}`);
  const { matches, setMatches } = matchCards(sets, official);
  for (const [id, m] of setMatches) if (!m.sure) console.log(`  swu : ${id} et ${m.official.code} numérotées autrement (${m.good}/${m.numbered}), reliées par le nom`);
  const added = addOfficialMissing(sets, official, matches, setMatches);
  if (addBacks(sets, matches, record) || added) await writeTcg(outDir, 'swu', 'en', sets);

  const translated = translator(official, record);
  for (const lang of LOCALES) await buildLocale(outDir, sets, lang, { matches, setMatches, record: translated });
}

async function buildLocale(outDir, sets, lang, { matches, setMatches, record }) {
  console.log(`Star Wars Unlimited (${lang})…`);
  // Image officielle traduite : à une seule carte, la version de base. Les versions de même numéro (« (Hyperspace) »,
  // « (Prize Wall) », jetons recto-verso « 19/272 // T03/05 ») gardent leur propre photo : sinon toutes montreraient
  // l'illustration de base et se confondraient (fiche et scan).
  const usedImages = new Set();
  const previousSets = (await previousJSON(`swu/${lang}/sets.json`)) || [];
  let translated = 0;
  let kept = 0;
  const out = [];
  for (const s of sets) {
    // Nom traduit de l'extension, sauf si TCGplayer la répartit en plusieurs (elles porteraient toutes le même nom).
    const code = setMatches.get(s.id)?.official.code;
    const o = code && [...setMatches.values()].filter((m) => m.official.code === code).length === 1 ? setMatches.get(s.id).official : null;
    let previous = null; // lue seulement si une carte n'a pas (encore) de fiche officielle dans cette langue
    const cards = [];
    for (const card of s.cards) {
      const m = matches.get(card.id);
      const f = m && record(lang, m);
      const tag = versionTag(card.name);
      if (f?.t) {
        translated++;
        const own = m.exact && f.i && !tag && !String(card.number).includes('//') && !usedImages.has(f.i);
        if (own) usedImages.add(f.i);
        // Carte connue de la seule base officielle : pas d'autre photo que la sienne.
        const image = own || (m.exact && f.i && String(card.id).startsWith('swu-')) ? f.i : card.image;
        const back = (m.exact && f.b) || card.back;
        const texts = textsOf(f, lang);
        cards.push({ ...card, name: `${fullName(f)}${tag}`, nameEn: card.name, image, thumb: image === card.image ? card.thumb || image : image, ...(back ? { back } : {}), texts: texts.length ? texts : card.texts });
        continue;
      }
      previous ??= new Map(((await previousJSON(`swu/${lang}/sets/${fileId(s.id)}.json`)) || []).map((c) => [c.id, c]));
      const p = previous.get(card.id);
      if (p?.nameEn && baseName(p.nameEn) === baseName(card.name)) {
        kept++;
        cards.push({ ...card, name: `${p.name.replace(/\s*\([^)]*\)\s*$/, '')}${tag}`, nameEn: card.name, image: p.image || card.image, thumb: p.thumb || card.thumb, ...(p.back || card.back ? { back: p.back || card.back } : {}), texts: p.texts?.length ? p.texts : card.texts });
      } else cards.push({ ...card });
    }
    out.push({ ...s, name: o?.names[lang] || (code ? s.name : previousSets.find((p) => p.id === s.id)?.name) || s.name, cards });
  }
  const total = sets.reduce((n, s) => n + s.cards.length, 0);
  console.log(`  swu/${lang} : ${translated}/${total} cartes avec leur version officielle dans cette langue${kept ? `, ${kept} reprises de la veille` : ''}`);
  await writeTcg(outDir, 'swu', lang, out);
  // Mêmes cartes, mêmes prix : les jours manqués dans cette langue (panne) sont repris de l'historique anglais.
  for (const s of out) {
    const read = (l) => readFile(`${outDir}/history2/swu/${l}/${fileId(s.id)}.json`, 'utf8').then((x) => decodeHistory(JSON.parse(x))).catch(() => null);
    const [own, en] = [await read(lang), await read('en')];
    if (own && en) await writeJSON(`${outDir}/history2/swu/${lang}/${fileId(s.id)}.json`, encodeHistory(mergeHistories(own, en)));
  }
}

// Historique `a` complété, point par point, par `b`.
export function mergeHistories(a, b) {
  const days = [...new Set([...a.days, ...b.days])].sort();
  const at = (h) => new Map(h.days.map((d, i) => [d, i]));
  const [ia, ib] = [at(a), at(b)];
  const cards = {};
  for (const key of new Set([...Object.keys(a.cards), ...Object.keys(b.cards)])) {
    cards[key] = days.map((d) => {
      const [x, y] = [a.cards[key]?.[ia.get(d)], b.cards[key]?.[ib.get(d)]];
      return [x?.[0] ?? y?.[0] ?? null, x?.[1] ?? y?.[1] ?? null];
    });
  }
  return { days, fx: days.map((d) => a.fx?.[ia.get(d)] ?? b.fx?.[ib.get(d)] ?? null), cards, m: a.m };
}
