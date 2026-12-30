// « Ma collection » : variations des prix des cartes possédées sur le jour, la semaine ou le mois (au choix) —
// variation de l'ensemble (prix seulement : une carte ajoutée ou retirée ne compte pas) et plus fortes hausses et
// baisses (d'après l'historique des prix collecté chaque jour, src/lib/movers.js).
import { useMemo, useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text } from './Text';
import CardImage from './CardImage';
import { Segmented, Trend } from './ui';
import { useAsync } from '../lib/useAsync';
import { useSettings } from '../lib/settings';
import { changes, hobbyHistories, ownedHistories } from '../lib/movers';
import { formatPrice } from '../lib/prices';
import { openItem } from '../lib/openItem';
import { locale, t } from '../lib/i18n';
import { radius, themedStyles, useColors } from '../lib/theme';

const PERIODS = [[1, 'Jour'], [7, 'Semaine'], [30, 'Mois']];

const signed = (v, text) => `${v >= 0 ? '+' : '−'}${text}`;
export const pctText = (pct) => `${signed(pct, Math.abs(pct).toLocaleString(locale(), { maximumFractionDigits: 1 }))} %`;

// Historiques des cartes possédées (`rows`), `week` : variation de l'ensemble sur la semaine, en % (undefined pendant le
// chargement, null sans historique).
export function useMoves(items) {
  const { priceSource } = useSettings().settings;
  const keys = items.map((i) => `${i.key}:${i.qty}`).join(','); // recalcul seulement quand les cartes possédées changent
  const res = useAsync(() => ownedHistories(items, priceSource), [keys, priceSource]);
  return useMemo(() => {
    const rows = [...(res.data || []), ...hobbyHistories(items)];
    return { rows, week: res.loading ? undefined : changes(rows, 7).total?.pct ?? null };
  }, [res.data, res.loading, items]);
}

export default function Movers({ rows }) {
  const styles = useStyles();
  const colors = useColors();
  const [days, setDays] = useState(7);
  if (!rows.length) return null;
  const { total, up, down } = changes(rows, days);
  const tiles = (list) => (
    <View style={styles.tiles}>
      {[0, 1, 2].map((k) => {
        const r = list[k];
        if (!r) return <View key={k} style={{ flex: 1 }} />;
        return (
          <Pressable key={r.item.key} style={({ pressed }) => [styles.tile, pressed && { opacity: 0.7 }]} onPress={() => openItem(r.item)}>
            <View style={styles.tileTop}>
              <View style={styles.thumb}>{r.item.image ? <CardImage source={r.item.image} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : null}</View>
              <Trend value={r.diff} text={pctText(r.pct)} style={styles.trend} />
            </View>
            <Text style={styles.name} numberOfLines={1}>{r.item.name}</Text>
            <Text style={styles.price} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{formatPrice(r.to, 'EUR')}</Text>
            <Text style={styles.muted} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{t('avant : {price}', { price: formatPrice(r.from, 'EUR') })}</Text>
          </Pressable>
        );
      })}
    </View>
  );
  return (
    <View style={{ gap: 12 }}>
      <Text style={styles.title}>{t('Variations des prix')}</Text>
      <Segmented options={PERIODS.map(([d, label]) => [d, t(label)])} value={days} onChange={setDays} />
      {total ? (
        <View style={{ gap: 2 }}>
          <Text style={[styles.total, { color: total.diff > 0 ? colors.success : total.diff < 0 ? colors.danger : colors.text }]}>
            {signed(total.diff, formatPrice(Math.abs(total.diff), 'EUR'))} ({pctText(total.pct)})
          </Text>
          <Text style={styles.muted}>{t('Variation des prix de tes cartes (une carte ajoutée ou retirée ne compte pas).')}</Text>
        </View>
      ) : null}
      {up.length ? <Text style={styles.sub}>{t('Plus fortes hausses')}</Text> : null}
      {up.length ? tiles(up) : null}
      {down.length ? <Text style={styles.sub}>{t('Plus fortes baisses')}</Text> : null}
      {down.length ? tiles(down) : null}
      {!up.length && !down.length ? <Text style={styles.muted}>{t('Aucune variation de prix sur cette période.')}</Text> : null}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  title: { color: colors.text, fontSize: 19, fontWeight: '700', letterSpacing: -0.4 },
  total: { fontSize: 22, fontWeight: '700', letterSpacing: -0.5 },
  sub: { color: colors.text, fontSize: 14.5, fontWeight: '600', marginTop: 2 },
  tiles: { flexDirection: 'row', gap: 8 },
  tile: { flex: 1, minWidth: 0, backgroundColor: colors.surface, borderRadius: radius, padding: 10, gap: 2 },
  tileTop: { flexDirection: 'row', justifyContent: 'space-between', gap: 4, marginBottom: 6 },
  thumb: { width: 42, height: 59, borderRadius: 5, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  trend: { fontSize: 11, paddingHorizontal: 6 },
  name: { color: colors.text, fontWeight: '600', fontSize: 13 },
  price: { color: colors.text, fontWeight: '600', fontSize: 13 },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 16 },
}));
