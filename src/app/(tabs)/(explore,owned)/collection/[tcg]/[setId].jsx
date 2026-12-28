import { useMemo, useState } from 'react';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { FlatList, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import CardImage from '../../../../../components/CardImage';
import { getTcg, dataLang } from '../../../../../api';
import { useCollection, summarize } from '../../../../../lib/collection';
import { useCardLang } from '../../../../../lib/cardLang';
import { useAsync } from '../../../../../lib/useAsync';
import { formatPrice } from '../../../../../lib/prices';
import { colors, radius, percent } from '../../../../../lib/theme';
import { LangBadge, ProgressBar } from '../../../../../components/collection';
import { finishName } from '../../../../../lib/finishes';
import { Loading } from '../../../../../components/Status';
import { openItem } from '../../../../../lib/openItem';
import { copiesOfVersion } from '../../../../../lib/masterSet';
import { useSettings } from '../../../../../lib/settings';
import { plural, t } from '../../../../../lib/i18n';
import { compareNumber } from '../../../../../lib/compare';

const FILTERS = [
  ['owned', 'Possédées'],
  ['missing', 'Manquantes'],
  ['all', 'Toutes'],
];
const GAP = 10;
// « Cartes » : une par numéro. « Master set » : chaque version de chaque carte (normale, reverse, foil, motifs…).
const MODES = [
  ['cards', 'Cartes'],
  ['master', 'Master set'],
];

// Vignette d'un exemplaire possédé (nom, image et prix enregistrés avec lui).
const ownedCard = (i) => ({
  id: i.cardId, key: i.key, name: i.name, number: i.number, image: i.image, qty: i.qty, price: i.price,
  lang: i.lang, finish: i.finish || i.base || null, label: i.finishName || (i.finish ? finishName(i.finish) : null),
});

export default function CollectionSetScreen() {
  useSettings(); // réaffiche les prix quand la devise (ou le taux du jour) change
  const { tcg: tcgId, setId, name } = useLocalSearchParams();
  const tcg = getTcg(tcgId);
  const { items } = useCollection();
  const { cardLang } = useCardLang();
  const mine = useMemo(() => items.filter((i) => i.tcg === tcgId && String(i.setId) === String(setId)), [items, tcgId, setId]);
  const lang = dataLang(tcg, mine[0]?.lang || cardLang);
  const s = useMemo(() => summarize(mine), [mine]);
  const [filter, setFilter] = useState('owned');
  const { settings } = useSettings();
  const [mode, setMode] = useState(settings.setView === 'master' ? 'master' : 'cards');
  const master = mode === 'master' && !!tcg.getVersions;
  // Liste complète de l'extension (pour les cartes manquantes et la complétion exacte).
  // Cartes personnelles : pas de catalogue complet (seulement les cartes possédées).
  const full = useAsync(() => (tcg.getCards ? tcg.getCards(setId, lang).catch(() => []) : Promise.resolve([])), [tcgId, setId, lang]);
  const { width } = useWindowDimensions();
  const tileWidth = (width - 32 - GAP * 2) / 3;

  const ownedById = useMemo(() => {
    const m = new Map();
    for (const i of mine) {
      const prev = m.get(i.cardId);
      m.set(i.cardId, { qty: (prev?.qty || 0) + i.qty, price: i.price ?? prev?.price, item: prev?.item || i });
    }
    return m;
  }, [mine]);

  const fullList = useMemo(() => full.data || [], [full.data]);
  // Même référence que l'écran du jeu : taille officielle de l'extension ; la liste complète peut contenir en plus
  // des cartes secrètes (numérotées au-delà du total officiel).
  const official = mine.find((i) => i.setCount)?.setCount || null;
  const setTotal = official || fullList.length || null;
  const extra = official && fullList.length > official ? fullList.length - official : 0;
  const distinct = ownedById.size;
  const cards = useMemo(() => {
    // Possédées : un exemplaire par langue et par version (une carte anglaise et la même en japonais sont distinctes).
    const ownedCards = mine.map(ownedCard);
    if (filter === 'owned' || !fullList.length) return ownedCards.sort((a, b) => compareNumber(a.number, b.number));
    const all = fullList.map((c) => ({ ...c, qty: ownedById.get(c.id)?.qty || 0, price: ownedById.get(c.id)?.price }));
    if (filter === 'missing') return all.filter((c) => !c.qty);
    // Carte possédée absente du catalogue du jour : toujours affichée, à la suite.
    const listed = new Set(fullList.map((c) => c.id));
    return [...all, ...ownedCards.filter((c) => !listed.has(c.id))];
  }, [filter, fullList, ownedById, mine]);

  // Master set : toutes les versions de l'extension, chacune possédée ou non.
  const versions = useAsync(
    () => (master ? tcg.getVersions(setId, lang).catch(() => []) : Promise.resolve(null)),
    [tcgId, setId, lang, master],
  );
  const versionList = useMemo(() => {
    if (!versions.data) return [];
    const byCard = mine.reduce((m, i) => m.set(i.cardId, [...(m.get(i.cardId) || []), i]), new Map());
    const placed = new Set();
    const list = versions.data.map((v) => {
      const own = copiesOfVersion(v, byCard.get(v.id) || []);
      for (const i of own) placed.add(i.key);
      return { ...v, key: own[0]?.key, lang: own[0]?.lang, qty: own.reduce((n, i) => n + i.qty, 0), price: own.find((i) => i.price != null)?.price };
    });
    // Exemplaire d'une version que plus aucun site ne vend : toujours affiché, à la suite.
    return [...list, ...mine.filter((i) => !placed.has(i.key)).map(ownedCard)];
  }, [versions.data, mine]);
  const masterOwned = versionList.filter((v) => v.qty).length;
  const shown = master
    ? (filter === 'owned' ? versionList.filter((v) => v.qty) : filter === 'missing' ? versionList.filter((v) => !v.qty) : versionList)
    : cards;

  return (
    <>
      <Stack.Screen options={{ title: name || setId }} />
      {/* Onglets et filtres restent fixés en haut pendant le défilement */}
      <View style={styles.fixed}>
        {tcg.getVersions ? (
          <View style={styles.chips}>
            {MODES.map(([k, label]) => (
              <Pressable key={k} onPress={() => setMode(k)} style={[styles.chip, mode === k && styles.chipActive]}>
                <Text style={[styles.chipText, mode === k && styles.chipTextActive]}>{t(label)}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <View style={styles.chips}>
          {FILTERS.map(([k, label]) => (
            <Pressable key={k} onPress={() => setFilter(k)} style={[styles.chip, filter === k && styles.chipActive]}>
              <Text style={[styles.chipText, filter === k && styles.chipTextActive]}>{t(label)}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      <FlatList
        style={{ flex: 1 }}
        data={shown}
        numColumns={3}
        key="grid"
        keyExtractor={(c, i) => `${c.id}-${c.finish || ''}-${i}`}
        contentContainerStyle={{ padding: 16, paddingTop: 4, gap: GAP }}
        columnWrapperStyle={{ gap: GAP }}
        initialNumToRender={18}
        ListHeaderComponent={
          <View style={{ gap: 12, marginBottom: 4 }}>
            <View style={styles.hero}>
              <View style={styles.rowBetween}>
                <Text style={styles.heroValue}>{formatPrice(s.value, 'EUR')}</Text>
                <Text style={styles.heroCount}>{plural(s.cards, '{n} exemplaire', '{n} exemplaires')}</Text>
              </View>
              {setTotal ? (
                <>
                  <ProgressBar value={distinct / setTotal} color={distinct >= setTotal ? colors.success : tcg.color} height={8} />
                  <Text style={styles.muted}>
                    {t('{owned}/{total} cartes · {pct} complétée', { owned: distinct, total: setTotal, pct: percent(Math.min(1, distinct / setTotal)) })}
                    {setTotal > distinct ? ` · ${t('il en manque {n}', { n: setTotal - distinct })}` : ` · ${t('extension complète !')}`}
                  </Text>
                  {extra ? <Text style={styles.muted}>{t('+ {n} cartes secrètes ou spéciales hors numérotation', { n: extra })}</Text> : null}
                </>
              ) : (
                <Text style={styles.muted}>{plural(distinct, '{n} carte différente', '{n} cartes différentes')}</Text>
              )}
            </View>
            {master && versionList.length ? (
              <View style={styles.hero}>
                <ProgressBar value={masterOwned / versionList.length} color={masterOwned >= versionList.length ? colors.success : tcg.color} height={8} />
                <Text style={styles.muted}>
                  {t('Master set : {owned}/{total} versions · {pct}', { owned: masterOwned, total: versionList.length, pct: percent(masterOwned / versionList.length) })}
                  {versionList.length > masterOwned ? t(' · il en manque {0}', { 0: versionList.length - masterOwned }) : t(' · master set complet !')}
                </Text>
              </View>
            ) : null}
            {(master ? versions.loading : filter !== 'owned' && full.loading) ? <Loading text={t('Chargement de l\'extension…')} /> : null}
          </View>
        }
        renderItem={({ item: c }) => (
          <Pressable
            style={({ pressed }) => [{ width: tileWidth }, pressed && { opacity: 0.7 }]}
            onPress={() => (c.key ? openItem({ ...c, tcg: tcgId, cardId: c.id, setId }) : router.push({ pathname: '/[tcg]/card/[cardId]', params: { tcg: tcgId, cardId: c.id, setId, finish: c.finish ?? '' } }))}
          >
            <View style={[styles.imgBox, !c.qty && { opacity: 0.35 }]}>
              {c.image ? <CardImage source={c.image} style={{ width: '100%', height: '100%' }} contentFit="cover" recyclingKey={c.id} /> : null}
              {c.qty ? <Text style={styles.qty}>{t('×')}{c.qty}</Text> : null}
              {c.key && c.lang && tcgId !== 'custom' ? <LangBadge lang={c.lang} /> : null}
            </View>
            <Text style={styles.name} numberOfLines={1}>{c.name}</Text>
            {c.label ? <Text style={styles.version} numberOfLines={2}>{c.label}</Text> : null}
            <Text style={styles.meta} numberOfLines={1}>
              {[c.number && `#${c.number}`, c.qty && c.price != null ? formatPrice(c.price, 'EUR') : null].filter(Boolean).join(' · ')}
            </Text>
          </Pressable>
        )}
      />
    </>
  );
}

const styles = StyleSheet.create({
  fixed: { gap: 10, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, backgroundColor: colors.bg },
  hero: { backgroundColor: colors.surfaceAlt, borderRadius: radius, padding: 14, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  heroValue: { color: colors.accent, fontSize: 26, fontWeight: '800' },
  heroCount: { color: colors.text, fontWeight: '600' },
  muted: { color: colors.muted, fontSize: 13 },
  chips: { flexDirection: 'row', gap: 8 },
  chip: { paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, backgroundColor: colors.surface },
  chipActive: { backgroundColor: colors.accent },
  chipText: { color: colors.muted, fontWeight: '600' },
  chipTextActive: { color: '#1A1A1A' },
  imgBox: { aspectRatio: 63 / 88, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  qty: { position: 'absolute', top: 5, right: 5, backgroundColor: colors.success, color: '#0B2A1C', fontWeight: '800', fontSize: 12, borderRadius: 10, paddingHorizontal: 6, overflow: 'hidden' },
  name: { color: colors.text, fontSize: 12, fontWeight: '600', marginTop: 4 },
  meta: { color: colors.muted, fontSize: 11 },
  version: { color: colors.accent, fontSize: 11, fontWeight: '600' },
});
