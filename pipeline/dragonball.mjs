// Dragon Ball Super Card Game : Fusion World (2024+) et Masters (2017-2024), deux jeux distincts.
// Catalogue et prix TCGplayer via TCGCSV, prix Cardmarket via ses fichiers publics (jeu 13 : « Dragon Ball Super »).
// Fusion World existe aussi en japonais : noms et images du site officiel japonais, reliés aux cartes anglaises par
// leur code (mêmes prix). Masters n'existe qu'en anglais.
import { normName, getText, groupDate, groupImage, sleep, tcgcsvGroups, writeTcg } from './lib.mjs';
import { buildTcgcsvGame } from './tcgcsvGame.mjs';

const CARDMARKET_GAME = 13;
const FW_CATEGORY = 80; // TCGplayer
const cmUrl = (name) => `https://www.cardmarket.com/fr/DragonBallSuper/Products/Search?searchString=${encodeURIComponent(name)}`;

// « Son Goku // Son Goku (FB11-001) [Fusion World] » → « FB11-001 »
const fwCode = (s) => s.match(/\(([A-Z]{2,4}\d{0,2}-\d{2,3})\)/)?.[1];
// Masters : par nom, sans les mentions entre parenthèses / crochets ni le code TCGplayer.
const mastersName = (s) => normName(s.replace(/\s*\[[^\]]*\]/g, '').replace(/\s*\([^)]*\)/g, '').replace(/\s+-\s+[A-Z0-9_]+-[A-Z0-9]+$/i, ''));

const FW_SITE = 'https://www.dbs-cardgame.com/fw';
const FW_LISTS = { en: `${FW_SITE}/en/cardlist/`, ja: `${FW_SITE}/jp/cardlist/` };
const FW_IMAGES = { en: `${FW_SITE}/images/cards/card/en/`, ja: `${FW_SITE}/images/cards/card/jp/` };

// Cartes du site officiel (anglais ou japonais) : code → [{ name, image, variant }] (« _p1 », « _p2 » : versions
// alternatives).
async function fwOfficial(lang) {
  const FW_JP = FW_LISTS[lang];
  const home = await getText(FW_JP);
  const categories = [...home.matchAll(/data-val="(\d+)"/g)].map((m) => m[1]);
  const byCode = new Map();
  for (const cat of categories) {
    const html = await getText(`${FW_JP}?search=true&category%5B%5D=${cat}`);
    await sleep(400);
    for (const m of html.matchAll(/data-src="detail\.php\?card_no=([A-Z0-9-]+)(?:&p=(_p\d+))?"[^>]*>\s*<img[^>]*data-src="[^"]*\/(?:jp|en)\/([^"]+)"[^>]*alt="[A-Z0-9-]+ ([^"]*)"/g)) {
      const [, code, variant = '', file, name] = m;
      if (!byCode.has(code)) byCode.set(code, []);
      const list = byCode.get(code);
      if (!list.some((x) => x.variant === variant)) list.push({ name: name.trim(), image: FW_IMAGES[lang] + file, variant });
    }
  }
  for (const list of byCode.values()) list.sort((a, b) => a.variant.localeCompare(b.variant, undefined, { numeric: true }));
  return byCode;
}

// Version japonaise : chaque carte anglaise prend le nom et l'image japonais de même code ; une carte anglaise marquée
// (Alternate Art, SPR…) prend la n-ième version alternative japonaise, dans l'ordre des numéros TCGplayer.
// Cartes du site officiel absentes de TCGplayer (ex. FB10-067) : ajoutées à leur extension (même préfixe de code), sans
// prix, pour que chaque extension soit complète. Extension encore inconnue de TCGplayer (sortie d'abord au Japon,
// promos propres à une langue) : créée sous son code, pour que ses cartes soient là dès leur sortie dans cette langue ;
// nom, date et image de TCGplayer quand il l'annonce déjà sans en vendre les cartes (« ST02 » : Story Booster 02).
async function addOfficialMissing(sets, official, lang) {
  const announced = new Map((await tcgcsvGroups(FW_CATEGORY).catch(() => [])).map((g) => [g.abbreviation, g]));
  const known = new Set(sets.flatMap((s) => s.cards.map((c) => String(c.number).toUpperCase())));
  const setOf = (code) => sets.find((s) => s.cards.some((c) => String(c.number).toUpperCase().startsWith(`${code.split('-')[0]}-`)));
  let added = 0;
  for (const [code, list] of official) {
    if (known.has(code)) continue;
    let set = setOf(code);
    if (!set) {
      const prefix = code.split('-')[0];
      set = sets.find((x) => x.id === `fw-${prefix}`);
      if (!set) {
        const group = announced.get(prefix);
        const date = groupDate(group) || '';
        const logo = group ? await groupImage(FW_CATEGORY, group.groupId).catch(() => null) : null;
        set = { id: `fw-${prefix}`, name: group?.name || prefix, subtitle: [prefix, date].filter(Boolean).join(' · '), date, ...(logo ? { logo } : {}), cards: [] };
        sets.push(set);
      }
    }
    const base = list.find((x) => !x.variant) || list[0];
    set.cards.push({
      id: `fw-${code}`, name: base.name, number: code, image: base.image, thumb: base.image,
      details: [['set', set.name], ['number', code]], texts: [], prices: [],
      links: [{ label: 'Dragon Ball Super Card Game', url: `${FW_LISTS[lang]}?search=true&q=${code}` }],
    });
    added++;
  }
  for (const s of sets) s.cards.sort((a, b) => String(a.number).localeCompare(String(b.number), undefined, { numeric: true }));
  sets.sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  if (added) console.log(`  dbsfw/${lang} : ${added} carte(s) du site officiel absentes de TCGplayer ajoutées`);
  return added;
}

async function writeFusionWorldJapanese(outDir, sets) {
  const jp = await fwOfficial('ja');
  let matched = 0;
  // Image officielle japonaise : à une seule carte. Une autre version de même numéro (promo d’avant-première « FB11_PR »,
  // tournoi…) garde sa propre photo, sinon elle montrerait celle de la carte de base (fiche et scan les confondraient).
  // Réservée d’abord à la carte de l’extension d’origine (« FB11-004 » dans FB11), quel que soit l’ordre des extensions.
  const usedImages = new Set();
  const owner = new Map(); // image → identifiant de la carte qui la porte
  for (const set of sets) {
    for (const card of set.cards) {
      const first = jp.get(String(card.number).toUpperCase())?.[0]?.image;
      if (first && !/\(/.test(card.name) && String(card.number).toUpperCase().startsWith(`${String(set.id).toUpperCase()}-`) && !owner.has(first)) owner.set(first, card.id);
    }
  }
  const jaSets = sets.map((set) => {
    const altRank = new Map();
    const cards = set.cards.map((card) => {
      const list = jp.get(String(card.number).toUpperCase());
      if (!list?.length) return { ...card };
      const alt = /\(/.test(card.name);
      let pick = list[0];
      if (alt) {
        const n = (altRank.get(card.number) || 0) + 1;
        altRank.set(card.number, n);
        pick = list.filter((x) => x.variant)[n - 1] || list[list.length - 1];
      }
      matched++;
      const tag = card.name.match(/\s*\([^)]*\)\s*$/)?.[0] || '';
      const own = pick.image && !usedImages.has(pick.image) && (!owner.has(pick.image) || owner.get(pick.image) === card.id);
      if (own) usedImages.add(pick.image);
      return { ...card, name: `${pick.name}${tag}`, nameEn: card.name, image: own ? pick.image : card.image, thumb: own ? pick.image : card.thumb || card.image };
    });
    return { ...set, cards };
  });
  const total = sets.reduce((n, s) => n + s.cards.length, 0);
  console.log(`  dbsfw/ja : ${matched}/${total} cartes avec leur version japonaise officielle`);
  // Cartes japonaises pas (encore) sorties en anglais : ajoutées au japonais.
  await addOfficialMissing(jaSets, jp, 'ja');
  await writeTcg(outDir, 'dbsfw', 'ja', jaSets);
}

export async function build(outDir) {
  const fwSets = await buildTcgcsvGame(outDir, {
    id: 'dbsfw',
    label: 'Dragon Ball Super Fusion World',
    categoryId: FW_CATEGORY,
    cardmarketGame: CARDMARKET_GAME,
    cmKey: (p) => (/\[Fusion World\]/i.test(p.name) ? fwCode(p.name) : null),
    cardKey: (p) => p.number.toUpperCase(),
    cmUrl: (name, number) => cmUrl(number),
  });
  // Anglais complété avec la liste officielle (cartes absentes de TCGplayer), puis le japonais.
  const en = await fwOfficial('en').catch((e) => { console.error(`✗ dbsfw liste officielle : ${e.message}`); return null; });
  if (en && await addOfficialMissing(fwSets, en, 'en')) await writeTcg(outDir, 'dbsfw', 'en', fwSets);
  await writeFusionWorldJapanese(outDir, fwSets).catch((e) => console.error(`✗ dbsfw/ja : ${e.message}`));
  await buildTcgcsvGame(outDir, {
    id: 'dbsmasters',
    label: 'Dragon Ball Super Masters',
    categoryId: 27,
    cardmarketGame: CARDMARKET_GAME,
    cmKey: (p) => (/\[Fusion World\]/i.test(p.name) ? null : mastersName(p.name)),
    cardKey: (p) => mastersName(p.name),
    cmUrl,
  });
}
