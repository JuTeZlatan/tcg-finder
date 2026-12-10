// Reconnaissance « à la Google Lens » : la photo d'une carte est cherchée sur le web par le relais (relay/README.md,
// Google Cloud Vision « Web Detection »), qui renvoie le titre le plus probable, les entités reconnues (joueur,
// personnage…) et les titres des pages où l'image a été trouvée (annonces eBay, cotes, checklists…).
// Sans relais configuré (EXPO_PUBLIC_LENS_URL), rien n'est envoyé : le scan se contente du texte lu.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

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

// Texte tiré de la recherche (titre probable, titres des pages, entités) : ajouté au texte lu sur la carte pour
// l'identifier dans les catalogues des jeux.
export const webText = (web) => (web
  ? [...web.bestGuess, ...web.titles.slice(0, 10), ...web.entities.slice(0, 8).map(([name]) => name)].join('\n')
  : '');
