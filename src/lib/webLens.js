// Reconnaissance « à la Google Lens » : la photo d'une carte est cherchée sur le web par le relais (relay/README.md,
// Google Cloud Vision « Web Detection »), qui renvoie le titre le plus probable, les entités reconnues (joueur,
// personnage…) et les titres des pages où l'image a été trouvée (annonces eBay, cotes, checklists…).
// Réservée aux cartes Topps (payante à l'usage) : le scan des autres jeux n'envoie jamais rien. Sans relais configuré
// (EXPO_PUBLIC_LENS_URL), rien n'est envoyé : la fiche Topps se contente du texte lu.
// Compte obligatoire pour les photos : le relais vérifie la preuve de connexion et compte les photos de chacun.
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { ageOf } from './age';

const LENS_URL = process.env.EXPO_PUBLIC_LENS_URL || '';
export const lensEnabled = !!LENS_URL;
const TIMEOUT = 10000;

// Preuve de connexion : null sans compte, erreur sans réseau (chargée à la demande : ce fichier sert aussi à la tâche de
// fond, sans compte).
const proofOf = async (renew) => (await import('./firebase')).accountProof(renew);
// Pour un prix, elle est facultative : absente ou trop lente à venir, la demande part sans elle.
const proofIfReady = () => Promise.race([proofOf().catch(() => null), new Promise((r) => setTimeout(r, 3000, null))]);
const headersWith = (proof) => ({ 'content-type': 'application/json', ...(proof ? { authorization: `Bearer ${proof}` } : {}) });

// { bestGuess: [texte], entities: [[nom, score]], titles: [titre] } ; null (pas de relais, pas de réseau, erreur) ; ou
// { refused } si la photo n'a pas été cherchée : 'account' (pas de compte), 'confirm' (adresse e-mail pas encore
// confirmée), 'day' (limite du jour du compte), 'pause' (limite de toute l'appli).
export async function lookupWeb(uri) {
  if (!LENS_URL || !uri) return null;
  try {
    const proof = await proofOf();
    if (!proof) return { refused: 'account' };
    // Photo réduite à 800 px de large : assez pour la recherche, rapide à envoyer.
    const ref = await ImageManipulator.manipulate(uri).resize({ width: 800 }).renderAsync();
    const { base64 } = await ref.saveAsync({ compress: 0.7, format: SaveFormat.JPEG, base64: true });
    const send = (p) => {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), TIMEOUT);
      return fetch(LENS_URL, { method: 'POST', headers: headersWith(p), body: JSON.stringify({ image: base64 }), signal: ctrl.signal }).finally(() => clearTimeout(timer));
    };
    let res = await send(proof);
    // Preuve refusée (téléphone mal à l'heure : expirée sans qu'il le sache) : renouvelée une fois.
    if (res.status === 401) {
      const fresh = await proofOf(true);
      if (fresh) res = await send(fresh);
    }
    if (!res.ok) return [401, 403, 429].includes(res.status) ? { refused: (await res.json().catch(() => null))?.refused || 'pause' } : null;
    const out = await res.json();
    return { bestGuess: out.bestGuess || [], entities: out.entities || [], titles: out.titles || [] };
  } catch {
    return null;
  }
}

// Cote PriceCharting d'une carte Topps (option payante, par le même relais : le jeton PriceCharting y est gardé en
// secret). lookupPrice('2023 Topps Chrome Messi #1') : cartes trouvées ; lookupPrice(null, id) : cotes d'une carte.
// → { products: [{ id, name, set, prices: { ungraded, grade9, psa10… en dollars ou null }, sales }] },
// { error } si le relais ne répond pas (pas de réseau, jeton absent…).
export const priceEnabled = !!LENS_URL;
// sites : ['s'] SportsCardsPro (sport), ['p'] PriceCharting (Star Wars, Marvel…), par défaut les deux.
// En cas d'affluence le relais met les demandes en file d'attente (jusqu'à ~1 min) : délai long, puis un nouvel essai.
const PRICE_TIMEOUT = 90000;
// Recherches déjà faites pendant la session (30 min) et recherches en cours partagées : « Vérifier la fiche », un
// nouveau scan de la même carte ou une recherche répétée répondent aussitôt, sans nouvel appel au relais.
const PRICE_MEMO = 30 * 60 * 1000;
const priceMemo = new Map();
export function lookupPrice(query, id = null, sites = null) {
  if (!LENS_URL || (!id && !query?.trim())) return Promise.resolve({ error: true });
  const key = JSON.stringify(id ? { id: String(id) } : { q: query.trim().toLowerCase(), sites });
  const hit = priceMemo.get(key);
  if (hit && ageOf(hit.at) < PRICE_MEMO) return hit.promise;
  const promise = askPrice(query, id, sites);
  priceMemo.set(key, { at: Date.now(), promise });
  // Échec : rien n'est gardé, la recherche suivante réessaie.
  promise.then((r) => { if (r.error) priceMemo.delete(key); });
  return promise;
}
// Cotes du jour de plusieurs cartes en une fois (mise à jour quotidienne de la collection) : lues dans la base commune du
// relais, sans attendre PriceCharting. → { id: { prices, at } } ; cote pas encore connue : absente, le relais la demande
// pour plus tard ; null si le relais ne répond pas (rien n'est modifié).
const BATCH = 500;
export async function lookupPrices(ids) {
  if (!LENS_URL) return null;
  const all = {};
  for (let i = 0; i < ids.length; i += BATCH) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20000);
    try {
      const res = await fetch(LENS_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ priceIds: ids.slice(i, i + BATCH) }),
        signal: ctrl.signal,
      });
      if (!res.ok) return i ? all : null;
      Object.assign(all, (await res.json()).quotes);
    } catch {
      return i ? all : null;
    } finally {
      clearTimeout(timer);
    }
  }
  return all;
}
async function askPrice(query, id, sites) {
  const headers = headersWith(await proofIfReady());
  for (let attempt = 0; attempt < 2; attempt++) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), PRICE_TIMEOUT);
    try {
      const res = await fetch(LENS_URL, {
        method: 'POST',
        headers,
        body: JSON.stringify(id ? { priceId: String(id) } : { price: query.trim(), ...(sites ? { sites } : {}) }),
        signal: ctrl.signal,
      });
      if (res.ok) {
        const out = await res.json();
        return { products: Array.isArray(out.products) ? out.products : [] };
      }
      if (res.status < 500) return { error: true }; // demande refusée : inutile de réessayer
    } catch {
      // réseau : nouvel essai
    } finally {
      clearTimeout(timer);
    }
  }
  return { error: true };
}
