// « Ma collection » : les trois plus belles cartes en éventail, valeur et gain sur leurs couleurs, puis évolution,
// variations des prix, avancement par jeu, cartes les plus chères et raccourcis (toutes les cartes, recherchées, alertes,
// cartes Topps). Collection vide : quelques belles cartes de la vitrine et de quoi commencer.
import { useEffect, useMemo, useRef, useState } from 'react';
import { router, useNavigation, useRoute, useScrollToTop } from 'expo-router';
import { Animated, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '../../../components/Text';
import CardImage from '../../../components/CardImage';
import { Ambient, CardArt } from '../../../components/CardArt';
import AppHeader, { LightStatusBar } from '../../../components/AppHeader';
import Fan from '../../../components/Fan';
import { Image } from '../../../components/RemoteImage';
import { getTcg, dataLang } from '../../../api';
import { useCardLang } from '../../../lib/cardLang';
import { useAsync } from '../../../lib/useAsync';
import { useScrolled } from '../../../lib/useScrolled';
import { useCollection, summarize, groupBy, setsSummary } from '../../../lib/collection';
import { formatPrice } from '../../../lib/prices';
import { radius, themedStyles } from '../../../lib/theme';
import { LangBadge, StatTile, ValueChart } from '../../../components/collection';
import { Button, Group, RoundButton, Row, Trend } from '../../../components/ui';
import { openItem } from '../../../lib/openItem';
import Movers, { pctText, useMoves } from '../../../components/Movers';
import { GAME_WORDMARKS, WORDMARK_TINT } from '../../../lib/gameIcons';
import { SHOWCASE, SHOWCASE_CARDS } from '../../../lib/showcase';
import { useSettings } from '../../../lib/settings';
import { locale, plural, shareText, t } from '../../../lib/i18n';

const PAD = 16;
const FADE = 64; // fondu des couleurs de la carte vers le fond, sous les chiffres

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
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { loaded, items, history, pricesUpdatedAt, refresh } = useCollection();
  // Toucher l'onglet « Ma collection » déjà ouvert ramène en haut de la page.
  const scrollRef = useRef(null);
  useScrollToTop(scrollRef);
  // Barre du haut passée sous l'heure en descendant : la même apparaît, fixe, sur le fond de la page.
  const { scrolled, onScroll } = useScrolled(52);
  const [bar] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(bar, { toValue: scrolled ? 1 : 0, duration: 140, useNativeDriver: true }).start();
  }, [bar, scrolled]);
  const route = useRoute();
  const first = useNavigation().getState()?.routes[0]?.key === route.key;
  const back = first ? undefined : router.back;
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
  const empty = loaded && !items.length;
  // Éventail : les trois cartes les plus chères ; collection vide : cartes de la vitrine.
  const fan = useMemo(() => (empty
    ? SHOWCASE_CARDS.slice(0, 3).map(([tcg, image]) => ({ image, open: () => router.push({ pathname: '/[tcg]', params: { tcg } }) }))
    : [...top, ...items.filter((i) => i.price == null)].filter((i) => i.image).slice(0, 3).map((item) => ({ image: item.image, label: item.name, open: () => openItem(item) }))
  ), [empty, top, items]);
  const moves = useMoves(items);
  const setCount = useMemo(() => byTcg.reduce((s, g) => s + g.sets, 0), [byTcg]);
  const { cardLang } = useCardLang();
  const gameIds = byTcg.map((g) => g.tcg.id).filter((id) => id !== 'custom').join(',');
  const catalog = useAsync(() => catalogSizes(gameIds ? gameIds.split(',') : [], cardLang), [gameIds, cardLang]);

  const alertsSub = settings.collectionWatch?.enabled ? t('Collection surveillée : ± {n} %', { n: settings.collectionWatch.percent }) : t('Hausses, baisses, seuils de prix et surveillance de ta collection');
  // Haut de page aux couleurs de la première carte ; sa hauteur dépend des textes.
  const fanHeight = fan.length ? Math.min(264, width * 0.62) : 0;
  const [heroHeight, setHeroHeight] = useState(insets.top + fanHeight + 280);
  const [euros, cents] = splitPrice(formatPrice(total.value, 'EUR'));
  const title = t('Ma collection');
  const search = empty ? null : { icon: 'search', onPress: () => router.push('/collection/cards'), label: t('Toutes mes cartes') };

  return (
    <View style={{ flex: 1 }}>
      {scrolled ? null : <LightStatusBar />}
      <ScrollView ref={scrollRef} contentContainerStyle={styles.page} onScroll={onScroll} scrollEventThrottle={32}>
        <Ambient source={fan[0]?.image} width={width} height={heroHeight} fade={FADE / heroHeight} />
        <View style={[styles.hero, { paddingTop: insets.top + 8 }]} onLayout={(e) => setHeroHeight(e.nativeEvent.layout.height)}>
          <View style={styles.bar}>
            {back ? <RoundButton glass icon="chevron-back" onPress={back} label={t('Retour')} /> : null}
            <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{title}</Text>
            {search ? <RoundButton glass {...search} /> : null}
          </View>
          {fan.length ? <Fan key={empty ? 'vitrine' : 'cartes'} cards={fan} height={fanHeight} /> : null}
          {empty ? (
            <View style={{ gap: 4 }}>
              <Text style={styles.emptyTitle}>{t('Ta collection est vide')}</Text>
              <Text style={styles.onArt}>{t('Scanne ou ajoute ta première carte')}</Text>
            </View>
          ) : (
            <View style={{ gap: 5 }}>
              <Text style={styles.onArt}>
                {t('Valeur de ma collection')}
                {/* Prix mis à jour automatiquement chaque jour : simple date (progression pendant la mise à jour). */}
                {refresh ? ` · ${t('Mise à jour des prix… {done}/{total}', refresh)}` : pricesUpdatedAt ? ` · ${t('Prix du {date}', { date: new Date(pricesUpdatedAt).toLocaleDateString(locale()) })}` : ''}
              </Text>
              <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{euros}<Text style={styles.cents}>{cents}</Text></Text>
              {refresh ? <View style={styles.track}><View style={[styles.fill, { width: `${(refresh.done / refresh.total) * 100}%` }]} /></View> : null}
              {/* Variation de la semaine : place gardée pendant son calcul. */}
              {moves.week !== null || total.gain != null ? (
                <View style={styles.trends}>
                  {moves.week !== null ? <Trend value={moves.week ?? 0} text={moves.week === undefined ? ' ' : t('{pct} cette semaine', { pct: pctText(moves.week) })} style={[styles.trend, moves.week < 0 && styles.down, moves.week === undefined && { opacity: 0 }]} /> : null}
                  {total.gain != null ? (
                    <View style={styles.gain}>
                      <Trend value={total.gain} text={`${total.gain >= 0 ? '▲' : '▼'} ${formatPrice(Math.abs(total.gain), 'EUR')} (${pctText(total.gainPct)})`} style={[styles.trend, total.gain < 0 && styles.down]} />
                      <Text style={[styles.onArt, { flexShrink: 1 }]}>{t('par rapport au prix d’achat')}</Text>
                    </View>
                  ) : null}
                </View>
              ) : null}
              <Text style={styles.onArt}>
                {[plural(total.cards, '{n} carte', '{n} cartes'), plural(total.unique, '{n} différente', '{n} différentes'), plural(setCount, '{n} extension', '{n} extensions'), plural(byTcg.length, '{n} jeu', '{n} jeux')].join(' · ')}
              </Text>
            </View>
          )}
        </View>

        {empty ? (
          <>
            <Text style={styles.emptyText}>
              {t('Dans « Accueil », touche le bouton + sur une carte (ou « Ajouter à ma collection » sur sa fiche). Tu verras ici sa valeur, ta progression par extension et l’évolution de ta collection.')}
            </Text>
            <Button icon="search" label={t('Explorer les cartes')} onPress={() => router.navigate('/(tabs)/(explore)')} />
          </>
        ) : (
          <>
            <ValueChart history={history} />

            <View style={styles.statsRow}>
              <StatTile label={t('Valeur moyenne')} value={formatPrice(total.unique ? total.value / total.cards : 0, 'EUR')} sub={t('par carte')} />
              <StatTile label={t('Carte la plus chère')} value={top[0] ? formatPrice(top[0].price, 'EUR') : '—'} sub={top[0]?.name} onPress={top[0] ? () => openItem(top[0]) : undefined} />
            </View>

            <Movers rows={moves.rows} />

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
                    <CardArt image={show?.image || g.image} art={byTcg.length === 1 ? show?.wide : show?.art} tcgId={g.tcg.id} color={g.tcg.color} shade="game" style={styles.gameArt}>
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

          </>
        )}

        <Group>
          {items.length ? <Row icon="albums-outline" label={t('Toutes mes cartes ({n})', { n: total.unique })} onPress={() => router.push('/collection/cards')} /> : null}
          <Row icon="heart-outline" label={t('Mes cartes recherchées ({n})', { n: wishCount })} onPress={() => router.push('/collection/wishlist')} />
          <Row icon="notifications-outline" label={t('Mes alertes de prix ({n})', { n: alertCount })} sub={alertsSub} onPress={() => router.push('/collection/alerts')} />
          <Row icon="scan-outline" label={t('Scanner une carte Topps')} sub={t('Photo de la carte : joueur ou personnage, série, année, numéro et parallèle remplis pour toi')} onPress={scanTopps} />
          <Row icon="add-circle-outline" label={t('Ajouter une carte Topps')} sub={t('Saisie à la main : sport, Marvel, Star Wars…, avec ta photo et ton prix')} onPress={() => router.push('/collection/custom')} />
        </Group>
      </ScrollView>
      <Animated.View pointerEvents={scrolled ? 'auto' : 'none'} importantForAccessibility={scrolled ? 'auto' : 'no-hide-descendants'} accessibilityElementsHidden={!scrolled} style={[styles.fixed, { opacity: bar }]}>
        <AppHeader title={title} onBack={back} right={search ? <RoundButton {...search} /> : null} />
      </Animated.View>
    </View>
  );
}

// « 5 025,53 € » → [« 5 025 », « ,53 € »] : les centimes en plus petit.
function splitPrice(text) {
  const m = text.match(/^(.*\d)([.,]\d\d\D*)$/);
  return m ? [m[1], m[2]] : [text, ''];
}

const useStyles = themedStyles((colors) => ({
  page: { paddingHorizontal: PAD, paddingBottom: 32, gap: 20 },
  hero: { gap: 12, paddingBottom: FADE - 12 },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, height: 44 },
  title: { flex: 1, color: '#fff', fontSize: 27, lineHeight: 44, fontWeight: '700', letterSpacing: -0.8 },
  fixed: { position: 'absolute', top: 0, left: 0, right: 0 },
  onArt: { color: 'rgba(255,255,255,0.9)', fontSize: 13.5, lineHeight: 19, fontWeight: '500', textAlign: 'center' },
  value: { color: '#fff', fontSize: 52, lineHeight: 58, fontWeight: '700', letterSpacing: -2.4, textAlign: 'center' },
  cents: { fontSize: 24, fontWeight: '600', letterSpacing: -0.6 },
  trends: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 10, rowGap: 6, marginVertical: 3 },
  trend: { alignSelf: 'center', color: '#8BF0BC', backgroundColor: 'rgba(14,14,20,0.42)', fontSize: 13 },
  down: { color: '#FFB3B4' },
  gain: { flexDirection: 'row', flexWrap: 'wrap', maxWidth: '100%', alignItems: 'center', justifyContent: 'center', columnGap: 7, rowGap: 2 }, // (deux lignes sur un petit écran)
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
  link: { color: colors.muted, fontWeight: '600' },
  topCard: { width: 116, gap: 2 },
  topImg: { width: 116, aspectRatio: 63 / 88, borderRadius: 7, overflow: 'hidden', backgroundColor: colors.surfaceAlt, marginBottom: 4 },
  topQty: { position: 'absolute', top: 6, right: 6, backgroundColor: colors.owned, color: '#fff', fontWeight: '700', fontSize: 12, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2, overflow: 'hidden' },
  topName: { color: colors.text, fontSize: 12.5, fontWeight: '600' },
  topPrice: { color: colors.text, fontSize: 13, fontWeight: '700' },
  emptyTitle: { color: '#fff', fontSize: 26, fontWeight: '700', letterSpacing: -0.7, textAlign: 'center' },
  emptyText: { color: colors.muted, textAlign: 'center', lineHeight: 21, paddingHorizontal: 14 },
}));
