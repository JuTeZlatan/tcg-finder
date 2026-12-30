// Onglet « Sorties » : calendrier des extensions de tous les jeux (6 prochains mois et 30 derniers jours).
// Filtres par jeu ou « Mes jeux » (ceux de la collection), sorties suivies (étoile) en tête, accès direct à
// l'extension quand ses cartes sont déjà dans l'appli, recherches de précommande.
import { useMemo, useRef, useState } from 'react';
import { router, useScrollToTop } from 'expo-router';
import { ActivityIndicator, Linking, Pressable, ScrollView, View } from 'react-native';
import { Text } from '../../components/Text';
import { Button, Chip, ChipRow } from '../../components/ui';
import { Image } from '../../components/RemoteImage';
import { Ionicons } from '@expo/vector-icons';
import { TCGS, getTcg } from '../../api';
import { GAME_ICONS } from '../../lib/gameIcons';
import { PHOTO_BLEND, PHOTO_TILE, isProductPhoto } from '../../lib/productPhoto';
import { useAsync } from '../../lib/useAsync';
import { useCollection } from '../../lib/collection';
import { useSettings } from '../../lib/settings';
import { useCardLang } from '../../lib/cardLang';
import { askNotificationPermission } from '../../lib/notifications';
import { SOON_DAYS, countdown, daysUntil, findSetForRelease, loadReleases, localizedReleaseNames, releaseIn, releaseLinks } from '../../lib/releases';
import { radius, themedStyles, useColors } from '../../lib/theme';
import { getAppLang, locale, t } from '../../lib/i18n';

const MONTH = (date) => new Date(`${date}T12:00:00`).toLocaleDateString(locale(), { month: 'long', year: 'numeric' });
const FULL_DATE = (date) => new Date(`${date}T12:00:00`).toLocaleDateString(locale(), { weekday: 'long', day: 'numeric', month: 'long' });

// Date encore approximative (« Début 2027 », « Fin 2026 ») : rangée à la fin de la période annoncée, après les sorties
// datées de cette période (et non au 1er janvier, avant toutes celles de janvier).
const APPROX_END = [[/d[ée]but/i, '-03-31'], [/printemps/i, '-06-20'], [/mi-|milieu/i, '-06-30'], [/[ée]t[ée]/i, '-09-22'], [/automne/i, '-12-20'], [/fin/i, '-12-31']];
function sortKey(r) {
  if (!r.approx) return r.date;
  const year = String(r.approx).match(/(19|20)\d{2}/)?.[0] || r.date.slice(0, 4);
  const end = APPROX_END.find(([re]) => re.test(r.approx))?.[1];
  return end ? `${year}${end}~` : `${r.date}~`;
}

export default function ReleasesScreen() {
  const styles = useStyles();
  const colors = useColors();
  const data = useAsync(() => loadReleases(), []);
  const { items } = useCollection();
  const { settings, update } = useSettings();
  const followed = useMemo(() => new Set(settings.followed || []), [settings.followed]);
  const [filter, setFilter] = useState('all'); // 'all' | 'mine' | id d'un jeu
  const [showRecent, setShowRecent] = useState(false);
  const [open, setOpen] = useState(null); // clé de la sortie dépliée
  const scrollRef = useRef(null);
  useScrollToTop(scrollRef);

  const myGames = useMemo(() => new Set(items.map((i) => i.tcg)), [items]);
  // Nom dans la langue des cartes quand l'extension existe dans cette langue, sinon nom anglais.
  const { cardLang } = useCardLang();
  const names = useAsync(() => localizedReleaseNames(data.data || [], cardLang), [data.data, cardLang]);
  // Nom officiel et date dans la langue de l'appli (sinon des cartes, sinon anglais) ; à défaut de nom officiel
  // collecté, celui de l'extension déjà dans l'appli.
  const appLang = getAppLang();
  const all = useMemo(
    () => (data.data || [])
      .map((r) => {
        const own = releaseIn(r, [appLang, cardLang, 'en']);
        return { ...r, name: (own.translated ? own.name : names.data?.get(r.key)) || own.name, date: own.date, days: daysUntil(own.date) };
      })
      .sort((a, b) => sortKey(a).localeCompare(sortKey(b))),
    [data.data, names.data, appLang, cardLang],
  );
  const visible = all.filter((r) => (filter === 'all' ? true : filter === 'mine' ? myGames.has(r.tcg) : r.tcg === filter));
  const upcoming = visible.filter((r) => r.days >= 0);
  const recent = visible.filter((r) => r.days < 0).reverse();
  const mine = upcoming.filter((r) => followed.has(r.key));
  const soon = upcoming.filter((r) => !r.approx && r.days <= SOON_DAYS).length;
  const gamesWithReleases = TCGS.filter((tg) => all.some((r) => r.tcg === tg.id && r.days >= 0));

  // Frise : sorties à venir regroupées par mois (les sorties suivies sont déjà en tête de page).
  const months = [];
  for (const r of upcoming) {
    if (followed.has(r.key)) continue;
    const m = r.approx ? t(r.approx) : MONTH(r.date); // date encore approximative (« Début 2027 ») : rubrique à part
    if (!months.length || months[months.length - 1].month !== m) months.push({ month: m, list: [] });
    months[months.length - 1].list.push(r);
  }

  const toggleFollow = (key) => {
    const next = new Set(followed);
    if (next.has(key)) next.delete(key);
    else {
      next.add(key);
      askNotificationPermission(); // pour le rappel du jour de sortie
    }
    // Ne garde que les sorties encore listées (les anciennes disparaissent d'elles-mêmes).
    update({ followed: [...next].filter((k) => all.some((r) => r.key === k)) });
  };

  const row = (r) => (
    <ReleaseRow
      key={r.key}
      release={r}
      followed={followed.has(r.key)}
      expanded={open === r.key}
      onToggle={() => setOpen(open === r.key ? null : r.key)}
      onFollow={() => toggleFollow(r.key)}
    />
  );

  return (
    <ScrollView ref={scrollRef} contentContainerStyle={styles.page}>
      {data.loading ? <ActivityIndicator color={colors.accent} /> : null}

      {/* En bref */}
      <View style={styles.stats}>
        <Stat value={upcoming.length} label={t('à venir')} />
        <Stat value={soon} label={t('dans 2 semaines')} />
        <Stat value={mine.length} label={t('suivies')} />
      </View>

      {/* Filtres */}
      <ChipRow>
        <Chip label={t('Tous')} active={filter === 'all'} onPress={() => setFilter('all')} />
        {myGames.size ? (
          <Chip label={t('Mes jeux')} active={filter === 'mine'} onPress={() => setFilter('mine')}>
            <Ionicons name="albums" size={15} color={filter === 'mine' ? colors.onAccent : colors.text} />
          </Chip>
        ) : null}
        {gamesWithReleases.map((tg) => (
          <Chip key={tg.id} label={tg.name} active={filter === tg.id} onPress={() => setFilter(tg.id)}>
            <Image source={GAME_ICONS[tg.id]} style={styles.chipIcon} contentFit="contain" cachePolicy="memory" />
          </Chip>
        ))}
      </ChipRow>

      {mine.length ? (
        <View style={{ gap: 2 }}>
          <Text style={styles.section}>{t('Mes sorties suivies')}</Text>
          {mine.map(row)}
        </View>
      ) : null}

      {months.map(({ month, list }) => (
        <View key={month} style={{ gap: 2 }}>
          <Text style={styles.section}>{month.charAt(0).toUpperCase() + month.slice(1)}</Text>
          {list.map(row)}
        </View>
      ))}
      {!data.loading && !upcoming.length ? <Text style={styles.hint}>{t('Aucune sortie annoncée pour ce filtre.')}</Text> : null}

      {recent.length ? (
        <View style={{ gap: 2 }}>
          <Pressable style={styles.recentHead} onPress={() => setShowRecent((v) => !v)}>
            <Text style={styles.section}>{t('Sorties récentes ({n})', { n: recent.length })}</Text>
            <Ionicons name={showRecent ? 'chevron-up' : 'chevron-down'} size={18} color={colors.muted} />
          </Pressable>
          {showRecent ? recent.map(row) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

function ReleaseRow({ release: r, followed, expanded, onToggle, onFollow }) {
  const styles = useStyles();
  const colors = useColors();
  const tcg = getTcg(r.tcg);
  const { cardLang } = useCardLang();
  const isSoon = !r.approx && r.days >= 0 && r.days <= SOON_DAYS;
  const [imageFailed, setImageFailed] = useState(false); // visuel introuvable : icône du jeu
  const photo = !imageFailed && isProductPhoto(r.image);
  // Extension déjà dans l'appli ? (cherchée seulement quand la sortie est dépliée)
  const set = useAsync(() => (expanded ? findSetForRelease(r, cardLang) : Promise.resolve(null)), [r.key, expanded, cardLang]);

  return (
    <View style={[styles.card, expanded && styles.cardOpen]}>
      <Pressable style={styles.cardMain} onPress={onToggle}>
        <View style={[styles.visual, photo && PHOTO_TILE]}>
          {r.image && !imageFailed ? (
            <Image source={r.image} style={[styles.visualImg, photo && PHOTO_BLEND]} contentFit="contain" tintColor={r.imageTint ? '#fff' : undefined} onError={() => setImageFailed(true)} />
          ) : (
            <Image source={GAME_ICONS[r.tcg]} cachePolicy="memory" style={styles.visualIcon} contentFit="contain" />
          )}
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <View style={styles.gameLine}>
            <Image source={GAME_ICONS[r.tcg]} cachePolicy="memory" style={styles.gameIcon} contentFit="contain" />
            <Text style={styles.game}>{tcg?.name}{r.code ? ` · ${r.code}` : ''}{r.region === 'JP' ? ` · ${t('Japon')}` : ''}</Text>
          </View>
          <Text style={styles.name} numberOfLines={2}>{r.name}</Text>
          <Text style={[styles.when, isSoon && styles.whenSoon, r.days === 0 && styles.today]}>
            {r.approx ? t('Date annoncée : {when}', { when: t(r.approx).toLowerCase() }) : `${countdown(r.days)} · ${FULL_DATE(r.date)}`}
          </Text>
        </View>
        <Pressable onPress={onFollow} hitSlop={10} accessibilityLabel={followed ? t('Ne plus suivre') : t('Suivre cette sortie')}>
          <Ionicons name={followed ? 'star' : 'star-outline'} size={23} color={followed ? colors.text : colors.muted} />
        </Pressable>
      </Pressable>

      {expanded ? (
        <View style={styles.details}>
          {set.loading ? <ActivityIndicator color={colors.accent} /> : set.data ? (
            <Button
              icon="albums-outline"
              label={t('Voir les cartes de l’extension')}
              onPress={() => router.navigate({ pathname: '/(tabs)/(explore)/[tcg]/set/[setId]', params: { tcg: set.data.tcg, setId: set.data.setId, name: set.data.name } })}
            />
          ) : (
            <Text style={styles.hint}>{t('Les cartes ne sont pas encore publiées : elles apparaîtront ici dès que les sources les mettront en ligne.')}</Text>
          )}
          <Text style={styles.label}>{r.days >= 0 ? t('Précommander / comparer') : t('Acheter / comparer')}</Text>
          <View style={styles.linkRow}>
            {releaseLinks(r).map((l) => (
              <Pressable key={l.key} style={styles.link} onPress={() => Linking.openURL(l.url)}>
                <Text style={styles.linkText}>{l.label} ↗</Text>
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

function Stat({ value, label }) {
  const styles = useStyles();
  return (
    <View style={styles.stat}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel} numberOfLines={2}>{label}</Text>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  page: { padding: 16, paddingTop: 4, gap: 20, paddingBottom: 32 },
  stats: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, backgroundColor: colors.surface, borderRadius: radius, padding: 14, gap: 1 },
  statValue: { color: colors.text, fontSize: 27, fontWeight: '700', letterSpacing: -0.8 },
  statLabel: { color: colors.muted, fontSize: 12.5 },
  chipIcon: { width: 17, height: 17, borderRadius: 4 },
  section: { color: colors.text, fontSize: 19, fontWeight: '700', letterSpacing: -0.4, marginBottom: 4 },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  recentHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  card: { borderRadius: radius },
  cardOpen: { backgroundColor: colors.surface, marginHorizontal: -8, paddingHorizontal: 8, marginVertical: 4 },
  cardMain: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 9 },
  visual: { width: 84, height: 62, borderRadius: 13, backgroundColor: '#1C1B22', alignItems: 'center', justifyContent: 'center', overflow: 'hidden' }, // logos clairs : fond sombre dans les deux thèmes
  visualImg: { width: '88%', height: '86%' },
  visualIcon: { width: 36, height: 36 },
  gameLine: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  gameIcon: { width: 14, height: 14, borderRadius: 3 },
  game: { flexShrink: 1, color: colors.muted, fontSize: 12.5, fontWeight: '600' },
  name: { color: colors.text, fontSize: 15.5, fontWeight: '600' },
  when: { color: colors.muted, fontSize: 12.5 },
  whenSoon: { color: colors.text, fontWeight: '600' },
  today: { color: colors.success },
  details: { borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 14, paddingBottom: 14, gap: 12 },
  label: { color: colors.muted, fontSize: 13, fontWeight: '600' },
  linkRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  link: { minHeight: 40, justifyContent: 'center', borderRadius: 20, paddingHorizontal: 15, backgroundColor: colors.surfaceAlt },
  linkText: { color: colors.text, fontWeight: '600', fontSize: 14 },
}));
