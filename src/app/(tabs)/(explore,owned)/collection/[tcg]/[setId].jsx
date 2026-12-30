import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Animated, Pressable, View, useWindowDimensions } from 'react-native';
import { Text } from '../../../../../components/Text';
import BannerScreen, { BannerProgress } from '../../../../../components/Banner';
import { LineTabs, Segmented } from '../../../../../components/ui';
import CardImage from '../../../../../components/CardImage';
import { getTcg, dataLang } from '../../../../../api';
import { useCollection, summarize } from '../../../../../lib/collection';
import { useCardLang } from '../../../../../lib/cardLang';
import { useAsync } from '../../../../../lib/useAsync';
import { formatPrice } from '../../../../../lib/prices';
import { percent, themedStyles } from '../../../../../lib/theme';
import { LangBadge } from '../../../../../components/collection';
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
  const styles = useStyles();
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

  const best = mine.reduce((b, i) => (i.image && (i.price ?? 0) > (b?.price ?? -1) ? i : b), null);

  const list = ({ top, ...props }) => (
    <Animated.FlatList
      {...props}
      data={shown}
      numColumns={3}
      key="grid"
      keyExtractor={(c, i) => `${c.id}-${c.finish || ''}-${i}`}
      contentContainerStyle={{ padding: 16, paddingTop: top + 6, gap: GAP + 4 }}
      columnWrapperStyle={{ gap: GAP }}
      initialNumToRender={18}
      ListHeaderComponent={(master ? versions.loading : filter !== 'owned' && full.loading) ? <Loading text={t('Chargement de l\'extension…')} /> : null}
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
          {c.number ? <Text style={styles.meta} numberOfLines={1}>#{c.number}</Text> : null}
          {c.qty && c.price != null ? <Text style={styles.price} numberOfLines={1}>{formatPrice(c.price, 'EUR')}</Text> : null}
        </Pressable>
      )}
    />
  );
  // Avancement : cartes de l'extension, ou toutes leurs versions (master set).
  const text = master && versionList.length
    ? t('Master set : {owned}/{total} versions · {pct}', { owned: masterOwned, total: versionList.length, pct: percent(masterOwned / versionList.length) })
      + (versionList.length > masterOwned ? t(' · il en manque {0}', { 0: versionList.length - masterOwned }) : t(' · master set complet !'))
    : setTotal
      ? `${t('{owned}/{total} cartes · {pct} complétée', { owned: distinct, total: setTotal, pct: percent(Math.min(1, distinct / setTotal)) })} · ${setTotal > distinct ? t('il en manque {n}', { n: setTotal - distinct }) : t('extension complète !')}`
      : plural(distinct, '{n} carte différente', '{n} cartes différentes');

  return (
    <BannerScreen
      image={best?.image} tcgId={tcgId} color={tcg.color} title={name || mine[0]?.setName || setId} height={extra && !master ? 236 : 220} render={list}
      controls={(
        <>
          {tcg.getVersions ? <Segmented options={MODES.map(([k, label]) => [k, t(label)])} value={mode} onChange={setMode} /> : null}
          <LineTabs options={FILTERS.map(([k, label]) => [k, t(label)])} value={filter} onChange={setFilter} right={<Text style={styles.meta}>{plural(shown.length, '{n} carte', '{n} cartes')}</Text>} />
        </>
      )}
    >
      <Text style={styles.value}>{formatPrice(s.value, 'EUR')}<Text style={styles.copies}>{'  ·  '}{plural(s.cards, '{n} exemplaire', '{n} exemplaires')}</Text></Text>
      <BannerProgress value={master && versionList.length ? masterOwned / versionList.length : setTotal ? distinct / setTotal : null} text={text} />
      {extra && !master ? <BannerProgress text={t('+ {n} cartes secrètes ou spéciales hors numérotation', { n: extra })} /> : null}
    </BannerScreen>
  );
}

const useStyles = themedStyles((colors) => ({
  value: { color: '#fff', fontSize: 22, fontWeight: '700', letterSpacing: -0.6 },
  copies: { fontSize: 14, fontWeight: '500', letterSpacing: 0 },
  imgBox: { aspectRatio: 63 / 88, borderRadius: 6, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  qty: { position: 'absolute', top: 6, right: 6, backgroundColor: colors.owned, color: '#fff', fontWeight: '700', fontSize: 12, borderRadius: 10, paddingHorizontal: 7, paddingVertical: 2, overflow: 'hidden' },
  name: { color: colors.text, fontSize: 12.5, fontWeight: '600', marginTop: 6 },
  meta: { color: colors.muted, fontSize: 12 },
  version: { color: colors.text, fontSize: 11.5, fontWeight: '500' },
  price: { color: colors.text, fontSize: 12.5, fontWeight: '700' },
}));
