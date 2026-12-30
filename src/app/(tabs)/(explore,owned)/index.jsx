// Accueil, sur un seul écran sans défilement : salutation, recherche dans tous les jeux, éventail des plus belles
// cartes de la collection et sa valeur, langue des cartes (drapeaux sur une ligne), puis les jeux en tuiles illustrées
// (logo officiel). L'éventail et les tuiles se partagent la hauteur disponible. Un jeu sans cartes dans la langue
// choisie est grisé avec un cadenas (sauf les jeux affichés en anglais en attendant une version officielle).
import { router } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';
import { Animated, Keyboard, Pressable, View, useWindowDimensions } from 'react-native';
import { Text } from '../../../components/Text';
import { Image } from '../../../components/RemoteImage';
import { Ionicons } from '@expo/vector-icons';
import { useReducedMotion } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TCGS, dataLang } from '../../../api';
import { CARD_LANGS, useCardLang } from '../../../lib/cardLang';
import { themedStyles } from '../../../lib/theme';
import { GAME_WORDMARKS, WORDMARK_TINT } from '../../../lib/gameIcons';
import { SHOWCASE, SHOWCASE_CARDS } from '../../../lib/showcase';
import { useSettings } from '../../../lib/settings';
import { summarize, useCollection } from '../../../lib/collection';
import { changes, hobbyHistories, ownedHistories, savedWeek, saveWeek } from '../../../lib/movers';
import { formatPrice } from '../../../lib/prices';
import { openItem } from '../../../lib/openItem';
import { LightStatusBar } from '../../../components/AppHeader';
import { Ambient, CardArt } from '../../../components/CardArt';
import CardImage from '../../../components/CardImage';
import { pctText } from '../../../components/Movers';
import Avatar from '../../../components/Avatar';
import LangFlags from '../../../components/LangFlags';
import { RoundButton, SearchField } from '../../../components/ui';
import { plural, t } from '../../../lib/i18n';

const GAP = 8;
const PAD = 16;
const MIN_TILE = 58; // hauteur d'une tuile de jeu, au moins
const MAX_TILE = 104;
const MAX_FAN = 280;
const TOP = 8 + 44 + 12 + 48 + 12; // en-tête, recherche et espaces
const FADE = 96; // fondu des couleurs de la carte vers le fond, derrière les tuiles

// Variation des prix de la semaine : dernier calcul du jour (page « Ma collection »), sinon calculée une fois par jour,
// un peu après l'ouverture.
function useWeekChange(items, source) {
  const [week, setWeek] = useState(null);
  const count = items.length;
  useEffect(() => {
    if (!count) return undefined;
    let on = true;
    const timer = setTimeout(async () => {
      const saved = await savedWeek(source);
      if (saved) return on && setWeek(saved.pct);
      const rows = [...await ownedHistories(items, source), ...hobbyHistories(items)];
      const { total } = changes(rows, 7);
      saveWeek(source, total);
      return on && setWeek(total?.pct ?? null);
    }, 1500);
    return () => {
      on = false;
      clearTimeout(timer);
    };
  }, [count, source]); // eslint-disable-line react-hooks/exhaustive-deps -- pas à chaque changement de quantité
  return count ? week : null;
}

export default function Home() {
  const styles = useStyles();
  const { settings } = useSettings();
  const { cardLang, setCardLang } = useCardLang();
  const { items, loaded } = useCollection();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // Recherche dans tous les jeux à la fois.
  const [query, setQuery] = useState('');
  const search = () => {
    if (!query.trim()) return;
    Keyboard.dismiss();
    router.push({ pathname: '/search', params: { q: query.trim() } });
  };
  const available = (g) => g.languages.includes(cardLang) || !!g.englishFallback;
  // Préchargement des listes d'extensions de chaque jeu : l'ouverture d'un jeu devient instantanée.
  useEffect(() => {
    for (const g of TCGS) g.getSets(dataLang(g, cardLang)).catch(() => {});
  }, [cardLang]);

  const total = useMemo(() => summarize(items), [items]);
  const week = useWeekChange(items, settings.priceSource);
  const games = useMemo(() => new Set(items.map((i) => i.tcg)).size, [items]);
  // Éventail : les trois cartes les plus chères ; sinon des cartes de la vitrine (collection vide ou presque).
  const fan = useMemo(() => {
    const mine = items.filter((i) => i.image).sort((a, b) => (b.price ?? 0) - (a.price ?? 0)).slice(0, 3)
      .map((item) => ({ image: item.image, open: () => openItem(item), label: item.name }));
    const extra = SHOWCASE_CARDS.map(([tcg, image]) => ({ image, open: () => router.push({ pathname: '/[tcg]', params: { tcg } }), label: null }));
    return [...mine, ...extra].slice(0, 3);
  }, [items]);

  // Place restante partagée entre l'éventail et les tuiles (3 colonnes, 4 sur tablette) : tout tient sur l'écran.
  const [area, setArea] = useState(0); // hauteur sous la recherche
  const [middle, setMiddle] = useState(0); // valeur et drapeaux
  const room = area && middle ? area - middle - 24 : 0;
  const columns = width > 700 ? 4 : 3;
  const rows = Math.ceil(TCGS.length / columns);
  const tileWidth = Math.floor((width - PAD * 2 - GAP * (columns - 1)) / columns); // arrondi vers le bas : pas de retour à la ligne
  const spare = room - rows * MIN_TILE - GAP * (rows - 1);
  const fanHeight = spare > 96 ? Math.min(MAX_FAN, spare * 0.8) : 0;
  const tileHeight = Math.min(MAX_TILE, (room - fanHeight - GAP * (rows - 1)) / rows);
  const lit = insets.top + TOP + fanHeight + 12 + middle + FADE; // hauteur des couleurs de la carte
  const [euros, cents] = splitPrice(formatPrice(total.value, 'EUR'));

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <LightStatusBar />
      {room ? <Ambient source={fan[0]?.image} width={width} height={lit} fade={FADE / lit} /> : null}
      <View style={styles.header}>
        <Pressable onPress={() => router.navigate('/menu')} accessibilityRole="button" accessibilityLabel={t('Profil')}>
          <Avatar glass avatar={settings.avatar} pseudo={settings.pseudo} size={44} />
        </Pressable>
        <View style={{ flex: 1 }}>
          <Text style={styles.hello} numberOfLines={1}>{settings.pseudo ? t('Salut {name}', { name: settings.pseudo }) : t('Salut !')}</Text>
          <Text style={styles.title} numberOfLines={1} adjustsFontSizeToFit>{t('Choisis ton TCG')}</Text>
        </View>
        <RoundButton glass icon="heart-outline" onPress={() => router.push('/collection/wishlist')} label={t('Mes cartes recherchées')} />
        <RoundButton glass icon="notifications-outline" onPress={() => router.push('/collection/alerts')} label={t('Alertes de prix')} />
      </View>
      <SearchField glass value={query} onChangeText={setQuery} onSubmit={search} placeholder={t('Chercher une carte dans tous les jeux…')} />

      <View style={{ flex: 1, gap: 12 }} onLayout={(e) => setArea(e.nativeEvent.layout.height)}>
        <View style={{ height: fanHeight }}>{fanHeight ? <Fan cards={fan} height={fanHeight} /> : null}</View>
        <View style={{ gap: 12 }} onLayout={(e) => setMiddle(e.nativeEvent.layout.height)}>
        {/* Valeur de la collection (touchée : « Ma collection »). */}
        <Pressable onPress={() => router.navigate('/(tabs)/(owned)/collection')} accessibilityRole="button">
          <Text style={styles.valueLabel}>{t('Valeur de ma collection')}</Text>
          <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{euros}<Text style={styles.cents}>{cents}</Text></Text>
          <Text style={styles.valueMeta} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {week != null ? <Text style={{ color: week < 0 ? '#FFB3B4' : '#8BF0BC', fontWeight: '600' }}>{t('{pct} cette semaine', { pct: pctText(week) })}{'  ·  '}</Text> : null}
            {loaded && !items.length ? t('Scanne ou ajoute ta première carte') : `${plural(total.cards, '{n} carte', '{n} cartes')} · ${plural(games, '{n} jeu', '{n} jeux')}`}
          </Text>
        </Pressable>
        <LangFlags glass langs={CARD_LANGS} value={cardLang} onChange={setCardLang} style={{ justifyContent: 'space-between' }} />
        </View>
        {room ? (
          <View style={styles.grid}>
            {TCGS.map((g) => {
              const on = available(g);
              return (
                <Pressable
                  key={g.id}
                  disabled={!on}
                  onPress={() => router.push({ pathname: '/[tcg]', params: { tcg: g.id } })}
                  accessibilityRole="button"
                  accessibilityLabel={on ? g.name : `${g.name} · ${t('Pas de cartes dans cette langue')}`}
                  style={({ pressed }) => pressed && styles.pressed}
                >
                  <CardArt
                    image={SHOWCASE[g.id].image} tcgId={g.id} art={SHOWCASE[g.id].art} color={g.color} shade={on ? 'tile' : 'locked'}
                    style={[styles.tile, { width: tileWidth, height: tileHeight }]}
                  >
                    {/* Logo officiel du jeu (écriture du nom), centré sur toute la tuile. */}
                    <Image
                      source={GAME_WORDMARKS[g.id]}
                      cachePolicy="memory"
                      style={{ width: tileWidth - 28, height: tileHeight - 26, opacity: on ? 1 : 0.45 }}
                      contentFit="contain"
                      tintColor={WORDMARK_TINT[g.id]}
                      accessible={false}
                    />
                    {!on ? <Ionicons name="lock-closed" size={14} color="#fff" style={styles.lock} /> : null}
                  </CardArt>
                </Pressable>
              );
            })}
          </View>
        ) : null}
      </View>
    </View>
  );
}

// « 5 025,53 € » → [« 5 025 », « ,53 € »] : les centimes en plus petit.
function splitPrice(text) {
  const m = text.match(/^(.*\d)([.,]\d\d\D*)$/);
  return m ? [m[1], m[2]] : [text, ''];
}

// Trois cartes en éventail, la première au centre, devant.
function Fan({ cards, height }) {
  const styles = useStyles();
  const still = useReducedMotion();
  const h = height - 14;
  const w = h * (63 / 88);
  const [open] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => {
    Animated.spring(open, { toValue: 1, friction: 8, tension: 46, useNativeDriver: true }).start();
  }, [open]);
  return (
    <View style={styles.fan}>
      {[1, 2, 0].map((n) => {
        const c = cards[n];
        const k = n === 0 ? 0 : n === 1 ? -1 : 1;
        if (!c) return null;
        return (
          <Animated.View
            key={n}
            style={[styles.card, {
              width: w, height: h, borderRadius: w * 0.05,
              transform: [
                { translateX: open.interpolate({ inputRange: [0, 1], outputRange: [0, k * w * 0.6] }) },
                { translateY: k ? h * 0.05 : 0 },
                { rotate: open.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${k * 9}deg`] }) },
                { scale: k ? 0.84 : 1 },
              ],
            }]}
          >
            <Pressable onPress={c.open} accessibilityRole="button" accessibilityLabel={c.label || undefined} style={[styles.cardInner, { borderRadius: w * 0.05 }]}>
              <CardImage source={c.image} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={150} />
            </Pressable>
          </Animated.View>
        );
      })}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: PAD, paddingBottom: 12, gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44 },
  hello: { color: 'rgba(255,255,255,0.85)', fontSize: 13, fontWeight: '500' },
  title: { color: '#fff', fontSize: 18, fontWeight: '700', letterSpacing: -0.4 },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.9 },
  fan: { flex: 1, alignItems: 'center' },
  card: { position: 'absolute', top: 2, backgroundColor: '#2A2933', boxShadow: '0 14px 30px rgba(0,0,0,0.45)' },
  cardInner: { flex: 1, overflow: 'hidden' },
  valueLabel: { color: 'rgba(255,255,255,0.88)', fontSize: 13.5, fontWeight: '500', textAlign: 'center' },
  value: { color: '#fff', fontSize: 52, lineHeight: 58, fontWeight: '700', letterSpacing: -2.4, textAlign: 'center' },
  cents: { fontSize: 24, fontWeight: '600', letterSpacing: -0.6 },
  valueMeta: { color: 'rgba(255,255,255,0.9)', fontSize: 13.5, fontWeight: '500', textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  lock: { position: 'absolute', top: 7, right: 8 },
}));
