import { useState } from 'react';
import { Stack, useLocalSearchParams } from 'expo-router';
import { Linking, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { getTcg, dataLang, copyLang } from '../../../../../api';
import { useAsync } from '../../../../../lib/useAsync';
import { CARD_LANGS, useGameLang } from '../../../../../lib/cardLang';
import { averagePrice, formatPrice, getUsdToEur, isRecentSet, isShownSource, sourceKeys, sourceLabel as sitesLabel } from '../../../../../lib/prices';
import { useSettings } from '../../../../../lib/settings';
import { fieldLabel, fieldValue, priceLabel, sourceLabel } from '../../../../../lib/labels';
import { colors, radius } from '../../../../../lib/theme';
import { Loading, ErrorView } from '../../../../../components/Status';
import { CollectionEditor, FinishPicker } from '../../../../../components/collection';
import PriceHistory from '../../../../../components/PriceHistory';
import WishButton from '../../../../../components/WishButton';
import PriceAlerts from '../../../../../components/PriceAlerts';
import GradedSection from '../../../../../components/GradedSection';
import CardViewer3D from '../../../../../components/CardViewer3D';
import { useCollection } from '../../../../../lib/collection';
import { baseFinish, currentFinish, defaultFinish, finishLabel, finishName, finishesOf, ownedVersions } from '../../../../../lib/finishes';
import { Ionicons } from '@expo/vector-icons';
import { marketLinks } from '../../../../../lib/marketLinks';
import { locale, t } from '../../../../../lib/i18n';

export default function CardScreen() {
  useSettings(); // réaffiche les prix quand la devise (ou le taux du jour) change
  const { tcg: tcgId, cardId, setId, finish: finishParam, lang: langParam } = useLocalSearchParams();
  const tcg = getTcg(tcgId);
  // Ouverte depuis la collection : langue de l'exemplaire ; sinon la langue des cartes choisie dans l'appli.
  const { cardLang } = useGameLang(tcgId);
  // Langue choisie au dernier moment avec le badge de langue du bloc « Ma collection ».
  const [pickedLang, setPickedLang] = useState(null);
  const chosenLang = pickedLang || langParam || cardLang;
  const lang = dataLang(tcg, chosenLang); // données affichées
  const own = copyLang(tcg, chosenLang); // langue de l'exemplaire (collection, gradées, souhaits)
  const card = useAsync(() => tcg.getCard(cardId, setId || null, lang), [tcg.id, cardId, setId, lang]);
  const fx = useAsync(() => getUsdToEur(), []);
  const { width } = useWindowDimensions();
  const c = card.data;
  // Date de l'extension : marge d'erreur élargie sur les prix si elle est sortie il y a moins de 40 jours.
  const sets = useAsync(() => tcg.getSets(lang), [tcg.id, lang]);
  const set = sets.data?.find((s) => String(s.id) === String(setId || c?.setId));
  // Version choisie (foil, reverse…) : le prix moyen et l'ajout à la collection portent sur elle.
  const [finish, setFinish] = useState(finishParam || null);
  const { items } = useCollection();
  // Versions possédées de cette carte ; celles que plus aucun site ne vend restent proposées et affichées.
  const owned = c ? ownedVersions(c.prices, items.filter((i) => i.tcg === tcg.id && i.cardId === cardId)) : [];
  const orphans = [...new Map(owned.filter((o) => o.missing && o.finish).map((o) => [o.finish, { finish: o.finish, label: (!o.item.grading && o.item.finishName) || finishName(o.finish) }])).values()];
  const asked = c ? currentFinish(c.prices, finish) : null;
  const chosen = !asked ? null : !asked.missing || orphans.some((o) => o.finish === asked.finish) ? asked.finish : null;
  const ownedFinishes = c ? owned.map((o) => o.finish || defaultFinish(finishesOf(c.prices)) || baseFinish(c.prices) || 'normal') : [];
  // Site(s) de prix choisi(s) dans le menu : prix moyen et blocs affichés en dépendent.
  const { priceSource } = useSettings().settings;
  const avg = c && fx.data ? averagePrice(c.prices, fx.data, { recent: isRecentSet(set?.date), finish: chosen, source: priceSource }) : null;
  const several = sourceKeys(priceSource).length > 1;
  const priceTitle = several ? t('Prix moyen') : t('Prix {0}', { 0: sitesLabel(priceSource) });
  // Image en grand (toucher la vignette) : la fiche commence par l'image réduite pour que le prix soit visible d'emblée.
  const [zoom, setZoom] = useState(false);
  const thumbWidth = Math.min((width - 32) * 0.42, 200);

  return (
    <>
      <Stack.Screen options={{ title: c?.name ?? '' }} />
      <ScrollView contentContainerStyle={styles.page}>
        {card.loading && <Loading text={t('Chargement de la carte…')} />}
        {card.error && <ErrorView error={card.error} onRetry={card.retry} />}
        {c && (
          <>
            {/* En-tête : image réduite à gauche (touchée : en grand), nom et prix à droite, visibles sans faire défiler. */}
            <View style={styles.hero}>
              {c.image ? (
                <Pressable onPress={() => setZoom(true)} accessibilityLabel={t('Voir la carte en grand')}>
                  <Image source={c.image} style={[styles.image, { width: thumbWidth }]} contentFit="contain" transition={150} />
                  <View style={styles.zoomHint}>
                    <Ionicons name="expand" size={14} color="#fff" />
                  </View>
                </Pressable>
              ) : null}
              <View style={styles.heroInfo}>
                <Text style={styles.name} numberOfLines={4}>{c.name}</Text>
                {c.subtitle ? <Text style={styles.mutedLeft} numberOfLines={2}>{c.subtitle}</Text> : null}
                <View style={styles.avgBox}>
                  <Text style={styles.avgLabel} numberOfLines={2}>{priceTitle}{chosen ? ` · ${orphans.find((o) => o.finish === chosen)?.label || finishLabel(c.prices, chosen)}` : ''}</Text>
                  {avg ? (
                    <>
                      <Text style={styles.avgValue} adjustsFontSizeToFit numberOfLines={1}>{formatPrice(avg.value, 'EUR')}</Text>
                      {several ? (
                        <Text style={styles.avgSources}>{avg.sources.length > 1 ? t('Moyenne de {sources}', { sources: avg.sources.join(' + ') }) : t('Moyenne de {sources} (une seule source)', { sources: avg.sources.join(' + ') })}</Text>
                      ) : null}
                    </>
                  ) : (
                    <Text style={styles.avgSources}>{fx.loading ? t('Calcul…') : (several ? t('Aucun prix disponible pour cette carte.') : t('Pas de prix {0} pour cette carte.', { 0: sitesLabel(priceSource) }))}</Text>
                  )}
                </View>
              </View>
            </View>
            {avg?.divergent ? (
              <Text style={styles.warning}>
                {t('⚠ Les sites donnent des prix très différents : vérifie la version exacte (édition, version alternative) avant d’acheter ou de vendre.')}
              </Text>
            ) : null}
            {avg?.recent ? (
              <Text style={styles.muted}>{t('Extension sortie il y a moins de 40 jours : les prix bougent encore beaucoup.')}</Text>
            ) : null}

            <FinishPicker prices={c.prices} value={chosen} onChange={setFinish} ownedFinishes={ownedFinishes} extra={orphans} />

            {/* Carte en grand, en 3D (inclinaison au doigt et au téléphone, reflet et effet holographique de la version). */}
            {zoom ? (
              <CardViewer3D
                visible
                onClose={() => setZoom(false)}
                image={c.image}
                tcgId={tcg.id}
                prices={c.prices}
                // Rareté : « rarity » (Pokémon, Magic, Yu-Gi-Oh!) ou « Rarity » (jeux collectés).
                rarity={c.details?.find(([k]) => /^rarity$/i.test(k))?.[1]}
                treatment={c.treatment || c.details?.filter(([k]) => /^(variant|artwork)$/i.test(k)).map(([, v]) => v).join(' ')}
                initialFinish={chosen || defaultFinish(finishesOf(c.prices)) || null}
                // Dos de la carte (selon le jeu, le type, la langue et l'époque) ou sa seconde face.
                card={c}
                lang={lang}
                setDate={set?.date}
              />
            ) : null}

            <PriceHistory tcg={tcg} cardId={cardId} setId={setId || c.setId} lang={lang} usdToEur={fx.data} finish={chosen} prices={c.prices} />

            <CollectionEditor tcgId={tcg.id} lang={own} langs={tcg.englishFallback ? CARD_LANGS : tcg.languages} onLangChange={setPickedLang} setId={setId || c.setId || null} card={{ ...c, id: cardId }} unitPrice={avg?.value ?? null} finish={chosen} onFinishChosen={setFinish} />

            <GradedSection tcgId={tcg.id} lang={own} setId={setId || c.setId || null} card={{ ...c, id: cardId }} finish={chosen} />

            <WishButton tcgId={tcg.id} lang={own} setId={setId || c.setId || null} card={{ ...c, id: cardId }} unitPrice={avg?.value ?? null} />

            <PriceAlerts
              tcgId={tcg.id} lang={own} setId={setId || c.setId || null} card={{ ...c, id: cardId }}
              finish={chosen ?? null} finishName={chosen ? finishLabel(c.prices, chosen) : null} unitPrice={avg?.value ?? null}
            />

            {c.prices.filter((p) => !p.versions && isShownSource(p, priceSource)).map((p) => (
              <View key={sourceLabel(p)} style={styles.block}>
                <Text style={styles.blockTitle}>
                  {sourceLabel(p)}
                  {p.updated ? <Text style={styles.muted}>{'  · '}{t('maj {date}', { date: new Date(p.updated).toLocaleDateString(locale()) })}</Text> : null}
                </Text>
                {p.items.filter((i) => i.value != null).map((i, idx) => (
                  <View key={idx} style={styles.priceRow}>
                    <Text style={styles.priceLabel}>{priceLabel(i)}</Text>
                    <Text style={styles.priceValue}>{formatPrice(i.value, i.currency)}</Text>
                  </View>
                ))}
              </View>
            ))}

            {c.versions?.length ? (
              <>
                <Text style={styles.section}>{t('Autres versions de cette carte')}</Text>
                <View style={styles.block}>
                  {c.versions.map((v) => (
                    <Pressable key={v.url} style={styles.versionRow} onPress={() => Linking.openURL(v.url)}>
                      <Image source={v.image} style={styles.versionImage} contentFit="contain" />
                      <Text style={styles.versionLabel}>{v.label}</Text>
                      <Text style={styles.priceValue}>
                        {v.price ? formatPrice(v.price.value * (fx.data || 1), fx.data ? 'EUR' : v.price.currency) : '—'}
                      </Text>
                    </Pressable>
                  ))}
                  <Text style={styles.mutedLeft}>{t('Prix TCGplayer (marché). Touche une version pour la voir.')}</Text>
                </View>
              </>
            ) : null}

            <Text style={styles.section}>{t('Informations')}</Text>
            <View style={styles.block}>
              {c.details.map(([key, value]) => (
                <View key={key} style={styles.detailRow}>
                  <Text style={styles.detailKey}>{fieldLabel(key)}</Text>
                  <Text style={styles.detailValue}>{String(fieldValue(key, value))}</Text>
                </View>
              ))}
            </View>


            <Text style={styles.section}>{t('Acheter, vendre, comparer')}</Text>
            <View style={styles.marketRow}>
              {marketLinks(tcg.id, c, lang).map((m) => (
                <Pressable key={m.key} style={styles.marketBtn} onPress={() => Linking.openURL(m.url)}>
                  <Ionicons name={m.icon} size={18} color={colors.accent} />
                  <Text style={styles.marketText}>{m.label}</Text>
                </Pressable>
              ))}
            </View>
            <View style={styles.links}>
              {c.links.map((l) => (
                <Pressable key={l.label} style={styles.link} onPress={() => Linking.openURL(l.url)}>
                  <Text style={styles.linkText}>{t('Voir sur {site}', { site: l.label })} ↗</Text>
                </Pressable>
              ))}
            </View>
            <Text style={styles.footer}>
              {t('Prix indicatifs (toutes langues confondues chez Cardmarket), à vérifier sur les places de marché. Taux USD→EUR du jour : {rate}.', { rate: fx.data?.toFixed(3) ?? '…' })}
            </Text>
          </>
        )}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 12, alignItems: 'stretch' },
  hero: { flexDirection: 'row', gap: 14, alignItems: 'flex-start' },
  heroInfo: { flex: 1, gap: 6 },
  image: { aspectRatio: 63 / 88, borderRadius: 8 },
  zoomHint: { position: 'absolute', right: 6, bottom: 6, backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 999, padding: 5 },
  zoomPage: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', alignItems: 'center', justifyContent: 'center', padding: 16 },
  zoomImage: { width: '100%', height: '85%' },
  name: { color: colors.text, fontSize: 20, fontWeight: '800' },
  avgSources: { color: colors.muted, fontSize: 12, textAlign: 'center' },
  muted: { color: colors.muted, fontSize: 13, textAlign: 'center' },
  avgBox: { backgroundColor: colors.surfaceAlt, borderRadius: radius, padding: 12, alignItems: 'center', gap: 2, borderWidth: 1, borderColor: colors.accent, marginTop: 4 },
  avgLabel: { color: colors.muted, fontSize: 11, textTransform: 'uppercase', letterSpacing: 1, textAlign: 'center' },
  avgValue: { color: colors.accent, fontSize: 28, fontWeight: '800' },
  warning: { color: colors.accent, fontSize: 13, textAlign: 'center', marginTop: 6, lineHeight: 18 },
  section: { color: colors.text, fontSize: 18, fontWeight: '700', marginTop: 8 },
  block: { backgroundColor: colors.surface, borderRadius: radius, padding: 14, gap: 6 },
  blockTitle: { color: colors.text, fontWeight: '700', fontSize: 15 },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  priceLabel: { color: colors.muted, flex: 1 },
  priceValue: { color: colors.text, fontWeight: '700' },
  detailRow: { flexDirection: 'row', gap: 12, paddingVertical: 2 },
  versionRow: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 4 },
  versionImage: { width: 36, height: 50, borderRadius: 3 },
  versionLabel: { color: colors.text, flex: 1, fontSize: 13 },
  mutedLeft: { color: colors.muted, fontSize: 12, marginTop: 4 },
  detailKey: { color: colors.muted, width: 130 },
  detailValue: { color: colors.text, flex: 1 },
  marketRow: { gap: 8 },
  marketBtn: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surface, borderRadius: radius, paddingVertical: 12, paddingHorizontal: 14 },
  marketText: { color: colors.text, fontWeight: '600' },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  link: { borderColor: colors.border, borderWidth: 1, borderRadius: 999, paddingVertical: 8, paddingHorizontal: 14 },
  linkText: { color: colors.accent, fontWeight: '600' },
  footer: { color: colors.muted, fontSize: 12, marginTop: 8, marginBottom: 24 },
});
