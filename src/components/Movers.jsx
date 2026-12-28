// « Ma collection » : variations des prix des cartes possédées sur le jour, la semaine ou le mois (au choix) —
// variation de l'ensemble (prix seulement : une carte ajoutée ou retirée ne compte pas) et plus fortes hausses et
// baisses (version de base des cartes du catalogue, d'après l'historique des prix collecté chaque jour).
import { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import CardImage from './CardImage';
import { getTcg, dataLang } from '../api';
import { useAsync } from '../lib/useAsync';
import { useSettings } from '../lib/settings';
import { changeOver, historyValues } from '../lib/priceHistory';
import { formatPrice, getUsdToEur } from '../lib/prices';
import { openItem } from '../lib/openItem';
import { quoteOf } from '../lib/pcRefresh';
import { locale, t } from '../lib/i18n';
import { colors, radius } from '../lib/theme';

const PERIODS = [[1, 'Jour'], [7, 'Semaine'], [30, 'Mois']];
const SHOWN = 3;

// Historique des prix (en euros) de chaque carte possédée qui en a un ; chargé une fois pour les trois périodes.
async function ownedHistories(items, source) {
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
const hobbyHistories = (items) => items
  .filter((i) => i.tcg === 'custom' && quoteOf(i)?.past.length > 1)
  .map((i) => ({ item: i, values: i.quote.past.map(([date, value]) => ({ date, value, sites: 'pc' })) }));

// Variations sur `days` jours : ensemble (quantités comprises) et cartes qui ont le plus bougé.
function changes(rows, days) {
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
    up: moved.filter((r) => r.diff > 0).slice(0, SHOWN),
    down: moved.filter((r) => r.diff < 0).reverse().slice(0, SHOWN),
  };
}

const signed = (v, text) => `${v >= 0 ? '+' : '−'}${text}`;
const pctText = (pct) => `${signed(pct, Math.abs(pct).toLocaleString(locale(), { maximumFractionDigits: 1 }))} %`;

export default function Movers({ items }) {
  const { settings } = useSettings();
  const [days, setDays] = useState(7);
  const keys = items.map((i) => `${i.key}:${i.qty}`).join(','); // recalcul seulement quand les cartes possédées changent
  const res = useAsync(() => ownedHistories(items, settings.priceSource), [keys, settings.priceSource]);
  const rows = [...(res.data || []), ...hobbyHistories(items)];
  if (!rows.length) return null;
  const { total, up, down } = changes(rows, days);
  const row = (r) => (
    <Pressable key={r.item.key} style={styles.row} onPress={() => openItem(r.item)}>
      <View style={styles.thumb}>{r.item.image ? <CardImage source={r.item.image} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : null}</View>
      <View style={{ flex: 1 }}>
        <Text style={styles.name} numberOfLines={1}>{r.item.name}</Text>
        <Text style={styles.muted} numberOfLines={1}>{formatPrice(r.from, 'EUR')} → {formatPrice(r.to, 'EUR')}</Text>
      </View>
      <Text style={[styles.pct, { color: r.diff >= 0 ? colors.success : colors.danger }]}>
        {r.diff >= 0 ? '▲' : '▼'} {Math.abs(r.pct).toLocaleString(locale(), { maximumFractionDigits: 1 })} %
      </Text>
    </Pressable>
  );
  return (
    <View style={styles.card}>
      <Text style={styles.title}>{t('Variations des prix')}</Text>
      <View style={styles.periods}>
        {PERIODS.map(([d, label]) => (
          <Pressable key={d} style={[styles.period, days === d && styles.periodActive]} onPress={() => setDays(d)} accessibilityRole="button" accessibilityState={{ selected: days === d }}>
            <Text style={[styles.periodText, days === d && styles.periodTextActive]}>{t(label)}</Text>
          </Pressable>
        ))}
      </View>
      {total ? (
        <View style={styles.total}>
          <Text style={[styles.totalValue, { color: total.diff > 0 ? colors.success : total.diff < 0 ? colors.danger : colors.text }]}>
            {signed(total.diff, formatPrice(Math.abs(total.diff), 'EUR'))} ({pctText(total.pct)})
          </Text>
          <Text style={styles.muted}>{t('Variation des prix de tes cartes (une carte ajoutée ou retirée ne compte pas).')}</Text>
        </View>
      ) : null}
      {up.length ? <Text style={styles.sub}>{t('Plus fortes hausses')}</Text> : null}
      {up.map(row)}
      {down.length ? <Text style={styles.sub}>{t('Plus fortes baisses')}</Text> : null}
      {down.map(row)}
      {!up.length && !down.length ? <Text style={styles.muted}>{t('Aucune variation de prix sur cette période.')}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: colors.surface, borderRadius: radius, padding: 14, gap: 8 },
  title: { color: colors.text, fontSize: 16, fontWeight: '700' },
  periods: { flexDirection: 'row', gap: 6 },
  period: { flex: 1, alignItems: 'center', paddingVertical: 7, borderRadius: 10, backgroundColor: colors.surfaceAlt },
  periodActive: { borderWidth: 1, borderColor: colors.accent },
  periodText: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  periodTextActive: { color: colors.accent },
  total: { gap: 2 },
  totalValue: { fontSize: 20, fontWeight: '800' },
  sub: { color: colors.muted, fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 1, marginTop: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  thumb: { width: 36, height: 50, borderRadius: 4, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  name: { color: colors.text, fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 12 },
  pct: { fontWeight: '800' },
});
