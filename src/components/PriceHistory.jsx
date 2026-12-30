// Évolution du prix d'une carte (version choisie : normale, foil, reverse…) : courbe à parcourir au doigt et variations sur 7 j, 30 j, 90 j, 1 an et depuis
// le premier prix connu, d'après l'historique collecté chaque jour (même source de prix que le prix affiché), complété
// jusqu'à la sortie de la carte (au plus tôt février 2024) par les archives TCGplayer : partie en pointillés quand
// Cardmarket, sans historique, manque encore à la source choisie.
// Tant que cet historique est trop court (carte ou prix récents, jeux sans historique collecté) : même courbe, d'après
// les moyennes de vente Cardmarket (30 j, 7 j, 1 j, tendance) placées à leur date, signalée comme telle.
import { useMemo, useState } from 'react';
import { PanResponder, Pressable, View } from 'react-native';
import { Text } from './Text';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import { useAsync } from '../lib/useAsync';
import { useSettings } from '../lib/settings';
import { changeBetween, changeOver, historyValues } from '../lib/priceHistory';
import { formatPrice } from '../lib/prices';
import { locale, t } from '../lib/i18n';
import { themedStyles, useColors } from '../lib/theme';

const RANGES = [[7, '7 j'], [30, '30 j'], [90, '90 j'], [365, '1 an'], [Infinity, 'Tout']];
// Moyennes Cardmarket de la version choisie, de la plus ancienne à la plus récente.
const RECENT = [['avg30', 30], ['avg7', 7], ['avg1', 1], ['trend', 0]]; // [moyenne, il y a n jours]
function recentCardmarket(prices, finish) {
  const cm = (prices || []).find((p) => p.source === 'Cardmarket' && !p.versions);
  const all = cm?.items || [];
  // Version de base : prix sans version précise, sinon la version que Cardmarket cote (ex. holo seulement).
  const variant = finish ?? (all.some((i) => !i.variant) ? null : all[0]?.variant ?? null);
  const items = all.filter((i) => (i.variant ?? null) === variant);
  const day = Date.now() - (Date.now() % 86400000);
  return RECENT.map(([label, ago]) => ({ date: new Date(day - ago * 86400000).toISOString().slice(0, 10), value: items.find((i) => i.label === label)?.value }))
    .filter((r) => r.value != null);
}

export default function PriceHistory({ tcg, cardId, setId, lang, usdToEur, finish, prices }) {
  const styles = useStyles();
  const { settings } = useSettings();
  const history = useAsync(
    () => (tcg.getPriceHistory ? tcg.getPriceHistory(cardId, setId, lang, finish) : Promise.resolve(null)),
    [tcg.id, cardId, setId, lang, finish],
  );
  const values = useMemo(() => (usdToEur ? historyValues(history.data, usdToEur, settings.priceSource) : []), [history.data, usdToEur, settings.priceSource]);
  if (history.loading || !usdToEur) return null;
  const recent = recentCardmarket(prices, finish);
  if (values.length < 2 && recent.length < 2) return null;

  return (
    <View style={styles.box}>
      <Text style={styles.title}>{t('Évolution du prix')}</Text>
      {/* Version choisie sans historique propre (pas encore collecté) : courbe de la carte de base, signalée. */}
      {finish && history.data?.base ? <Text style={styles.muted}>{t('Historique de la version de base de la carte.')}</Text> : null}
      {values.length < 2 ? (
        <>
          <Text style={styles.muted}>{t('Évolution sur le dernier mois (moyennes de vente Cardmarket) :')}</Text>
          <ValueCurve values={recent} />
          {values[0] ? <Text style={styles.axisText}>{t('Courbe jour par jour enregistrée depuis le {date}.', { date: new Date(values[0].date).toLocaleDateString(locale()) })}</Text> : null}
        </>
      ) : <ValueCurve values={values} />}
    </View>
  );
}

// Variations (7 j, 30 j, 90 j, 1 an, tout) qui choisissent la période, courbe à parcourir au doigt et axe des dates.
// `values` : [{ date, value }] du plus ancien au plus récent (prix d'une carte, valeur de la collection…).
// `quiet` : valeur du jour déjà écrite en grand au-dessus (Ma collection) ; seul un jour touché affiche la sienne.
export function ValueCurve({ values, quiet }) {
  const styles = useStyles();
  const colors = useColors();
  const [range, setRange] = useState(Infinity);
  const shown = range === Infinity ? values : values.filter((p) => Date.parse(p.date) >= Date.parse(values[values.length - 1]?.date) - range * 86400000);
  // Période de plus de 10 mois : mois et année (« févr. 24 ») ; sinon jour et mois.
  const long = shown.length > 1 && Date.parse(shown[shown.length - 1].date) - Date.parse(shown[0].date) > 300 * 86400000;
  const fmtDate = (d) => new Date(d).toLocaleDateString(locale(), long ? { month: 'short', year: '2-digit' } : { day: 'numeric', month: 'short' });
  const altUntil = shown.findIndex((p) => !p.alt);
  const max = Math.max(...shown.map((p) => p.value), 0.01);
  const min = Math.min(...shown.map((p) => p.value));
  return (
    <>
      <PriceCurve key={range} points={shown} quiet={quiet} />
      {/* Dates sous la courbe : début, milieu, fin de la période (milieu dans le temps : points hebdomadaires anciens,
          quotidiens récents). */}
      <View style={styles.dates}>
        <Text style={styles.axisText}>{fmtDate(shown[0].date)}</Text>
        {shown.length > 2 ? <Text style={styles.axisText}>{fmtDate((Date.parse(shown[0].date) + Date.parse(shown[shown.length - 1].date)) / 2)}</Text> : null}
        <Text style={styles.axisText}>{fmtDate(shown[shown.length - 1].date)}</Text>
      </View>
      <View style={styles.changes}>
        {RANGES.map(([days, label]) => {
          const ch = changeOver(values, days);
          const active = range === days;
          return (
            <Pressable key={days} style={[styles.change, active && styles.changeActive]} onPress={() => setRange(days)} accessibilityRole="button" accessibilityState={{ selected: active }}>
              <Text style={[styles.changeLabel, active && styles.changeLabelActive]} numberOfLines={1}>{t(label)}</Text>
              <Text style={[styles.changeValue, { color: !ch ? colors.muted : ch.diff >= 0 ? colors.success : colors.danger }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
                {ch?.pct != null ? `${ch.pct >= 0 ? '+' : ''}${ch.pct.toLocaleString(locale(), { maximumFractionDigits: 1 })} %` : '—'}
              </Text>
            </Pressable>
          );
        })}
      </View>
      <View style={[styles.axis, { justifyContent: 'center' }]}>
        <Text style={styles.axisText}>{t('min {amount}', { amount: formatPrice(min, 'EUR') })} · {t('max {amount}', { amount: formatPrice(max, 'EUR') })}</Text>
      </View>
      {altUntil > 0 ? (
        <Text style={styles.axisText}>
          {t('Pointillés : prix TCGplayer seul, avant le {date} (Cardmarket ne publie pas d’historique).', { date: new Date(shown[altUntil].date).toLocaleDateString(locale()) })}
        </Text>
      ) : null}
    </>
  );
}

// Courbe du prix : on glisse le doigt tout le long, le prix et la date du jour touché s'affichent au-dessus
// (sans toucher : le dernier prix connu).
const CHART_H = 150;
const PAD = 10;
const SCALE_W = 54; // place de l'échelle des prix, à droite
// Repères de prix « ronds » (0,05 · 0,10 · 0,25 · 0,50 · 1 · 2 · 5 €…) : environ 3 lignes sur la hauteur.
function priceTicks(lo, span) {
  const raw = span / 3;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(0.01, [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw));
  const out = [];
  for (let v = Math.ceil(lo / step) * step; v <= lo + span + 1e-9; v += step) if (v > 0) out.push(Math.round(v * 100) / 100);
  return out;
}
function PriceCurve({ points, quiet }) {
  const styles = useStyles();
  const colors = useColors();
  const [width, setWidth] = useState(0);
  const [index, setIndex] = useState(null);
  const n = points.length;
  const values = points.map((p) => p.value);
  // Échelle verticale d'au moins ±20 % autour du prix moyen : 0,12 → 0,14 € reste une petite variation à l'écran,
  // pas une flambée sur toute la hauteur.
  const min = Math.min(...values);
  const max = Math.max(...values);
  const mid = (min + max) / 2;
  const span = Math.max(max - min, mid * 0.4, 0.01);
  const lo = mid - span / 2;
  const plotW = Math.max(1, width - PAD * 2 - SCALE_W);
  // Abscisse selon la date (points hebdomadaires anciens, quotidiens récents : l'écart entre deux points suit le temps).
  const times = points.map((p) => Date.parse(p.date));
  const t0 = times[0];
  const tSpan = Math.max(1, times[n - 1] - t0);
  const x = (i) => PAD + (n > 1 ? ((times[i] - t0) / tSpan) * plotW : plotW / 2);
  const y = (v) => PAD + (1 - (v - lo) / span) * (CHART_H - PAD * 2);
  const ticks = priceTicks(lo, span);
  const coords = points.map((p, i) => [x(i), y(p.value)]);
  // Courbe lissée (segments de Bézier entre les points, sans dépasser les vrais prix).
  const pathOf = (list) => list.reduce((d, [px, py], i) => {
    if (!i) return `M${px},${py}`;
    const [qx, qy] = list[i - 1];
    const mx = (qx + px) / 2;
    return `${d} C${mx},${qy} ${mx},${py} ${px},${py}`;
  }, '');
  const line = pathOf(coords);
  const area = n ? `${line} L${coords[n - 1][0]},${CHART_H} L${coords[0][0]},${CHART_H} Z` : '';
  // Début en TCGplayer seul (avant l'historique Cardmarket) : en pointillés jusqu'au premier point de la source choisie.
  const altEnd = points.findIndex((p) => !p.alt);
  const dashed = altEnd > 0 ? pathOf(coords.slice(0, altEnd + 1)) : null;
  const solid = altEnd > 0 ? pathOf(coords.slice(altEnd)) : line;

  // Index du point sous le doigt (le plus proche horizontalement).
  const pick = (px) => {
    const at = t0 + ((px - PAD) / plotW) * tSpan;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(times[i] - at) < Math.abs(times[best] - at)) best = i;
    setIndex(best);
  };
  const pan = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderTerminationRequest: () => false, // le défilement de la page ne reprend pas le geste
    onPanResponderGrant: (e) => pick(e.nativeEvent.locationX),
    onPanResponderMove: (e) => pick(e.nativeEvent.locationX),
    onPanResponderRelease: () => setIndex(null),
    onPanResponderTerminate: () => setIndex(null),
  }), [width, n, t0, tSpan]); // eslint-disable-line react-hooks/exhaustive-deps

  const sel = index ?? n - 1;
  const p = points[sel];
  // (depuis le début de la période ; TCGplayer comparé à TCGplayer si le début est en pointillés)
  const diff = sel > 0 ? changeBetween(points[0], p)?.pct ?? null : null;
  const [cx, cy] = coords[sel] || [0, 0];
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.readout}>
        {quiet && index == null ? null : <Text style={styles.readoutPrice}>{formatPrice(p.value, 'EUR')}</Text>}
        {diff != null ? (
          <Text style={[styles.readoutDiff, { color: diff >= 0 ? colors.success : colors.danger }]}>
            {diff >= 0 ? '+' : ''}{diff.toLocaleString(locale(), { maximumFractionDigits: 1 })} %
          </Text>
        ) : null}
        <Text style={styles.readoutDate}>{p.alt ? `${t('TCGplayer seul')} · ` : ''}{new Date(p.date).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric' })}</Text>
      </View>
      <View style={{ height: CHART_H }} onLayout={(e) => setWidth(e.nativeEvent.layout.width)} {...pan.panHandlers}>
        {width ? (
          <Svg width={width} height={CHART_H} pointerEvents="none">
            <Defs>
              <LinearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
                <Stop offset="0" stopColor={colors.accent} stopOpacity={0.16} />
                <Stop offset="1" stopColor={colors.accent} stopOpacity={0} />
              </LinearGradient>
            </Defs>
            {/* Lignes de repère des prix (valeurs écrites à droite). */}
            {ticks.map((v) => (
              <Line key={v} x1={PAD} y1={y(v)} x2={PAD + plotW + 6} y2={y(v)} stroke={colors.border} strokeWidth={1} />
            ))}
            <Path d={area} fill="url(#fill)" />
            {dashed ? <Path d={dashed} stroke={colors.accent} strokeWidth={2} strokeOpacity={0.7} fill="none" strokeDasharray="5 5" strokeLinecap="round" /> : null}
            <Path d={solid} stroke={colors.accent} strokeWidth={2.5} fill="none" strokeLinejoin="round" strokeLinecap="round" />
            {index != null ? <Line x1={cx} y1={0} x2={cx} y2={CHART_H} stroke={colors.muted} strokeWidth={1} strokeDasharray="4 4" /> : null}
            <Circle cx={cx} cy={cy} r={index != null ? 6 : 4} fill={colors.accent} stroke={colors.bg} strokeWidth={2} />
          </Svg>
        ) : null}
        {width
          ? ticks.map((v) => (
              <Text key={v} pointerEvents="none" numberOfLines={1} style={[styles.scaleText, { top: y(v) - 8, left: PAD + plotW + 10 }]}>
                {formatPrice(v, 'EUR', { whole: v >= 100 && ticks[1] - ticks[0] >= 10 })}
              </Text>
            ))
          : null}
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  box: { gap: 12 },
  title: { color: colors.text, fontWeight: '700', fontSize: 19, letterSpacing: -0.4 },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  // périodes : onglets soulignés, avec la variation de chacune
  changes: { flexDirection: 'row', borderBottomWidth: 1, borderBottomColor: colors.border },
  change: { flex: 1, alignItems: 'center', paddingTop: 4, paddingBottom: 8, marginBottom: -1, borderBottomWidth: 2, borderBottomColor: 'transparent' },
  changeActive: { borderBottomColor: colors.text },
  changeLabel: { color: colors.muted, fontSize: 14, fontWeight: '600' },
  changeLabelActive: { color: colors.text },
  changeValue: { fontWeight: '600', fontSize: 12.5, marginTop: 1 },
  readout: { flexDirection: 'row', alignItems: 'baseline', gap: 8, flexWrap: 'wrap', minHeight: 27 },
  readoutPrice: { color: colors.text, fontWeight: '700', fontSize: 22, letterSpacing: -0.5 },
  readoutDiff: { fontWeight: '600', fontSize: 13.5 },
  readoutDate: { color: colors.muted, fontSize: 12.5, marginLeft: 'auto' },
  axis: { flexDirection: 'row', justifyContent: 'space-between', gap: 6 },
  axisText: { color: colors.muted, fontSize: 11.5, lineHeight: 16 },
  scaleText: { position: 'absolute', color: colors.muted, fontSize: 10.5, width: SCALE_W - 4 },
  dates: { flexDirection: 'row', justifyContent: 'space-between', paddingRight: SCALE_W },
}));
