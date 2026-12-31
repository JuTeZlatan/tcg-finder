// Liste de souhaits (cartes recherchées).
// Rangée dans les réglages (settings.wishlist, sauvegardée avec le compte) : clé → { tcg, lang, cardId, setId, name,
// image, number, price (dernier prix connu, €), priceAt, addedAt }. Les prix sont mis à jour à l'ouverture de l'appli
// (au plus toutes les 6 h) et en arrière-plan. Les alertes de prix (sous un montant, hausse, baisse…) sont dans
// src/lib/priceAlerts.js ; les anciens « prix cibles » (target) y ont été repris.
import { useCallback } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSettings, STORAGE_KEY } from './settings';
import { moveOf } from './cardMoves';
import { ageOf } from './age';
import { fetchCardInfo } from './collection';
import { setDisplayCurrency, setPreferredSource } from './prices';

export const wishKey = (tcg, lang, cardId) => `${tcg}|${lang}|${cardId}`;
const CHECK_EVERY = 6 * 3600 * 1000;

export function useWishlist() {
  const { settings, update } = useSettings();
  const wishlist = settings.wishlist || {};
  // (toujours à partir de la liste du moment : une vérification des prix a pu la mettre à jour entre-temps)
  const save = useCallback((fn) => update((prev) => ({ wishlist: fn(prev.wishlist || {}) })), [update]);
  return {
    wishlist,
    list: Object.values(wishlist).sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0)),
    isWished: (tcg, lang, cardId) => !!wishlist[wishKey(tcg, lang, cardId)],
    add: (entry) => save((all) => ({ ...all, [wishKey(entry.tcg, entry.lang, entry.cardId)]: { addedAt: Date.now(), ...entry } })),
    remove: (key) => save((all) => {
      const next = { ...all };
      delete next[key];
      return next;
    }),
  };
}

// Vérifie les prix ; renvoie la liste mise à jour (ou null si rien à faire). `force` : sans attendre 6 h.
export async function checkWishlistPrices(wishlist, { force = false } = {}) {
  const entries = Object.entries(wishlist || {});
  const due = entries.filter(([, w]) => force || !w.priceAt || ageOf(w.priceAt) > CHECK_EVERY);
  if (!due.length) return null;
  const next = { ...wishlist };
  for (const [key, w] of due) {
    try {
      const to = await moveOf(w); // identifiant changé dans le catalogue : le souhait suit la carte
      const wish = to ? { ...w, setId: to.setId, cardId: to.cardId } : w;
      const info = await fetchCardInfo(wish.tcg, wish.cardId, wish.setId, wish.lang, null);
      next[key] = { ...wish, price: info.price, priceAt: Date.now() };
    } catch {
      // carte momentanément indisponible : nouvel essai à la prochaine vérification
    }
  }
  return next;
}

// Résultat d'une vérification reporté sur la liste actuelle (elle a pu changer pendant ce temps : une carte retirée ne
// revient pas). Seuls les prix changent, et la place d'une carte dont l'identifiant a changé dans le catalogue.
export function mergeWishResults(current, checked) {
  const out = {};
  for (const [key, w] of Object.entries(current || {})) {
    const c = checked?.[key];
    if (!c) { out[key] ??= w; continue; }
    const wish = { ...w, setId: c.setId, cardId: c.cardId, price: c.price, priceAt: c.priceAt };
    out[c.cardId === w.cardId ? key : wishKey(w.tcg, w.lang, c.cardId)] = wish;
  }
  return out;
}

// Tâche de fond : lit et réécrit les réglages directement (l'interface n'est pas forcément ouverte).
export async function checkWishlistInBackground() {
  const raw = await AsyncStorage.getItem(STORAGE_KEY);
  if (!raw) return;
  const settings = JSON.parse(raw);
  if (!Object.keys(settings.wishlist || {}).length) return;
  setPreferredSource(settings.priceSource || 'both');
  setDisplayCurrency(settings.currency || 'EUR');
  const next = await checkWishlistPrices(settings.wishlist, { force: true });
  if (!next) return;
  const latest = JSON.parse((await AsyncStorage.getItem(STORAGE_KEY)) || '{}');
  await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify({ ...latest, wishlist: mergeWishResults(latest.wishlist, next) }));
}
