// Cartes Topps (sport) : pas de catalogue, la fiche est pré-remplie d'après le texte lu sur la carte par le scan
// (recto : joueur, équipe, série ; verso : numéro, ©année, statistiques qui trahissent le sport), puis vérifiée à la main.
import { nameCandidates } from './scanDetect';

// Catégories proposées sur la fiche (clés enregistrées ; libellés traduits à l'affichage) : Topps fait du sport mais
// aussi Marvel, Star Wars, Disney, du catch, Garbage Pail Kids…
export const SPORTS = ['Football', 'Baseball', 'Basketball', 'Football américain', 'Formule 1', 'Hockey', 'Catch (WWE)', 'Marvel', 'Star Wars', 'Disney', 'Garbage Pail Kids', 'Autre'];

// Séries Topps (et Bowman, sa marque) reconnues dans le texte, de la plus précise à la plus générale.
const SERIES = [
  'Star Wars Chrome', 'Star Wars Masterwork', 'Star Wars Galaxy', 'Marvel Chrome', 'Garbage Pail Kids',
  'Bowman Chrome', 'Bowman Draft', 'Bowman Sterling', 'Bowman', 'Topps Chrome Sapphire', 'Topps Chrome', 'Chrome',
  'Stadium Club', 'Finest', 'Heritage', 'Allen & Ginter', 'Gypsy Queen', 'Archives', 'Gallery', 'Tribute', 'Dynasty',
  'Museum Collection', 'Inception', 'Sterling', 'Definitive', 'Transcendent', 'Update', 'Series 1', 'Series 2',
  'Match Attax Extra', 'Match Attax', 'Turbo Attax', 'Merlin', 'Lightning', 'Pristine', 'Deco', 'Now', 'Total',
];

const PARALLELS = [
  'Superfractor', 'Gold Refractor', 'Orange Refractor', 'Red Refractor', 'Blue Refractor', 'Green Refractor',
  'Purple Refractor', 'Black Refractor', 'Atomic Refractor', 'X-Fractor', 'Prism Refractor', 'Refractor', 'Wave',
  'Speckle', 'Sapphire', 'Gold', 'Silver', 'Orange', 'Red', 'Blue', 'Green', 'Purple', 'Black', 'Rainbow Foil', 'Foil',
];

// Indices du sport : ligues, compétitions, statistiques imprimées au verso.
const SPORT_HINTS = [
  ['Star Wars', /\b(STAR WARS|JEDI|SITH|MANDALORIAN|SKYWALKER|LUCASFILM)\b/i],
  ['Marvel', /\b(MARVEL|AVENGERS|X-MEN|SPIDER-MAN|SPIDERMAN)\b/i],
  ['Disney', /\b(DISNEY|PIXAR)\b/i],
  ['Garbage Pail Kids', /\b(GARBAGE PAIL KIDS|GPK)\b/i],
  ['Catch (WWE)', /\b(WWE|WRESTLING|WRESTLEMANIA|AEW)\b/i],
  ['Formule 1', /\b(F1|FORMULA\s?1|FORMULE\s?1|GRAND PRIX|TURBO ATTAX)\b/i],
  ['Baseball', /\b(MLB|BASEBALL|BATS|THROWS|RBI|ERA|HOME RUNS?|PITCHER|OUTFIELD|INFIELD|CATCHER)\b/i],
  ['Basketball', /\b(NBA|WNBA|BASKETBALL|REBOUNDS|ASSISTS)\b/i],
  ['Football américain', /\b(NFL|TOUCHDOWNS?|QUARTERBACK|RUSHING|PASSING YDS)\b/i],
  ['Hockey', /\b(NHL|HOCKEY)\b/i],
  ['Football', /\b(UEFA|CHAMPIONS LEAGUE|PREMIER LEAGUE|BUNDESLIGA|LIGA|SERIE A|LIGUE 1|MLS|FIFA|MATCH ATTAX|MERLIN|GOALS?|FOOTBALL|SOCCER|STRIKER|MIDFIELDER|DEFENDER|GOALKEEPER)\b/i],
];

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\&]/g, '\\$&');
const SERIES_RE = new RegExp(`\\b(${SERIES.map(escape).join('|')})\\b`, 'i');
// Marques de club ou franchises connues : la ligne qui en porte une est l'équipe, jamais le joueur.
const TEAM = /\b(FC|CF|AFC|SC|SSC|AC|AS|UNITED|CITY|REAL|ATLETICO|ATLÉTICO|SPORTING|OLYMPIQUE|BORUSSIA|BAYERN|INTER|JUVENTUS|BARCELONA|ARSENAL|CHELSEA|LIVERPOOL|SAINT-GERMAIN|SAINT GERMAIN|TOTTENHAM|PSG|YANKEES|DODGERS|RED SOX|METS|CUBS|GIANTS|ANGELS|BRAVES|ASTROS|LAKERS|CELTICS|WARRIORS|BULLS|KNICKS|HEAT|RED BULL|FERRARI|MERCEDES|MCLAREN|WILLIAMS|ALPINE|ASTON MARTIN)\b/i;
// Mentions imprimées qui ne sont jamais le nom du joueur.
const NOT_NAME = /\b(TOPPS|MARVEL|DISNEY|PIXAR|STAR WARS|LUCASFILM|WWE|BOWMAN|ATTAX|REFRACTOR|ROOKIE|AUTOGRAPH|CERTIFIED|RELIC|PATCH|CARD|SERIES|LEAGUE|UEFA|COMPANY|INC|LTD|EDITION|LIMITED|PARALLEL|INSERT|CHECKLIST|STATS?|TEAM|CLUB|BATS|THROWS|FUTURE STARS|INK (?:AND|&) PAINT|FACSIMILE|DEFENDER|MIDFIELDER|GOALKEEPER|FORWARD|STRIKER|WINGER|FULL[- ]?BACK|CENTRE[- ]BACK|CENTER[- ]BACK|PITCHER|CATCHER|OUTFIELDER|INFIELDER|SHORTSTOP|QUARTERBACK|LINEBACKER|RUNNING BACK|WIDE RECEIVER|TIGHT END|POINT GUARD|SHOOTING GUARD|POWER FORWARD|GOALTENDER)\b/i;
// Nom possible : des lettres, et au plus un nombre à la fin qui n'est pas une année (« Spider-Man 2099 », « Doom 2099 »,
// « Agent 13 » ; pas « June 2024 »).
const NAME_LINE = /^[\p{L}'’.\- ]*\p{L}{3}[\p{L}'’.\- ]*(?: \d{2,4})?$/u;
const isNameLine = (l) => { const n = Number(l.match(/ (\d{2,4})$/)?.[1] || 0); return NAME_LINE.test(l) && !(n >= 1900 && n < 2050); };
// Personnages dont le nom ressemble à un numéro de carte (« X-23 », « BB-8 », « R2-D2 »), reconnus dans leur univers ou
// quand ils sont écrits sur les deux faces (le numéro de la carte n'est qu'au dos).
const CODE = /^(?=.*\d)[A-Z0-9]{1,5}-[A-Z0-9]{1,5}$/;
const CODE_NAME = /^(X-23|BB-\d+E?|R\d-[A-Z]\d{1,2}|C-3PO|IG-\d{2}[A-Z]?|K-2SO|L3-37|D-O|BD-\d+|4-LOM|2-1B|M\.?O\.?D\.?O\.?K\.?|H\.?E\.?R\.?B\.?I\.?E\.?)$/;
const CODE_WORLDS = new Set(['Marvel', 'Star Wars', 'Disney']);
// Noms à trait d'union, jamais un numéro à lettres comme « CPA-LM » (« ANT-MAN », « SHE-HULK », « OBI-WAN »).
const HYPHEN_NAME = /-(MAN|MEN|BOY|GIRL|HULK|CHI|WAN|GON|ADI|EL|RA|LO|POOL|LAD|LORD|WING)$/;
// Ligne écrite sur une face (mots entiers, sans accents ni casse).
const foldLine = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
const onFace = (face, line) => new RegExp(`(^|[^\\p{L}])${escape(foldLine(line))}($|[^\\p{L}])`, 'u').test(foldLine(face));

// Numérotations courantes (« 12/99 ») : le second nombre est un tirage limité, pas un score ni une date.
const SERIAL_RUNS = new Set([1, 5, 10, 15, 20, 25, 35, 49, 50, 75, 99, 100, 125, 149, 150, 175, 199, 200, 250, 299, 300, 399, 499, 500, 750, 999, 1000]);

// Texte en capitales → « Inter Miami CF » (sigles de club gardés en capitales).
const ACRONYMS = /^(FC|CF|AFC|SC|SSC|AC|AS|PSG|RB|FK|SK|SV|VFB|VFL|TSG|OGC|RC|US|USA|NY|LA)$/;
const titleCase = (s) => (s && s === s.toUpperCase()
  ? s.split(/\s+/).map((w) => (ACRONYMS.test(w) ? w : w.split('-').map((x) => x.slice(0, 1) + x.slice(1).toLowerCase()).join('-'))).join(' ')
  : s);

// Numéro imprimé seul au dos (en haut, souvent dans un coin : « 17 », « RC-12 », « BCA-LM ») : première ligne
// qui n'est qu'un numéro, hors année et hors tableau de statistiques (lignes suivantes).
const lonelyNumber = (back, codeName) => String(back || '').split('\n').map((l) => l.trim()).slice(0, 8)
  .find((l) => /^(?:[A-Z]{1,5}-?)?\d{1,3}[A-Z]?$|^[A-Z]{2,5}-[A-Z]{1,4}$/.test(l) && !/^(19|20)\d\d$/.test(l) && l !== codeName && !HYPHEN_NAME.test(l)) || '';

// Lit les champs d'une carte Topps dans le texte du scan (recto, plus le dos s'il a été photographié).
// Champs introuvables : vides (à saisir).
export function parseTopps(front, back = '') {
  const raw = [front, back].filter(Boolean).join('\n');
  const flat = raw.replace(/\s+/g, ' ');
  const find = (list) => list.find((s) => new RegExp(`\\b${escape(s)}\\b`, 'i').test(flat)) || '';
  // Année : celle du copyright en priorité (« ©2023 THE TOPPS COMPANY »), sinon une saison (« 2023-24 ») ou une année.
  const season = flat.match(/\b((?:19|20)\d{2})\s?[-/]\s?(\d{2})\b/);
  const year = flat.match(/[©Ⓒ]\s?((?:19|20)\d{2})/)?.[1]
    || (season ? `${season[1]}-${season[2]}` : '')
    || flat.match(/\b((?:19[5-9]|20[0-4])\d)\b/)?.[1] || '';
  const sport = SPORT_HINTS.find(([, re]) => re.test(flat))?.[0] || '';
  const upper = (face) => String(face || '').split('\n').map((l) => l.trim().toUpperCase());
  const [frontLines, backLines] = [upper(front), upper(back)];
  const codeName = [...frontLines, ...backLines].find((l) => (CODE_NAME.test(l) && CODE_WORLDS.has(sport) && (frontLines.includes(l) || !back))
    || (CODE.test(l) && frontLines.includes(l) && backLines.includes(l))) || '';
  const shownCode = codeName.replace(/\./g, ''); // (« MODOK » au catalogue)
  const printed = (re) => [...flat.matchAll(re)].map((m) => m[1]).find((x) => x !== codeName && !HYPHEN_NAME.test(x));
  // Numéro de la carte : « No. 123 », « #US123 », « CPA-AB » (autographes), au verso.
  const number = flat.match(/(?:\bNO\.?|#)\s?([A-Z]{0,5}-?\d{1,4}[A-Z]?)\b/i)?.[1]
    || printed(/\b([A-Z]{2,5}-[A-Z]{1,4})\b/g)
    // Numéro de série à lettres (« FS-9 », « RC-12 ») avant tout nombre seul (« 28 » peut être une statistique).
    || printed(/\b([A-Z]{1,5}-\d{1,4}[A-Z]?)\b/g) || lonelyNumber(back, codeName);
  // Numérotation « 12/99 » (tirage limité connu).
  const serialMatch = [...flat.matchAll(/\b(\d{1,4})\s?\/\s?(\d{1,4})\b/g)].find((m) => SERIAL_RUNS.has(Number(m[2])) && Number(m[1]) <= Number(m[2]));
  // Tirage seul (« Gold Refractor /50 » des annonces) : « /50 ».
  const runOnly = [...flat.matchAll(/(?:^|\s)\/\s?(\d{1,4})\b/g)].find((m) => SERIAL_RUNS.has(Number(m[1])));
  const series = find(SERIES);
  // Joueur ou personnage : première ligne lisible qui ressemble à un nom (ni série, ni équipe, ni mention), de
  // préférence en deux mots ou plus (« Darth Vader »), sinon un seul assez long (« Spider-Man », « Pelé »).
  // Toutes les lignes des deux faces (par paquets : nameCandidates n'en garde que 4 à la fois).
  const lines = raw.split('\n');
  // (nameCandidates écarte les lignes à nombre : le mot seul lui est montré, la ligne entière est gardée)
  const named = lines.map((l) => l.replace(/\s+/g, ' ').trim())
    .filter((l) => isNameLine(l) && !NOT_NAME.test(l) && !TEAM.test(l) && !SERIES_RE.test(l) && nameCandidates([l.replace(/ \d+$/, '')]).length);
  // Le nom imprimé sur les deux faces d'abord (recto et dos le portent ; le titre du film, la biographie ou une
  // mention ne sont que sur une face : au dos d'une carte Wendy, « PETER PAN » sous « WENDY » est le film).
  const both = front && back ? named.filter((l) => onFace(front, l) && onFace(back, l)) : [];
  const name = codeName || both[0] || named.find((l) => l.trim().split(/\s+/).length >= 2) || named.find((l) => l.replace(/[^\p{L}]/gu, '').length >= 4) || '';
  // Ligne coupée (« e noman ») : un mot d'une seule lettre au début, ou aucune majuscule — sans doute mal lue.
  const cut = !/\p{Lu}/u.test(name) || /^\p{L} /u.test(name);
  const team = raw.split('\n').map((l) => l.trim()).find((l) => TEAM.test(l) && !NOT_NAME.test(l)) || '';
  const isTopps = /\b(TOPPS|BOWMAN|MATCH ATTAX|TURBO ATTAX)\b/i.test(flat);
  // Noms possibles, du plus probable au moins probable : chacun sera vérifié au catalogue avec les autres champs
  // (année, catégorie, numéro) et seul celui qui concorde est gardé (une ligne mal lue n'est jamais retenue).
  const names = [...new Set([name, ...both, ...named.filter((l) => l.trim().split(/\s+/).length >= 2), ...named]
    .map((l) => (l === codeName ? shownCode : titleCase(l.replace(/\s+/g, ' ').trim()))).filter((l) => (codeName && l === shownCode) || l.replace(/[^\p{L}]/gu, '').length >= 3))].slice(0, 6);
  return {
    isTopps,
    names,
    // Nom sûr : imprimé sur les deux faces. Sinon il n'est gardé que s'il est au catalogue.
    nameSure: !!codeName || (both.length > 0 && !cut),
    name: shownCode || titleCase(name.replace(/\s+/g, ' ').trim()),
    team: titleCase(team),
    sport,
    series: series ? (/^(Topps|Bowman)/i.test(series) ? series : `Topps ${series}`) : (isTopps ? 'Topps' : ''),
    year,
    number,
    parallel: find(PARALLELS),
    serial: serialMatch ? `${serialMatch[1]}/${serialMatch[2]}` : runOnly ? `/${runOnly[1]}` : '',
    rookie: /\b(RC|ROOKIE)\b/i.test(flat),
    auto: /\b(AUTOGRAPH|AUTO|SIGNED)\b/i.test(flat),
    relic: /\b(RELIC|PATCH|MEMORABILIA|GAME[- ]WORN|JERSEY)\b/i.test(flat),
  };
}

// Fiche d'après la recherche de l'image sur le web (src/lib/webLens.js) et le texte lu sur la carte. Chaque titre de
// page trouvée (« 2023 Topps Chrome Lionel Messi #1 Gold Refractor /50 PSA 10 ») vote pour chaque champ : la valeur
// la plus citée l'emporte. Le nom vient des entités reconnues par Google (personne, personnage). Ce qui est lu sur
// la carte elle-même prime pour la numérotation complète (« 12/50 » : le numéro de l'exemplaire n'est que sur la carte).
// Titre d'une page qui parle d'une carte à collectionner.
const CARD_PAGE = /\b(cards?|topps|rookie|rc|refractor|prizm|panini|chrome|psa|bgs|sgc|cgc|#\s?[A-Z]*-?\d+|\/\d+|trading|sticker|parallel|auto(graph)?)\b/i;

export function parseToppsWeb(web, ocrText = '', backText = '') {
  const ocr = parseTopps(ocrText, backText);
  const bothSides = [ocrText, backText].join('\n');
  if (!web) return ocr;
  // Seulement les pages qui parlent d'une carte (annonces, cotes, checklists) : une photo mal cadrée renvoie
  // aussi des pages sans rapport (« How to take a screenshot », affiches…), jamais prises pour la carte.
  const cardTitles = [...web.bestGuess, ...web.titles].filter((x) => CARD_PAGE.test(x));
  const fold = (x) => String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  // Joueur ou personnage : entité reconnue par Google ET citée par une page de carte (ou lue sur la carte) ;
  // sinon rien (« Drew Struzan », l'illustrateur d'une affiche, n'est pas le personnage de la carte).
  const person = web.entities
    .map(([n]) => n)
    .find((n) => !NOT_NAME.test(n) && !TEAM.test(n) && !SERIES_RE.test(n) && !/\b(CARD|CARDS|TRADING|COLLECT|SPORTS?|FOOTBALL|BASEBALL|BASKETBALL|SOCCER|SCREENSHOT|POSTER)\b/i.test(n)
      && isNameLine(n) && n.trim().split(/\s+/).length <= 4
      && (cardTitles.some((x) => fold(x).includes(fold(n))) || fold(bothSides).includes(fold(n).replace(/ \d+$/, '').split(' ').pop())));
  // Pages de cette carte-là (qui citent le joueur) : numéro, année, série votés sur elles seules.
  const last = person ? fold(person).replace(/ \d+$/, '').split(' ').pop() : null;
  const sources = cardTitles.filter((x) => !last || fold(x).includes(last)).map((x) => parseTopps(x));
  const vote = (key, min = 1) => {
    const counts = new Map();
    for (const x of sources) if (x[key]) counts.set(x[key], (counts.get(x[key]) || 0) + 1);
    // Série : « Topps Chrome » plutôt que « Topps » quand les deux sont cités (la plus précise des plus citées).
    const [first, second] = [...counts].sort((x, y) => y[1] - x[1] || String(y[0]).length - String(x[0]).length);
    // Numéro : seulement s'il fait l'unanimité relative (plus cité que tout autre) — un mauvais numéro ferait
    // choisir une autre carte.
    if (!first || first[1] < min || (key === 'number' && second && second[1] === first[1])) return '';
    return first[0];
  };
  const share = (key) => sources.filter((x) => x[key]).length >= Math.max(2, sources.length * 0.3);
  // Noms possibles : le joueur / personnage reconnu par Google d'abord, puis les lignes lues, puis les autres
  // personnes citées par Google (vérifiés ensuite au catalogue).
  const people = web.entities.map(([n]) => n).filter((n) => !NOT_NAME.test(n) && !TEAM.test(n) && !SERIES_RE.test(n)
    && isNameLine(n) && n.trim().split(/\s+/).length <= 4).slice(0, 4);
  return {
    names: [...new Set([person, ...ocr.names, ...people].filter(Boolean))].slice(0, 8),
    nameSure: !!person || ocr.nameSure,
    isTopps: ocr.isTopps || sources.some((x) => x.isTopps),
    name: ocr.name && person && fold(ocr.name).includes(last) ? ocr.name : person || ocr.name || vote('name', 2),
    team: vote('team') || web.entities.map(([n]) => n).find((n) => TEAM.test(n) && n.split(/\s+/).length <= 4) || ocr.team,
    sport: vote('sport') || ocr.sport,
    series: vote('series') || ocr.series,
    year: vote('year') || ocr.year,
    number: ocr.number || vote('number'),
    // Parallèle : jamais d'après le web (les versions d'une carte ont presque la même image, les pages trouvées
    // parlent souvent d'une autre version) ; seulement s'il est lu sur la carte. La version est choisie à la cote.
    parallel: ocr.parallel,
    serial: ocr.serial.includes('/') && !ocr.serial.startsWith('/') ? ocr.serial : ocr.serial,
    rookie: ocr.rookie || share('rookie'),
    auto: ocr.auto || share('auto'),
    relic: ocr.relic || share('relic'),
  };
}
