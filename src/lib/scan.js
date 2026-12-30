// Identification d'une carte à partir du texte lu par l'OCR : codes imprimés → cartes candidates, classées.
import { getTcg, dataLang, copyLang } from '../api';
import { getJSON } from '../api/http';
import { imageMatchAvailable, refFingerprint, similarity as imageSimilarity } from './imageMatch';
import { detectCodes, pickLanguage, languageScores, nameCandidates, nameScore, similarity, textOverlap, toLetters, POKEMON_SET_CODES } from './scanDetect';

const SCRYFALL = 'https://api.scryfall.com';
const YGO = 'https://db.ygoprodeck.com/api/v7';

// candidat : { tcgId, lang, setId, id, name, number, image, score, why }
// lang : langue de l'exemplaire (imprimée) ; dataLang : langue des données chargées (anglais si le jeu n'a pas
// de données dans cette langue, ex. Riftbound français).
// setRead : code complet lu, extension comprise (« PRE FR 121/131 », « OP09-119 », « LOB-FR001 »…), propre à un seul
// jeu (pas les promos « P-003 » communes à One Piece et Dragon Ball, ni un numéro sans extension) : fiable.
const cand = (tcgId, lang, c, score, why, setRead = false) => ({
  tcgId, lang, dataLang: c.dataLang ?? dataLang(getTcg(tcgId), lang), setId: c.setId ?? null, id: c.id, name: c.name, number: c.number, image: c.image, setName: c.setName, score, why,
  ...(setRead ? { setRead } : {}),
});

// Langue à essayer en premier : celle imprimée sur la carte si connue, sinon le réglage « Cartes en » ;
// seulement les langues publiées pour ce jeu (ex. Riftbound : pas de français officiel).
// Variantes d'un code d'extension où l'OCR a pu confondre 0 et O (« L0B » / « LOB », « M2O » / « M20 ») : le code lu
// d'abord, puis les variantes (au plus quelques-unes).
export function zeroVariants(code) {
  const spots = [...code].map((ch, i) => (ch === '0' || ch === 'O' ? i : -1)).filter((i) => i >= 0).slice(0, 3);
  const out = [code];
  for (let mask = 1; mask < 1 << spots.length; mask++) {
    const chars = [...code];
    spots.forEach((i, b) => { if (mask & (1 << b)) chars[i] = chars[i] === '0' ? 'O' : '0'; });
    out.push(chars.join(''));
  }
  return out;
}

const langOrder = (preferred, tcgId) => [...new Set([preferred, 'en', 'fr'])].filter((l) => getTcg(tcgId).languages.includes(l));

async function onePiece(d, text, preferred) {
  const tcg = getTcg('onepiece');
  for (const lang of langOrder(preferred, 'onepiece')) {
    const rows = await tcg.findCards((r) => r.number === d.code, lang);
    if (rows.length) return rows.map((r) => cand('onepiece', lang, r, 0.9 + 0.1 * (r.id.includes('_') ? 0 : 1), d.code, !d.code.startsWith('P-')));
  }
  return [];
}

async function riftbound(d, text, preferred) {
  const tcg = getTcg('riftbound');
  // Langue imprimée dans le code (« VEN • R03a • FR ») : langue de l'exemplaire, données dans la langue publiée.
  for (const lang of langOrder(d.lang || preferred, 'riftbound')) {
    // Extension non lue (« SP5/005 ») : numéro cherché dans toutes les extensions (« RAD-SP5/005 »).
    // Numéro exact : « SFD-020 » n'est pas « SFD-020a » (illustration alternative, lettre imprimée sur la carte) ;
    // « 223 » peut être la signature « 223* » (étoile souvent mal lue, l'illustration départage). Numéro imprimé sans
    // extension dans le catalogue (runes « R03a » de Spiritforged) : complété par l'extension de la carte.
    const code = d.code.toUpperCase();
    const exact = new RegExp(`^${code.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![A-Z0-9])`);
    const full = (r) => (String(r.number).includes('-') ? String(r.number) : `${r.setId}-${r.number}`).toUpperCase();
    const rows = await tcg.findCards((r) => (d.set === null ? full(r).endsWith(`-${code}`) : exact.test(full(r))), lang);
    // (langue non lue : celle de la carte devinée ou du réglage « Cartes en », pas l'anglais des données : Riftbound français)
    if (rows.length) {
      return rows.map((r) => ({
        ...cand('riftbound', d.lang || copyLang(tcg, preferred), { ...r, dataLang: lang }, 0.9 + 0.1 * nameScore(r.name, text), d.code, d.set !== null),
        ...(d.lang ? { langRead: true } : {}),
      }));
    }
  }
  return [];
}

// Jeux dont le numéro imprimé porte le total de l'extension (« 030/298 », « 019/252 », « 133/130 ») : sans code
// d'extension lisible, le numéro et le total suffisent à retrouver quelques cartes, que l'illustration départage.
// Star Wars Unlimited imprime aussi « SOR-FR » / « SOR-EN » / « SOR-DE »… : extension et langue de la carte.
const BY_NUMBER_GAMES = ['riftbound', 'swu', 'naruto'];
const SWU_LANGS = { EN: 'en', FR: 'fr', DE: 'de', IT: 'it', ES: 'es' };

function numberPairs(text) {
  // (chiffres mal lus tolérés : « 261/29B », « 2G1/298 » ; au moins un vrai chiffre de chaque côté)
  return [...String(text).toUpperCase().matchAll(/(?<![0-9A-Z])([0-9OQDBSZIL]{1,3})[*•]?\s?\/\s?([0-9OQDBSZIL]{2,3})(?![0-9])/g)]
    .filter((m) => /\d/.test(m[1]) && /\d/.test(m[2]))
    .map((m) => [m[1], m[2]].map((v) => parseInt(v.replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/Z/g, '2').replace(/S/g, '5').replace(/B/g, '8'), 10)))
    .filter(([n, total]) => n > 0 && total >= 10);
}

// Code d'extension lu à une lettre près : même longueur et une lettre différente, ou une lettre manquante (« GN » pour
// OGN). Codes de 3 lettres au moins (« PR » et autres codes courts : trop facilement confondus).
const nearCode = (read, code) => {
  if (read === code) return true;
  if (code.length < 3) return false;
  if (read.length === code.length) return [...read].filter((ch, i) => ch !== code[i]).length <= 1;
  if (read.length === code.length - 1) return [...code].some((_, i) => code.slice(0, i) + code.slice(i + 1) === read);
  return false;
};

// « SFD-001/221 », « SFD-223*/221 », « 019/252 », « 133/130 » → [numéro, total]
const numberOfRow = (number) => {
  const m = String(number).match(/(\d{1,3})[a-z]?\*?\s?\/\s?(\d{2,3})\s*$/i);
  return m ? [parseInt(m[1], 10), parseInt(m[2], 10)] : null;
};

async function byNumberTotal(tcgId, text, preferred) {
  const pairs = numberPairs(text);
  if (!pairs.length) return [];
  const tcg = getTcg(tcgId);
  let langs = langOrder(preferred, tcgId);
  let setId = null;
  if (tcgId === 'swu') {
    const sets = new Set((await tcg.getSets('en')).map((x) => String(x.id)));
    const m = [...String(text).toUpperCase().matchAll(/\b([A-Z0-9]{2,5})\s?-\s?(EN|FR|DE|IT|ES)\b/g)].find((x) => sets.has(x[1]));
    if (m) {
      setId = m[1];
      if (SWU_LANGS[m[2]]) langs = [SWU_LANGS[m[2]], ...langs.filter((l) => l !== SWU_LANGS[m[2]])];
    }
  }
  for (const lang of langs) {
    const rows = await tcg.findCards((r) => {
      if (setId && String(r.setId) !== setId) return false;
      const own = numberOfRow(r.number);
      return !!own && pairs.some(([n, total]) => own[0] === n && own[1] === total);
    }, lang);
    if (!rows.length) continue;
    // Extension imprimée juste avant le numéro (« XYZ • 012/221 ») et présente dans le catalogue : retrouvée même si
    // elle est plus récente que la liste connue de la lecture (nouvelle extension Riftbound, Naruto…).
    const upper = String(text).toUpperCase();
    const printedSet = (r) => {
      const own = numberOfRow(r.number);
      const prefix = String(r.number).toUpperCase().match(/^([A-Z0-9]{2,5})-/)?.[1];
      return !!own && !!prefix && new RegExp(`\\b${prefix}\\s?[-•.]?\\s?0*${own[0]}[A-Z]?\\*?\\s?\\/`).test(upper);
    };
    const withSet = rows.filter(printedSet);
    if (withSet.length) return withSet.map((r) => cand(tcgId, lang, r, 0.9 + 0.1 * nameScore(r.name, text), String(r.number), true));
    // Extension à moitié lue (code peu contrasté sur une carte foncée ou dorée : « GN 261/298 », « ON 259/298 »,
    // « 0CN ») : une lettre fausse ou manquante tolérée, le numéro et le total étant déjà justes.
    const nearSet = rows.filter((r) => {
      const own = numberOfRow(r.number);
      const prefix = String(r.number).toUpperCase().match(/^([A-Z0-9]{2,5})-/)?.[1];
      if (!own || !prefix) return false;
      const read = upper.match(new RegExp(`\\b([A-Z0-9]{1,5})\\s?[-•.]?\\s?0*${own[0]}[A-Z]?\\*?\\s?\\/`))?.[1];
      return !!read && nearCode(toLetters(read), prefix);
    });
    if (nearSet.length) return nearSet.map((r) => cand(tcgId, lang, r, 0.9 + 0.1 * nameScore(r.name, text), String(r.number), true));
    // Aucune extension lue : plusieurs cartes ont ce numéro et ce total (carte de l'extension, version Metal, promo de
    // tournoi qui reprend le numéro…). La version standard (nom sans mention, dont les autres sont des versions) passe
    // devant ; l'illustration filmée confirme, ou fait passer la bonne version devant.
    const base = (name) => String(name).replace(/(\s*[([][^)\]]*[)\]])+\s*$/, '').trim().toLowerCase(); // « (Metal) (Best Of) »
    const plain = rows.filter((r) => base(r.name) === String(r.name).trim().toLowerCase());
    const standard = plain.length === 1 && rows.every((r) => base(r.name) === base(plain[0].name)) ? plain[0] : null;
    return rows.map((r) => cand(tcgId, lang, r, (setId ? 0.88 : r === standard ? 0.86 : 0.8) + 0.1 * nameScore(r.name, text), String(r.number), !!setId));
  }
  return [];
}

async function lorcana(d, text) {
  const tcg = getTcg('lorcana');
  const lang = dataLang(tcg, d.lang);
  const rows = await tcg.findCards((r) => String(r.setId) === d.set && r.number === d.number, lang);
  return rows.map((r) => cand('lorcana', d.lang, { ...r, dataLang: lang }, 1, `${d.number}/${d.total} • ${d.lang.toUpperCase()} • ${d.set}`, true));
}

async function magic(d, text, preferred) {
  // Les prix sont sur l'impression anglaise : on vise celle-ci, la fiche affichera la version française si elle existe.
  let c = null;
  for (const set of zeroVariants(d.set.toUpperCase())) {
    c = await getJSON(`${SCRYFALL}/cards/${set.toLowerCase()}/${encodeURIComponent(d.number)}`, { allowMissing: true }).catch(() => null);
    if (c) break;
  }
  if (!c) return [];
  const lang = d.lang; // langue imprimée (le prix reste celui de l'impression anglaise)
  const image = c.image_uris?.normal ?? c.card_faces?.[0]?.image_uris?.normal;
  return [cand('magic', lang, { id: c.id, name: c.name, number: c.collector_number, image, setId: c.set, setName: c.set_name }, 1, d.code, true)];
}

async function yugioh(d) {
  // Code anglais d'abord (prix), puis la langue lue (packs portugais « OP19-PT041 » sans équivalent anglais), puis sans
  // langue ; numéro remis en chiffres, puis tel que lu (« ENS36 », « ENA01 »).
  const nums = [...new Set([d.num, d.raw].filter(Boolean))];
  const tries = [...new Set(zeroVariants(d.prefix).flatMap((p) => nums.flatMap((n) => [`${p}-EN${n}`, ...(d.langCode && d.langCode !== 'EN' ? [`${p}-${d.langCode}${n}`] : []), `${p}-${n}`])))];
  for (const code of tries) {
    const r = await getJSON(`${YGO}/cardsetsinfo.php?setcode=${encodeURIComponent(code)}`, { allowMissing: true }).catch(() => null);
    if (r?.id) {
      return [cand('yugioh', d.lang, {
        id: String(r.id), name: r.name, number: d.code, setId: r.set_name, setName: r.set_name,
        image: `https://images.ygoprodeck.com/images/cards_small/${r.id}.jpg`,
      }, 1, `${d.code} · ${r.set_rarity}`, true)];
    }
  }
  return [];
}

// Seulement au format imprimé, suivi de la langue (« PRE FR ») : « par » dans le texte d'une attaque n'est pas PAR.
// Une lettre mal lue est tolérée (« PRF FR » → PRE ou PAF) : l'extension n'est alors retenue que si son nombre de
// cartes est aussi le total imprimé (voir pokemon()).
const SET_CODE_LIST = Object.keys(POKEMON_SET_CODES);
const setCodesOf = (read) => {
  const code = toLetters(read);
  if (POKEMON_SET_CODES[code]) return [{ id: POKEMON_SET_CODES[code], exact: true }];
  return SET_CODE_LIST.filter((k) => [...k].filter((ch, i) => ch !== code[i]).length === 1).map((k) => ({ id: POKEMON_SET_CODES[k], exact: false }));
};
// Collé à la marque de règlement qui le précède (« IDRI FR ») ou au numéro qui le suit (« DRI FR224/182 ») : lu aussi.
const readSetCodes = (text) => [...String(text).toUpperCase().matchAll(/(?:\b|(?<=\b[A-Z]))([A-Z0-9]{3})\s*[•.\-]?\s*(FR|EN|DE|IT|ES|PT)(?=\b|\d)/g)]
  .map((m) => toLetters(m[1]));
const pokemonSetCodes = (text) => readSetCodes(text).flatMap(setCodesOf);
// Code officiel d'une extension (« CRI ») donné par TCGdex : les extensions sorties après la table ci-dessus sont
// reconnues sans mise à jour de l'appli (une requête par extension, seulement si un code inconnu est lu).
const abbreviations = new Map();
const abbreviationOf = (id) => {
  if (!abbreviations.has(id)) {
    abbreviations.set(id, getJSON(`https://api.tcgdex.net/v2/en/sets/${encodeURIComponent(id)}`, { allowMissing: true })
      .then((s) => s?.abbreviation?.official?.toUpperCase() || null)
      .catch(() => { abbreviations.delete(id); return null; }));
  }
  return abbreviations.get(id);
};

async function pokemon(d, text, preferred, named = text) {
  const tcg = getTcg('pokemon');
  const lang = dataLang(tcg, preferred);
  const total = /^\d+$/.test(d.total) ? parseInt(d.total, 10) : null;
  const sameNumber = (a, b) => (/^\d+$/.test(a) && /^\d+$/.test(b) ? parseInt(a, 10) === parseInt(b, 10) : a.toUpperCase() === b.toUpperCase());
  const all = await tcg.getSets(lang);
  // Extension lue (« SSP ») : cherchée d'abord, même si son total imprimé diffère du nombre de cartes connu.
  const coded = pokemonSetCodes(named);
  // Extension donnée par le code lui-même (promos « MEP FR 080 »), ou lue à côté du numéro.
  const trusted = (s) => s.id === d.set || coded.some((c) => c.id === s.id && (c.exact || s.count === total));
  for (const s of all.filter(trusted)) {
    const cards = await tcg.getCards(s.id, lang).catch(() => []);
    const hits = cards.filter((c) => sameNumber(String(c.number), d.number));
    if (hits.length) return hits.map((c) => cand('pokemon', lang, { ...c, setId: s.id, setName: s.name }, 0.9 + 0.1 * nameScore(c.name, named), `${d.code} · ${s.name}`, true));
  }
  const sets = all.filter((s) => (total ? s.count === total : true)).slice(0, total ? 30 : 0); // (kits dresseur : une vingtaine d’extensions de 30 cartes)
  // Code lu absent de la table (extension récente) : comparé au code officiel des extensions de même total.
  const unknown = readSetCodes(named).filter((k) => !POKEMON_SET_CODES[k]);
  if (unknown.length) {
    for (const s of sets) {
      // Une lettre mal lue tolérée (« LOI » pour LOT) : l'extension a déjà le total imprimé.
      const abbr = await abbreviationOf(s.id);
      if (!abbr || !unknown.some((k) => k.length === abbr.length && [...k].filter((ch, i) => ch !== abbr[i]).length <= 1)) continue;
      const cards = await tcg.getCards(s.id, lang).catch(() => []);
      const hits = cards.filter((c) => sameNumber(String(c.number), d.number));
      if (hits.length) return hits.map((c) => cand('pokemon', lang, { ...c, setId: s.id, setName: s.name }, 0.9 + 0.1 * nameScore(c.name, named), `${d.code} · ${s.name}`, true));
    }
  }
  const out = [];
  // (extensions lues en parallèle : une trentaine de même total pour les kits dresseur)
  const loaded = await Promise.all(sets.map((s) => tcg.getCards(s.id, lang).catch(() => [])));
  for (const [i, s] of sets.entries()) {
    const cards = loaded[i];
    for (const c of cards.filter((c) => sameNumber(String(c.number), d.number))) {
      out.push(cand('pokemon', lang, { ...c, setId: s.id, setName: s.name }, 0.6 + 0.4 * nameScore(c.name, text), `${d.code} · ${s.name}`));
    }
  }
  // Numéro introuvable par le total (ex. cartes secrètes) : recherche par nom + numéro.
  if (!out.length) {
    for (const name of nameCandidates(named.split('\n')).slice(0, 2)) {
      const res = await tcg.searchCards(name, lang).catch(() => []);
      for (const c of res.filter((c) => sameNumber(String(c.number), d.number))) out.push(cand('pokemon', lang, { ...c, setId: c.id.replace(/-[^-]+$/, '') }, 0.7, `${d.code} · ${name}`));
      if (out.length) break;
    }
  }
  return out;
}

// Dragon Ball Super (Fusion World, Masters) : catalogue anglais sur le téléphone, recherche par numéro exact.
// Versions promo au numéro suffixé dans le catalogue (« BT7-001_PR », « P-005_PR ») : même numéro imprimé, gardées
// comme versions de la carte. Codes sans extension (« P-», « M-», « FP-», « E03- ») : pas propres à une seule carte.
const dragonBall = (tcgId) => async (d, text) => {
  const rows = await getTcg(tcgId).findCards((r) => { const n = r.number.toUpperCase(); return n === d.code || n.startsWith(`${d.code}_`); }, 'en');
  return rows.map((r) => cand(tcgId, 'en', r, 0.9 + 0.1 * nameScore(r.name, text), d.code, !/^(P|M|FP|E\d+)-/.test(d.code)));
};

const BY_GAME = { onepiece: onePiece, riftbound, lorcana, magic, yugioh, pokemon, dbsfw: dragonBall('dbsfw'), dbsmasters: dragonBall('dbsmasters') };

// Nom tel qu'imprimé, sans les mentions de version du catalogue entre parenthèses ou crochets.
const printedName = (name) => String(name).replace(/\s*[([][^)\]]*[)\]]/g, '').trim() || String(name);

// Nom imprimé et sa première partie (« Ariel » pour « Ariel - Chanteuse exceptionnelle »), gardés en mémoire : les
// catalogues entiers sont parcourus à chaque recherche par le nom.
const PRINTED = new Map();
const printedParts = (name) => {
  let hit = PRINTED.get(name);
  if (!hit) {
    const base = printedName(name);
    hit = { base, head: base.split(/ - |, | \/\/ /)[0] };
    if (PRINTED.size > 80000) PRINTED.clear();
    PRINTED.set(name, hit);
  }
  return hit;
};

// Rend la main à l'écran (touchers, glissements) pendant une longue recherche.
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

// Dernier recours : le nom seul, dans chaque jeu (moins fiable, l'utilisateur choisit).
async function byName(text, preferred) {
  const out = [];
  for (const name of nameCandidates(text.split('\n')).slice(0, 2)) {
    const c = await getJSON(`${SCRYFALL}/cards/named?fuzzy=${encodeURIComponent(name)}`, { allowMissing: true }).catch(() => null);
    if (c?.id) out.push(cand('magic', preferred, { id: c.id, name: c.name, number: c.collector_number, image: c.image_uris?.normal ?? c.card_faces?.[0]?.image_uris?.normal, setId: c.set, setName: c.set_name }, 0.4 + 0.3 * nameScore(c.name, text), `nom « ${name} »`));
    for (const id of ['pokemon', 'yugioh']) {
      const tcg = getTcg(id);
      const lang = dataLang(tcg, preferred);
      const res = await tcg.searchCards(name, lang).catch(() => []);
      // Pokémon très réédités (Mew, Pikachu…) : toutes les versions gardées, le numéro lu et l’illustration départagent.
      for (const r of res.slice(0, id === 'pokemon' ? 60 : 6)) out.push(cand(id, lang, { ...r, setId: r.setId ?? (id === 'pokemon' ? r.id.replace(/-[^-]+$/, '') : null) }, 0.3 + 0.4 * nameScore(r.name, text), `nom « ${name} »`));
    }
    // Jeux dont tout le catalogue est sur le téléphone : recherche tolérante aux fautes de lecture.
    // On compare au nom complet et à sa première partie (« Ariel » pour « Ariel - Chanteuse exceptionnelle »).
    for (const id of ['onepiece', 'lorcana', 'riftbound', 'swu', 'cyberpunk', 'naruto', 'dbsfw', 'dbsmasters']) {
      const tcg = getTcg(id);
      for (const lang of langOrder(preferred, id)) {
        // Un nom très court ressemble à beaucoup d'autres : on exige alors une correspondance quasi exacte.
        const minSim = name.replace(/[^A-Za-zÀ-ÿ]/g, '').length < 6 ? 0.95 : 0.72;
        // Mentions de version du catalogue (« (Foil) », « (Epic) », « (Oversized) »…) : pas imprimées sur la carte,
        // elles ne doivent pas faire reculer la version qui les porte.
        const all = await tcg.findCards(() => true, lang);
        await breathe(); // (catalogue entier comparé : l'écran reste réactif entre deux jeux)
        const scored = all
          .map((r) => {
            const { base, head } = printedParts(r.name);
            return { r, base, sim: Math.max(similarity(name, base, minSim), similarity(name, head, minSim)) };
          })
          .filter((x) => x.sim >= minSim)
          .sort((a, b) => b.sim - a.sim)
          .slice(0, 100);
        // Les deux langues sont gardées : la comparaison du texte de la carte (rerankByText) retrouve la bonne.
        const langBonus = lang === preferred ? 0.01 : 0;
        for (const { r, base, sim } of scored) out.push(cand(id, lang, r, 0.25 + 0.35 * sim + 0.2 * nameScore(base, text) + langBonus, `nom « ${name} »`));
      }
    }
  }
  return out;
}

// Cartes dont le nom est une ligne de titre lue sur la carte, dans les jeux donnés. Seulement pour un jeu dont les
// données sont dans la langue de la carte : une carte Riftbound française comparée aux noms anglais ne prouverait rien
// (un mot du texte français peut ressembler au nom anglais d'une autre carte).
async function namedInstead(text, preferred, games) {
  const out = [];
  const read = numberChunks(text, true);
  for (const name of nameCandidates(text.split('\n'))) {
    for (const id of games) {
      const tcg = getTcg(id);
      if (!tcg?.searchCards) continue;
      const lang = dataLang(tcg, preferred);
      if (lang !== preferred) continue;
      // (Magic : les noms des résultats sont anglais, chercher aussi le nom traduit ne servirait à rien ici)
      const res = await tcg.searchCards(name, id === 'magic' ? 'en' : lang).catch(() => []);
      for (const r of res.slice(0, 40)) {
        // La ligne lue EST le nom de la carte (pas quelques mots épars dans le texte), assez long pour ne pas se lire
        // par hasard.
        if (similarity(name, r.name) < 0.85 || String(r.name).replace(/[^A-Za-zÀ-ÿ]/g, '').length < 5) continue;
        // `renamed` : nom lu sur une carte dont le numéro est aussi lu (voir rate et rerankByText).
        const setId = r.setId ?? (id === 'pokemon' ? r.id.replace(/-[^-]+$/, '') : null);
        // Nom de l'extension (affiché dans les possibilités proposées), absent des résultats de recherche.
        const setName = r.setName ?? (await tcg.getSets(lang).catch(() => [])).find((x) => String(x.id) === String(setId))?.name;
        // Numéro lu (« 001/030 » d'un kit dresseur) : parmi les cartes de ce nom, celle qui porte ce numéro d'abord.
        const own = numberChunks(r.number);
        const numbered = own.length ? own.filter((x) => read.has(x)).length / own.length : 0;
        out.push({ ...cand(id, lang, { ...r, setId, setName }, 0.5 + 0.1 * similarity(name, r.name) + 0.12 * numbered, `nom « ${name} »`), renamed: true });
      }
    }
    if (out.length) break;
  }
  return out;
}

// Numéros à 3 chiffres lus après un tiret ou devant une barre (bout de code : « -0o4 », « 004/ »), lettres
// confondues avec des chiffres remises en chiffres.
function partialNumbers(text) {
  const out = new Set();
  const digits = (v) => v.toUpperCase().replace(/[OQD]/g, '0').replace(/[IL]/g, '1').replace(/S/g, '5').replace(/B/g, '8');
  for (const m of String(text).matchAll(/[-–]\s?([0-9OoQDIlL]{3})(?![0-9A-Za-z])/g)) out.add(digits(m[1]));
  for (const m of String(text).matchAll(/(?<![0-9])([0-9OoQD]{3})\s?\//g)) out.add(digits(m[1]));
  return out;
}

// Morceaux d'un numéro contenant un chiffre (« T1A 001/005 » → T1A, 1, 5), zéros de tête retirés ; `all` : en
// Set, pour un texte lu.
function numberChunks(value, all = false) {
  const chunks = String(value ?? '').toUpperCase().split(/[^A-Z0-9]+/).filter((x) => /\d/.test(x))
    .map((x) => (/^\d+$/.test(x) ? String(parseInt(x, 10)) : x));
  return all ? new Set(chunks) : [...new Set(chunks)];
}

// Plusieurs cartes du même nom (ex. une dizaine de Luffy) : on départage avec le texte de la carte
// (effet, types, caractéristiques) comparé au texte lu. Pour les jeux dont les données sont sur le téléphone.
async function rerankByText(candidates, text) {
  const local = new Set(['onepiece', 'lorcana', 'riftbound', 'swu', 'cyberpunk', 'naruto', 'dbsfw', 'dbsmasters']);
  // Cartes trouvées par leur nom à la place du numéro lu (réédition, tous jeux) : leurs attaques ou effets (titres compris)
  // départagent les versions de même nom (Tyranocif obscur 30 ans : « Écrase » ; Neo Destiny : « Casse-montagne »).
  await Promise.all(candidates.filter((c) => local.has(c.tcgId) || c.renamed).slice(0, 250).map(async (c) => {
    try {
      const card = await getTcg(c.tcgId).getCard(c.id, c.setId, c.dataLang ?? c.lang);
      const cardText = c.renamed ? cardTextOf(card) : [...card.texts.map((t) => t.body), ...card.details.map(([, v]) => v)].join(' ');
      c.score += 0.6 * textOverlap(cardText, text) + (c.id.includes('_') ? 0 : 0.02); // à égalité, la version de base
      // … et l'extension d'origine plutôt qu'une réédition (OP09-119 → extension OP-09).
      if (c.tcgId === 'onepiece' && String(c.setId).replace(/-/g, '').startsWith(String(c.number).split('-')[0])) c.score += 0.03;
    } catch {
      // carte introuvable : score inchangé
    }
  }));
  return candidates;
}

// Jeux dont le code imprimé donne la langue (« • FR • », « FDN • FR », « LOB-FR001 ») : il prime sur l'écriture.
const CODED_LANG = new Set(['lorcana', 'magic', 'yugioh']);

// Langue lue sur la carte appliquée aux cartes trouvées : l'exemplaire est dans cette langue, et ses données aussi
// quand le jeu les publie (sinon anglaises : Riftbound en français). Le code d'abord, l'écriture ensuite.
export function applyLanguage(candidates, lang) {
  if (!lang) return candidates;
  for (const c of candidates) {
    if (CODED_LANG.has(c.tcgId) || c.langRead || c.lang === lang) continue; // (langue lue dans le code : gardée)
    c.lang = lang;
    c.dataLang = dataLang(getTcg(c.tcgId), lang);
  }
  return candidates;
}

// Langue de l'exemplaire, confirmée une fois la carte reconnue (jeux sans code de langue imprimé) : le texte lu est
// comparé au nom et au texte de CETTE carte dans chaque langue où le jeu la publie (Bulbizarre / Bulbasaur / Bisasam,
// effets traduits) ; la langue dont le texte correspond nettement l'emporte. Écriture japonaise, chinoise ou coréenne :
// sans ambiguïté. Langue sans données (Riftbound en français…) ou cartes identiques d'une langue à l'autre : les petits
// mots de la langue (votes cumulés sur toutes les images) départagent. Renvoie la langue, ou null (rien de sûr).
const ASIAN = new Set(['ja', 'zh', 'ko']);
// Mots d'au moins 4 lettres, sans accents ni majuscules (l'OCR perd souvent les accents).
const foldWords = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !/^\d+$/.test(w));
const cardTextOf = (card) => [
  ...(card.texts || []).flatMap((x) => [x.title, x.body]),
  ...(card.details || []).map(([, v]) => (typeof v === 'string' ? v : '')),
].filter(Boolean).join(' ');
export async function confirmLanguage(c, text, votes) {
  if (!c || CODED_LANG.has(c.tcgId) || c.langRead) return null;
  const tcg = getTcg(c.tcgId);
  const scores = votes || languageScores(text);
  const asian = Object.keys(scores).filter((l) => ASIAN.has(l)).sort((a, b) => scores[b] - scores[a])[0];
  if (asian && scores[asian] >= 3) return asian;
  // Langues latines où la carte existe : nom (×2) et texte (×3) retrouvés dans ce qui a été lu.
  const latin = tcg.languages.filter((l) => !ASIAN.has(l));
  const fetchCard = tcg.getCard.fresh || tcg.getCard;
  const found = await Promise.all(latin.map(async (l) => {
    try {
      const card = await fetchCard(c.id, c.setId, l);
      // Données retombées sur l'anglais (carte absente de cette langue) : sans valeur pour départager.
      if (!card || (l !== 'en' && card.lang && card.lang !== l)) return null;
      return { l, name: card.name, text: cardTextOf(card) };
    } catch {
      return null;
    }
  }));
  // Version identique à l'anglaise (données retombées sur l'anglais) : écartée.
  const en = found.find((x) => x?.l === 'en');
  const ok = found.filter((x) => x && (x === en || !en || `${x.name} ${x.text}` !== `${en.name} ${en.text}`));
  const read = new Set(foldWords(text));
  // Seulement des données anglaises (Riftbound, Cyberpunk : cartes françaises sans galerie officielle) : le texte lu
  // est comparé au texte anglais de la carte, sans les mots de son nom (« Jinx » est aussi imprimé sur la carte
  // française). Texte anglais retrouvé : carte anglaise ; sinon, les petits mots lus donnent sa langue.
  if (ok.length === 1 && ok[0].l === 'en') {
    const nameWords = new Set(foldWords(ok[0].name));
    const enWords = [...new Set(foldWords(ok[0].text))].filter((w) => !nameWords.has(w));
    const hits = enWords.filter((w) => read.has(w)).length;
    const ratio = enWords.length ? hits / enWords.length : 0;
    const other = Object.keys(scores).filter((l) => l !== 'en' && !ASIAN.has(l)).sort((x, y) => scores[y] - scores[x])[0];
    const otherScore = other ? scores[other] : 0;
    const enScore = scores.en || 0;
    if (hits >= 3 && ratio >= 0.2 && hits * 0.5 + enScore > otherScore) return 'en';
    if (other && otherScore >= 2 && otherScore > enScore + hits * 0.5) return tcg.englishFallback || tcg.languages.includes(other) ? other : null;
    return null;
  }
  // Mots propres à chaque version de la carte (absents de toutes les autres langues) : seuls ceux-là départagent
  // (noms propres, nombres, « Pokémon »… sont communs). Score : mots propres retrouvés dans le texte lu, + petits mots.
  const tokens = ok.map((x) => new Set(foldWords(`${x.name} ${x.text}`)));
  const ranked = ok.map((x, i) => {
    const own = [...tokens[i]].filter((w) => !tokens.some((o, j) => j !== i && o.has(w)));
    const hits = own.filter((w) => read.has(w)).length;
    return { l: x.l, s: hits + Math.min(2, (scores[x.l] || 0) * 0.1) };
  }).sort((a, b) => b.s - a.s);
  const [a, b] = ranked;
  // Assez de mots propres retrouvés, et nettement plus que pour toute autre langue.
  if (a && a.s >= 2 && a.s >= 2 * (b?.s || 0)) return a.l;
  // Pas assez de texte pour trancher par les données : petits mots (toutes les langues imprimables pour un jeu
  // affiché en anglais), mais jamais contre ce que le texte de la carte indique déjà (une autre langue en tête).
  const voted = pickLanguage(scores);
  const leader = a && a.s - (b?.s || 0) >= 0.5 ? a.l : null;
  if (voted && (tcg.englishFallback || tcg.languages.includes(voted)) && (!leader || leader === voted)) return voted;
  return null; // rien de sûr : la langue lue jusque-là est gardée
}

// Indices de langue cumulés de plusieurs images d'une même carte (un texte court ou mal lu ne suffit pas seul).
export const addLanguageScores = (total, text) => {
  const out = { ...(total || {}) };
  for (const [l, n] of Object.entries(languageScores(text))) out[l] = (out[l] || 0) + n;
  return out;
};

// codesOnly : seulement par le code imprimé (rafale : pas de recherche par nom sur un décor sans carte).
// votes : indices de langue cumulés sur les images précédentes de la même carte (voir addLanguageScores).
export async function identify(text, preferredLang, { codesOnly = false, votes = null, context = '' } = {}) {
  // Nom de la carte cherché aussi dans les autres images de la même carte (`context`, rafale) : code lu sur une image,
  // nom sur une autre.
  const named = context ? `${text}\n${context}` : text;
  const detections = detectCodes(text);
  // Langue de la carte scannée (lue sur la carte), à défaut celle choisie dans l'appli.
  const printed = pickLanguage(votes || languageScores(text));
  if (printed) preferredLang = printed;
  let candidates = [];
  for (const d of detections) {
    try {
      candidates.push(...(await BY_GAME[d.game](d, text, preferredLang, named)));
    } catch {
      // source indisponible : on continue avec les autres détections
    }
  }
  // Numéro et total lus sans code d'extension reconnu (Riftbound, Star Wars Unlimited, Naruto Mythos).
  // Même format que Pokémon (« 025/198 ») : plusieurs jeux possibles, départagés par le nom (voir plus bas).
  for (const id of BY_NUMBER_GAMES) {
    if (!candidates.some((c) => c.tcgId === id)) candidates.push(...(await byNumberTotal(id, text, preferredLang).catch(() => [])));
  }
  // Nom lu sur une autre image de la même carte (rafale) : compte comme s'il était lu sur celle-ci.
  if (context) {
    for (const c of candidates) c.score += 0.1 * Math.max(0, nameScore(c.name, named) - nameScore(c.name, text));
  }
  // Même code dans plusieurs jeux (« P-005 » One Piece / Dragon Ball, « ST01-001 » deck One Piece / Story Booster
  // Fusion World, « 025/198 ») : le nom lu sur la carte désigne le bon jeu.
  if (new Set(candidates.map((c) => c.tcgId)).size > 1) {
    for (const c of candidates) c.score += 0.15 * nameRead(c.name, named);
  }
  // Numéro lu, mais le nom imprimé est celui d'une autre carte : réédition qui garde le numéro de sa carte d'origine
  // (Collection Classique 30ᵉ Anniversaire : Tyranocif obscur « 19/109 », qui n'est pas Bekipan 19/109). Les cartes
  // de ce nom passent devant (l'illustration départage ensuite) ; celles du numéro restent proposées.
  // Jamais contre un code complet lu (extension + numéro : « OGN 261/298 », « DRI FR 224/182 »).
  if (candidates.length && !candidates.some((c) => c.setRead || nameRead(c.name, named) >= 0.5)) {
    const others = await namedInstead(named, preferredLang, [...new Set(candidates.map((c) => c.tcgId))]).catch(() => []);
    if (others.length) {
      for (const c of candidates) c.score -= 0.3;
      candidates.push(...others);
    }
  }
  if (!candidates.length && !codesOnly) {
    candidates = await byName(text, preferredLang);
    // Code lu à moitié (« oe0a-0o4 ») : son numéro final (004) départage les cartes de même nom.
    const numbers = partialNumbers(text);
    for (const c of candidates) {
      const tail = String(c.number || '').match(/(\d{3})[a-z]?$/i)?.[1];
      if (tail && numbers.has(tail)) c.score += 0.3;
    }
    // Numéro imprimé hors des formats reconnus (promo « 1 », « 567 », « B001 », « 276a/298 », jetons « T03/T04 ») :
    // parmi les versions de même nom, celle dont le numéro est lu passe devant.
    const read = numberChunks(text, true);
    for (const c of candidates) {
      const own = numberChunks(c.number);
      if (own.length) c.score += 0.12 * (own.filter((x) => read.has(x)).length / own.length);
    }
  }
  // Plusieurs versions possibles (même code ou même nom) : le texte de la carte aide à choisir.
  if (candidates.length > 1) await rerankByText(candidates, named);
  // Jeux sans code de langue imprimé : l'exemplaire prend la langue lue sur la carte, même sans données dans
  // cette langue (affiché et rangé comme carte française, images et prix de la version anglaise).
  if (printed) {
    for (const c of candidates) {
      if (!CODED_LANG.has(c.tcgId) && !c.langRead) c.lang = printed; // dataLang garde la langue des données trouvées
    }
  }
  const seen = new Set();
  const list = candidates
    .sort((a, b) => b.score - a.score)
    .filter((c) => {
      const k = `${c.tcgId}|${c.lang}|${c.id}`;
      return !seen.has(k) && seen.add(k);
    })
    .slice(0, 12);
  // Code commun à plusieurs jeux (« 025/198 » : Pokémon, Riftbound, Star Wars, Naruto ; « P-003 » : One Piece,
  // Dragon Ball) sans le nom de la carte lu : jamais sûr (pas d'ajout automatique), on continue à lire jusqu'au nom
  // ou à une illustration nettement reconnue.
  const rated = rate(list, named);
  if (new Set(list.map((c) => c.tcgId)).size > 1 && list[0] && nameRead(list[0].name, named) < 0.5) {
    rated.confidence = Math.min(rated.confidence, AMBIGUOUS);
  }
  return { printed, detections, candidates: list, ...rated };
}

// Fiabilité du résultat (0 → 1) :
// - code imprimé retrouvé : 0,88 (0,92 quand il désigne une seule carte : extension + numéro + langue) ; nom seul : 0,55 ;
// - + 0,07 si le nom de la carte est aussi lu sur la photo ;
// - − jusqu'à 0,1 si une autre carte (autre nom) est presque aussi probable ;
// - deux versions de la même carte à égalité (illustration alternative…) : « tie », plafonné à 0,94 → deux choix.
const UNIQUE_CODE = new Set(['lorcana', 'magic', 'yugioh']);
const AMBIGUOUS = 0.55; // code commun à plusieurs jeux, nom non lu : sous le seuil des deux choix et de l'ajout « à vérifier »
export const nameRead = (name, text) => {
  const latin = nameScore(name, text);
  if (latin || /[A-Za-z]/.test(name)) return latin;
  return String(text).replace(/\s/g, '').includes(String(name).replace(/\s/g, '')) ? 1 : 0; // japonais, chinois
};
function rate(list, text) {
  const [a, b] = list;
  if (!a) return { confidence: 0, tie: false };
  const byCode = !a.why.startsWith('nom');
  // Nom lu en titre sur une carte dont le numéro est lu aussi (réédition au numéro d'origine) : presque un code, mais
  // jamais sûr sur une seule image (0,93 : une 2e lecture concordante ou l'illustration la valide).
  const renamed = a.renamed ? 0.86 : 0;
  // Code qui ne désigne qu'une seule carte, tous jeux confondus (« 085/064 ») : fiable dès qu'il est relu à l'identique
  // sur une 2e image (+0,02, voir agreed), même si le nom n'est pas lisible (illustration pleine carte).
  const only = byCode && list.length === 1 ? 0.93 : 0;
  let confidence = Math.max(only, renamed, (byCode ? (UNIQUE_CODE.has(a.tcgId) ? 0.92 : 0.88) : 0.55)) + 0.07 * nameRead(a.name, text);
  let tie = false;
  if (b) {
    const gap = a.score - b.score;
    if (b.name.toLowerCase() !== a.name.toLowerCase()) {
      if (gap < 0.1) confidence -= 0.1 * (1 - gap / 0.1);
    } else if (gap < 0.03) tie = true;
  }
  confidence = Math.min(confidence, tie ? 0.94 : 0.995);
  return sharedImage(list, confidence, tie);
}

// Plusieurs images qui lisent le même code renforcent la fiabilité (+0,02 par image en accord), sans dépasser
// le plafond (une égalité entre deux versions ne se résout pas en relisant).
export const agreed = (r, agree) => Math.min(r.tie ? 0.94 : 0.995, r.confidence + 0.02 * Math.max(0, agree - 1));
export const SURE = 0.95; // au-dessus : carte validée seule
export const TWO_CHOICES = 0.9; // entre 0,90 et 0,95 : deux choix proposés ; en dessous : on continue à chercher

// Comparaison avec les images officielles (empreinte de la carte filmée) : jusqu'à VISUAL_MAX candidates.
// - la ressemblance s'ajoute au score et peut changer l'ordre (bonne illustration en tête) ;
// - nette ressemblance avec la 1re et pas avec les suivantes : égalité levée et fiabilité renforcée ;
// - aucune ressemblance avec la 1re : le code a sans doute été mal lu, fiabilité baissée.
const VISUAL_MAX = 6; // cartes comparées quand le code est lu
const VISUAL_MAX_BY_NAME = 24; // … quand seul le nom est lu (beaucoup de cartes du même nom)
const VISUAL_PRECOMPUTED = 60; // cartes comparées avec les empreintes précalculées (sans téléchargement)
// Réglé sur une carte filmée (émulateur, image dégradée) : bonne illustration 0,59, autres versions ≤ 0,37.
export const VISUAL_SAME = 0.5; // au-dessus : même illustration
const VISUAL_LOW = 0.3; // en dessous : illustration différente
const VISUAL_GAP = 0.12; // écart qui départage deux versions

// Carte reconnue par son image seule (index de toutes les cartes du jeu, lib/visualIndex.js) : la meilleure image doit
// être nettement ressemblante et devancer nettement la suivante ; le nom lu sur la carte, s'il l'est, la confirme.
// Réglé sur des cartes filmées (émulateur) : bonne carte ≥ 0,62 en général, autres ≤ 0,5.
export const IMAGE_SURE = 0.6; // au-dessus (et assez d'avance) : carte sûre
export const IMAGE_MIN = 0.5; // en dessous : rien de fiable (on continue à chercher)
const IMAGE_GAP = 0.06; // avance sur l'image suivante
export function fromImage(candidates, text) {
  if (!candidates?.length) return { candidates: [], confidence: 0, tie: false };
  const list = [...candidates]
    .map((c) => ({ ...c, score: c.visual + 0.05 * nameRead(c.name, text) }))
    .sort((a, b) => b.score - a.score);
  const [a] = list;
  // Image suivante (une même illustration peut servir à plusieurs cartes : rééditions, à égalité).
  const other = list.find((c) => c.visual < a.visual - 1e-6);
  const sameArt = list.filter((c) => Math.abs(c.visual - a.visual) < 1e-6).length > 1;
  const gap = other ? a.visual - other.visual : 1;
  let confidence = a.visual >= IMAGE_SURE && gap >= IMAGE_GAP ? 0.96 : a.visual >= IMAGE_MIN ? 0.9 : 0.5 + a.visual / 2;
  if (nameRead(a.name, text)) confidence = Math.min(0.995, confidence + 0.03);
  const tie = sameArt || (a.visual >= IMAGE_MIN && gap < IMAGE_GAP / 2);
  return { candidates: list, ...sharedImage(list, tie ? Math.min(confidence, 0.94) : confidence, tie), detections: [] };
}

export async function withVisual(result, fp, text) {
  const list = result.candidates;
  if (!fp || !imageMatchAvailable || !list?.length) return result;
  // Empreintes précalculées (fichier de l'extension, sans téléchargement d'image) : jusqu'à VISUAL_PRECOMPUTED
  // candidates comparées ; image téléchargée seulement pour les premières si la collecte ne l'a pas encore calculée.
  const download = list[0].why.startsWith('nom') ? VISUAL_MAX_BY_NAME : VISUAL_MAX;
  const max = Math.max(download, Math.min(list.length, VISUAL_PRECOMPUTED));
  const top = list.slice(0, max);
  const sims = await Promise.all(top.map((c, i) => refFingerprint(c.image, c, { download: i < download })
    .then((r) => imageSimilarity(fp, r)).catch(() => null)));
  top.forEach((c, i) => {
    c.visual = sims[i];
    if (sims[i] != null) c.score += 0.4 * sims[i];
  });
  const sorted = [...top.sort((a, b) => b.score - a.score), ...list.slice(max)];
  const base = rate(sorted, text);
  const [a, b] = sorted;
  let { confidence, tie } = base;
  if (a.visual != null) {
    // Une version de même nom sans photo (pas encore publiée) ne peut pas être écartée par l'image.
    const blind = sorted.slice(1).some((c) => !c.image && String(c.name).toLowerCase() === String(a.name).toLowerCase());
    const clear = !blind && a.visual >= VISUAL_SAME && (b?.visual == null || a.visual - b.visual >= VISUAL_GAP);
    if (blind) {
      tie = true; // (relire le même code n'y change rien : choix proposé)
      confidence = Math.min(confidence, 0.94);
    }
    if (clear) {
      tie = false;
      // Illustration nettement reconnue : preuve forte. Avec le code (ou le nom) lu, la carte est sûre ; avec le nom
      // seulement à moitié lu, deux choix.
      const byName = a.why.startsWith('nom');
      confidence = Math.min(0.995, Math.max(confidence + 0.04, byName ? (nameRead(a.name, text) ? 0.95 : 0.9) : 0.95));
      if (byName) a.why = 'image';
    } else if (a.visual < VISUAL_LOW && !(b?.visual > a.visual + VISUAL_GAP) && !a.setRead && nameRead(a.name, text) < 0.5) {
      // Illustration différente : doute, sauf code complet lu (extension + numéro + total) ou nom lu. Les cartes
      // Dresseur (petite illustration, cadre commun) et les cartes brillantes pleine illustration se comparent mal.
      confidence -= 0.1;
    }
  }
  return { ...result, candidates: sorted, ...sharedImage(sorted, confidence, tie) };
}

// Cartes proposées au choix quand le résultat n'est pas sûr : les 2 premières (4 sous TWO_CHOICES), mais toutes les
// versions à égalité de la même carte (même nom ou même image) si elles sont plus nombreuses, jusqu'à 6 : la rune
// R03a existe dans 4 extensions, la bonne ne doit jamais manquer au choix.
export function choicesOf(list, confidence) {
  const [a] = list;
  if (!a) return [];
  const base = (n) => String(n || '').replace(/\s*[([][^)\]]*[)\]]/g, '').trim().toLowerCase();
  const twins = list.filter((c) => base(c.name) === base(a.name) || (a.image && imageKey(c.image) === imageKey(a.image)));
  const n = confidence < TWO_CHOICES ? 4 : 2;
  return twins.length > n ? twins.slice(0, 6) : list.slice(0, n);
}

// Garde-fou : une autre carte en lice a exactement la même image que la première (photo d'une version reprise pour une
// autre dans les données) : l'illustration ne peut pas les départager, jamais de validation seule → choix proposé.
const imageKey = (url) => String(url || '').replace(/\?.*$/, '').replace(/_(in_1000x1000|400w|200w)\.jpg$/, '');
export function sharedImage(list, confidence, tie) {
  const [a] = list;
  const twin = a?.image && list.slice(1).some((c) => (c.id !== a.id || c.tcgId !== a.tcgId) && imageKey(c.image) === imageKey(a.image));
  return twin ? { confidence: Math.min(confidence, 0.94), tie: true } : { confidence, tie };
}
