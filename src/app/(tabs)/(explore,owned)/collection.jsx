// « Ma collection » : mur des plus belles cartes, valeur et gain, évolution, variations des prix, avancement par jeu,
// cartes les plus chères et raccourcis (toutes les cartes, recherchées, alertes, cartes Topps).
import { useMemo, useRef } from 'react';
import { router, Stack, useScrollToTop } from 'expo-router';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Text } from '../../../components/Text';
import CardImage from '../../../components/CardImage';
import { CardArt } from '../../../components/CardArt';
import { Image } from '../../../components/RemoteImage';
import { Ionicons } from '@expo/vector-icons';
import { getTcg, dataLang } from '../../../api';
import { useCardLang } from '../../../lib/cardLang';
import { useAsync } from '../../../lib/useAsync';
import { useCollection, summarize, groupBy, setsSummary } from '../../../lib/collection';
import { formatPrice } from '../../../lib/prices';
import { radius, themedStyles, useColors } from '../../../lib/theme';
import { LangBadge, StatTile, ProgressBar, ValueChart } from '../../../components/collection';
import { Button, Group, RoundButton, Row, Trend } from '../../../components/ui';
import { openItem } from '../../../lib/openItem';
import Movers, { pctText } from '../../../components/Movers';
import { GAME_WORDMARKS, WORDMARK_TINT } from '../../../lib/gameIcons';
import { SHOWCASE } from '../../../lib/showcase';
import { useSettings } from '../../../lib/settings';
import { locale, plural, shareText, t } from '../../../lib/i18n';

const PAD = 16;
const GAP = 7;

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
const scanTopps = () => router.navigate({ pathname: '/scan', params: { mode: 'topps', at: String(Date.now()) } });

export default function CollectionScreen() {
  const styles = useStyles();
  const colors = useColors();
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
      .map(([id, list]) => ({
        tcg: getTcg(id), sets: setsSummary(list).length, owned: new Set(list.map((i) => i.cardId)).size,
        image: list.reduce((b, i) => (i.image && (i.price ?? 0) > (b?.price ?? -1) ? i : b), null)?.image, ...summarize(list),
      }))
      .filter((g) => g.tcg)
      .sort((a, b) => b.value - a.value),
    [items],
  );
  const top = useMemo(() => items.filter((i) => i.price != null).sort((a, b) => b.price - a.price).slice(0, 10), [items]);
  const wall = useMemo(() => [...top, ...items.filter((i) => i.price == null)].filter((i) => i.image).slice(0, 5), [top, items]);
  const setCount = useMemo(() => byTcg.reduce((s, g) => s + g.sets, 0), [byTcg]);
  const { cardLang } = useCardLang();
  const gameIds = byTcg.map((g) => g.tcg.id).filter((id) => id !== 'custom').join(',');
  const catalog = useAsync(() => catalogSizes(gameIds ? gameIds.split(',') : [], cardLang), [gameIds, cardLang]);

  const alertsSub = settings.collectionWatch?.enabled ? t('Collection surveillée : ± {n} %', { n: settings.collectionWatch.percent }) : t('Hausses, baisses, seuils de prix et surveillance de ta collection');
  const links = (
    <Group>
      {items.length ? <Row icon="albums-outline" label={t('Toutes mes cartes ({n})', { n: total.unique })} onPress={() => router.push('/collection/cards')} /> : null}
      <Row icon="heart-outline" label={t('Mes cartes recherchées ({n})', { n: wishCount })} onPress={() => router.push('/collection/wishlist')} />
      <Row icon="notifications-outline" label={t('Mes alertes de prix ({n})', { n: alertCount })} sub={alertsSub} onPress={() => router.push('/collection/alerts')} />
      <Row icon="scan-outline" label={t('Scanner une carte Topps')} sub={t('Photo de la carte : joueur ou personnage, série, année, numéro et parallèle remplis pour toi')} onPress={scanTopps} />
      <Row icon="add-circle-outline" label={t('Ajouter une carte Topps')} sub={t('Saisie à la main : sport, Marvel, Star Wars…, avec ta photo et ton prix')} onPress={() => router.push('/collection/custom')} />
    </Group>
  );

  if (loaded && !items.length) {
    return (
      <ScrollView contentContainerStyle={styles.empty}>
        <View style={styles.emptyIcon}><Ionicons name="albums-outline" size={38} color={colors.text} /></View>
        <Text style={styles.emptyTitle}>{t('Ta collection est vide')}</Text>
        <Text style={styles.emptyText}>
          {t('Dans « Accueil », touche le bouton + sur une carte (ou « Ajouter à ma collection » sur sa fiche). Tu verras ici sa valeur, ta progression par extension et l’évolution de ta collection.')}
        </Text>
        <Button icon="search" label={t('Explorer les cartes')} onPress={() => router.navigate('/(tabs)/(explore)')} style={{ alignSelf: 'stretch', marginBottom: 12 }} />
        <View style={{ alignSelf: 'stretch' }}>{links}</View>
      </ScrollView>
    );
  }

  return (
    <ScrollView ref={scrollRef} contentContainerStyle={styles.page}>
      <Stack.Screen options={{ headerRight: () => <RoundButton icon="search" onPress={() => router.push('/collection/cards')} label={t('Toutes mes cartes')} /> }} />
      <Wall items={wall} />

      <View style={{ gap: 5 }}>
        <Text style={styles.muted}>
          {t('Valeur de ma collection')}
          {/* Prix mis à jour automatiquement chaque jour : simple date (progression pendant la mise à jour). */}
          {refresh ? ` · ${t('Mise à jour des prix… {done}/{total}', refresh)}` : pricesUpdatedAt ? ` · ${t('Prix du {date}', { date: new Date(pricesUpdatedAt).toLocaleDateString(locale()) })}` : ''}
        </Text>
        <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{formatPrice(total.value, 'EUR')}</Text>
        {refresh ? <ProgressBar value={refresh.done / refresh.total} height={3} /> : null}
        <Text style={styles.muted}>
          {[plural(total.cards, '{n} carte', '{n} cartes'), plural(total.unique, '{n} différente', '{n} différentes'), plural(setCount, '{n} extension', '{n} extensions'), plural(byTcg.length, '{n} jeu', '{n} jeux')].join(' · ')}
        </Text>
        {total.gain != null ? (
          <View style={styles.gain}>
            <Trend value={total.gain} text={`${total.gain >= 0 ? '▲' : '▼'} ${formatPrice(Math.abs(total.gain), 'EUR')} (${pctText(total.gainPct)})`} />
            <Text style={[styles.muted, { flexShrink: 1 }]}>{t('par rapport au prix d’achat')}</Text>
          </View>
        ) : null}
      </View>

      <ValueChart history={history} />

      <View style={styles.statsRow}>
        <StatTile label={t('Valeur moyenne')} value={formatPrice(total.unique ? total.value / total.cards : 0, 'EUR')} sub={t('par carte')} />
        <StatTile label={t('Carte la plus chère')} value={top[0] ? formatPrice(top[0].price, 'EUR') : '—'} sub={top[0]?.name} onPress={top[0] ? () => openItem(top[0]) : undefined} />
      </View>

      <Movers items={items} />

      <Text style={styles.section}>{t('Par jeu')}</Text>
      <View style={styles.games}>
        {byTcg.map((g) => {
          const size = catalog.data?.[g.tcg.id];
          const show = SHOWCASE[g.tcg.id];
          const share = size ? Math.min(1, g.owned / size) : null;
          return (
            <Pressable
              key={g.tcg.id}
              style={({ pressed }) => [styles.game, byTcg.length === 1 && { width: '100%' }, pressed && { opacity: 0.8 }]}
              accessibilityRole="button"
              // Cartes Topps : « collection/custom » est la fiche d'ajout ; leur liste est celle de toutes les cartes, filtrée.
              onPress={() => router.push(g.tcg.id === 'custom' ? { pathname: '/collection/cards', params: { tcg: 'custom' } } : { pathname: '/collection/[tcg]', params: { tcg: g.tcg.id } })}
            >
              <CardArt image={show?.image || g.image} art={show?.art} tcgId={g.tcg.id} color={g.tcg.color} shade="game" style={styles.gameArt}>
                {GAME_WORDMARKS[g.tcg.id] ? (
                  <Image source={GAME_WORDMARKS[g.tcg.id]} cachePolicy="memory" style={styles.wordmark} contentFit="contain" contentPosition="left" tintColor={WORDMARK_TINT[g.tcg.id]} accessibilityLabel={g.tcg.name} />
                ) : <Text style={styles.gameName}>{t(g.tcg.name)}</Text>}
                <View style={{ flex: 1 }} />
                <Text style={styles.gameValue} numberOfLines={1} adjustsFontSizeToFit>{formatPrice(g.value, 'EUR')}</Text>
                <Text style={styles.gameMeta} numberOfLines={2}>
                  {[plural(g.cards, '{n} carte', '{n} cartes'), plural(g.unique, '{n} différente', '{n} différentes'), plural(g.sets, '{n} extension', '{n} extensions')].join(' · ')}
                </Text>
                {/* Avancement du jeu : cartes différentes possédées / toutes les cartes du jeu. */}
                {share != null ? (
                  <>
                    <View style={styles.track}><View style={[styles.fill, { width: `${Math.max(2, share * 100)}%` }]} /></View>
                    <Text style={styles.gameMeta} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                      {t('{owned}/{total} cartes · {pct}', { owned: g.owned, total: size.toLocaleString(locale()), pct: shareText(share) })}
                    </Text>
                  </>
                ) : null}
              </CardArt>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.rowBetween}>
        <Text style={styles.section}>{t('Mes cartes les plus chères')}</Text>
        <Pressable onPress={() => router.push('/collection/cards')} hitSlop={10} accessibilityRole="button">
          <Text style={styles.link}>{t('Tout voir')}</Text>
        </Pressable>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -PAD }} contentContainerStyle={{ gap: 10, paddingHorizontal: PAD }}>
        {top.map((i) => (
          <Pressable key={i.key} style={({ pressed }) => [styles.topCard, pressed && { opacity: 0.7 }]} onPress={() => openItem(i)}>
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

      {links}
    </ScrollView>
  );
}

// Mur des cinq plus belles cartes : la première en grand, les suivantes à côté.
function Wall({ items }) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  if (!items.length) return null;
  const w = Math.min(width - PAD * 2, 460);
  const col = (w - GAP * 3) / 4;
  const cardH = col * (88 / 63);
  const card = (i, cw, ch) => (
    <Pressable key={i.key} onPress={() => openItem(i)} accessibilityRole="button" accessibilityLabel={i.name} style={({ pressed }) => [styles.wallCard, { width: cw, height: ch, borderRadius: cw * 0.05 }, pressed && { opacity: 0.8 }]}>
      <CardImage source={i.image} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={150} />
      {i.price != null ? <Text style={styles.wallPrice} numberOfLines={1}>{formatPrice(i.price, 'EUR', { whole: i.price >= 100 })}</Text> : null}
    </Pressable>
  );
  const [first, ...rest] = items;
  return (
    <View style={styles.wall}>
      {card(first, col * 2 + GAP, cardH * 2 + GAP)}
      {rest.length ? <View style={[styles.wallRest, { width: rest.length > 1 ? col * 2 + GAP : col }]}>{rest.map((i) => card(i, col, cardH))}</View> : null}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  page: { padding: PAD, paddingTop: 2, paddingBottom: 32, gap: 20 },
  wall: { flexDirection: 'row', gap: GAP, alignSelf: 'center' },
  wallRest: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  wallCard: { overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  wallPrice: {
    position: 'absolute', left: 5, bottom: 5, maxWidth: '88%', overflow: 'hidden', backgroundColor: 'rgba(12,12,16,0.72)', color: '#fff',
    fontSize: 11.5, fontWeight: '600', borderRadius: 99, paddingHorizontal: 8, paddingVertical: 3,
  },
  value: { color: colors.text, fontSize: 44, lineHeight: 50, fontWeight: '700', letterSpacing: -2 },
  gain: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 3 },
  statsRow: { flexDirection: 'row', gap: 10 },
  section: { color: colors.text, fontSize: 19, fontWeight: '700', letterSpacing: -0.4, flexShrink: 1 },
  games: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', rowGap: 10, marginTop: -8 },
  game: { width: '48.6%' },
  gameArt: { minHeight: 168, borderRadius: radius, padding: 13, gap: 3 },
  wordmark: { width: 96, height: 38 },
  gameName: { color: '#fff', fontSize: 20, fontWeight: '700', letterSpacing: -0.4 },
  gameValue: { color: '#fff', fontSize: 21, fontWeight: '700', letterSpacing: -0.6 },
  gameMeta: { color: 'rgba(255,255,255,0.88)', fontSize: 11.5, lineHeight: 15, fontWeight: '500' },
  track: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden', marginVertical: 3 },
  fill: { height: 4, borderRadius: 2, backgroundColor: '#fff' },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: -8 },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  link: { color: colors.muted, fontWeight: '600' },
  topCard: { width: 116, gap: 2 },
  topImg: { width: 116, aspectRatio: 63 / 88, borderRadius: 7, overflow: 'hidden', backgroundColor: colors.surfaceAlt, marginBottom: 4 },
  topQty: { position: 'absolute', top: 6, right: 6, backgroundColor: colors.owned, color: '#fff', fontWeight: '700', fontSize: 12, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2, overflow: 'hidden' },
  topName: { color: colors.text, fontSize: 12.5, fontWeight: '600' },
  topPrice: { color: colors.text, fontSize: 13, fontWeight: '700' },
  empty: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: PAD, paddingBottom: 32, gap: 12 },
  emptyIcon: { width: 84, height: 84, borderRadius: 42, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { color: colors.text, fontSize: 24, fontWeight: '700', letterSpacing: -0.6 },
  emptyText: { color: colors.muted, textAlign: 'center', lineHeight: 21, paddingHorizontal: 14, marginBottom: 6 },
}));
