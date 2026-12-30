// Fiche d'une carte Hobby (Topps…) de la collection : même présentation que les cartes des jeux
// (src/app/…/[tcg]/card/[cardId].jsx) — photo touchée pour la voir en grand et la retourner, prix, évolution, exemplaires,
// alertes, informations, liens de vente. Ses informations se corrigent dans la fiche de saisie (collection/custom.jsx).
import { useCallback, useEffect, useRef } from 'react';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { Alert, Linking, Pressable, View } from 'react-native';
import { Text } from './Text';
import { Ionicons } from '@expo/vector-icons';
import { Loading } from './Status';
import { CollectionBox, OwnedCopies } from './collection';
import { ValueCurve } from './PriceHistory';
import PriceAlerts from './PriceAlerts';
import CardPage, { CardHead, useStageHeight } from './CardPage';
import { Button, Group, Row } from './ui';
import { useCardPage as useStyles } from './cardPageStyles';
import { useCollection } from '../lib/collection';
import { gradeOf, livePc, PC_GRADES, pcSite, pcUrl, quoteOf } from '../lib/pcRefresh';
import { hobbyLinks } from '../lib/marketLinks';
import { canUse } from '../lib/premium';
import { formatPrice } from '../lib/prices';
import { useSettings } from '../lib/settings';
import { useColors } from '../lib/theme';
import { locale, t } from '../lib/i18n';
import { priceEnabled as priceService } from '../lib/webLens';

const priceEnabled = priceService && canUse('pricecharting');

export default function HobbyCard() {
  const styles = useStyles();
  const colors = useColors();
  useSettings(); // réaffiche les prix quand la devise (ou le taux du jour) change
  const { cardId } = useLocalSearchParams();
  const { items, loaded, remove, setGrade } = useCollection();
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

  const page = useRef(null);
  const alertsAt = useRef(0);
  const stage = useStageHeight();

  if (!item) {
    return (
      <CardPage waiting={!loaded} title="">
        {loaded ? <Text style={styles.muted}>{t('Cette carte n’est plus dans ta collection.')}</Text> : <Loading text={t('Chargement de la carte…')} />}
      </CardPage>
    );
  }

  const c = item.custom || {};
  const view = item.image ? { image: item.image, tcgId: 'custom', prices: null, treatment: c.parallel, card: { back: c.back || null }, lang: item.lang } : null;
  const pc = priceEnabled ? livePc(item) : null;
  const grade = pc ? gradeOf(item) : null; // cote suivie ; nulle : prix saisi à la main
  const site = pc ? pcSite(pc.id) : null;
  const gradeLabel = PC_GRADES.find(([k]) => k === grade)?.[1];
  const past = ((grade && quoteOf(item)?.past) || []).map(([date, value]) => ({ date, value, sites: 'pc' }));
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
    <CardPage
      card={view}
      title={item.name}
      price={item.price != null ? formatPrice(item.price, 'EUR') : null}
      scrollRef={page}
      buttons={[
        { icon: 'create-outline', label: t('Modifier la fiche'), onPress: edit },
        ...(grade ? [{ icon: 'notifications-outline', label: t('Alertes de prix'), onPress: () => page.current?.scrollTo({ y: (view ? stage : 0) + alertsAt.current - 120 }) }] : []),
      ]}
    >
      {/* Pas encore de photo : à ajouter depuis la fiche de saisie. */}
      {view ? null : <Button kind="soft" icon="camera-outline" label={t('Prendre en photo')} onPress={edit} />}
      <CardHead
        name={item.name}
        subtitle={[item.setName, item.number && `#${item.number}`, item.rarity !== c.year && item.rarity].filter(Boolean).join(' · ')}
        price={item.price != null ? formatPrice(item.price, 'EUR') : null}
        priceLabel={gradeLabel ? `${t('Prix {0}', { 0: site })} · ${t(gradeLabel)}` : t('Prix estimé')}
        note={item.price == null ? t('Aucun prix disponible pour cette carte.') : grade ? t('cote du {0}', { 0: new Date(pc.at).toLocaleDateString(locale()) }) : null}
      />

      <CollectionBox>
        <OwnedCopies key={item.key} item={item} unit={item.price} onRemove={askRemove} />
      </CollectionBox>

      {grade ? (
        <View style={{ gap: 12 }}>
          <Text style={[styles.section, { marginBottom: 0 }]}>{t('Évolution du prix')}</Text>
          {past.length > 1 ? <ValueCurve values={past} /> : <Text style={styles.muted}>{t('L’évolution de la valeur s’affichera ici au fil des jours.')}</Text>}
        </View>
      ) : null}

      {pc ? (
        <View style={styles.block}>
          <Text style={styles.blockTitle}>
            {site}
            <Text style={styles.blockNote}>{'  · '}{t('maj {date}', { date: new Date(pc.at).toLocaleDateString(locale()) })}</Text>
          </Text>
          <Text style={[styles.muted, { marginBottom: 6 }]}>{pc.name} · {pc.set}</Text>
          {PC_GRADES.filter(([k]) => pc.prices?.[k] != null).map(([k, label]) => (
            <Pressable
              key={k}
              style={({ pressed }) => [styles.priceRow, styles.line, pressed && { opacity: 0.7 }]}
              onPress={() => setGrade(item.key, k)}
              accessibilityRole="button"
              accessibilityState={{ selected: grade === k }}
            >
              <Ionicons name={grade === k ? 'checkmark-circle' : 'ellipse-outline'} size={19} color={grade === k ? colors.text : colors.muted} />
              <Text style={[styles.priceLabel, grade === k && { color: colors.text, fontWeight: '600' }]}>{t(label)}{grade === k ? ' ✓' : ''}</Text>
              <Text style={styles.priceValue}>{formatPrice(pc.prices[k], 'USD')}</Text>
            </Pressable>
          ))}
          <Text style={styles.muted}>{t('Touche une cote pour en faire le prix estimé.')}</Text>
          <Text style={styles.muted}>{grade ? t('Ce prix suit la cote ✓ et se met à jour tout seul une fois par jour.') : t('Prix saisi à la main : il n’est jamais modifié automatiquement.')}</Text>
        </View>
      ) : priceEnabled ? (
        <Button kind="soft" icon="trending-up" label={t('Chercher la cote')} onPress={edit} />
      ) : null}

      {/* Alertes : seulement pour un prix suivi (un prix saisi à la main ne bouge jamais tout seul). */}
      {grade ? (
        <View onLayout={(e) => { alertsAt.current = e.nativeEvent.layout.y; }}>
          <PriceAlerts tcgId="custom" lang={item.lang} setId={item.setId} card={{ id: item.cardId, name: item.name, number: item.number, image: null }} finish={null} finishName={null} unitPrice={item.price} />
        </View>
      ) : null}

      {details.length ? (
        <>
          <Text style={styles.section}>{t('Informations')}</Text>
          <View style={styles.block}>
            {details.map(([label, value], i) => (
              <View key={label} style={[styles.priceRow, i > 0 && styles.line]}>
                <Text style={styles.detailKey}>{label}</Text>
                <Text style={styles.detailValue}>{String(value)}</Text>
              </View>
            ))}
          </View>
        </>
      ) : null}

      <Text style={styles.section}>{t('Acheter, vendre, comparer')}</Text>
      <View style={styles.links}>
        {hobbyLinks(item).map((m) => (
          <Pressable key={m.key} style={({ pressed }) => [styles.link, pressed && { opacity: 0.7 }]} onPress={() => Linking.openURL(m.url)} accessibilityRole="link">
            <Ionicons name={m.icon} size={16} color={colors.text} />
            <Text style={styles.linkText}>{m.label}</Text>
          </Pressable>
        ))}
        {/* Lien demandé par PriceCharting partout où ses cotes sont affichées. */}
        {pc ? (
          <Pressable style={({ pressed }) => [styles.link, pressed && { opacity: 0.7 }]} onPress={() => Linking.openURL(pcUrl(pc.id))} accessibilityRole="link">
            <Text style={styles.linkText}>{t('Voir sur {site}', { site })} ↗</Text>
          </Pressable>
        ) : null}
      </View>
      <Group>
        <Row icon="create-outline" label={t('Modifier la fiche')} onPress={edit} />
        <Row icon="trash-outline" danger label={t('Retirer de ma collection')} onPress={askRemove} />
      </Group>
    </CardPage>
  );
}
