// Recherche dans tous les jeux à la fois (barre de l'accueil « Explorer ») : chaque jeu est interrogé en parallèle
// dans la langue des cartes choisie (en anglais pour les jeux qui n'existent pas dans cette langue) ;
// les résultats arrivent jeu par jeu, avec « Tout voir » vers la recherche du jeu.
import { useEffect, useState } from 'react';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Image } from '../../../components/RemoteImage';
import CardImage from '../../../components/CardImage';
import { Ionicons } from '@expo/vector-icons';
import { TCGS, copyLang, dataLang } from '../../../api';
import { useCardLang } from '../../../lib/cardLang';
import { GAME_ICONS } from '../../../lib/gameIcons';
import { colors, radius } from '../../../lib/theme';
import { errorText } from '../../../lib/errors';
import { plural, t } from '../../../lib/i18n';
import { setLabel, setNameMap } from '../../../lib/setNames';
import { halfWidth } from '../../../lib/pcMatch';

const PREVIEW = 12;
const GAP = 10;

export default function GlobalSearchScreen() {
  const { q } = useLocalSearchParams();
  const { cardLang } = useCardLang();
  // Résultats en grille de 3 colonnes (et non plus en bande à faire défiler de côté).
  const tileWidth = Math.floor((useWindowDimensions().width - 32 - GAP * 2) / 3);
  const [query, setQuery] = useState(String(q || ''));
  // Nouvelle recherche ouverte sur le même écran (lien, autre recherche) : le champ suit.
  const [shownQ, setShownQ] = useState(q);
  if (q !== shownQ) {
    setShownQ(q);
    setQuery(String(q || ''));
  }
  // Résultats de la recherche en cours : clé (texte + langue) et, par jeu, { cards } ou { error } dès qu'ils arrivent.
  const [tries, setTries] = useState(0);
  const key = `${String(q || '').trim()}|${cardLang}|${tries}`;
  const [state, setState] = useState({ key: null, byGame: {} });
  const results = state.key === key ? state.byGame : {};

  useEffect(() => {
    const text = halfWidth(q || '').trim(); // « 025／198 » (clavier chinois) → « 025/198 »
    if (!text) return undefined;
    let cancelled = false;
    const done = (id, res) => !cancelled && setState((s) => ({ key, byGame: { ...(s.key === key ? s.byGame : {}), [id]: res } }));
    for (const g of TCGS) {
      const lang = dataLang(g, cardLang);
      // Noms des extensions (déjà en mémoire le plus souvent) : affichés sous les cartes à la place des codes.
      const names = g.getSets ? Promise.resolve().then(() => g.getSets(lang)).then(setNameMap, () => null) : Promise.resolve(null);
      Promise.all([g.searchCards(text, lang), names])
        .then(([cards, setNames]) => done(g.id, { cards: cards || [], setNames }))
        .catch((error) => done(g.id, { error }));
    }
    return () => {
      cancelled = true;
    };
  }, [q, cardLang, key]);

  const submit = () => query.trim() && router.setParams({ q: query.trim() });
  const pending = !!String(q || '').trim() && TCGS.some((g) => !results[g.id]);
  const found = TCGS.filter((g) => results[g.id]?.cards?.length);
  // Jeux dont la recherche a échoué (pas de réseau, site en panne) : signalés, jamais « aucune carte trouvée ».
  const failed = pending ? [] : TCGS.filter((g) => results[g.id]?.error);
  const total = found.reduce((n, g) => n + results[g.id].cards.length, 0);

  return (
    <>
      <Stack.Screen options={{ title: t('Recherche') }} />
      {/* La barre de recherche reste fixée en haut pendant le défilement */}
      <View style={styles.fixed}>
        <View style={styles.searchRow}>
          <TextInput
            style={styles.input}
            value={query}
            onChangeText={setQuery}
            onSubmitEditing={submit}
            returnKeyType="search"
            placeholder={t('Chercher une carte dans tous les jeux…')}
            placeholderTextColor={colors.muted}
            autoFocus={!q}
          />
          <Pressable style={styles.button} onPress={submit}>
            <Ionicons name="search" size={20} color="#1A1A1A" />
          </Pressable>
        </View>
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {q && (found.length || failed.length < TCGS.length) ? (
          <Text style={styles.muted}>
            {pending ? t('Recherche en cours…') : found.length ? plural(total, '{n} carte trouvée', '{n} cartes trouvées') : t('Aucune carte trouvée.')}
          </Text>
        ) : null}
        {pending ? <ActivityIndicator color={colors.accent} /> : null}
        {failed.length ? (
          <View style={styles.error}>
            <Text style={styles.errorText}>
              {failed.length === TCGS.length
                ? t('Impossible de charger les données : {error}', { error: errorText(results[failed[0].id].error) })
                : t('Recherche impossible dans {games} : {error}', { games: failed.map((g) => g.name).join(', '), error: errorText(results[failed[0].id].error) })}
            </Text>
            <Pressable hitSlop={8} onPress={() => setTries((n) => n + 1)}>
              <Text style={styles.link}>{t('Réessayer')}</Text>
            </Pressable>
          </View>
        ) : null}
  
        {found.map((g) => {
          const cards = results[g.id].cards;
          // Langue de l'exemplaire : celle des cartes choisie (une carte française de Riftbound reste française même si
          // ses données ne viennent qu'en anglais).
          const lang = copyLang(g, cardLang);
          return (
            <View key={g.id} style={styles.section}>
              <View style={styles.sectionHead}>
                <Image source={GAME_ICONS[g.id]} cachePolicy="memory" style={styles.gameIcon} contentFit="contain" />
                <Text style={styles.sectionTitle}>{g.name}</Text>
                <Text style={styles.muted}>{cards.length}</Text>
                <View style={{ flex: 1 }} />
                {cards.length > PREVIEW ? (
                  <Pressable hitSlop={8} onPress={() => router.push({ pathname: '/[tcg]/search', params: { tcg: g.id, q } })}>
                    <Text style={styles.link}>{t('Tout voir')}</Text>
                  </Pressable>
                ) : null}
              </View>
              <View style={styles.grid}>
                {cards.slice(0, PREVIEW).map((c, i) => (
                  <Pressable
                    key={`${c.id}-${i}`}
                    style={({ pressed }) => [styles.card, { width: tileWidth }, pressed && { opacity: 0.7 }]}
                    onPress={() => router.push({ pathname: '/[tcg]/card/[cardId]', params: { tcg: g.id, cardId: c.id, setId: c.setId ?? '', lang } })}
                  >
                    <View style={styles.imgBox}>
                      {c.image ? <CardImage source={c.image} style={{ width: '100%', height: '100%' }} contentFit="cover" recyclingKey={c.id} /> : <Text style={styles.noImg}>{t('Pas d’image')}</Text>}
                    </View>
                    <Text style={styles.name} numberOfLines={2}>{c.name}</Text>
                    {c.number || c.subtitle ? <Text style={styles.muted} numberOfLines={1}>{[c.number && `#${c.number}`, setLabel(c, results[g.id].setNames)].filter(Boolean).join(' · ')}</Text> : null}
                  </Pressable>
                ))}
              </View>
              {cards.length > PREVIEW ? (
                <Pressable style={styles.more} onPress={() => router.push({ pathname: '/[tcg]/search', params: { tcg: g.id, q } })}>
                  <Text style={styles.link}>{t('Voir les {n} cartes', { n: cards.length })}</Text>
                </Pressable>
              ) : null}
            </View>
          );
        })}
      </ScrollView>
    </>
  );
}

const styles = StyleSheet.create({
  error: { backgroundColor: '#3A1D22', borderRadius: 10, padding: 12, gap: 8 },
  errorText: { color: colors.danger },
  page: { padding: 16, paddingTop: 4, gap: 14, paddingBottom: 32 },
  fixed: { padding: 16, paddingBottom: 10, backgroundColor: colors.bg },
  searchRow: { flexDirection: 'row', gap: 8 },
  input: { flex: 1, backgroundColor: colors.surface, color: colors.text, borderRadius: radius, paddingHorizontal: 14, paddingVertical: 12, borderWidth: 1, borderColor: colors.border, fontSize: 16 },
  button: { backgroundColor: colors.accent, borderRadius: radius, paddingHorizontal: 16, justifyContent: 'center' },
  muted: { color: colors.muted, fontSize: 13 },
  section: { gap: 8 },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  gameIcon: { width: 24, height: 24, borderRadius: 6 },
  sectionTitle: { color: colors.text, fontSize: 17, fontWeight: '700' },
  link: { color: colors.accent, fontWeight: '700' },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GAP },
  more: { alignItems: 'center', paddingVertical: 10, borderRadius: radius, backgroundColor: colors.surface },
  card: { gap: 3 },
  imgBox: { width: '100%', aspectRatio: 63 / 88, borderRadius: 8, overflow: 'hidden', backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  noImg: { color: colors.muted, fontSize: 11, textAlign: 'center' },
  name: { color: colors.text, fontSize: 12, fontWeight: '600' },
});
