// Variations des prix des cartes possédées (jour, semaine, mois) d'après l'historique collecté chaque jour : prix
// seulement, une carte ajoutée ou retirée ne compte pas. Dernier résultat gardé sur le téléphone pour l'accueil.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getTcg, dataLang } from '../api';
import { changeOver, historyValues } from './priceHistory';
import { getUsdToEur } from './prices';
import { quoteOf } from './pcRefresh';

const WEEK_KEY = 'movers.week.v1';

// Historique des prix (en euros) de chaque carte possédée qui en a un ; chargé une fois pour les trois périodes.
export async function ownedHistories(items, source) {
  const fx = await getUsdToEur();
  const rows = await Promise.all(items
    .filter((i) => i.tcg !== 'custom' && i.setId)
    .map(async (i) => {
      const tcg = getTcg(i.tcg);
      if (!tcg?.getPriceHistory) return null;
      const h = await tcg.getPriceHistory(i.cardId, i.setId, dataLang(tcg, i.lang), i.finish || null).catch(() => null);
      if (h?.base) return null; // version (foil, reverse…) sans historique propre : la variation de la normale serait fausse
      const values = historyValues(h, fx, source);
      return values.length > 1 ? { item: i, values } : null;
    }));
  return rows.filter(Boolean);
}

// Cartes Hobby : cotes relevées chaque jour sur le téléphone (src/lib/pcRefresh.js).
export const hobbyHistories = (items) => items
  .filter((i) => i.tcg === 'custom' && quoteOf(i)?.past.length > 1)
  .map((i) => ({ item: i, values: i.quote.past.map(([date, value]) => ({ date, value, sites: 'pc' })) }));

// Variations sur `days` jours : ensemble (quantités comprises) et cartes qui ont le plus bougé.
export function changes(rows, days, shown = 3) {
  let from = 0;
  let diff = 0;
  const moved = [];
  for (const r of rows) {
    const ch = changeOver(r.values, days);
    if (!ch || ch.pct == null) continue;
    const qty = r.item.qty || 1;
    from += ch.from * qty;
    diff += ch.diff * qty;
    if (ch.diff !== 0) moved.push({ item: r.item, ...ch });
  }
  moved.sort((a, b) => b.pct - a.pct);
  return {
    total: from ? { diff, pct: (diff / from) * 100 } : null,
    up: moved.filter((r) => r.diff > 0).slice(0, shown),
    down: moved.filter((r) => r.diff < 0).reverse().slice(0, shown),
  };
}

// Variation de la semaine affichée à l'accueil : dernier calcul du jour, sinon null (à recalculer).
const today = () => new Date().toISOString().slice(0, 10);
export async function savedWeek(source) {
  const s = await AsyncStorage.getItem(WEEK_KEY).then(JSON.parse).catch(() => null);
  return s?.date === today() && s.source === source ? s : null;
}
export const saveWeek = (source, total) => AsyncStorage.setItem(WEEK_KEY, JSON.stringify({ date: today(), source, pct: total?.pct ?? null })).catch(() => {});
