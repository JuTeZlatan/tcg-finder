// Accueil, sur un seul écran sans défilement : salutation, recherche dans tous les jeux, langue des cartes (drapeaux sur
// une ligne), les jeux en tuiles illustrées (logo officiel) — le plus présent dans la collection en grand —, puis la
// dernière extension sortie de chaque jeu. Un jeu sans cartes dans la langue choisie est grisé avec un cadenas (sauf les
// jeux affichés en anglais en attendant une version officielle).
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Keyboard, Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { Text } from '../../../components/Text';
import { Image } from '../../../components/RemoteImage';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { TCGS, dataLang, hasLang } from '../../../api';
import { CARD_LANGS, useCardLang } from '../../../lib/cardLang';
import { radius, themedStyles } from '../../../lib/theme';
import { GAME_ICONS, GAME_WORDMARKS, WORDMARK_TINT } from '../../../lib/gameIcons';
import { SHOWCASE } from '../../../lib/showcase';
import { useSettings } from '../../../lib/settings';
import { useCollection } from '../../../lib/collection';
import { latestSets } from '../../../lib/releases';
import { localDates } from '../../../lib/setNames';
import { useAsync } from '../../../lib/useAsync';
import { LightStatusBar } from '../../../components/AppHeader';
import { Ambient, CardArt } from '../../../components/CardArt';
import Avatar from '../../../components/Avatar';
import LangFlags from '../../../components/LangFlags';
import SetLogo from '../../../components/SetLogo';
import { RoundButton, SearchField } from '../../../components/ui';
import { locale, plural, t } from '../../../lib/i18n';

const GAP = 8;
const PAD = 16;
const SPACE = 12; // entre deux parties de la page
const TOP = 8 + 44 + SPACE + 48 + SPACE + 38 + SPACE; // en-tête, recherche, drapeaux et espaces
const HERO = 1.6; // jeu mis en avant, seul sur sa ligne : hauteur par rapport aux autres

// Partage de la hauteur entre les tuiles et les dernières extensions (`news` : leur hauteur). Le jeu mis en avant prend
// deux places. Deux colonnes, trois sur un petit écran ou une tablette ; les extensions ne cèdent leur place qu'en
// dernier recours.
function layout(area, width, news) {
  const plan = (columns, extra) => {
    const rows = Math.ceil((TCGS.length + 1) / columns);
    const alone = columns === 2;
    const room = area - (extra ? extra + SPACE : 0) - GAP * (rows - 1);
    const tileWidth = Math.floor((width - PAD * 2 - GAP * (columns - 1)) / columns); // arrondi vers le bas : pas de retour à la ligne
    const tile = Math.floor(Math.min(tileWidth * (alone ? 0.66 : 0.9), room / (alone ? rows - 1 + HERO : rows)));
    return { tile, tileWidth, hero: alone ? Math.floor(Math.min(tile * 2, room - tile * (rows - 1))) : tile, heroWidth: tileWidth * 2 + GAP, news: extra };
  };
  const two = plan(2, news);
  if (two.tile >= 60 && width < 700) return two;
  const three = plan(3, news);
  return three.tile >= 50 ? three : plan(3, 0);
}

export default function Home() {
  const styles = useStyles();
  const { settings } = useSettings();
  const { cardLang, setCardLang } = useCardLang();
  const { items, loaded } = useCollection();
  const insets = useSafeAreaInsets();
  const { width, fontScale } = useWindowDimensions();
  // Recherche dans tous les jeux à la fois.
  const [query, setQuery] = useState('');
  const search = () => {
    if (!query.trim()) return;
    Keyboard.dismiss();
    router.push({ pathname: '/search', params: { q: query.trim() } });
  };
  // Charge aussi la liste des extensions de chaque jeu : son ouverture est ensuite instantanée.
  const latest = useAsync(() => latestSets(cardLang), [cardLang]);

  // Jeu mis en avant : celui qui compte le plus de cartes dans la collection, parmi ceux de cette langue.
  const hero = useMemo(() => {
    const cards = {};
    for (const i of items) cards[i.tcg] = (cards[i.tcg] || 0) + i.qty;
    return TCGS.filter((g) => hasLang(g, cardLang)).reduce((b, g) => ((cards[g.id] || 0) > (cards[b.id] || 0) ? g : b));
  }, [items, cardLang]);
  const sets = useAsync(() => hero.getSets(dataLang(hero, cardLang)), [hero.id, cardLang]).data;
  const heroCards = useMemo(() => (sets || []).reduce((n, s) => n + (s.count || 0), 0), [sets]);

  const [area, setArea] = useState(0); // hauteur sous les drapeaux
  const newsHeight = Math.ceil(30 + Math.max(48, 38 * fontScale) + 21 * (fontScale - 1));
  const size = area && loaded ? layout(area, width, latest.loading || latest.data ? newsHeight : 0) : null;
  const lit = insets.top + TOP + (size ? size.hero * 0.75 : 0); // hauteur des couleurs, fondues derrière la grande tuile

  const tile = (g) => {
    const on = hasLang(g, cardLang);
    const big = g === hero;
    const w = big ? size.heroWidth : size.tileWidth;
    const h = big ? size.hero : size.tile;
    const detailed = big && h >= 92; // assez haute pour les chiffres du jeu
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
          image={SHOWCASE[g.id].image} tcgId={g.id} art={detailed ? SHOWCASE[g.id].wide : SHOWCASE[g.id].art} color={g.color} shade={!on ? 'locked' : detailed ? 'banner' : 'tile'}
          style={[styles.tile, { width: w, height: h }, detailed && styles.hero]}
        >
          {/* Logo officiel du jeu (écriture du nom), centré sur toute la tuile. */}
          <Image
            source={GAME_WORDMARKS[g.id]}
            cachePolicy="memory"
            style={detailed ? { width: w * 0.42, flex: 1 } : { width: w - 28, height: h - 26, opacity: on ? 1 : 0.45 }}
            contentFit="contain"
            contentPosition={detailed ? 'left bottom' : 'center'}
            tintColor={WORDMARK_TINT[g.id]}
            accessible={false}
          />
          {detailed ? (
            <Text style={styles.heroMeta} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {sets?.length ? `${plural(sets.length, '{n} extension', '{n} extensions')} · ${plural(heroCards, '{n} carte', '{n} cartes', { n: heroCards.toLocaleString(locale()) })}` : ' '}
            </Text>
          ) : null}
          {!on ? <Ionicons name="lock-closed" size={14} color="#fff" style={styles.lock} /> : null}
        </CardArt>
      </Pressable>
    );
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top + 8 }]}>
      <LightStatusBar />
      {size ? <Ambient source={SHOWCASE[hero.id].image} width={width} height={lit} fade={(size.hero * 0.75 + SPACE) / lit} /> : null}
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
      <LangFlags glass langs={CARD_LANGS} value={cardLang} onChange={setCardLang} style={{ gap: 0, justifyContent: 'space-between' }} />

      <View style={{ flex: 1, justifyContent: 'space-between' }} onLayout={(e) => setArea(e.nativeEvent.layout.height)}>
        {size ? <View style={styles.grid}>{[hero, ...TCGS.filter((g) => g !== hero)].map(tile)}</View> : null}
        {size?.news ? (
          <View style={{ height: size.news }}>
            {latest.data ? (
              <>
                <Text style={styles.section} numberOfLines={1}>{t('Dernières extensions')}</Text>
                <ScrollView key={cardLang} horizontal showsHorizontalScrollIndicator={false} style={{ marginHorizontal: -PAD }} contentContainerStyle={styles.news}>
                  {latest.data.map(({ tcg, set }) => (
                    <Pressable
                      key={tcg.id}
                      onPress={() => router.push({ pathname: '/[tcg]/set/[setId]', params: { tcg: tcg.id, setId: set.id, name: set.name } })}
                      accessibilityRole="button"
                      style={({ pressed }) => [styles.new, pressed && { opacity: 0.7 }]}
                    >
                      <SetLogo style={styles.newLogo} uri={set.logo} tint={set.logoTint} owner={`${tcg.id}|s|${set.id}`} lang={dataLang(tcg, cardLang)} icon={GAME_ICONS[tcg.id]} />
                      <View style={{ flexShrink: 1 }}>
                        <Text style={styles.newName} numberOfLines={1}>{set.name}</Text>
                        <Text style={styles.newMeta} numberOfLines={1}>{tcg.name} · {localDates(set.date)}</Text>
                      </View>
                    </Pressable>
                  ))}
                </ScrollView>
              </>
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  screen: { flex: 1, backgroundColor: colors.bg, paddingHorizontal: PAD, paddingBottom: 12, gap: SPACE },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 44 },
  hello: { color: 'rgba(255,255,255,0.85)', fontSize: 13, fontWeight: '500' },
  title: { color: '#fff', fontSize: 18, fontWeight: '700', letterSpacing: -0.4 },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.9 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  tile: { borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  hero: { borderRadius: radius, alignItems: 'flex-start', padding: 14, gap: 6 },
  heroMeta: { color: 'rgba(255,255,255,0.92)', fontSize: 13, fontWeight: '600' },
  lock: { position: 'absolute', top: 7, right: 8 },
  section: { color: colors.text, fontSize: 16, lineHeight: 21, fontWeight: '700', letterSpacing: -0.3, marginBottom: 9 },
  news: { gap: 16, paddingHorizontal: PAD },
  new: { flexDirection: 'row', alignItems: 'center', gap: 10, maxWidth: 300 },
  newLogo: { width: 66, height: 48, padding: 6, borderRadius: 12, backgroundColor: colors.surface },
  newName: { color: colors.text, fontSize: 14, lineHeight: 19, fontWeight: '600' },
  newMeta: { color: colors.muted, fontSize: 12, lineHeight: 17 },
}));
