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
const TEAM = /\b(FC|CF|AFC|SC|SSC|AC|AS|UNITED|CITY|REAL|ATLETICO|ATLÉTICO|SPORTING|OLYMPIQUE|BORUSSIA|BAYERN|INTER|JUVENTUS|BARCELONA|ARSENAL|CHELSEA|LIVERPOOL|TOTTENHAM|PSG|YANKEES|DODGERS|RED SOX|METS|CUBS|GIANTS|ANGELS|BRAVES|ASTROS|LAKERS|CELTICS|WARRIORS|BULLS|KNICKS|HEAT|RED BULL|FERRARI|MERCEDES|MCLAREN|WILLIAMS|ALPINE|ASTON MARTIN)\b/i;
// Mentions imprimées qui ne sont jamais le nom du joueur.
const NOT_NAME = /\b(TOPPS|MARVEL|DISNEY|PIXAR|STAR WARS|LUCASFILM|WWE|BOWMAN|ATTAX|REFRACTOR|ROOKIE|AUTOGRAPH|CERTIFIED|RELIC|PATCH|CARD|SERIES|LEAGUE|UEFA|COMPANY|INC|LTD|EDITION|LIMITED|PARALLEL|INSERT|CHECKLIST|STATS?|TEAM|CLUB|BATS|THROWS)\b/i;

// Numérotations courantes (« 12/99 ») : le second nombre est un tirage limité, pas un score ni une date.
const SERIAL_RUNS = new Set([1, 5, 10, 15, 20, 25, 35, 49, 50, 75, 99, 100, 125, 149, 150, 175, 199, 200, 250, 299, 300, 399, 499, 500, 750, 999, 1000]);

// Texte en capitales → « Inter Miami CF » (sigles de club gardés en capitales).
const ACRONYMS = /^(FC|CF|AFC|SC|SSC|AC|AS|PSG|RB|FK|SK|SV|VFB|VFL|TSG|OGC|RC|US|USA|NY|LA)$/;
const titleCase = (s) => (s && s === s.toUpperCase()
  ? s.split(/\s+/).map((w) => (ACRONYMS.test(w) ? w : w[0] + w.slice(1).toLowerCase())).join(' ')
  : s);

// Lit les champs d'une carte Topps dans le texte du scan. Champs introuvables : vides (à saisir).
export function parseTopps(text) {
  const raw = String(text || '');
  const flat = raw.replace(/\s+/g, ' ');
  const find = (list) => list.find((s) => new RegExp(`\\b${escape(s)}\\b`, 'i').test(flat)) || '';
  // Année : celle du copyright en priorité (« ©2023 THE TOPPS COMPANY »), sinon une saison (« 2023-24 ») ou une année.
  const season = flat.match(/\b((?:19|20)\d{2})\s?[-/]\s?(\d{2})\b/);
  const year = flat.match(/[©Ⓒ]\s?((?:19|20)\d{2})/)?.[1]
    || (season ? `${season[1]}-${season[2]}` : '')
    || flat.match(/\b((?:19[5-9]|20[0-4])\d)\b/)?.[1] || '';
  // Numéro de la carte : « No. 123 », « #US123 », « CPA-AB » (autographes), au verso.
  const number = flat.match(/(?:\bNO\.?|#)\s?([A-Z]{0,5}-?\d{1,4}[A-Z]?)\b/i)?.[1]
    || flat.match(/\b([A-Z]{2,5}-[A-Z]{1,4})\b/)?.[1] || '';
  // Numérotation « 12/99 » (tirage limité connu).
  const serialMatch = [...flat.matchAll(/\b(\d{1,4})\s?\/\s?(\d{1,4})\b/g)].find((m) => SERIAL_RUNS.has(Number(m[2])) && Number(m[1]) <= Number(m[2]));
  const series = find(SERIES);
  // Joueur ou personnage : première ligne lisible qui ressemble à un nom (ni série, ni équipe, ni mention), de
  // préférence en deux mots ou plus (« Darth Vader »), sinon un seul assez long (« Spider-Man », « Pelé »).
  const named = nameCandidates(raw.split('\n'))
    .filter((l) => !NOT_NAME.test(l) && !TEAM.test(l) && !SERIES_RE.test(l) && /^[\p{L}'’.\- ]+$/u.test(l));
  const name = named.find((l) => l.trim().split(/\s+/).length >= 2) || named.find((l) => l.replace(/[^\p{L}]/gu, '').length >= 4) || '';
  const team = raw.split('\n').map((l) => l.trim()).find((l) => TEAM.test(l) && !NOT_NAME.test(l)) || '';
  const isTopps = /\b(TOPPS|BOWMAN|MATCH ATTAX|TURBO ATTAX)\b/i.test(flat);
  return {
    isTopps,
    name: titleCase(name.replace(/\s+/g, ' ').trim()),
    team: titleCase(team),
    sport: SPORT_HINTS.find(([, re]) => re.test(flat))?.[0] || '',
    series: series ? (/^(Topps|Bowman)/i.test(series) ? series : `Topps ${series}`) : (isTopps ? 'Topps' : ''),
    year,
    number,
    parallel: find(PARALLELS),
    serial: serialMatch ? `${serialMatch[1]}/${serialMatch[2]}` : '',
    rookie: /\b(RC|ROOKIE)\b/i.test(flat),
    auto: /\b(AUTOGRAPH|AUTO|SIGNED)\b/i.test(flat),
    relic: /\b(RELIC|PATCH|MEMORABILIA|GAME[- ]WORN|JERSEY)\b/i.test(flat),
  };
}
