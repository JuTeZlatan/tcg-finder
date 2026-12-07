// Star Wars: Unlimited. Anglais : catalogue et prix TCGplayer (via TCGCSV), prix Cardmarket (jeu 21).
// Français, allemand, italien, espagnol : base officielle de Fantasy Flight Games (starwarsunlimited.com, publique) :
// noms, textes et images des cartes, reliés aux cartes anglaises par extension + numéro (mêmes prix : une carte,
// plusieurs langues). Pas de version japonaise, chinoise ni coréenne publiée.
import { getJSON, normName, sleep, writeTcg, htmlToText, clean, keepPrevious } from './lib.mjs';
import { buildTcgcsvGame } from './tcgcsvGame.mjs';

const OFFICIAL = 'https://admin.starwarsunlimited.com/api/card-list';
const PAGE = 100;
const LOCALES = ['fr', 'de', 'it', 'es'];

// « Security Complex // Experience Token » et mentions entre parenthèses retirées : clé de nom commune.
const baseName = (s) => normName(String(s).replace(/\s*\/\/.*$/, '').replace(/\s*\([^)]*\)/g, ''));
const cmUrl = (name) => `https://www.cardmarket.com/fr/StarWarsUnlimited/Products/Search?searchString=${encodeURIComponent(name.replace(/\s*\([^)]*\)/g, ''))}`;

// Toutes les cartes officielles d'une langue (variantes comprises), page par page.
async function officialCards(locale) {
  const out = [];
  for (let page = 1; ; page++) {
    const url = `${OFFICIAL}?locale=${locale}&pagination%5Bpage%5D=${page}&pagination%5BpageSize%5D=${PAGE}`;
    // Erreurs passagères du serveur officiel (502…) : la page est retentée, avec une attente croissante.
    let d;
    for (let attempt = 1; ; attempt++) {
      try {
        d = await getJSON(url);
        break;
      } catch (e) {
        if (attempt >= 4) throw e;
        await sleep(3000 * attempt);
      }
    }
    out.push(...d.data.map((x) => x.attributes));
    if (page >= d.meta.pagination.pageCount) break;
    await sleep(150);
  }
  return out;
}

const imageOf = (c) => {
  const f = c.artFront?.data?.attributes;
  return f?.formats?.card?.url || f?.url || null;
};
// Verso officiel des cartes recto-verso (Leaders : face Unité ; jetons…), sinon null (dos commun du jeu dans l'appli).
const backOf = (c) => {
  const b = c.artBack?.data?.attributes;
  return b?.formats?.card?.url || b?.url || null;
};

// Carte officielle d'une carte TCGplayer : même code d'extension, numéro et total imprimé ; sans total (variantes
// Hyperspace 285…), la carte de la série principale (plus grand total).
function officialIndex(list) {
  const byExact = new Map();
  const byNumber = new Map();
  for (const c of list) {
    const code = c.expansion?.data?.attributes?.code;
    if (!code || c.cardNumber == null) continue;
    byExact.set(`${code}|${Number(c.cardNumber)}|${Number(c.cardCount)}`, c);
    const k = `${code}|${Number(c.cardNumber)}`;
    const prev = byNumber.get(k);
    if (!prev || Number(c.cardCount) > Number(prev.cardCount)) byNumber.set(k, c);
  }
  return (code, number) => {
    const [n, total] = String(number).split('/').map((v) => parseInt(v, 10));
    return total ? byExact.get(`${code}|${n}|${total}`) : byNumber.get(`${code}|${n}`);
  };
}

// Versos officiels ajoutés aux cartes anglaises (les autres langues les reprennent, voir buildLocale).
function addBacks(sets, official) {
  const officialOf = officialIndex(official);
  let n = 0;
  for (const set of sets) {
    const code = String(set.id).replace(/-d+$/, '');
    for (const card of set.cards) {
      const f = officialOf(code, card.number);
      const back = f && backOf(f);
      if (back) { card.back = back; n++; }
    }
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

  // Cartes de la base officielle absentes de TCGplayer (ex. versions Hyperspace pas encore listées) : ajoutées à leur
  // extension, sans prix, pour que chaque extension soit complète. Les langues sont dérivées de l'anglais complété.
  try {
    const official = await officialCards('en');
    const added = addOfficialMissing(sets, official);
    if (addBacks(sets, official) || added) await writeTcg(outDir, 'swu', 'en', sets);
  } catch (e) {
    console.error(`✗ swu : liste officielle anglaise indisponible (${e.message})`);
  }

  // Une langue en échec n'empêche pas les autres (ni la publication des autres jeux) : la version de la veille reste.
  for (const locale of LOCALES) {
    await buildLocale(outDir, sets, locale).catch(async (e) => {
      const kept = await keepPrevious(outDir, 'swu', locale).catch(() => false);
      console.error(`✗ swu/${locale} : ${e.message}${kept ? ' (version de la veille republiée)' : ''}`);
    });
  }
}

// Numéro de base d'une carte TCGplayer : « 019/252 » → 19, « 19/264 // T01 » → 19, « 285 » → 285.
const baseNumber = (number) => parseInt(String(number || '').split('//')[0], 10) || null;

function addOfficialMissing(sets, official) {
  let added = 0;
  for (const set of sets) {
    const code = String(set.id).replace(/-\d+$/, '');
    const present = new Set(set.cards.map((c) => baseNumber(c.number)).filter(Boolean));
    const missing = official.filter((c) => c.expansion?.data?.attributes?.code === code && c.cardNumber && !present.has(Number(c.cardNumber)));
    for (const c of missing) {
      present.add(Number(c.cardNumber));
      const image = imageOf(c);
      const back = backOf(c);
      const variant = c.variantTypes?.data?.map((v) => v.attributes?.name).filter((n) => n && n !== 'Standard').join(', ');
      set.cards.push({
        id: `swu-${code}-${c.cardNumber}`,
        name: `${c.title}${c.subtitle ? ` - ${c.subtitle}` : ''}${variant ? ` (${variant})` : ''}`,
        number: c.cardCount && Number(c.cardNumber) <= Number(c.cardCount) ? `${String(c.cardNumber).padStart(3, '0')}/${c.cardCount}` : String(c.cardNumber),
        image, thumb: image, ...(back ? { back } : {}),
        details: clean([['set', set.name], ['number', String(c.cardNumber)], ['type', c.type?.data?.attributes?.name], ['rarity', c.rarity?.data?.attributes?.name]]),
        texts: c.text ? [{ titleKey: 'effect', body: htmlToText(c.text) }] : [],
        prices: [],
        links: [{ label: 'Star Wars: Unlimited', url: `https://starwarsunlimited.com/cards?cid=${c.cardId}` }],
      });
      added++;
    }
  }
  for (const set of sets) set.cards.sort((a, b) => (baseNumber(a.number) || 0) - (baseNumber(b.number) || 0));
  if (added) console.log(`  swu/en : ${added} carte(s) de la base officielle absentes de TCGplayer ajoutées`);
  return added;
}

async function buildLocale(outDir, sets, locale) {
  console.log(`Star Wars Unlimited (${locale})…`);
  const fr = await officialCards(locale);
  // Les promos d'une extension partagent son code et ses numéros (« 3/20 » contre « 003/252 ») : voir officialIndex.
  const officialOf = officialIndex(fr);
  const setNames = new Map();
  for (const c of fr) {
    const code = c.expansion?.data?.attributes?.code;
    const setName = c.expansion?.data?.attributes?.name;
    if (code && setName) setNames.set(code, setName);
  }
  let matched = 0;
  // Image officielle traduite : à une seule carte, la version de base. Les versions de même numéro (« (Hyperspace) »,
  // « (Prize Wall) », jetons recto-verso « 19/272 // T03/05 ») gardent leur propre photo : sinon toutes montreraient
  // l'illustration de base et se confondraient (fiche et scan).
  // Image déjà portée par une autre carte anglaise (promo P26 « (PQ Participation) » renvoyée par la base traduite pour
  // le numéro 20 aussi bien que pour la version sans mention) : pas pour celle-ci.
  const usedImages = new Set();
  const englishImages = new Map(sets.flatMap((s) => s.cards.filter((c) => c.image).map((c) => [c.image, c.id])));
  const frSets = sets.map((s) => {
    const code = String(s.id).replace(/-\d+$/, '');
    const cards = s.cards.map((card) => {
      const f = officialOf(code, card.number);
      if (!f) return { ...card };
      matched++;
      // Mention de version gardée (« (Hyperspace) », « (Showcase) »…).
      const tag = card.name.match(/\s*\([^)]*\)\s*$/)?.[0] || '';
      const name = `${f.title}${f.subtitle ? ` - ${f.subtitle}` : ''}${tag}`;
      const texts = clean([
        ['effect', f.text && htmlToText(f.text)],
        ['deploy', f.deployBox && htmlToText(f.deployBox)],
        ['epic', f.epicAction && htmlToText(f.epicAction)],
      ]).map(([titleKey, body]) => ({ titleKey, body }));
      const official = imageOf(f);
      const own = official && !tag && !String(card.number).includes('//') && !usedImages.has(official)
        && (!englishImages.has(official) || englishImages.get(official) === card.id);
      if (own) usedImages.add(official);
      const image = own ? official : card.image; // (pas d’image plutôt que celle de la version de base)
      const thumb = own ? official : card.thumb || card.image;
      return { ...card, name, nameEn: card.name, image, thumb, ...(backOf(f) || card.back ? { back: (own && backOf(f)) || card.back || backOf(f) } : {}), texts: texts.length ? texts : card.texts };
    });
    return { ...s, name: setNames.get(code) || s.name, cards };
  });
  const total = sets.reduce((n, s) => n + s.cards.length, 0);
  console.log(`  swu/${locale} : ${matched}/${total} cartes avec leur version officielle dans cette langue`);
  await writeTcg(outDir, 'swu', locale, frSets);
}
