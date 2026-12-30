import { useMemo, useState } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { Animated, Pressable, View } from 'react-native';
import { Text } from '../../../../../components/Text';
import { Image } from '../../../../../components/RemoteImage';
import BannerScreen, { BannerProgress } from '../../../../../components/Banner';
import { Chip, ChipRow, Group, Row, Trend } from '../../../../../components/ui';
import { GAME_WORDMARKS, WORDMARK_TINT } from '../../../../../lib/gameIcons';
import { SHOWCASE } from '../../../../../lib/showcase';
import { getTcg } from '../../../../../api';
import { useCollection, summarize, setsSummary } from '../../../../../lib/collection';
import { formatPrice } from '../../../../../lib/prices';
import { percent, themedStyles, useColors } from '../../../../../lib/theme';
import { StatTile, ProgressBar } from '../../../../../components/collection';
import { useSettings } from '../../../../../lib/settings';
import { plural, t } from '../../../../../lib/i18n';
import { compareText } from '../../../../../lib/compare';

const SORTS = [
  ['value', 'Valeur'],
  ['completion', 'Complétion'],
  ['recent', 'Récentes'],
  ['name', 'Nom'],
];

export default function CollectionTcgScreen() {
  const styles = useStyles();
  const colors = useColors();
  useSettings(); // réaffiche les prix quand la devise (ou le taux du jour) change
  const { tcg: tcgId } = useLocalSearchParams();
  const tcg = getTcg(tcgId);
  const { items } = useCollection();
  const [sort, setSort] = useState('value');
  const mine = useMemo(() => items.filter((i) => i.tcg === tcgId), [items, tcgId]);
  const total = useMemo(() => summarize(mine), [mine]);
  const sets = useMemo(() => {
    const list = setsSummary(mine);
    const by = {
      value: (a, b) => b.value - a.value,
      completion: (a, b) => (b.completion ?? -1) - (a.completion ?? -1),
      recent: (a, b) => b.lastAdded - a.lastAdded,
      name: (a, b) => compareText(a.setName, b.setName),
    }[sort];
    return list.sort(by);
  }, [mine, sort]);
  const complete = sets.filter((s) => s.completion === 1).length;

  const show = SHOWCASE[tcgId];

  const list = ({ top, ...props }) => (
    <Animated.FlatList
      {...props}
      data={sets}
      keyExtractor={(s) => String(s.setId)}
      contentContainerStyle={[styles.page, { paddingTop: top + 4 }]}
      ListHeaderComponent={
        <View style={{ gap: 14, marginBottom: 6 }}>
          <View style={styles.statsRow}>
            <StatTile label={t('Cartes')} value={String(total.cards)} sub={plural(total.unique, '{n} différente', '{n} différentes')} />
            <StatTile label={t('Extensions')} value={String(sets.length)} sub={complete ? plural(complete, '{n} complète', '{n} complètes') : t('en cours')} />
          </View>
          <Group>
            <Row icon="albums-outline" label={`${t('Toutes mes cartes')} ${tcg?.name ?? ''}`} onPress={() => router.push({ pathname: '/collection/cards', params: { tcg: tcgId } })} />
          </Group>
        </View>
      }
      renderItem={({ item: s }) => (
        <Pressable
          style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
          onPress={() => router.push({ pathname: '/collection/[tcg]/[setId]', params: { tcg: tcgId, setId: s.setId, name: s.setName } })}
        >
          <View style={styles.rowBetween}>
            <Text style={styles.setName} numberOfLines={2}>{s.setName}</Text>
            <Text style={styles.setValue}>{formatPrice(s.value, 'EUR')}</Text>
          </View>
          {s.completion != null ? <ProgressBar value={s.completion} color={s.completion === 1 ? colors.owned : undefined} /> : null}
          <View style={styles.rowBetween}>
            <Text style={[styles.muted, { flexShrink: 1 }]}>
              {s.setCount ? t('{owned}/{total} cartes · {pct}', { owned: s.distinct, total: s.setCount, pct: percent(s.completion) }) : plural(s.distinct, '{n} carte différente', '{n} cartes différentes')}
              {s.cards > s.distinct ? ` · ${plural(s.cards, '{n} exemplaire', '{n} exemplaires')}` : ''}
            </Text>
            <Text style={[styles.muted, { flexShrink: 1, textAlign: 'right' }]}>{s.langs.map((l) => l.toUpperCase()).join(' / ')}</Text>
          </View>
        </Pressable>
      )}
    />
  );

  return (
    <BannerScreen
      image={show?.image} art={show?.art} tcgId={tcgId} color={tcg?.color} title={t('Ma collection · {0}', { 0: tcg ? t(tcg.name) : '' })} height={204}
      controls={<ChipRow>{SORTS.map(([k, label]) => <Chip key={k} label={t(label)} active={sort === k} onPress={() => setSort(k)} />)}</ChipRow>}
      render={list}
      logo={GAME_WORDMARKS[tcgId] ? (
        <Image source={GAME_WORDMARKS[tcgId]} cachePolicy="memory" style={styles.wordmark} contentFit="contain" contentPosition="left" tintColor={WORDMARK_TINT[tcgId]} accessibilityLabel={tcg?.name} />
      ) : null}
    >
      <View style={styles.valueRow}>
        <Text style={styles.value} numberOfLines={1} adjustsFontSizeToFit>{formatPrice(total.value, 'EUR')}</Text>
        {total.gain != null ? <Trend value={total.gain} text={`${total.gain >= 0 ? '▲' : '▼'} ${formatPrice(Math.abs(total.gain), 'EUR')}`} /> : null}
      </View>
      {total.gain != null ? <BannerProgress text={t('vs prix d’achat')} /> : null}
    </BannerScreen>
  );
}

const useStyles = themedStyles((colors) => ({
  page: { padding: 16, paddingBottom: 32, gap: 4 },
  wordmark: { width: 130, height: 46 },
  valueRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  value: { color: '#fff', fontSize: 34, lineHeight: 40, fontWeight: '700', letterSpacing: -1.4, flexShrink: 1 },
  statsRow: { flexDirection: 'row', gap: 10 },
  row: { paddingVertical: 11, gap: 8 },
  rowBetween: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  setName: { color: colors.text, fontWeight: '600', fontSize: 15.5, flex: 1 },
  setValue: { color: colors.text, fontWeight: '700', fontSize: 15 },
  muted: { color: colors.muted, fontSize: 12.5 },
}));
