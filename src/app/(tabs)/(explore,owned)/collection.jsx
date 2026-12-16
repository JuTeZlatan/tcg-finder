import { useMemo, useRef } from 'react';
import { router, useScrollToTop } from 'expo-router';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import CardImage from '../../../components/CardImage';
import { Ionicons } from '@expo/vector-icons';
import { getTcg, dataLang } from '../../../api';
import { useCardLang } from '../../../lib/cardLang';
import { useAsync } from '../../../lib/useAsync';
import { useCollection, summarize, groupBy, setsSummary } from '../../../lib/collection';
import { formatPrice } from '../../../lib/prices';
import { colors, radius } from '../../../lib/theme';
import { LangBadge, StatTile, ProgressBar, ValueChart } from '../../../components/collection';
import { openItem } from '../../../lib/openItem';
import Movers from '../../../components/Movers';
import { useSettings } from '../../../lib/settings';
import { locale, plural, t } from '../../../lib/i18n';


// Avancement d'un jeu : cartes différentes possédées (toutes langues et versions confondues) sur le nombre total de
// cartes du jeu (catalogue complet, dans la langue de cartes choisie).
async function catalogSizes(tcgIds, cardLang) {
  const sizes = await Promise.all(tcgIds.map(async (id) => {
    const tcg = getTcg(id);
    if (!tcg) return [id, null];
    const sets = await tcg.getSets(dataLang(tcg, cardLang)).catch(() => []);
    return [id, sets.reduce((n, set) => n + (set.count || 0), 0) || null];
  }));
  return Object.fromEntries(sizes);
}
// Pourcentage lisible même pour un petit avancement (« 0,3 % ») : une décimale sous 10 %.
const pctText = (v) => (v > 0 && v < 0.0005
  ? `< ${(0.1).toLocaleString(locale())} %` // au moins une carte possédée : jamais « 0 % »
  : `${(v * 100).toLocaleString(locale(), { maximumFractionDigits: v < 0.1 ? 1 : 0 })} %`);

export default function CollectionScreen() {
  const { loaded, items, history, pricesUpdatedAt, refresh } = useCollection();
  // Toucher l'onglet « Ma collection » déjà ouvert ramène en haut de la page.
  const scrollRef = useRef(null);
  useScrollToTop(scrollRef);
  const total = useMemo(() => summarize(items), [items]);
  const { settings } = useSettings(); // (réaffiche aussi les prix quand la devise ou le taux du jour change)
  const wishCount = Object.keys(settings.wishlist || {}).length;
  const alertCount = Object.keys(settings.alerts || {}).length;
  const byTcg = useMemo(
    () => [...groupBy(items, (i) => i.tcg)]
      .map(([id, list]) => ({ tcg: getTcg(id), sets: setsSummary(list).length, owned: new Set(list.map((i) => i.cardId)).size, ...summarize(list) }))
      .filter((g) => g.tcg)
      .sort((a, b) => b.value - a.value),
    [items],
  );
  const top = useMemo(() => items.filter((i) => i.price != null).sort((a, b) => b.price - a.price).slice(0, 10), [items]);
  const setCount = useMemo(() => byTcg.reduce((s, g) => s + g.sets, 0), [byTcg]);
  const { cardLang } = useCardLang();
  const gameIds = byTcg.map((g) => g.tcg.id).filter((id) => id !== 'custom').join(',');
  const catalog = useAsync(() => catalogSizes(gameIds ? gameIds.split(',') : [], cardLang), [gameIds, cardLang]);


  if (loaded && !items.length) {
    return (
      <View style={styles.empty}>
        <Ionicons name="albums-outline" size={64} color={colors.muted} />
        <Text style={styles.emptyTitle}>{t('Ta collection est vide')}</Text>
        <Text style={styles.emptyText}>
          {t('Dans « Explorer », touche le bouton + sur une carte (ou « Ajouter à ma collection » sur sa fiche). Tu verras ici sa valeur, ta progression par extension et l’évolution de ta collection.')}
        </Text>
        <Pressable style={styles.cta} onPress={() => router.navigate('/(tabs)/(explore)')}>
          <Ionicons name="search" size={18} color="#1A1A1A" />
          <Text style={styles.ctaText}>{t('Explorer les cartes')}</Text>
        </Pressable>
        <Pressable style={styles.ctaSecondary} onPress={() => router.push('/collection/wishlist')}>
          <Ionicons name="heart-outline" size={18} color={colors.accent} />
          <Text style={styles.ctaSecondaryText}>{t('Mes cartes recherchées ({n})', { n: wishCount })}</Text>
        </Pressable>
        <Pressable style={styles.ctaSecondary} onPress={() => router.push('/collection/alerts')}>
          <Ionicons name="notifications-outline" size={18} color={colors.accent} />
          <Text style={styles.ctaSecondaryText}>{t('Mes alertes de prix ({n})', { n: alertCount })}</Text>
        </Pressable>
        <Pressable style={styles.ctaSecondary} onPress={() => router.navigate({ pathname: '/scan', params: { mode: 'topps', at: String(Date.now()) } })}>
          <Ionicons name="scan-outline" size={18} color={colors.accent} />
          <Text style={styles.ctaSecondaryText}>{t('Scanner une carte Topps')}</Text>
        </Pressable>
        <Pressable style={styles.ctaSecondary} onPress={() => router.push('/collection/custom')}>
          <Ionicons name="add-circle-outline" size={18} color={colors.accent} />
          <Text style={styles.ctaSecondaryText}>{t('Ajouter une carte Topps')}</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <ScrollView ref={scrollRef} contentContainerStyle={styles.page}>
      <View style={styles.hero}>
        <Text style={styles.heroLabel}>{t('Valeur de ma collection')}</Text>
        <Text style={styles.heroValue}>{formatPrice(total.value, 'EUR')}</Text>
        <Text style={styles.heroMeta}>
          {[plural(total.cards, '{n} carte', '{n} cartes'), plural(total.unique, '{n} différente', '{n} différentes'), plural(setCount, '{n} extension', '{n} extensions'), plural(byTcg.length, '{n} jeu', '{n} jeux')].join(' · ')}
        </Text>
        {total.gain != null ? (
          <Text style={[styles.heroGain, { color: total.gain >= 0 ? colors.success : colors.danger }]}>
            {total.gain >= 0 ? '▲' : '▼'} {formatPrice(Math.abs(total.gain), 'EUR')} ({total.gainPct >= 0 ? '+' : ''}{total.gainPct.toLocaleString(locale(), { maximumFractionDigits: 1 })} %) {t('par rapport au prix d’achat')}
          </Text>
        ) : null}
        {/* Prix mis à jour automatiquement chaque jour : simple date (progression pendant la mise à jour). */}
        {refresh || pricesUpdatedAt ? (
          <Text style={styles.updated}>
            {refresh
              ? t('Mise à jour des prix… {done}/{total}', refresh)
              : t('Prix du {date}', { date: new Date(pricesUpdatedAt).toLocaleDateString(locale()) })}
          </Text>
        ) : null}
        {refresh ? <ProgressBar value={refresh.done / refresh.total} /> : null}
      </View>

      <View style={styles.statsRow}>
        <StatTile label={t('Valeur moyenne')} value={formatPrice(total.unique ? total.value / total.cards : 0, 'EUR')} sub={t('par carte')} />
        <StatTile label={t('Carte la plus chère')} value={top[0] ? formatPrice(top[0].price, 'EUR') : '—'} sub={top[0]?.name} onPress={top[0] ? () => openItem(top[0]) : undefined} />
      </View>

      <View style={styles.card}>
        <ValueChart history={history} />
      </View>

      <Movers items={items} />

      <Text style={styles.section}>{t('Par jeu')}</Text>
      <View style={styles.card}>
        {byTcg.map((g, idx) => (
          <Pressable
            key={g.tcg.id}
            style={({ pressed }) => [styles.tcgRow, idx > 0 && styles.divider, pressed && { opacity: 0.6 }]}
            // Cartes Topps : « collection/custom » est la fiche d'ajout ; leur liste est celle de toutes les cartes, filtrée.
            onPress={() => router.push(g.tcg.id === 'custom' ? { pathname: '/collection/cards', params: { tcg: 'custom' } } : { pathname: '/collection/[tcg]', params: { tcg: g.tcg.id } })}
          >
            <View style={[styles.dot, { backgroundColor: g.tcg.color }]} />
            <View style={{ flex: 1, gap: 4 }}>
              <View style={styles.rowBetween}>
                <Text style={styles.tcgName}>{t(g.tcg.name)}</Text>
                <Text style={styles.tcgValue}>{formatPrice(g.value, 'EUR')}</Text>
              </View>
              {/* Avancement du jeu : cartes différentes possédées / toutes les cartes du jeu. */}
              <ProgressBar value={catalog.data?.[g.tcg.id] ? g.owned / catalog.data[g.tcg.id] : 0} color={g.tcg.color} height={5} />
              <Text style={styles.muted}>
                {[plural(g.cards, '{n} carte', '{n} cartes'), plural(g.unique, '{n} différente', '{n} différentes'), plural(g.sets, '{n} extension', '{n} extensions'), catalog.data?.[g.tcg.id] ? t('{owned}/{total} cartes · {pct}', { owned: g.owned, total: catalog.data[g.tcg.id].toLocaleString(locale()), pct: pctText(Math.min(1, g.owned / catalog.data[g.tcg.id])) }) : null].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={colors.muted} />
          </Pressable>
        ))}
      </View>

      <View style={styles.rowBetween}>
        <Text style={styles.section}>{t('Mes cartes les plus chères')}</Text>
        <Pressable onPress={() => router.push('/collection/cards')} hitSlop={8}>
          <Text style={styles.link}>{t('Tout voir')}</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
        {top.map((i) => (
          <Pressable
            key={i.key}
            style={styles.topCard}
            onPress={() => openItem(i)}
          >
            <View style={styles.topImg}>
              {i.image ? <CardImage source={i.image} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : null}
              {i.qty > 1 ? <Text style={styles.topQty}>{t('×')}{i.qty}</Text> : null}
              {i.tcg !== 'custom' ? <LangBadge lang={i.lang} /> : null}
            </View>
            <Text style={styles.topName} numberOfLines={1}>{i.name}</Text>
            <Text style={styles.topPrice}>{formatPrice(i.price, 'EUR')}</Text>
          </Pressable>
        ))}
      </ScrollView>

      <Pressable style={styles.allButton} onPress={() => router.push('/collection/cards')}>
        <Ionicons name="list" size={18} color={colors.text} />
        <Text style={styles.allButtonText}>{t('Toutes mes cartes ({n})', { n: total.unique })}</Text>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
      <Pressable style={styles.allButton} onPress={() => router.push('/collection/wishlist')}>
        <Ionicons name="heart-outline" size={18} color={colors.accent} />
        <Text style={styles.allButtonText}>{t('Mes cartes recherchées ({n})', { n: wishCount })}</Text>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
      <Pressable style={styles.allButton} onPress={() => router.push('/collection/alerts')}>
        <Ionicons name="notifications-outline" size={18} color={colors.accent} />
        <View style={{ flex: 1 }}>
          <Text style={styles.allButtonText}>{t('Mes alertes de prix ({n})', { n: alertCount })}</Text>
          <Text style={styles.muted}>{settings.collectionWatch?.enabled ? t('Collection surveillée : ± {n} %', { n: settings.collectionWatch.percent }) : t('Hausses, baisses, seuils de prix et surveillance de ta collection')}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
      <Pressable style={styles.allButton} onPress={() => router.navigate({ pathname: '/scan', params: { mode: 'topps', at: String(Date.now()) } })}>
        <Ionicons name="scan-outline" size={18} color={colors.accent} />
        <View style={{ flex: 1 }}>
          <Text style={styles.allButtonText}>{t('Scanner une carte Topps')}</Text>
          <Text style={styles.muted}>{t('Photo de la carte : joueur ou personnage, série, année, numéro et parallèle remplis pour toi')}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
      <Pressable style={styles.allButton} onPress={() => router.push('/collection/custom')}>
        <Ionicons name="add-circle-outline" size={18} color={colors.accent} />
        <View style={{ flex: 1 }}>
          <Text style={styles.allButtonText}>{t('Ajouter une carte Topps')}</Text>
          <Text style={styles.muted}>{t('Saisie à la main : sport, Marvel, Star Wars…, avec ta photo et ton prix')}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} />
      </Pressable>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, paddingBottom: 32, gap: 14 },
  hero: { backgroundColor: colors.surfaceAlt, borderRadius: radius, padding: 18, gap: 6, borderWidth: 1, borderColor: colors.accent, alignItems: 'center' },
  heroLabel: { color: colors.muted, fontSize: 13, textTransform: 'uppercase', letterSpacing: 1 },
  heroValue: { color: colors.accent, fontSize: 38, fontWeight: '800' },
  heroMeta: { color: colors.text, fontSize: 13, textAlign: 'center' },
  heroGain: { fontSize: 13, fontWeight: '700', textAlign: 'center' },
  updated: { color: colors.muted, fontSize: 13, marginTop: 4 },
  statsRow: { flexDirection: 'row', gap: 10 },
  card: { backgroundColor: colors.surface, borderRadius: radius, padding: 14 },
  section: { color: colors.text, fontSize: 18, fontWeight: '700' },
  tcgRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  divider: { borderTopWidth: 1, borderTopColor: colors.border },
  dot: { width: 10, height: 10, borderRadius: 5 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
  tcgName: { color: colors.text, fontWeight: '700', fontSize: 16 },
  tcgValue: { color: colors.accent, fontWeight: '800', fontSize: 16 },
  muted: { color: colors.muted, fontSize: 12 },
  link: { color: colors.accent, fontWeight: '700' },
  topCard: { width: 110, gap: 3 },
  topImg: { width: 110, aspectRatio: 63 / 88, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  topQty: { position: 'absolute', top: 4, right: 4, backgroundColor: colors.success, color: '#0B2A1C', fontWeight: '800', fontSize: 12, borderRadius: 10, paddingHorizontal: 6, overflow: 'hidden' },
  topName: { color: colors.text, fontSize: 12, fontWeight: '600' },
  topPrice: { color: colors.accent, fontSize: 13, fontWeight: '800' },
  allButton: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surface, borderRadius: radius, padding: 14 },
  allButtonText: { color: colors.text, fontWeight: '700', flex: 1 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  emptyTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  emptyText: { color: colors.muted, textAlign: 'center', lineHeight: 21 },
  cta: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.accent, borderRadius: radius, paddingVertical: 12, paddingHorizontal: 18, marginTop: 8 },
  ctaText: { color: '#1A1A1A', fontWeight: '800' },
  ctaSecondary: { flexDirection: 'row', alignItems: 'center', gap: 8, borderRadius: radius, paddingVertical: 12, paddingHorizontal: 16, borderWidth: 1, borderColor: colors.border },
  ctaSecondaryText: { color: colors.text, fontWeight: '600', flexShrink: 1 },
});
