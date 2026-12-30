import { useEffect, useMemo, useState } from 'react';
import { Redirect, router, Stack, useLocalSearchParams } from 'expo-router';
import { FlatList, Pressable, SectionList, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import QuickImage from '../../../../components/QuickImage';
import { getTcg, dataLang, langNote } from '../../../../api';
import { useAsync } from '../../../../lib/useAsync';
import { CARD_LANGS, useGameLang } from '../../../../lib/cardLang';
import { colors, radius } from '../../../../lib/theme';
import LangToggle from '../../../../components/LangToggle';
import { Loading, ErrorView } from '../../../../components/Status';
import { plural, t, useI18n } from '../../../../lib/i18n';
import { localDates } from '../../../../lib/setNames';
import { compareText } from '../../../../lib/compare';

const GAP = 10;

// Écran d'un jeu : recherche, puis deux onglets — « Extensions » et les personnages du jeu (« Pokémon »,
// « Personnages », « Champions », « Archétypes », « Planeswalkers » selon le jeu).
// Lien vers un jeu inconnu : accueil. Cartes Topps (« custom », sans catalogue) : leur liste dans la collection.
export default function TcgRoute() {
  const { tcg } = useLocalSearchParams();
  if (tcg === 'custom') return <Redirect href={{ pathname: '/collection/cards', params: { tcg } }} />;
  return getTcg(tcg) ? <TcgScreen /> : <Redirect href="/" />;
}

function TcgScreen() {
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
  const [query, setQuery] = useState('');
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

  const renderSet = ({ item: s }) => (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
      onPress={() => router.push({ pathname: '/[tcg]/set/[setId]', params: { tcg: tcg.id, setId: s.id, name: s.name } })}
    >
      <SetLogo uri={s.logo} tint={s.logoTint} owner={`${tcg.id}|s|${s.id}`} lang={lang} keepSpace={withLogos} />
      <View style={{ flex: 1 }}>
        <Text style={styles.setName} numberOfLines={2}>{s.name}</Text>
        <Text style={styles.meta}>{[s.subtitle && !/^\d+ cartes$/.test(s.subtitle) ? localDates(s.subtitle) : null, (s.size || s.count) ? plural(s.size || s.count, '{n} carte', '{n} cartes') : null].filter(Boolean).join(' · ')}</Text>
      </View>
    </Pressable>
  );

  const search = () => {
    if (query.trim()) router.push({ pathname: '/[tcg]/search', params: { tcg: tcg.id, q: query.trim() } });
  };

  // Recherche, onglets et filtre restent fixés en haut pendant le défilement
  const header = (
    <View style={[styles.header, styles.fixed]}>
      {toggleLangs.length > 1 ? <LangToggle tcgId={tcg.id} langs={toggleLangs} shown={lang} note={langNote(tcg, cardLang)} /> : null}
      <View style={styles.searchRow}>
        <TextInput
          style={[styles.input, { flex: 1 }]}
          placeholder={t('Chercher une carte par son nom…')}
          placeholderTextColor={colors.muted}
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={search}
          returnKeyType="search"
        />
        <Pressable style={styles.button} onPress={search}>
          <Text style={styles.buttonText}>{t('OK')}</Text>
        </Pressable>
      </View>
      {tcg.getCharacters ? (
        <View style={styles.tabs}>
          {[['sets', t('Extensions')], ['characters', t(tcg.charactersLabel)]].map(([k, label]) => (
            <Pressable key={k} onPress={() => { setTab(k); setFilter(''); }} style={[styles.tab, tab === k && styles.tabActive]}>
              <Text style={[styles.tabText, tab === k && styles.tabTextActive]}>{label}</Text>
            </Pressable>
          ))}
        </View>
      ) : null}
      {showCharacters ? (
        <>
          <Text style={styles.section}>{t(tcg.charactersLabel)} {characters.data ? `(${shownCharacters.length})` : ''}</Text>
          {tcg.characterOrder ? (
            <View style={styles.orderRow}>
              {[['alpha', 'A → Z'], ['number', t(tcg.characterOrder)]].map(([k, label]) => (
                <Pressable key={k} onPress={() => setOrder(k)} style={[styles.chip, order === k && styles.chipActive]}>
                  <Text style={[styles.chipText, order === k && styles.chipTextActive]}>{label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </>
      ) : (
        <Text style={styles.section}>{t('Extensions')}{' '}{sets.data ? `(${shownSets.length})` : ''}</Text>
      )}
      <TextInput
        style={styles.input}
        placeholder={showCharacters ? t('Filtrer…') : t('Filtrer les extensions…')}
        placeholderTextColor={colors.muted}
        value={filter}
        onChangeText={setFilter}
      />
    </View>
  );

  const status = (
    <View>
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

  return (
    <>
      <Stack.Screen options={{ title: tcg.name }} />
      {header}
      {showCharacters ? (
        <FlatList
          key="characters"
          data={shownCharacters}
          numColumns={3}
          keyExtractor={(c) => String(c.id)}
          style={{ flex: 1 }}
          ListHeaderComponent={status}
          keyboardDismissMode="on-drag"
          contentContainerStyle={styles.list}
          columnWrapperStyle={{ gap: GAP }}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={24}
          windowSize={7}
          renderItem={({ item: c }) => (
            <Pressable
              style={({ pressed }) => [{ width: tileWidth }, pressed && { opacity: 0.7 }]}
              onPress={() => router.push({ pathname: '/[tcg]/character/[charId]', params: { tcg: tcg.id, charId: c.id, name: c.group ? t(c.name) : c.name } })}
            >
              <View style={styles.charImg}>
                {c.image ? <QuickImage uri={c.image} owner={`${tcg.id}|c|${c.id}`} lang={lang} style={{ width: '100%', height: '100%' }} contentFit="cover" contentPosition="top" /> : null}
                {c.number && tcg.characterOrder ? <Text style={styles.charNumber}>#{c.number}</Text> : null}
              </View>
              <Text style={[styles.charName, c.group && styles.groupName]} numberOfLines={2}>{c.group ? `${t(c.name)} (${c.count})` : c.name}</Text>
            </Pressable>
          )}
        />
      ) : (
        blocks ? (
          <SectionList
            key="blocks"
            sections={blocks.map((b, i) => ({ ...b, open: isOpen(b, i), data: isOpen(b, i) ? b.sets : [] }))}
            keyExtractor={(s) => String(s.id)}
            style={{ flex: 1 }}
            ListHeaderComponent={status}
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            initialNumToRender={20}
            stickySectionHeadersEnabled={false}
            renderItem={renderSet}
            renderSectionHeader={({ section: b }) => (
              <Pressable
                style={({ pressed }) => [styles.block, b.open && styles.blockOpen, pressed && { opacity: 0.7 }]}
                onPress={() => toggleBlock(b.id)}
                disabled={filtering}
                accessibilityRole="button"
                accessibilityState={{ expanded: b.open }}
              >
                <Text style={styles.blockName} numberOfLines={2}>{b.name}</Text>
                <Text style={styles.blockCount}>{plural(b.sets.length, '{n} extension', '{n} extensions')}</Text>
                {filtering ? null : <Ionicons name={b.open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />}
              </Pressable>
            )}
          />
        ) : (
          <FlatList
            key="sets"
            data={shownSets}
            keyExtractor={(s) => String(s.id)}
            style={{ flex: 1 }}
            ListHeaderComponent={status}
            keyboardDismissMode="on-drag"
            contentContainerStyle={styles.list}
            keyboardShouldPersistTaps="handled"
            initialNumToRender={20}
            renderItem={renderSet}
          />
        )
      )}
    </>
  );
}

// Logo d'extension (ou symbole, ou image du booster selon le jeu) ; masqué s'il ne se charge pas.
// `tint` : symbole monochrome (Magic) recoloré pour rester lisible sur fond sombre.
function SetLogo({ uri, tint, owner, lang, keepSpace }) {
  const [failed, setFailed] = useState(false);
  if (!uri || failed) return keepSpace ? <View style={styles.logo} /> : null;
  return (
    <View style={styles.logo}>
      <QuickImage uri={uri} owner={owner} lang={lang} style={styles.logoImg} contentFit="contain" tintColor={tint ? colors.text : undefined} onError={() => setFailed(true)} />
    </View>
  );
}

const styles = StyleSheet.create({
  list: { padding: 16, paddingTop: 4, gap: 8 },
  fixed: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 8, marginBottom: 0, backgroundColor: colors.bg },
  header: { gap: 10, marginBottom: 4 },
  searchRow: { flexDirection: 'row', gap: 8 },
  input: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius,
    color: colors.text,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 15,
  },
  button: { backgroundColor: colors.accent, borderRadius: radius, paddingHorizontal: 18, justifyContent: 'center' },
  buttonText: { color: '#1A1A1A', fontWeight: '800' },
  tabs: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: 999, padding: 4, marginTop: 4 },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 9, borderRadius: 999 },
  tabActive: { backgroundColor: colors.accent },
  tabText: { color: colors.muted, fontWeight: '700' },
  tabTextActive: { color: '#1A1A1A' },
  section: { color: colors.text, fontSize: 18, fontWeight: '700', marginTop: 8 },
  orderRow: { flexDirection: 'row', gap: 8 },
  chip: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 999, backgroundColor: colors.surface },
  chipActive: { backgroundColor: colors.accent },
  chipText: { color: colors.muted, fontWeight: '600' },
  chipTextActive: { color: '#1A1A1A' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: radius, padding: 12 },
  block: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12, paddingHorizontal: 12, borderRadius: radius, borderWidth: 1, borderColor: colors.border },
  blockOpen: { borderColor: colors.accent },
  blockName: { flex: 1, color: colors.text, fontSize: 16, fontWeight: '800' },
  blockCount: { color: colors.muted, fontSize: 12 },
  logo: { width: 64, height: 48, justifyContent: 'center' },
  logoImg: { width: '100%', height: '100%' },
  setName: { color: colors.text, fontSize: 15, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: 12, marginTop: 2 },
  charImg: { aspectRatio: 1, borderRadius: radius, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  charNumber: { position: 'absolute', top: 4, left: 6, color: colors.muted, fontSize: 11, fontWeight: '700' },
  groupName: { color: colors.accent },
  charName: { color: colors.text, fontSize: 12, fontWeight: '600', marginTop: 4, textAlign: 'center' },
});
