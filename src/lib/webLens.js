// Reconnaissance « à la Google Lens » : la photo d'une carte est cherchée sur le web par le relais (relay/README.md,
// Google Cloud Vision « Web Detection »), qui renvoie le titre le plus probable, les entités reconnues (joueur,
// personnage…) et les titres des pages où l'image a été trouvée (annonces eBay, cotes, checklists…).
// Sans relais configuré (EXPO_PUBLIC_LENS_URL), rien n'est envoyé : le scan se contente du texte lu.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { detectCodes } from './scanDetect';

const LENS_URL = process.env.EXPO_PUBLIC_LENS_URL || '';
export const lensEnabled = !!LENS_URL;
const TIMEOUT = 10000;

// { bestGuess: [texte], entities: [[nom, score]], titles: [titre] } ou null (pas de relais, pas de réseau, erreur).
export async function lookupWeb(uri) {
  if (!LENS_URL || !uri) return null;
  try {
    // Photo réduite à 800 px de large : assez pour la recherche, rapide à envoyer.
    const ref = await ImageManipulator.manipulate(uri).resize({ width: 800 }).renderAsync();
    const { base64 } = await ref.saveAsync({ compress: 0.7, format: SaveFormat.JPEG, base64: true });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
    const res = await fetch(LENS_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ image: base64 }),
      signal: ctrl.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const out = await res.json();
    return { bestGuess: out.bestGuess || [], entities: out.entities || [], titles: out.titles || [] };
  } catch {
    return null;
  }
}

// Mots des titres qui ne sont jamais un nom de carte (pages de forums, guides, boutiques, termes génériques).
const GENERIC = /\b(playing cards?|trading cards?|card games?|cards|card|reddit|ebay|tcgplayer|cardmarket|decks?|guide|reveal(ed)?|prices?|spoilers?|collection|official|wiki|youtube|amazon|vinted|lot|booster|display)\b/i;
const fold = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Noms de carte tirés des titres des pages : début du titre avant « - », « | », « : » (« Seraphine, Starry-Eyed
// Songstress - Radiance - Riftbound » → « Seraphine, Starry-Eyed Songstress »), classés par nombre de pages qui les
// citent. Forme « Nom, Titre » doublée en « Nom - Titre » (écriture des catalogues Riftbound, Lorcana…).
export function webNames(web) {
  if (!web) return [];
  const titles = web.titles.map(fold);
  const segments = [...new Set(web.titles
    .map((x) => x.split(/\s[-–—|:•]\s|\s\|\s|\s:\s/)[0].replace(/\s*\.{3}$|…$/, '').trim())
    .filter((s) => s.length >= 3 && s.length <= 60 && !GENERIC.test(s)))];
  // Parmi les plus cités (60 % du premier au moins), le plus précis d'abord (« Charizard ex » avant « Charizard »).
  const counted = segments.map((s) => ({ s, n: titles.filter((x) => x.includes(fold(s))).length }));
  const top = Math.max(0, ...counted.map((x) => x.n));
  const often = (x) => x.n >= Math.max(2, top * 0.6);
  return counted
    .sort((a, b) => Number(often(b)) - Number(often(a)) || (often(a) ? b.s.length - a.s.length : 0) || b.n - a.n)
    .flatMap(({ s }) => (/, /.test(s) ? [s, s.replace(/, /, ' - ')] : [s]));
}

// Texte tiré de la recherche, ajouté au texte lu sur la carte pour l'identifier dans les catalogues des jeux : les
// noms de carte les plus cités d'abord (la recherche par le nom part des premières lignes), puis le titre probable
// et les titres des pages (numéros « 125/197 », extensions).
// Codes (« 125/197 », « OP09-119 ») : seulement ceux cités par plusieurs pages (une page peut parler d'une autre
// version de la même carte, et un code lu vaut presque une certitude).
export function webText(web) {
  if (!web) return '';
  const byCode = new Map();
  for (const title of web.titles) {
    for (const d of detectCodes(title)) {
      if (!byCode.has(d.code)) byCode.set(d.code, { n: 0, title });
      byCode.get(d.code).n += 1;
    }
  }
  // Le code le plus cité, s'il l'est par deux pages au moins et plus que tout autre.
  const [first, second] = [...byCode.values()].sort((a, b) => b.n - a.n);
  const agreed = first && first.n >= 2 && (!second || first.n > second.n) ? [first.title] : [];
  return [...webNames(web).slice(0, 2), ...web.bestGuess, ...agreed].join('\n');
}
