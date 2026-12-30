import { useEffect, useMemo, useState } from 'react';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { Animated, Keyboard, Pressable, View, useWindowDimensions } from 'react-native';
import { Text } from '../../../../components/Text';
import { Image } from '../../../../components/RemoteImage';
import BannerScreen, { BannerProgress } from '../../../../components/Banner';
import { Chip, LineTabs, SearchField } from '../../../../components/ui';
import { Ionicons } from '@expo/vector-icons';
import QuickImage from '../../../../components/QuickImage';
import { PHOTO_BLEND, PHOTO_TILE, isProductPhoto } from '../../../../lib/productPhoto';
import { getTcg, dataLang, langNote } from '../../../../api';
import { useAsync } from '../../../../lib/useAsync';
import { CARD_LANGS, useGameLang } from '../../../../lib/cardLang';
import { radius, themedStyles, useColors } from '../../../../lib/theme';
import LangToggle from '../../../../components/LangToggle';
import { Loading, ErrorView } from '../../../../components/Status';
import { locale, plural, shareText, t, useI18n } from '../../../../lib/i18n';
import { useCollection } from '../../../../lib/collection';
import { GAME_ICONS, GAME_WORDMARKS, WORDMARK_TINT } from '../../../../lib/gameIcons';
import { SHOWCASE } from '../../../../lib/showcase';
import { localDates } from '../../../../lib/setNames';
import { compareText } from '../../../../lib/compare';

const GAP = 10;
const TILES = 4; // extensions récentes en grandes tuiles, en haut d'une liste

// Écran d'un jeu : recherche, puis deux onglets — « Extensions » et les personnages du jeu (« Pokémon »,
// « Personnages », « Champions », « Archétypes », « Planeswalkers » selon le jeu).
// Lien vers un jeu inconnu : accueil. Cartes Topps (« custom », sans catalogue) : leur liste dans la collection.
export default function TcgRoute() {
  const { tcg } = useLocalSearchParams();
  if (tcg === 'custom') return <Redirect href={{ pathname: '/collection/cards', params: { tcg } }} />;
  return getTcg(tcg) ? <TcgScreen /> : <Redirect href="/" />;
}

function TcgScreen() {
  const styles = useStyles();
  const colors = useColors();
  const { tcg: tcgId } = useLocalSearchParams();
  const tcg = getTcg(tcgId);
  const { cardLang, baseLang } = useGameLang(tcgId);
  const lang = dataLang(tcg, cardLang);
  // Jeu affiché en anglais faute de cartes dans certaines langues (Riftbound, Cyberpunk en français) : ces langues restent
  // proposées (les cartes s'ajoutent dans cette langue, avec les cartes anglaises à l'écran) — la langue de l'appli et
  // celle choisie, même après être passé à l'anglais ou au chinois (l'onglet ne disparaît plus).
  const { appLang } = useI18n();
  const [picked, setPicked] = useState(() => new Set([cardLang]));
  useEffect(() => {
    setPicked((p) => (p.has(cardLang) ? p : new Set([...p, cardLang]))); // eslint-disable-line react-hooks/set-state-in-effect -- langues déjà choisies sur cet écran
  }, [cardLang]);
  const toggleLangs = tcg.englishFallback
    ? CARD_LANGS.filter((l) => tcg.languages.includes(l) || l === appLang || l === baseLang || picked.has(l))
    : tcg.languages;
  const [tab, setTab] = useState('sets');
  const showCharacters = tab === 'characters' && !!tcg.getCharacters;
  const sets = useAsync(() => tcg.getSets(lang), [tcg.id, lang]);
  const characters = useAsync(
    () => (showCharacters ? tcg.getCharacters(lang) : Promise.resolve(null)),
    [tcg.id, lang, showCharacters],
  );
  // Autres langues proposées préchargées en arrière-plan, une fois l'écran affiché : passer de l'une à l'autre
  // est alors instantané (listes déjà en mémoire, voir useAsync).
  const loaded = !!sets.data;
  const langsKey = toggleLangs.join(',');
  useEffect(() => {
    if (!loaded) return undefined;
    const timer = setTimeout(() => {
      for (const l of new Set(langsKey.split(',').map((x) => dataLang(tcg, x)))) {
        if (l === lang) continue;
        tcg.getSets(l).catch(() => {});
        if (showCharacters) tcg.getCharacters(l).catch(() => {});
      }
    }, 600);
    return () => clearTimeout(timer);
  }, [tcg, lang, langsKey, loaded, showCharacters]);
  const [filter, setFilter] = useState('');
  // Personnages : ordre alphabétique, ou numéro (Pokédex) quand le jeu en a un.
  const [order, setOrder] = useState('alpha');
  const { width } = useWindowDimensions();
  const tileWidth = (width - 32 - GAP * 2) / 3;

  const shownSets = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return (sets.data || []).filter((s) => !f || s.name.toLowerCase().includes(f) || s.subtitle?.toLowerCase().includes(f));
  }, [sets.data, filter]);
  // Extensions rangées par bloc quand le jeu en a (Pokémon : Écarlate et Violet, Épée et Bouclier… ; Magic : blocs,
  // puis années), du plus récent au plus ancien : ordre chronologique des blocs quand le jeu le donne (Pokémon), sinon
  // date de leur extension la plus récente (Magic : « Commander » ou « Core Set » couvrent des décennies). Seul le bloc le plus récent est ouvert : un appui sur un bloc l'ouvre
  // ou le referme ; pendant un filtrage, tous les blocs qui ont une extension trouvée sont ouverts.
  const [toggled, setToggled] = useState(() => new Set());
  const blocks = useMemo(() => {
    if (!shownSets.some((s) => s.block)) return null;
    const byBlock = new Map();
    for (const s of shownSets) {
      const b = s.block || { id: '_', name: t('Autres') };
      if (!byBlock.has(b.id)) byBlock.set(b.id, { id: b.id, name: b.name, rank: b.rank ?? -1, sets: [] });
      byBlock.get(b.id).sets.push(s);
    }
    // Extensions déjà rangées de la plus récente à la plus ancienne : blocs dans l'ordre de leur extension la plus récente.
    const list = [...byBlock.values()];
    return list.every((b) => b.rank >= 0) ? list.sort((a, b) => b.rank - a.rank) : list;
  }, [shownSets]);
  const filtering = !!filter.trim();
  const isOpen = (b, i) => filtering || ((i === 0) !== toggled.has(b.id));
  const toggleBlock = (id) => setToggled((prev) => {
    const next = new Set(prev);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });
  // Avancement du jeu : cartes différentes possédées sur toutes celles du catalogue.
  const { items } = useCollection();
  const owned = useMemo(() => new Set(items.filter((i) => i.tcg === tcg.id).map((i) => i.cardId)).size, [items, tcg.id]);
  const size = useMemo(() => (sets.data || []).reduce((n, x) => n + (x.count || 0), 0), [sets.data]);
  // Jeu dont des extensions ont un logo : place gardée pour celles qui n'en ont pas (noms alignés).
  const withLogos = useMemo(() => (sets.data || []).some((s) => s.logo), [sets.data]);

  const shownCharacters = useMemo(() => {
    const f = filter.trim().toLowerCase();
    const list = (characters.data || []).filter((c) => !f || c.name.toLowerCase().includes(f) || t(c.name).toLowerCase().includes(f) || String(c.number ?? '') === f);
    // Groupes de cartes (Événements, Lieux, Dresseurs…) toujours après les personnages.
    const groupsLast = (a, b) => (!!a.group - !!b.group);
    return order === 'number' && tcg.characterOrder
      ? [...list].sort((a, b) => groupsLast(a, b) || a.number - b.number)
      : [...list].sort((a, b) => groupsLast(a, b) || compareText(a.name, b.name));
  }, [characters.data, filter, order, tcg.characterOrder]);

  const openSet = (x) => router.push({ pathname: '/[tcg]/set/[setId]', params: { tcg: tcg.id, setId: x.id, name: x.name } });
  const setMeta = (x) => [x.subtitle && !/^\d+ cartes$/.test(x.subtitle) ? localDates(x.subtitle) : null, (x.size || x.count) ? plural(x.size || x.count, '{n} carte', '{n} cartes') : null].filter(Boolean).join(' · ');
  const renderSet = ({ item: x }) => (x.pair ? (
    <View style={styles.tiles}>
      {x.pair.map((y) => (
        <Pressable key={y.id} style={({ pressed }) => [styles.tile, pressed && { opacity: 0.7 }]} onPress={() => openSet(y)}>
          <SetLogo big uri={y.logo} tint={y.logoTint} owner={`${tcg.id}|s|${y.id}`} lang={lang} icon={GAME_ICONS[tcg.id]} />
          <Text style={styles.setName} numberOfLines={2}>{y.name}</Text>
          <Text style={styles.meta} numberOfLines={2}>{setMeta(y)}</Text>
        </Pressable>
      ))}
      {x.pair.length < 2 ? <View style={{ flex: 1 }} /> : null}
    </View>
  ) : (
    <Pressable style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]} onPress={() => openSet(x)}>
      <SetLogo uri={x.logo} tint={x.logoTint} owner={`${tcg.id}|s|${x.id}`} lang={lang} icon={withLogos ? GAME_ICONS[tcg.id] : null} />
      <View style={{ flex: 1 }}>
        <Text style={styles.setName} numberOfLines={2}>{x.name}</Text>
        <Text style={styles.meta}>{setMeta(x)}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={colors.muted} />
    </Pressable>
  ));
  // Les plus récentes par deux, en grandes tuiles (jeux dont les extensions ont un logo), les suivantes en lignes.
  const arrange = (list, tiles) => {
    const n = tiles && withLogos && !filtering ? Math.min(TILES, list.length - (list.length % 2 && list.length < TILES ? 1 : 0)) : 0;
    const pairs = [];
    for (let i = 0; i < n; i += 2) pairs.push({ id: `pair${i}`, pair: list.slice(i, i + 2) });
    return [...pairs, ...list.slice(n)];
  };

  // Un seul champ : il filtre la liste affichée, et cherche ce nom parmi toutes les cartes du jeu.
  const query = filter.trim();
  const search = () => {
    if (!query) return;
    Keyboard.dismiss();
    router.push({ pathname: '/[tcg]/search', params: { tcg: tcg.id, q: query } });
  };
  const controls = (
    <>
      {toggleLangs.length > 1 ? <LangToggle tcgId={tcg.id} langs={toggleLangs} shown={lang} note={langNote(tcg, cardLang)} /> : null}
      <SearchField value={filter} onChangeText={setFilter} onSubmit={search} placeholder={t('Chercher une carte par son nom…')} />
      <LineTabs
        options={[
          ['sets', t('Extensions'), sets.data ? shownSets.length : null],
          ...(tcg.getCharacters ? [['characters', t(tcg.charactersLabel), showCharacters && characters.data ? shownCharacters.length : null]] : []),
        ]}
        value={showCharacters ? 'characters' : 'sets'}
        onChange={(k) => { setTab(k); setFilter(''); }}
      />
      {showCharacters && tcg.characterOrder ? (
        <View style={styles.orderRow}>
          {[['alpha', 'A → Z'], ['number', t(tcg.characterOrder)]].map(([k, label]) => <Chip key={k} label={label} active={order === k} onPress={() => setOrder(k)} />)}
        </View>
      ) : null}
    </>
  );

  const status = (
    <View>
      {query ? (
        <Pressable style={({ pressed }) => [styles.searchCards, pressed && { opacity: 0.7 }]} onPress={search} accessibilityRole="button">
          <Ionicons name="search" size={18} color={colors.text} />
          <Text style={styles.searchCardsText} numberOfLines={2}>{t('Chercher « {q} » parmi les cartes', { q: query })}</Text>
          <Ionicons name="arrow-forward" size={18} color={colors.text} />
        </Pressable>
      ) : null}
      {showCharacters ? (
        <>
          {characters.loading && <Loading text={t('Chargement…')} />}
          {characters.error && <ErrorView error={characters.error} onRetry={characters.retry} />}
        </>
      ) : (
        <>
          {sets.loading && <Loading text={t('Chargement des extensions…')} />}
          {sets.error && <ErrorView error={sets.error} onRetry={sets.retry} />}
        </>
      )}
    </View>
  );

  const list = ({ top, ...props }) => {
    const common = {
      ...props,
      ListHeaderComponent: status,
      keyboardDismissMode: 'on-drag',
      keyboardShouldPersistTaps: 'handled',
      contentContainerStyle: [styles.list, { paddingTop: top + 4 }],
    };
    if (showCharacters) {
      return (
        <Animated.FlatList
          key="characters"
          {...common}
          data={shownCharacters}
          numColumns={3}
          keyExtractor={(c) => String(c.id)}
          columnWrapperStyle={{ gap: GAP }}
          initialNumToRender={24}
          windowSize={7}
          renderItem={({ item: c }) => (
            <Pressable
              style={({ pressed }) => [{ width: tileWidth, marginBottom: 6 }, pressed && { opacity: 0.7 }]}
              onPress={() => router.push({ pathname: '/[tcg]/character/[charId]', params: { tcg: tcg.id, charId: c.id, name: c.group ? t(c.name) : c.name } })}
            >
              <View style={styles.charImg}>
                {c.image ? <QuickImage uri={c.image} owner={`${tcg.id}|c|${c.id}`} lang={lang} style={{ width: '100%', height: '100%' }} contentFit="cover" contentPosition="top" /> : null}
                {c.number && tcg.characterOrder ? <Text style={styles.charNumber}>#{c.number}</Text> : null}
              </View>
              <Text style={styles.charName} numberOfLines={2}>{c.group ? `${t(c.name)} (${c.count})` : c.name}</Text>
            </Pressable>
          )}
        />
      );
    }
    if (blocks) {
      return (
        <Animated.SectionList
          key="blocks"
          {...common}
          sections={blocks.map((b, i) => ({ ...b, count: b.sets.length, open: isOpen(b, i), data: isOpen(b, i) ? arrange(b.sets, i === 0) : [] }))}
          keyExtractor={(x) => String(x.id)}
          initialNumToRender={20}
          stickySectionHeadersEnabled={false}
          renderItem={renderSet}
          renderSectionHeader={({ section: b }) => (
            <Pressable
              style={({ pressed }) => [styles.block, pressed && { opacity: 0.7 }]}
              onPress={() => toggleBlock(b.id)}
              disabled={filtering}
              accessibilityRole="button"
              accessibilityState={{ expanded: b.open }}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.blockName} numberOfLines={2}>{b.name}</Text>
                <Text style={styles.meta}>{plural(b.count, '{n} extension', '{n} extensions')}</Text>
              </View>
              {filtering ? null : <Ionicons name={b.open ? 'chevron-up' : 'chevron-down'} size={19} color={colors.muted} />}
            </Pressable>
          )}
        />
      );
    }
    return (
      <Animated.FlatList
        key="sets"
        {...common}
        data={arrange(shownSets, true)}
        keyExtractor={(x) => String(x.id)}
        initialNumToRender={20}
        renderItem={renderSet}
      />
    );
  };

  const show = SHOWCASE[tcg.id];
  return (
    <BannerScreen
      image={show?.image} art={show?.art} tcgId={tcg.id} color={tcg.color} title={tcg.name} height={176}
      controls={controls} render={list} listKey={`${showCharacters}`}
      logo={GAME_WORDMARKS[tcg.id] ? (
        <Image source={GAME_WORDMARKS[tcg.id]} cachePolicy="memory" style={styles.wordmark} contentFit="contain" contentPosition="left" tintColor={WORDMARK_TINT[tcg.id]} accessibilityLabel={tcg.name} />
      ) : null}
    >
      <BannerProgress text={size ? t('{owned}/{total} cartes · {pct}', { owned: owned.toLocaleString(locale()), total: size.toLocaleString(locale()), pct: shareText(Math.min(1, owned / size)) }) : ' '} />
    </BannerScreen>
  );
}

// Logo d'extension (ou symbole, ou image du booster selon le jeu) ; masqué s'il ne se charge pas.
// `tint` : symbole monochrome (Magic) recoloré selon le thème ; `icon` : icône du jeu, à la place d'un logo absent.
function SetLogo({ uri, tint, owner, lang, icon, big }) {
  const styles = useStyles();
  const colors = useColors();
  const [failed, setFailed] = useState(false);
  const tile = big ? styles.tileLogo : styles.logo;
  if (!uri || failed) return icon ? <View style={tile}><Image source={icon} cachePolicy="memory" style={styles.logoMissing} contentFit="contain" /></View> : null;
  const photo = isProductPhoto(uri);
  return (
    <View style={[tile, photo && PHOTO_TILE]}>
      <View style={[big ? styles.logoBig : styles.logoImg, photo && PHOTO_BLEND]}>
      <QuickImage uri={uri} owner={owner} lang={lang} style={styles.logoImg} contentFit="contain" tintColor={tint ? colors.text : undefined} onError={() => setFailed(true)} />
      </View>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  list: { padding: 16, gap: 4 },
  orderRow: { flexDirection: 'row', gap: 8 },
  wordmark: { width: 170, height: 58 },
  searchCards: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 50, borderRadius: radius, paddingHorizontal: 16, paddingVertical: 8, marginBottom: 6, backgroundColor: colors.surface },
  searchCardsText: { flex: 1, color: colors.text, fontWeight: '600', fontSize: 15 },
  block: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, marginTop: 4 },
  blockName: { color: colors.text, fontSize: 18, fontWeight: '700', letterSpacing: -0.4 },
  tiles: { flexDirection: 'row', gap: GAP, marginBottom: 8 },
  tile: { flex: 1, minWidth: 0 },
  tileLogo: { height: 96, borderRadius: radius, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', marginBottom: 7 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 7 },
  logo: { width: 72, height: 50, borderRadius: 12, padding: 6, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  logoBig: { width: '78%', height: 70 },
  logoImg: { width: '100%', height: '100%' },
  logoMissing: { width: '100%', height: '56%', opacity: 0.32 },
  setName: { color: colors.text, fontSize: 15, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: 12.5, marginTop: 1 },
  charImg: { aspectRatio: 1, borderRadius: radius, overflow: 'hidden', backgroundColor: colors.surface },
  charNumber: { position: 'absolute', top: 6, left: 6, color: '#fff', fontSize: 11, fontWeight: '600', backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 8, paddingHorizontal: 6, paddingVertical: 1, overflow: 'hidden' },
  charName: { color: colors.text, fontSize: 12.5, fontWeight: '600', marginTop: 5, textAlign: 'center' },
}));
