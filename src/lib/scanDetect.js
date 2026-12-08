// Détection des codes imprimés sur une carte à partir du texte lu par l'OCR (fonction pure, sans réseau).
// Chaque jeu a un format reconnaissable, ce qui permet de deviner le jeu sans le demander :
//   One Piece  OP09-119, ST15-001, EB01-012, PRB02-005, P-001
//   Riftbound  OGN-030/298
//   Lorcana    204/204 • FR • 1
//   Magic      0163 FDN • FR (et « U 0163 ») — ou 163/281 U, FDN • EN (2016-2022)
//   Yu-Gi-Oh!  LOB-FR001, MP24-EN123
//   Pokémon    004/084, TG05/TG30, SV001/SV122

// L'OCR confond souvent lettres et chiffres dans les numéros.
const toDigits = (s) => s.replace(/[OQD]/g, '0').replace(/[IL|]/g, '1').replace(/Z/g, '2').replace(/S/g, '5').replace(/B/g, '8');
const D = '[0-9OQDILZSB]'; // « chiffre » tolérant
// Langue imprimée devant le numéro (Pokémon : « DRI FR 224/182 »).
const PRINTED_LANGS = 'FR|EN|DE|IT|ES|PT';
// … et l'inverse dans les codes d'extension (« 0P09 » pour OP09, « 8T1 » pour BT1, « 5FD » pour SFD).
export const toLetters = (s) => s.replace(/0/g, 'O').replace(/8/g, 'B').replace(/5/g, 'S').replace(/7/g, 'T').replace(/6/g, 'G').replace(/1/g, 'I');
const LOOKALIKE = { O: '[O0Q]', B: '[B8]', S: '[S5]', T: '[T7]', G: '[G6]', I: '[I1L]', D: '[D0]' };
// Motif tolérant pour un code de lettres : « OP » → « [O0Q]P ».
const fuzzy = (word) => [...word].map((ch) => LOOKALIKE[ch] || ch).join('');
const fuzzyAlt = (words) => words.map(fuzzy).join('|');
// Retrouve le code exact d'une liste à partir de ce que l'OCR a lu.
const canonical = (read, words) => words.find((w) => new RegExp(`^(${fuzzy(w)})$`).test(read)) || toLetters(read);

export function normalizeOcr(text) {
  return String(text || '')
    .toUpperCase()
    .replace(/[•·∙●◆*]/g, '•')
    .replace(/[–—−]/g, '-')
    .replace(/[ \t]+/g, ' ');
}

const POKEMON_PREFIXES = new Set(['TG', 'GG', 'SV', 'RC', 'SH', 'H', 'SWSH', 'SM', 'XY', 'BW', 'DP']);
const RIFT_SETS = ['OGN', 'OGS', 'SFD', 'UNL', 'VEN', 'RAD', 'ARC', 'JDG', 'OPP', 'PR'];
// Point séparant les parties d’un code minuscule (Riftbound, Lorcana), tel que l’OCR le lit souvent : « : », « / », « ° », « | »…
const CODE_SEP = `[-•.*:/°»«|,'’]`;
// Extension Riftbound lue, à une lettre près (« VFN », « 0GN ») ou une lettre manquante (« EN » pour VEN) ; null sinon.
const riftSet = (read) => {
  const exact = RIFT_SETS.find((w) => new RegExp(`^(${fuzzy(w)})$`).test(read));
  if (exact) return exact;
  const r = toLetters(read);
  const near = RIFT_SETS.filter((w) => w.length >= 3 && (
    (r.length === w.length && [...r].filter((ch, i) => ch !== w[i]).length <= 1) ||
    (r.length === w.length - 1 && [...w].some((_, i) => w.slice(0, i) + w.slice(i + 1) === r))));
  return near.length === 1 ? near[0] : null;
};
const OP_SETS = ['OP', 'ST', 'EB', 'PRB'];
const FW_SETS = ['FB', 'FS', 'SB', 'FP', 'ST']; // ST : Story Booster (« ST01-001 », même format que les decks One Piece)
const DBS_SETS = ['BT', 'TB', 'SD', 'EX', 'DB', 'XD', 'BE', 'EB'];
const YGO_LANGS = { EN: 'en', E: 'en', FR: 'fr', F: 'fr', DE: 'de', G: 'de', IT: 'it', I: 'it', SP: 'es', S: 'es', KR: 'ko', K: 'ko' };
const MAGIC_LANGS = new Set(['EN', 'FR', 'DE', 'IT', 'ES', 'PT', 'JA', 'KO', 'RU', 'ZHS', 'ZHT', 'PH']);

// Code d'extension imprimé sur les cartes Pokémon récentes (« SSP FR », « PRE EN ») → extension.
export const POKEMON_SET_CODES = {
  SVI: 'sv01', PAL: 'sv02', OBF: 'sv03', MEW: 'sv03.5', PAR: 'sv04', PAF: 'sv04.5', TEF: 'sv05', TWM: 'sv06', SFA: 'sv06.5',
  SCR: 'sv07', SSP: 'sv08', PRE: 'sv08.5', JTG: 'sv09', DRI: 'sv10', BLK: 'sv10.5b', WHT: 'sv10.5w', MEG: 'me01', PFL: 'me02',
  ASC: 'me02.5', POR: 'me03', CRI: 'me04', PBL: 'me05', SSH: 'swsh1', RCL: 'swsh2', DAA: 'swsh3', CPA: 'swsh3.5', VIV: 'swsh4', SHF: 'swsh4.5', BST: 'swsh5',
  CRE: 'swsh6', EVS: 'swsh7', CEL: 'cel25', FST: 'swsh8', BRS: 'swsh9', ASR: 'swsh10', PGO: 'swsh10.5', LOR: 'swsh11',
  SIT: 'swsh12', CRZ: 'swsh12.5',
  // Promos (« MEP FR 080 », « SVP EN 123 ») : numéro sans total.
  SVP: 'svp', MEP: 'mep',
};
const POKEMON_PROMO_CODES = ['SVP', 'MEP'];
const BLACK_STAR = { SWSH: 'swshp', SM: 'smp', XY: 'xyp', BW: 'bwp', HGSS: 'hgssp', DP: 'dpp' };

// Une lettre près : « PRF » pour PRE.
const nearPokemonSet = (code) => Object.keys(POKEMON_SET_CODES).some((k) => [...k].filter((ch, i) => ch !== code[i]).length <= 1);

export function detectCodes(rawText) {
  const t = normalizeOcr(rawText);
  const found = [];
  const add = (d) => { if (!found.some((f) => f.game === d.game && f.code === d.code)) found.push(d); };

  // One Piece (tiret, point, puce ou simple espace entre l'extension et le numéro : « OP09 119 »)
  for (const m of t.matchAll(new RegExp(`\\b(${fuzzyAlt(OP_SETS)})\\s?(${D}{2})(?:\\s?[-•.]\\s?|\\s)(${D}{3})\\b`, 'g'))) {
    add({ game: 'onepiece', code: `${canonical(m[1], OP_SETS)}${toDigits(m[2])}-${toDigits(m[3])}` });
  }
  // Promos « P-003 » : même format chez One Piece et Dragon Ball Super Masters (départagés par le nom).
  for (const m of t.matchAll(new RegExp(`\\bP\\s?-\\s?(${D}{3})\\b`, 'g'))) {
    add({ game: 'onepiece', code: `P-${toDigits(m[1])}` });
    add({ game: 'dbsmasters', code: `P-${toDigits(m[1])}` });
  }

  // Dragon Ball Super Fusion World : FB01-001, FS01-01, SB01-001, FP01-001
  for (const m of t.matchAll(new RegExp(`\\b(${fuzzyAlt(FW_SETS)})\\s?(${D}{2})(?:\\s?[-•.]\\s?|\\s)(${D}{2,3})\\b`, 'g'))) {
    add({ game: 'dbsfw', code: `${canonical(m[1], FW_SETS)}${toDigits(m[2])}-${toDigits(m[3])}` });
  }
  // Dragon Ball Super Masters : BT1-001, TB1-001, SD1-01, EX01-01, DB1-001, XD1-01
  for (const m of t.matchAll(new RegExp(`\\b(${fuzzyAlt(DBS_SETS)})\\s?(${D}{1,2})(?:\\s?[-•.]\\s?|\\s)(${D}{2,3})\\b`, 'g'))) {
    add({ game: 'dbsmasters', code: `${canonical(m[1], DBS_SETS)}${toDigits(m[2])}-${toDigits(m[3])}` });
  }
  // Hors série Dragon Ball : promos Fusion World « FP-107 », marqueurs d'énergie « BT32-EM06 », « M-54 » (Masters) et
  // « E03-05 » (Fusion World). Sans extension (« FP-», « M-», « E03- ») : départagés par le nom comme les promos « P- ».
  for (const m of t.matchAll(new RegExp(`\\bFP\\s?-\\s?(${D}{3})\\b`, 'g'))) add({ game: 'dbsfw', code: `FP-${toDigits(m[1])}` });
  for (const m of t.matchAll(new RegExp(`\\b${fuzzy('BT')}\\s?(${D}{1,2})\\s?-\\s?EM\\s?(${D}{2})\\b`, 'g'))) {
    add({ game: 'dbsmasters', code: `BT${toDigits(m[1])}-EM${toDigits(m[2])}` });
  }
  for (const m of t.matchAll(new RegExp(`\\bM\\s?-\\s?(${D}{2})\\b`, 'g'))) add({ game: 'dbsmasters', code: `M-${toDigits(m[1])}` });
  for (const m of t.matchAll(new RegExp(`\\bE(${D}{2})\\s?-\\s?(${D}{2})\\b`, 'g'))) add({ game: 'dbsfw', code: `E${toDigits(m[1])}-${toDigits(m[2])}` });

  // Riftbound : « OGN-030/298 », mais aussi « OGN • 030/298 » ou « OGN 030/298 » ; « 300* » pour les signatures
  for (const m of t.matchAll(new RegExp(`\\b(${fuzzyAlt(RIFT_SETS)})\\s?[-•.]?\\s?(${D}{3}[A-Z]?)([*•])?\\s?\\/\\s?(${D}{3})\\b`, 'g'))) {
    // Étoile des signatures (parfois lue comme un point) : la signature seule, pas la version sans signature.
    const num = toDigits(m[2].slice(0, 3)) + m[2].slice(3).toLowerCase() + (m[3] ? '*' : '');
    const set = canonical(m[1], RIFT_SETS);
    add({ game: 'riftbound', set, code: `${set}-${num}`, total: toDigits(m[4]) });
  }

  // Riftbound, jetons (« SFD • T02 », « VEN-T04 », recto-verso « T02 // T03 » : chaque face lue) et runes (« VEN • R03a »,
  // « RAD-R01 ») : pas de total imprimé, code minuscule souvent mal lu. Point lu comme « : », « / », « ° », « | »… ;
  // extension à une lettre près (« VFN », « EN ») ; lettre de version détachée (« R03 a » est R03a, pas R03).
  // Rune sans extension lisible (« R03a » seul) : seulement si « RUNE » est lu (toutes les extensions, l'illustration
  // départage).
  for (const m of t.matchAll(new RegExp(`(?:\\b([A-Z0-9]{2,3})\\s?${CODE_SEP}?\\s?|\\b)([TR])\\s?(${D}{2})\\s?([AB])?\\b`, 'g'))) {
    const set = m[1] ? riftSet(m[1]) : null;
    if (!set && (m[2] !== 'R' || !/\bRUNE/.test(t))) continue;
    const letter = m[2] === 'R' ? (m[4] || '').toLowerCase() : '';
    const code = `${m[2]}${toDigits(m[3])}${letter}`;
    add({ game: 'riftbound', set, code: set ? `${set}-${code}` : code, total: null });
  }

  // Riftbound, cartes spéciales : « RAD • SP5/005 » ou « SP5/005 » (extension pas toujours lue).
  for (const m of t.matchAll(new RegExp(`(?:\\b(${fuzzyAlt(RIFT_SETS)})\\s?[-•.]?\\s?)?\\b[S5]P\\s?(${D}{1,2})\\s?\\/\\s?(${D}{3})\\b`, 'g'))) {
    const set = m[1] ? canonical(m[1], RIFT_SETS) : null;
    const num = `SP${parseInt(toDigits(m[2]), 10)}/${toDigits(m[3])}`;
    add({ game: 'riftbound', set, code: set ? `${set}-${num}` : num, total: toDigits(m[3]) });
  }
  // Langue imprimée à la fin du code Riftbound (« VEN • R03a • FR », « OGN • 030/298 • FR », promo « RAD • R03b • P •
  // EN ») : la langue de l'exemplaire, même sans texte pour la deviner (runes, jetons, champs de bataille).
  const rift = found.filter((f) => f.game === 'riftbound');
  if (rift.length) {
    const m = t.match(new RegExp(`\\d[A-Z]?\\*?\\s?${CODE_SEP}\\s?(?:P\\s?${CODE_SEP}\\s?)?(EN|FR|DE|IT|ES|ZH|JA|KO)\\b`));
    if (m) for (const f of rift) f.lang = m[1].toLowerCase();
  }

  // Lorcana : numéro/total • langue • extension (point mal lu toléré)
  for (const m of t.matchAll(new RegExp(`\\b(${D}{1,3})\\s?\\/\\s?(${D}{2,3})\\s*${CODE_SEP}\\s*(EN|FR|DE|IT|ES|JA|ZH)\\s*${CODE_SEP}\\s*(${D}{1,2}|Q${D})\\b`, 'g'))) {
    const set = m[4].startsWith('Q') ? `Q${toDigits(m[4].slice(1))}` : String(parseInt(toDigits(m[4]), 10));
    add({ game: 'lorcana', number: String(parseInt(toDigits(m[1]), 10)), total: toDigits(m[2]), lang: m[3].toLowerCase(), set, code: `${parseInt(toDigits(m[1]), 10)}/${set}` });
  }
  const isLorcana = found.some((f) => f.game === 'lorcana');

  // Magic : code d'extension (au moins une lettre) • langue, + numéro de collection
  let magicOnly = true; // une carte Magic trouvée exclut le format Pokémon (sauf code d'extension Pokémon, voir plus bas)
  if (!isLorcana) {
    // Pas au milieu d'un nom composé (« CHEF-DE-FER », « ROC-DE-FER » : « DE » n'y est pas la langue allemande).
    const setLang = [...t.matchAll(/(?<![A-Z0-9]-)\b([A-Z0-9]{3,5})\s*[•.\-]\s*(EN|FR|DE|IT|ES|PT|JA|KO|RU|ZHS|ZHT|PH)\b(?!-)/g)]
      .find((m) => /[A-Z]/.test(m[1]) && MAGIC_LANGS.has(m[2]));
    // Code d'extension Pokémon (« PRE•FR 121/131 », numéro/total) : pas une carte Magic. À une lettre près
    // (« PRF•FR ») on garde les deux pistes (Magic « AER•FR 121/184 » existe aussi), départagées par le nom.
    const pokemonTotal = /\d{1,3}\s?\/\s?\d{2,3}/.test(t);
    // (marque de règlement collée devant : « IPRE•FR » est PRE)
    const pkSet = setLang && toLetters(setLang[1]);
    if (setLang && pokemonTotal && (POKEMON_SET_CODES[pkSet] || (pkSet.length === 4 && /^[A-J]/.test(pkSet) && POKEMON_SET_CODES[pkSet.slice(1)]))) {
      magicOnly = false;
    } else if (setLang && POKEMON_PROMO_CODES.includes(pkSet)) {
      // Promo Pokémon (« MEP•FR 080 ») : pas une carte Magic (voir plus bas).
      magicOnly = false;
    } else if (setLang) {
      if (pokemonTotal && setLang[1].length === 3 && nearPokemonSet(toLetters(setLang[1]))) magicOnly = false;
      // (au moins un vrai chiffre : « COLD » dans « THE MISTY MOUNTAINS COLD » n'est pas « C 010 »)
      const num =
        t.match(new RegExp(`\\b[CURMSLTP]\\s?(?=${D}{0,3}\\d)(${D}{3,4})\\b`))?.[1] ||
        t.match(new RegExp(`\\b(${D}{1,4})\\s?\\/\\s?${D}{2,4}\\s+[CURMSLTP]\\b`))?.[1] ||
        t.match(/\b(\d{3,4})\b/)?.[1];
      if (num) {
        const number = String(parseInt(toDigits(num), 10));
        add({ game: 'magic', set: setLang[1].toLowerCase(), number, lang: setLang[2].toLowerCase(), code: `${setLang[1]} ${number}` });
      }
    }
  }

  // Yu-Gi-Oh! (ignoré si un code One Piece / Riftbound a déjà été trouvé : formats voisins)
  if (!found.some((f) => ['onepiece', 'riftbound', 'dbsfw', 'dbsmasters'].includes(f.game))) {
    // Numéro à 3 caractères, parfois précédé de lettres : decks et Speed Duel « SBC1-ENA01 », « LAVD-ENL01 »,
    // promos d’avant-première « DAMA-ENSP1 », lots de tournoi « 25YC-ENP10 », jetons « SR05-ENTKN ».
    for (const m of t.matchAll(new RegExp(`\\b([A-Z0-9]{2,5})-(EN|FR|DE|IT|PT|SP|JP|KR|E|F|G|I|S|P)?(TKN|[A-Z]{2}\\d|[A-Z]\\d{2}|${D}{3})\\b`, 'g'))) {
      // « OP09-119 » est un code One Piece, mais « OP21-EN001 » (avec la langue) un pack Yu-Gi-Oh!. Extension sans
      // lettre (« 2021-EN001 », lot de tournoi) : seulement avec la langue.
      if ((!/[A-Z]/.test(m[1]) && !m[2]) || (/^(OP|ST|EB|PRB)\d*$/.test(m[1]) && !m[2])) continue;
      const langCode = m[2] || '';
      // Lettres lues comme des chiffres (« O01 » → 001) ; la forme lue est essayée aussi (« S36 » de « ENS36 »).
      const digits = toDigits(m[3]);
      const num = /^\d{3}$/.test(digits) ? digits : m[3];
      add({ game: 'yugioh', prefix: m[1], num, raw: m[3], lang: YGO_LANGS[langCode] || 'en', langCode, code: `${m[1]}-${langCode}${num}` });
    }
  }

  // Pokémon : numéro/total (si aucun format plus précis n'a été trouvé)
  if (!found.some((f) => ['lorcana', 'riftbound'].includes(f.game) || (f.game === 'magic' && magicOnly))) {
    // Numéro collé à la langue ou au code d'extension (« DRI FR224/182 », « IDRIFR224/182 ») : lu quand même.
    for (const m of t.matchAll(new RegExp(`(?:\\b|(?<=${PRINTED_LANGS}))([A-Z]{0,3}${D}{1,3})\\s?\\/\\s?([A-Z]{0,3}${D}{2,3})\\b`, 'g'))) {
      // Préfixe de lettres seulement s'il existe chez Pokémon (TG05, SV001…) ; sinon « O04 » est un « 004 » mal lu,
      // et des lettres qui ne ressemblent à aucun chiffre (« FR » de « FR224 ») ne font pas partie du numéro.
      const fix = (s) => {
        const [, p, n] = s.match(/^([A-Z]*)(.*)$/);
        if (POKEMON_PREFIXES.has(p)) return p + toDigits(n);
        const all = toDigits(s);
        return /^\d+$/.test(all) ? all : toDigits(n);
      };
      const number = fix(m[1]);
      const total = fix(m[2]);
      const numericTotal = /^\d+$/.test(total) ? parseInt(total, 10) : null;
      if (numericTotal && numericTotal < 10) continue; // ex. « 1/2 » dans un texte
      add({ game: 'pokemon', number, total, code: `${number}/${total}` });
    }
    // Promos récentes : extension, langue, numéro sans total (« MEP FR 080 », « SVP•EN 123 »).
    for (const m of t.matchAll(new RegExp(`\\b(${fuzzyAlt(POKEMON_PROMO_CODES)})\\s?[•.\\-]?\\s?(?:${PRINTED_LANGS})?\\s?[•.\\-]?\\s?(${D}{3})\\b`, 'g'))) {
      const set = canonical(m[1], POKEMON_PROMO_CODES);
      add({ game: 'pokemon', set: POKEMON_SET_CODES[set], number: toDigits(m[2]), total: null, code: `${set} ${toDigits(m[2])}` });
    }
    // … lus dans l'autre ordre (« 080 MEP FR » : numéro et extension sur deux zones de texte).
    for (const m of t.matchAll(new RegExp(`\\b(${D}{3})\\s+(${fuzzyAlt(POKEMON_PROMO_CODES)})\\s?[•.\\-]?\\s?(?:${PRINTED_LANGS})\\b`, 'g'))) {
      const set = canonical(m[2], POKEMON_PROMO_CODES);
      add({ game: 'pokemon', set: POKEMON_SET_CODES[set], number: toDigits(m[1]), total: null, code: `${set} ${toDigits(m[1])}` });
    }
    // Promos Black Star plus anciennes : préfixe collé au numéro, sans total (« SWSH001 », « SM01 », « XY01 », « BW01 »,
    // « HGSS01 », « DP01 »).
    for (const m of t.matchAll(/\b(SWSH|HGSS|SM|XY|BW|DP)(\d{2,3})\b/g)) {
      add({ game: 'pokemon', set: BLACK_STAR[m[1]], number: `${m[1]}${m[2]}`, total: null, code: `${m[1]}${m[2]}` });
    }
  }
  return found;
}

// Lignes susceptibles d'être le nom de la carte (en haut, surtout des lettres).
export function nameCandidates(lines) {
  return lines
    .map((l) => l.trim())
    .filter((l) => l.length >= 3 && l.length <= 40 && /[A-Za-zÀ-ÿ]{3}/.test(l) && !/\d{2,}/.test(l))
    // Filigrane des images officielles One Piece (« SAMPLE », souvent mal lu : SAMPIE, SAMPLF…)
    .filter((l) => similarity(l, 'SAMPLE') < 0.6)
    // Types de carte imprimés (« SPELL », « LEADER »…) : ce ne sont pas des noms.
    .filter((l) => !CARD_TYPE_WORDS.has(fold(l)))
    .slice(0, 4);
}

const CARD_TYPE_WORDS = new Set([
  'spell', 'unit', 'gear', 'rune', 'legend', 'battlefield', 'champion', 'leader', 'character', 'event', 'stage',
  'personnage', 'evenement', 'lieu', 'instant', 'sorcery', 'creature', 'artifact', 'enchantment', 'land', 'planeswalker',
  'ephemere', 'rituel', 'trainer', 'dresseur', 'supporter', 'item', 'objet', 'energy', 'energie', 'action', 'chanson',
  'song', 'location', 'basic', 'base', 'niveau', 'stage', 'pokemon', 'spell card', 'trap card', 'carte magie', 'carte piege',
]);

// Part des mots significatifs d'un texte de carte (effet, types…) retrouvés dans le texte lu.
// Sert à départager plusieurs cartes de même nom (ex. les nombreuses versions de Luffy).
export function textOverlap(cardText, ocrText) {
  const words = [...new Set(fold(cardText).split(' ').filter((w) => w.length >= 5))];
  if (words.length < 3) return 0;
  const text = ` ${fold(ocrText)} `;
  return words.filter((w) => text.includes(w)).length / words.length;
}

// Similarité de deux textes (coefficient de Dice sur les paires de lettres) : tolère les fautes de lecture
// de l'OCR (« Lufiy » ≈ « Luffy »). 1 = identiques, 0 = rien en commun.
// Paires de lettres d'un nom, gardées en mémoire (les noms des catalogues sont comparés à chaque recherche par le nom :
// les recalculer bloquait l'application).
const PAIRS = new Map();
const pairsOf = (s) => {
  const key = String(s);
  let hit = PAIRS.get(key);
  if (hit) return hit;
  const f = fold(key).replace(/ /g, '');
  const map = new Map();
  for (let i = 0; i < f.length - 1; i++) {
    const p = f.slice(i, i + 2);
    map.set(p, (map.get(p) || 0) + 1);
  }
  hit = { map, total: Math.max(0, f.length - 1) };
  if (PAIRS.size > 80000) PAIRS.clear();
  PAIRS.set(key, hit);
  return hit;
};

export function similarity(a, b, min = 0) {
  const pa = pairsOf(a);
  const pb = pairsOf(b);
  const total = pa.total + pb.total;
  if (!total) return 0;
  // Borne haute (tailles trop différentes) : inutile de comparer si elle reste sous le minimum demandé.
  if (min && (2 * Math.min(pa.total, pb.total)) / total < min) return 0;
  let inter = 0;
  for (const [p, n] of pb.map) inter += Math.min(n, pa.map.get(p) || 0);
  return (2 * inter) / total;
}

const fold =(s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Part des mots du nom de la carte présents dans le texte lu (0 → 1).
export function nameScore(cardName, ocrText) {
  const words = fold(cardName).split(' ').filter((w) => w.length >= 3);
  if (!words.length) return 0;
  const text = ` ${fold(ocrText)} `;
  return words.filter((w) => text.includes(` ${w} `) || text.includes(w)).length / words.length;
}

// Langue imprimée sur la carte, devinée par ses petits mots (« vous », « the », « der »…) ou son écriture
// (kana → japonais, idéogrammes seuls → chinois). null si le texte ne permet pas de trancher.
// Petits mots et vocabulaire des jeux de cartes, par langue (les mots communs à plusieurs langues sont évités).
const LANG_WORDS = {
  fr: 'le la les des du une est vous votre vos pour avec quand dans sur chaque adversaire peut cette ses leur qui pioche piochez main tour jouez jouee lorsque cartes carte defaussez defausse degats ennemie ennemi unite unites allie allies gagnez cible ciblez puis aussi chaque fois si votre adverse attaque attaquant bataille champ mettez ajoutez renvoyez inflige infligez points puissance cout coute pendant jusqu fin debut ce cet ces ou',
  en: 'the you your when this that with each opponent may from into its and of to draw hand turn play card cards whenever discard damage enemy unit units ally allies gain target then also if attack attacking battle field put add return deal deals points power cost costs during until end start an or',
  de: 'der die das und ein eine einen deine du wenn mit auf jede kann karte karten gegner deinen ziehe hand zug spiele dem den des einer abwerfen schaden feindliche einheit einheiten verbundete ziel dann auch angriff schlacht lege fuge zuruck bis ende beginn oder ist nicht',
  it: 'il lo gli della delle tuo tua tuoi quando con ogni avversario puoi questa questo pesca mano turno gioca carte carta scarta danni nemica nemico unita alleata alleato bersaglio poi anche attacco battaglia aggiungi metti fino fine inizio oppure non che',
  es: 'el los las del tu tus cuando con cada oponente puedes esta este roba mano turno juega cartas carta descarta dano enemiga enemigo unidad unidades aliada aliado objetivo luego tambien ataque batalla anade pon hasta final inicio que no',
  pt: 'o os do da dos das teu tua quando com cada oponente podes esta este compra mao turno joga cartas voce carta descarta dano inimiga inimigo unidade aliada alvo depois tambem ataque batalha adiciona coloca ate fim inicio nao',
};
const LANG_SETS = Object.fromEntries(Object.entries(LANG_WORDS).map(([l, w]) => [l, new Set(w.split(' '))]));
// Lettres propres à une langue (comptées une demi-voix chacune) : é è ç ê pour le français, ä ö ü ß pour l'allemand…
const LANG_LETTERS = { fr: /[éèêëçàùûœ]/gi, de: /[äöüß]/gi, es: /[ñ¿¡]/gi, it: /[ìòàù]/gi, pt: /[ãõç]/gi };

// Indices de langue d'un texte : { fr: 4.5, en: 1, ja: 12… }. S'additionnent d'une image à l'autre (voir pickLanguage).
export function languageScores(text) {
  const raw = String(text || '');
  const scores = {};
  const add = (l, n) => { if (n) scores[l] = (scores[l] || 0) + n; };
  const kana = (raw.match(/[\u3040-\u30ff]/g) || []).length;
  const han = (raw.match(/[\u4e00-\u9fff]/g) || []).length;
  const hangul = (raw.match(/[\uac00-\ud7af]/g) || []).length;
  const latin = (raw.match(/[A-Za-z]/g) || []).length;
  // Écriture asiatique seulement si elle domine (quelques signes isolés : erreurs de lecture d'une carte latine).
  if (kana >= 3 && kana + han >= latin * 0.3) add('ja', kana + han);
  else if (han >= 4 && han >= latin * 0.3) add('zh', han);
  if (hangul >= 3 && hangul >= latin * 0.3) add('ko', hangul);
  const words = fold(raw).split(' ');
  for (const [l, set] of Object.entries(LANG_SETS)) add(l, words.filter((w) => set.has(w)).length);
  for (const [l, re] of Object.entries(LANG_LETTERS)) add(l, 0.5 * (raw.match(re) || []).length);
  return scores;
}

// Langue la plus probable : assez d'indices, et nettement plus que la suivante (beaucoup de mots se ressemblent).
export function pickLanguage(scores) {
  const sorted = Object.entries(scores || {}).sort((x, y) => y[1] - x[1]);
  const [lang, best = 0] = sorted[0] || [];
  const second = sorted[1]?.[1] || 0;
  return lang && best >= 3 && best >= second * 1.5 ? lang : null;
}

export const detectLanguage = (text) => pickLanguage(languageScores(text));
