import { useCallback, useEffect, useRef, useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { AccessibilityInfo, Animated, Easing, FlatList, Pressable, SectionList, View } from 'react-native';
import { Text } from '../../../../components/Text';
import { Image } from '../../../../components/RemoteImage';
import { Chip, ChipRow, Group, Row, SearchField, Sheet } from '../../../../components/ui';
import SwipeToDelete from '../../../../components/SwipeToDelete';
import { Ionicons } from '@expo/vector-icons';
import CardImage from '../../../../components/CardImage';
import { CUSTOM_TCG, TCGS, getTcg } from '../../../../api';
import { useCollection, summarize } from '../../../../lib/collection';
import { GAME_ICONS } from '../../../../lib/gameIcons';
import { finishName } from '../../../../lib/finishes';
import { openItem } from '../../../../lib/openItem';
import { formatPrice } from '../../../../lib/prices';
import { radius, themedStyles, useColors } from '../../../../lib/theme';
import { useSettings } from '../../../../lib/settings';
import { plural, t, tSense } from '../../../../lib/i18n';
import { compareText } from '../../../../lib/compare';
import { SPORTS } from '../../../../lib/topps';

// Cartes Hobby (Topps…) : rangées par catégorie de la fiche (Football, Disney, Marvel…), dans l'ordre de la fiche.
const hobbyCategory = (i) => (SPORTS.includes(i.custom?.sport) ? i.custom.sport : 'Autre');

const SORTS = [
  ['value', 'Valeur totale'],
  ['price', 'Prix unitaire'],
  ['recent', 'Récentes'],
  ['name', 'Nom'],
  ['qty', 'Quantité'],
];

const SORT_FNS = {
  value: (a, b) => (b.price ?? 0) * b.qty - (a.price ?? 0) * a.qty,
  price: (a, b) => (b.price ?? 0) - (a.price ?? 0),
  recent: (a, b) => b.addedAt - a.addedAt,
  name: (a, b) => compareText(a.name, b.name),
  qty: (a, b) => b.qty - a.qty,
};

export default function AllCardsScreen() {
  const styles = useStyles();
  const colors = useColors();
  useSettings(); // réaffiche les prix quand la devise (ou le taux du jour) change
  const params = useLocalSearchParams();
  const { items, remove } = useCollection();
  // Carte glissée vers la gauche : masquée tout de suite, supprimée au bout de 5 s sauf « Annuler » (bande en bas avec
  // le compte à rebours). Une autre suppression, ou la sortie de l'écran, fait aussitôt celle en attente.
  const UNDO_SECONDS = 5;
  const [pending, setPending] = useState(null); // { item, left }
  const pendingRef = useRef(null);
  const [bar] = useState(() => new Animated.Value(1));
  const commit = useCallback(() => {
    const p = pendingRef.current;
    if (!p) return;
    clearInterval(p.timer);
    pendingRef.current = null;
    remove(p.item.key);
  }, [remove]);
  const askDelete = useCallback((item) => {
    commit();
    const p = { item, left: UNDO_SECONDS, timer: null };
    p.timer = setInterval(() => {
      p.left -= 1;
      if (p.left > 0) setPending({ item, left: p.left });
      else {
        commit();
        setPending(null);
      }
    }, 1000);
    pendingRef.current = p;
    setPending({ item, left: UNDO_SECONDS });
    bar.setValue(1);
    Animated.timing(bar, { toValue: 0, duration: UNDO_SECONDS * 1000, easing: Easing.linear, useNativeDriver: true }).start();
    AccessibilityInfo.announceForAccessibility(t('« {0} » supprimée — « Annuler » pendant {1} s', { 0: item.name, 1: UNDO_SECONDS }));
  }, [commit, bar]);
  const undo = () => {
    const p = pendingRef.current;
    if (p) clearInterval(p.timer);
    pendingRef.current = null;
    setPending(null);
  };
  useEffect(() => () => commit(), [commit]);
  const [tcgFilter, setTcgFilter] = useState(params.tcg || null);
  const [sort, setSort] = useState('value');
  const [sorting, setSorting] = useState(false); // panneau des tris
  const [query, setQuery] = useState('');
  const [closed, setClosed] = useState(() => new Set()); // catégories Hobby repliées
  const ownedTcgs = [...TCGS, CUSTOM_TCG].filter((tg) => items.some((i) => i.tcg === tg.id));

  const q = query.trim().toLowerCase();
  const list = items
    .filter((i) => i.key !== pending?.item.key)
    .filter((i) => (!tcgFilter || i.tcg === tcgFilter) && (!q || i.name.toLowerCase().includes(q) || (i.setName || '').toLowerCase().includes(q) || String(i.number ?? '').toLowerCase().includes(q)))
    .sort(SORT_FNS[sort]);
  const s = summarize(list);
  // Hobby : une section par catégorie (un appui sur son titre la replie ou la déplie).
  const sections = tcgFilter === 'custom'
    ? SPORTS.map((cat) => ({ cat, items: list.filter((i) => hobbyCategory(i) === cat) }))
      .filter((g) => g.items.length)
      .map((g) => ({ ...g, data: closed.has(g.cat) ? [] : g.items }))
    : null;
  const toggle = (cat) => setClosed((prev) => {
    const next = new Set(prev);
    if (next.has(cat)) next.delete(cat); else next.add(cat);
    return next;
  });
  const renderRow = ({ item: i }) => (
    <SwipeToDelete onDelete={askDelete} item={i}>
    <Pressable
      style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
      onPress={() => openItem(i)}
      accessibilityActions={[{ name: 'delete', label: t('Supprimer') }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'delete' && askDelete(i)}
    >
      <View style={styles.thumb}>
        {i.image ? <CardImage source={i.image} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : null}
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.name} numberOfLines={1}>{i.name}{i.finish || i.grading ? ` · ${i.finishName || finishName(i.finish)}` : ''}</Text>
        <Text style={styles.meta} numberOfLines={1}>
          {getTcg(i.tcg)?.name} · {i.setName || i.setId}{i.number ? ` · #${i.number}` : ''}
        </Text>
        <Text style={styles.meta}>
          {i.lang.toUpperCase()} · ×{i.qty}
          {i.price != null ? t(' · {0} l\'unité', { 0: formatPrice(i.price, 'EUR') }) : t(' · prix inconnu')}
          {i.divergent ? t(' · ⚠ écart entre sites') : ''}
        </Text>
      </View>
      <Text style={styles.value}>{i.price != null ? formatPrice(i.price * i.qty, 'EUR') : '—'}</Text>
    </Pressable>
    </SwipeToDelete>
  );

  return (
    <>
      <Stack.Screen options={{ title: t('Toutes mes cartes') }} />
      {/* Recherche, jeux, tris et total restent fixés en haut pendant le défilement */}
      <View style={styles.fixed}>
        <SearchField placeholder={t('Chercher dans ma collection (nom, extension, numéro)…')} value={query} onChangeText={setQuery} />
        {ownedTcgs.length > 1 ? (
          <ChipRow>
            <Chip label={t('Tous')} active={!tcgFilter} onPress={() => setTcgFilter(null)} />
            {ownedTcgs.map((tg) => (
              <Chip key={tg.id} label={t(tg.name)} active={tcgFilter === tg.id} onPress={() => setTcgFilter(tg.id)}>
                {GAME_ICONS[tg.id] ? <Image source={GAME_ICONS[tg.id]} cachePolicy="memory" style={styles.gameIcon} contentFit="contain" /> : null}
              </Chip>
            ))}
          </ChipRow>
        ) : null}
        <View style={styles.summaryRow}>
          <Text style={styles.summary}>
            {formatPrice(s.value, 'EUR')}{'\n'}
            <Text style={styles.summaryMeta}>{[plural(list.length, '{n} carte différente', '{n} cartes différentes'), plural(s.cards, '{n} exemplaire', '{n} exemplaires')].join(' · ')}</Text>
          </Text>
          <Pressable style={styles.sort} onPress={() => setSorting(true)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('Trier par')}>
            <Text style={styles.sortText}>{t(SORTS.find(([k]) => k === sort)[1])}</Text>
            <Ionicons name="chevron-down" size={15} color={colors.text} />
          </Pressable>
        </View>
        {list.length ? <Text style={styles.meta}>{t('Glisse une carte vers la gauche pour la supprimer.')}</Text> : null}
      </View>
      <Sheet visible={sorting} onClose={() => setSorting(false)}>
        <Text style={styles.sheetTitle}>{t('Trier par')}</Text>
        <Group>
          {SORTS.map(([k, label]) => <Row key={k} label={t(label)} selected={sort === k} onPress={() => { setSort(k); setSorting(false); }} />)}
        </Group>
      </Sheet>
      {sections ? (
        <SectionList
          style={{ flex: 1 }}
          sections={sections}
          keyExtractor={(i) => i.key}
          contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 2, paddingBottom: pending ? 110 : 16 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          initialNumToRender={20}
          stickySectionHeadersEnabled={false}
          renderItem={renderRow}
          renderSectionHeader={({ section: g }) => {
            const gs = summarize(g.items);
            const open = !closed.has(g.cat);
            return (
              <Pressable style={styles.section} onPress={() => toggle(g.cat)} accessibilityRole="button" accessibilityState={{ expanded: open }}>
                <Text style={styles.sectionTitle}>{t(g.cat)}</Text>
                <Text style={styles.sectionMeta}>{[plural(g.items.length, '{n} carte', '{n} cartes'), formatPrice(gs.value, 'EUR')].join(' · ')}</Text>
                <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
              </Pressable>
            );
          }}
          ListEmptyComponent={<Text style={styles.meta}>{t('Aucune carte ne correspond.')}</Text>}
        />
      ) : (
        <FlatList
          style={{ flex: 1 }}
          data={list}
          keyExtractor={(i) => i.key}
          contentContainerStyle={{ padding: 16, paddingTop: 4, gap: 2, paddingBottom: pending ? 110 : 16 }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          initialNumToRender={20}
          renderItem={renderRow}
          ListEmptyComponent={<Text style={styles.meta}>{t('Aucune carte ne correspond.')}</Text>}
        />
      )}
      {pending ? (
        <View style={styles.undo} accessibilityLiveRegion="polite">
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.undoText} numberOfLines={1}>{t('« {0} » supprimée', { 0: pending.item.name })}</Text>
            <Text style={styles.meta}>{t('{0} s pour annuler', { 0: pending.left })}</Text>
          </View>
          <Pressable style={styles.undoBtn} onPress={undo} accessibilityRole="button" hitSlop={8}>
            <Ionicons name="arrow-undo" size={16} color={colors.onAccent} />
            <Text style={styles.undoBtnText}>{tSense('Annuler', 'défaire')}</Text>
          </Pressable>
          <Animated.View style={[styles.undoBar, { transform: [{ scaleX: bar }] }]} />
        </View>
      ) : null}
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  fixed: { gap: 10, paddingHorizontal: 16, paddingTop: 2, paddingBottom: 8, backgroundColor: colors.bg },
  gameIcon: { width: 17, height: 17, borderRadius: 4 },
  summaryRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  summary: { flex: 1, color: colors.text, fontWeight: '700', fontSize: 19, lineHeight: 24, letterSpacing: -0.4 },
  summaryMeta: { color: colors.muted, fontWeight: '400', fontSize: 13, lineHeight: 18, letterSpacing: 0 },
  sort: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  sortText: { color: colors.text, fontWeight: '600', fontSize: 14 },
  sheetTitle: { color: colors.text, fontSize: 21, fontWeight: '700', letterSpacing: -0.5 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, backgroundColor: colors.bg, paddingVertical: 7 }, // fond plein : cache la corbeille au repos
  thumb: { width: 50, aspectRatio: 63 / 88, borderRadius: 5, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  name: { color: colors.text, fontWeight: '600', fontSize: 15 },
  meta: { color: colors.muted, fontSize: 12.5 },
  value: { color: colors.text, fontWeight: '700', fontSize: 15 },
  undo: {
    position: 'absolute', left: 16, right: 16, bottom: 16, flexDirection: 'row', alignItems: 'center', gap: 12,
    backgroundColor: colors.raised, borderRadius: radius, borderWidth: 1, borderColor: colors.border,
    paddingVertical: 12, paddingLeft: 16, paddingRight: 10, overflow: 'hidden', boxShadow: '0 10px 28px rgba(0,0,0,0.28)',
  },
  undoText: { color: colors.text, fontWeight: '600' },
  undoBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: colors.accent, borderRadius: 999, paddingVertical: 10, paddingHorizontal: 16 },
  undoBtnText: { color: colors.onAccent, fontWeight: '700' },
  undoBar: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: colors.accent, transformOrigin: 'left' },
  section: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingTop: 14, paddingBottom: 6 },
  sectionTitle: { color: colors.text, fontWeight: '700', fontSize: 18, letterSpacing: -0.4 },
  sectionMeta: { flex: 1, color: colors.muted, fontSize: 12.5 },
}));
