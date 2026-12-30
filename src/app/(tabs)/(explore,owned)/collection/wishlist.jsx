// « Mes cartes recherchées » : liste de souhaits avec dernier prix connu et alertes de prix de chaque carte.
// Tirer vers le bas : nouvelle vérification de tous les prix.
import { useState } from 'react';
import { router, Stack } from 'expo-router';
import { FlatList, Pressable, RefreshControl, View } from 'react-native';
import { Text } from '../../../../components/Text';
import CardImage from '../../../../components/CardImage';
import { Ionicons } from '@expo/vector-icons';
import { getTcg } from '../../../../api';
import { useWishlist, checkWishlistPrices, mergeWishResults } from '../../../../lib/wishlist';
import { ruleText, useAlerts } from '../../../../lib/priceAlerts';
import { useSettings } from '../../../../lib/settings';
import { formatPrice } from '../../../../lib/prices';
import { LangBadge } from '../../../../components/collection';
import { Trend } from '../../../../components/ui';
import { t } from '../../../../lib/i18n';
import { themedStyles, useColors } from '../../../../lib/theme';

export default function WishlistScreen() {
  const styles = useStyles();
  const colors = useColors();
  const { list, wishlist } = useWishlist();
  const { update } = useSettings();
  const { list: alerts } = useAlerts();
  const [refreshing, setRefreshing] = useState(false);

  const refresh = async () => {
    setRefreshing(true);
    const next = await checkWishlistPrices(wishlist, { force: true }).catch(() => null);
    if (next) update((prev) => ({ wishlist: mergeWishResults(prev.wishlist, next) }), { fromSync: true });
    setRefreshing(false);
  };

  return (
    <>
      <Stack.Screen options={{ title: t('Mes cartes recherchées') }} />
      <FlatList
        data={list}
        keyExtractor={(w) => `${w.tcg}|${w.lang}|${w.cardId}`}
        contentContainerStyle={styles.page}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.accent} colors={[colors.accent]} />}
        ListEmptyComponent={
          <View style={styles.empty}>
            <View style={styles.emptyIcon}><Ionicons name="heart-outline" size={36} color={colors.text} /></View>
            <Text style={styles.emptyText}>
              {t('Aucune carte recherchée. Sur la fiche d’une carte, touche « Ajouter à mes recherches », puis crée une alerte de prix : tu seras prévenu quand elle passe en dessous.')}
            </Text>
          </View>
        }
        renderItem={({ item: w }) => {
          const mine = alerts.filter((a) => a.tcg === w.tcg && a.lang === w.lang && a.cardId === w.cardId && !a.paused);
          const reached = mine.some((a) => a.triggered);
          return (
            <Pressable
              style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
              onPress={() => router.push({ pathname: '/[tcg]/card/[cardId]', params: { tcg: w.tcg, cardId: w.cardId, setId: w.setId || '', lang: w.lang } })}
            >
              <View style={styles.thumb}>
                {w.image ? <CardImage source={w.image} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : null}
                <LangBadge lang={w.lang} />
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.name} numberOfLines={2}>{w.name}</Text>
                <Text style={styles.muted} numberOfLines={1}>{[getTcg(w.tcg)?.name, w.number && `#${w.number}`].filter(Boolean).join(' · ')}</Text>
                <Text style={styles.muted}>
                  {mine.length ? mine.map(ruleText).join(' · ') : t('Pas d’alerte de prix')}
                </Text>
              </View>
              <View style={{ alignItems: 'flex-end', gap: 2 }}>
                <Text style={[styles.price, reached && { color: colors.success }]}>{w.price != null ? formatPrice(w.price, 'EUR') : '—'}</Text>
                {reached ? <Trend value={1} text={t('Seuil atteint')} /> : null}
              </View>
            </Pressable>
          );
        }}
      />
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  page: { padding: 16, paddingTop: 2, gap: 4, flexGrow: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 8 },
  thumb: { width: 62, aspectRatio: 63 / 88, borderRadius: 6, overflow: 'hidden', backgroundColor: colors.surfaceAlt },
  name: { color: colors.text, fontWeight: '600', fontSize: 15 },
  muted: { color: colors.muted, fontSize: 12.5, lineHeight: 17 },
  price: { color: colors.text, fontWeight: '700', fontSize: 16 },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16, padding: 24 },
  emptyIcon: { width: 84, height: 84, borderRadius: 42, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  emptyText: { color: colors.muted, textAlign: 'center', lineHeight: 21 },
}));
