// Fiche d'une carte Hobby (Topps…) de la collection : même présentation que les cartes des jeux
// (src/app/…/[tcg]/card/[cardId].jsx) — photo touchée pour la voir en grand et la retourner, prix, évolution, exemplaires,
// alertes, informations, liens de vente. Ses informations se corrigent dans la fiche de saisie (collection/custom.jsx).
import { useCallback, useEffect, useRef, useState } from 'react';
import { router, Stack, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Alert, Linking, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import { Image } from './RemoteImage';
import { Ionicons } from '@expo/vector-icons';
import { Loading } from './Status';
import { CollectionBox, OwnedCopies } from './collection';
import { ValueCurve } from './PriceHistory';
import PriceAlerts from './PriceAlerts';
import CardViewer3D from './CardViewer3D';
import { cardPage as styles } from './cardPageStyles';
import { useCollection } from '../lib/collection';
import { gradeOf, livePc, PC_GRADES, pcSite, pcUrl, quoteOf } from '../lib/pcRefresh';
import { hobbyLinks } from '../lib/marketLinks';
import { canUse } from '../lib/premium';
import { formatPrice } from '../lib/prices';
import { useSettings } from '../lib/settings';
import { colors } from '../lib/theme';
import { locale, t } from '../lib/i18n';
import { priceEnabled as priceService } from '../lib/webLens';

const priceEnabled = priceService && canUse('pricecharting');

export default function HobbyCard() {
  useSettings(); // réaffiche les prix quand la devise (ou le taux du jour) change
  const { cardId } = useLocalSearchParams();
  const { items, loaded, remove, setGrade } = useCollection();
  const { width } = useWindowDimensions();
  const [zoom, setZoom] = useState(false);
  const item = items.find((i) => i.tcg === 'custom' && i.cardId === cardId);

  // Carte retirée (ici, ou depuis la fiche de saisie ouverte par-dessus) : retour à l'écran précédent.
  const had = useRef(false);
  useEffect(() => {
    if (item) had.current = true;
  }, [item]);
  useFocusEffect(useCallback(() => {
    if (item || !had.current) return;
    if (router.canGoBack()) router.back();
    else router.replace('/collection');
  }, [item]));

  if (!item) {
    return (
      <>
        <Stack.Screen options={{ title: '', headerRight: undefined }} />
        <View style={styles.page}>
          {loaded ? <Text style={styles.muted}>{t('Cette carte n’est plus dans ta collection.')}</Text> : <Loading text={t('Chargement de la carte…')} />}
        </View>
      </>
    );
  }

  const c = item.custom || {};
  const pc = priceEnabled ? livePc(item) : null;
  const grade = pc ? gradeOf(item) : null; // cote suivie ; nulle : prix saisi à la main
  const site = pc ? pcSite(pc.id) : null;
  const gradeLabel = PC_GRADES.find(([k]) => k === grade)?.[1];
  const past = ((grade && quoteOf(item)?.past) || []).map(([date, value]) => ({ date, value, sites: 'pc' }));
  const thumbWidth = Math.min((width - 32) * 0.42, 200);
  const edit = () => router.push({ pathname: '/collection/custom', params: { key: item.key } });
  const askRemove = () =>
    Alert.alert(t('Retirer cette carte ?'), t('Elle sera supprimée de ta collection.'), [
      { text: t('Annuler'), style: 'cancel' },
      { text: t('Retirer'), style: 'destructive', onPress: () => remove(item.key) },
    ]);
  const details = [
    [t('Catégorie'), c.sport ? t(c.sport) : null],
    [t('Équipe / univers'), c.team],
    [t('Série'), c.series],
    [t('Année / saison'), c.year],
    [t('Numéro'), item.number],
    [t('Parallèle'), c.parallel],
    [t('Numérotée'), c.serial],
    [t('Particularités'), [c.rookie && t('Recrue (RC)'), c.auto && t('Autographe'), c.relic && t('Patch / relique')].filter(Boolean).join(' · ')],
    [t('Notes'), c.notes],
  ].filter(([, v]) => v);

  return (
    <>
      <Stack.Screen
        options={{
          title: item.name,
          headerRight: () => (
            <Pressable onPress={edit} hitSlop={12} accessibilityRole="button" accessibilityLabel={t('Modifier la fiche')}>
              <Ionicons name="create-outline" size={22} color={colors.accent} />
            </Pressable>
          ),
        }}
      />
      <ScrollView contentContainerStyle={styles.page}>
        <View style={styles.hero}>
          {item.image ? (
            <Pressable onPress={() => setZoom(true)} accessibilityRole="button" accessibilityLabel={t('Voir la carte en grand')}>
              <Image source={item.image} style={[styles.image, { width: thumbWidth }]} contentFit="contain" transition={150} />
              <View style={styles.zoomHint}>
                <Ionicons name="expand" size={14} color="#fff" />
              </View>
            </Pressable>
          ) : (
            // Pas encore de photo : à ajouter depuis la fiche de saisie.
            <Pressable onPress={edit} style={[styles.image, styles.noImage, { width: thumbWidth }]} accessibilityRole="button" accessibilityLabel={t('Prendre en photo')}>
              <Ionicons name="camera-outline" size={34} color={colors.muted} />
            </Pressable>
          )}
          <View style={styles.heroInfo}>
            <Text style={styles.name} numberOfLines={4}>{item.name}</Text>
            <Text style={styles.mutedLeft} numberOfLines={3}>{[item.setName, item.number && `#${item.number}`].filter(Boolean).join(' · ')}</Text>
            {item.rarity && item.rarity !== c.year ? <Text style={styles.version} numberOfLines={3}>{item.rarity}</Text> : null}
            <View style={styles.avgBox}>
              <Text style={styles.avgLabel} numberOfLines={2}>{gradeLabel ? `${t('Prix {0}', { 0: site })} · ${t(gradeLabel)}` : t('Prix estimé')}</Text>
              {item.price != null ? (
                <>
                  <Text style={styles.avgValue} adjustsFontSizeToFit numberOfLines={1}>{formatPrice(item.price, 'EUR')}</Text>
                  {grade ? <Text style={styles.avgSources}>{t('cote du {0}', { 0: new Date(pc.at).toLocaleDateString(locale()) })}</Text> : null}
                </>
              ) : (
                <Text style={styles.avgSources}>{t('Aucun prix disponible pour cette carte.')}</Text>
              )}
            </View>
          </View>
        </View>

        {zoom && item.image ? (
          <CardViewer3D visible onClose={() => setZoom(false)} image={item.image} tcgId="custom" prices={null} treatment={c.parallel} card={{ back: c.back || null }} lang={item.lang} />
        ) : null}

        {grade ? (
          <View style={styles.block}>
            <Text style={styles.blockTitle}>{t('Évolution du prix')}</Text>
            {past.length > 1 ? <ValueCurve values={past} /> : <Text style={styles.mutedLeft}>{t('L’évolution de la valeur s’affichera ici au fil des jours.')}</Text>}
          </View>
        ) : null}

        <CollectionBox>
          <OwnedCopies key={item.key} item={item} unit={item.price} onRemove={askRemove} />
        </CollectionBox>

        {pc ? (
          <View style={styles.block}>
            <Text style={styles.blockTitle}>
              {site}
              <Text style={styles.muted}>{'  · '}{t('maj {date}', { date: new Date(pc.at).toLocaleDateString(locale()) })}</Text>
            </Text>
            <Text style={styles.mutedLeft}>{pc.name} · {pc.set}</Text>
            {PC_GRADES.filter(([k]) => pc.prices?.[k] != null).map(([k, label]) => (
              <Pressable
                key={k}
                style={({ pressed }) => [styles.priceRow, styles.gradeRow, pressed && { opacity: 0.7 }]}
                onPress={() => setGrade(item.key, k)}
                accessibilityRole="button"
                accessibilityState={{ selected: grade === k }}
              >
                <Text style={[styles.priceLabel, grade === k && { color: colors.accent, fontWeight: '700' }]}>{t(label)}{grade === k ? ' ✓' : ''}</Text>
                <Text style={styles.priceValue}>{formatPrice(pc.prices[k], 'USD')}</Text>
              </Pressable>
            ))}
            <Text style={styles.mutedLeft}>{t('Touche une cote pour en faire le prix estimé.')}</Text>
            <Text style={styles.mutedLeft}>{grade ? t('Ce prix suit la cote ✓ et se met à jour tout seul une fois par jour.') : t('Prix saisi à la main : il n’est jamais modifié automatiquement.')}</Text>
          </View>
        ) : priceEnabled ? (
          <Pressable style={styles.marketBtn} onPress={edit}>
            <Ionicons name="trending-up" size={18} color={colors.accent} />
            <Text style={styles.marketText}>{t('Chercher la cote')}</Text>
          </Pressable>
        ) : null}

        {/* Alertes : seulement pour un prix suivi (un prix saisi à la main ne bouge jamais tout seul). */}
        {grade ? (
          <PriceAlerts tcgId="custom" lang={item.lang} setId={item.setId} card={{ id: item.cardId, name: item.name, number: item.number, image: null }} finish={null} finishName={null} unitPrice={item.price} />
        ) : null}

        {details.length ? (
          <>
            <Text style={styles.section}>{t('Informations')}</Text>
            <View style={styles.block}>
              {details.map(([label, value]) => (
                <View key={label} style={styles.detailRow}>
                  <Text style={styles.detailKey}>{label}</Text>
                  <Text style={styles.detailValue}>{String(value)}</Text>
                </View>
              ))}
            </View>
          </>
        ) : null}

        <Text style={styles.section}>{t('Acheter, vendre, comparer')}</Text>
        <View style={styles.marketRow}>
          {hobbyLinks(item).map((m) => (
            <Pressable key={m.key} style={styles.marketBtn} onPress={() => Linking.openURL(m.url)}>
              <Ionicons name={m.icon} size={18} color={colors.accent} />
              <Text style={styles.marketText}>{m.label}</Text>
            </Pressable>
          ))}
        </View>
        <View style={styles.links}>
          {/* Lien demandé par PriceCharting partout où ses cotes sont affichées. */}
          {pc ? (
            <Pressable style={styles.link} onPress={() => Linking.openURL(pcUrl(pc.id))}>
              <Text style={styles.linkText}>{t('Voir sur {site}', { site })} ↗</Text>
            </Pressable>
          ) : null}
          <Pressable style={styles.link} onPress={edit}>
            <Text style={styles.linkText}>{t('Modifier la fiche')}</Text>
          </Pressable>
          <Pressable style={[styles.link, { borderColor: colors.danger }]} onPress={askRemove}>
            <Text style={[styles.linkText, { color: colors.danger }]}>{t('Retirer de ma collection')}</Text>
          </Pressable>
        </View>
        <View style={{ height: 24 }} />
      </ScrollView>
    </>
  );
}
