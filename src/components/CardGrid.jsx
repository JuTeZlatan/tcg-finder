import { useMemo, useState } from 'react';
import { router } from 'expo-router';
import { Animated, Pressable, View, useWindowDimensions } from 'react-native';
import { Text } from './Text';
import CardImage from './CardImage';
import BannerScreen, { BannerProgress } from './Banner';
import { Chip, ChipRow, LineTabs, RoundButton, SearchField } from './ui';
import FilterSheet, { SHOW_LABELS, SORT_LABELS, bandLabel, facetLabel } from './FilterSheet';
import { useAsync } from '../lib/useAsync';
import { themedStyles } from '../lib/theme';
import { Loading, ErrorView } from './Status';
import { QuickAdd } from './collection';
import { copyLang } from '../api';
import { useGameLang } from '../lib/cardLang';
import { useCollection } from '../lib/collection';
import { useSettings } from '../lib/settings';
import { copiesOfVersion } from '../lib/masterSet';
import { wishKey } from '../lib/wishlist';
import { averagePrice, formatPrice, getUsdToEur } from '../lib/prices';
import { EMPTY_FILTERS, FACETS, PRICE_BANDS, activeCount, applyFilters, facetValues, rarityRanks, totalOf } from '../lib/cardFilters';
import { plural, shareText, t } from '../lib/i18n';
import { setLabel } from '../lib/setNames';

const GAP = 10;
const PADDING = 16;

// `headerExtra` : contenu ajouté en tête (ex. choix Simplifié / Master set). Les cartes portant `finish` / `label`
// sont des versions précises (master set) : le « + » ajoute directement cette version.
// Tris et filtres (src/lib/cardFilters.js) : prix moyen, rareté, type, couleur, possédées / manquantes / recherchées ;
// le tri choisi est gardé pour les autres extensions (réglage gridSort), comme le nombre de cartes par ligne.
// setNames : Map code → nom d'extension (recherche) : le nom s'affiche sous la carte à la place du code.
// `title` : écran à bandeau (extension, personnage), illustré par la carte la plus chère, avec l'avancement ;
// sinon (recherche) l'en-tête habituel reste au-dessus.
export default function CardGrid({ tcg, lang, load, deps, setId, headerExtra, setNames, title }) {
  const styles = useStyles();
  const cards = useAsync(load, deps);
  // « + » : exemplaire dans la langue choisie, même si les données affichées sont anglaises (Riftbound en français).
  const own = copyLang(tcg, useGameLang(tcg.id).cardLang);
  const [filter, setFilter] = useState('');
  const { settings, update } = useSettings();
  // Tri : celui des réglages (lus parfois après le premier affichage) tant qu'on n'en choisit pas un autre ici.
  const [picked, setFilters] = useState(EMPTY_FILTERS);
  const chosen = { ...picked, sort: picked.sortPicked ? picked.sort : settings.gridSort || 'number' };
  const changeFilters = (next) => {
    // Tri inchangé dans le panneau : on garde celui choisi (même s'il est impossible dans cette extension).
    const kept = next.sort === filters.sort ? { ...next, sort: chosen.sort } : next;
    setFilters({ ...kept, sortPicked: true });
    if (kept.sort !== (settings.gridSort || 'number')) update({ gridSort: kept.sort }, { fromSync: true });
  };
  const [sheet, setSheet] = useState(false);
  const fx = useAsync(() => getUsdToEur(), []);
  const { items } = useCollection();
  const wishlist = settings.wishlist;
  const { width } = useWindowDimensions();
  const wide = settings.gridColumns === 2;
  const columns = (wide ? 2 : 3) + (width > 700 ? 2 : 0);
  const tileWidth = (width - PADDING * 2 - GAP * (columns - 1)) / columns;

  // Exemplaires possédés de chaque carte, dans la langue où l'on collectionne.
  const ownedIndex = useMemo(() => {
    const m = new Map();
    for (const i of items) {
      if (i.tcg !== tcg.id || i.lang !== own) continue;
      m.set(i.cardId, [...(m.get(i.cardId) || []), i]);
    }
    return m;
  }, [items, tcg.id, own]);

  const rows = useMemo(() => (cards.data || []).map((c) => ({
    card: c,
    facets: c.facets,
    price: fx.data && c.prices?.length ? averagePrice(c.prices, fx.data, { finish: c.finish ?? null })?.value ?? null : null,
    owned: ('label' in c ? copiesOfVersion(c, ownedIndex.get(c.id) || []) : ownedIndex.get(c.id) || []).reduce((n, i) => n + i.qty, 0),
    wished: !!wishlist?.[wishKey(tcg.id, own, c.id)],
  })), [cards.data, fx.data, ownedIndex, wishlist, tcg.id, own]);
  const ranks = useMemo(() => rarityRanks(rows), [rows]);
  const facetOptions = useMemo(() => Object.fromEntries(FACETS.map((f) => [f, facetValues(rows, f, ranks)])), [rows, ranks]);
  const hasPrices = rows.some((r) => r.price != null);
  // Tri gardé d'une autre extension mais impossible ici (pas de prix, pas de rareté) : par numéro.
  const sortAvailable = chosen.sort.startsWith('price') ? hasPrices : chosen.sort === 'rarity' ? facetOptions.rarity.length > 0 : true;
  const sort = sortAvailable ? chosen.sort : 'number';
  const filters = { ...chosen, sort };
  const shownRows = applyFilters(rows, filters, filter, ranks); // mémorisé par le React Compiler

  // Filtres actifs (hors « possédées / manquantes », déjà visibles) : retirables d'un toucher sous la recherche.
  const activeChips = [
    filters.sort !== 'number' && { key: 'sort', label: t(SORT_LABELS[filters.sort]), clear: { sort: 'number' } },
    filters.show === 'wished' && { key: 'show', label: t(SHOW_LABELS.wished), clear: { show: 'all' } },
    ...filters.bands.map((b) => ({ key: `b${b}`, label: bandLabel(PRICE_BANDS.find(([k]) => k === b)), clear: { bands: filters.bands.filter((x) => x !== b) } })),
    ...FACETS.flatMap((f) => filters[f].map((v) => ({ key: `${f}${v}`, label: facetLabel(f, v), clear: { [f]: filters[f].filter((x) => x !== v) } }))),
  ].filter(Boolean);
  const count = activeCount(filters);
  const highlighted = count > 0 || filters.sort !== 'number';
  const total = totalOf(shownRows);

  const open = (c) =>
    router.push({ pathname: '/[tcg]/card/[cardId]', params: { tcg: tcg.id, cardId: c.id, setId: c.setId ?? setId ?? '', finish: c.finish ?? '' } });

  // Chiffres du bandeau : cartes de la liste possédées, avancement et valeur (toutes les cartes, sans les filtres).
  const best = useMemo(() => rows.reduce((b, r) => (r.card.image && (!b || (r.price ?? 0) > (b.price ?? 0)) ? r : b), null), [rows]);
  const have = rows.filter((r) => r.owned > 0);
  const haveValue = have.reduce((n, r) => n + (r.price ?? 0) * r.owned, 0);

  const buttons = (glass) => (
    <RoundButton glass={glass} icon={wide ? 'grid-outline' : 'square-outline'} onPress={() => update({ gridColumns: wide ? 3 : 2 })} label={wide ? t('Petites images') : t('Grandes images')} />
  );
  // Recherche, onglets et filtres : toujours visibles pendant qu'on fait défiler les cartes.
  const controls = (
    <>
      {headerExtra}
      <View style={styles.searchRow}>
        <SearchField style={{ flex: 1 }} placeholder={t('Filtrer par nom ou numéro…')} value={filter} onChangeText={setFilter} />
        <RoundButton icon="options-outline" size={48} active={highlighted} badge={count || null} onPress={() => setSheet(true)} label={t('Trier et filtrer')} />
        {title ? null : buttons(false)}
      </View>
      {/* Accès direct : toutes / possédées / manquantes (le reste dans le panneau). */}
      <LineTabs
        options={['all', 'owned', 'missing'].map((k) => [k, t(SHOW_LABELS[k])])}
        value={filters.show}
        onChange={(show) => changeFilters({ ...filters, show })}
        right={cards.data ? (
          <Text style={styles.count} numberOfLines={2}>
            {plural(shownRows.length, '{n} carte', '{n} cartes')}{hasPrices && total > 0 ? `\n${formatPrice(total, 'EUR', { whole: total >= 1000 })}` : ''}
          </Text>
        ) : null}
      />
      {activeChips.length ? (
        <ChipRow>
          {activeChips.map((c) => <Chip key={c.key} label={c.label} active onPress={() => changeFilters({ ...filters, ...c.clear })} onRemove />)}
        </ChipRow>
      ) : null}
    </>
  );

  const list = ({ top = 0, ...props } = {}) => (
    <Animated.FlatList
      key={columns}
      {...props}
      data={shownRows}
      numColumns={columns}
      keyExtractor={(r, i) => `${r.card.id}-${r.card.finish || ''}-${i}`}
      contentContainerStyle={{ padding: PADDING, paddingTop: top + 6, gap: GAP + 4 }}
      columnWrapperStyle={{ gap: GAP }}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      initialNumToRender={18}
      maxToRenderPerBatch={12}
      windowSize={15}
      ListHeaderComponent={!cards.data || !cards.data.length ? (
        <View>
          {cards.loading && <Loading text={t('Chargement des cartes…')} />}
          {cards.error && <ErrorView error={cards.error} onRetry={cards.retry} />}
          {cards.data && !cards.data.length && <Text style={styles.count}>{t('Aucune carte trouvée.')}</Text>}
        </View>
      ) : null}
      renderItem={({ item: { card: c, price } }) => (
        <Pressable style={({ pressed }) => [{ width: tileWidth }, pressed && { opacity: 0.7 }]} onPress={() => open(c)}>
          <View style={[styles.imgBox, { borderRadius: tileWidth * 0.05 }]}>
            {c.image ? (
              <CardImage source={c.image} style={styles.img} contentFit="cover" recyclingKey={`${c.id}-${c.finish || ''}`} transition={100} />
            ) : (
              <Text style={styles.noImg}>{t('Pas d’image')}</Text>
            )}
            <QuickAdd tcgId={tcg.id} lang={own} setId={c.setId ?? setId} card={c} version={'label' in c ? { finish: c.finish, label: c.label } : null} />
          </View>
          <Text style={[styles.name, wide && styles.nameWide]} numberOfLines={1}>{c.name}</Text>
          {c.label ? <Text style={styles.version} numberOfLines={2}>{c.label}</Text> : null}
          <Text style={styles.meta} numberOfLines={1}>
            {[c.number && `#${c.number}`, setLabel(c, setNames)].filter(Boolean).join(' · ')}
          </Text>
          {price != null ? <Text style={[styles.price, wide && styles.nameWide]} numberOfLines={1}>{formatPrice(price, 'EUR')}</Text> : null}
        </Pressable>
      )}
    />
  );

  return (
    <View style={{ flex: 1 }}>
      {title ? (
        <BannerScreen image={best?.card.image} tcgId={tcg.id} color={tcg.color} title={title} right={buttons(true)} controls={controls} render={list} listKey={columns}>
          <BannerProgress
            value={rows.length ? have.length / rows.length : null}
            text={rows.length ? [
              t('{owned}/{total} cartes · {pct}', { owned: have.length, total: rows.length, pct: shareText(have.length / rows.length) }),
              haveValue > 0 ? formatPrice(haveValue, 'EUR') : null,
            ].filter(Boolean).join(' · ') : null}
          />
        </BannerScreen>
      ) : (
        <>
          <View style={styles.fixed}>{controls}</View>
          {list({ style: { flex: 1 } })}
        </>
      )}
      <FilterSheet
        visible={sheet}
        onClose={() => setSheet(false)}
        filters={filters}
        onChange={changeFilters}
        facetOptions={facetOptions}
        facetNames={tcg.facetNames}
        hasPrices={hasPrices}
        hasRarity={facetOptions.rarity.length > 0}
        resultCount={shownRows.length}
      />
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  fixed: { paddingHorizontal: PADDING, paddingTop: 2, paddingBottom: 8, gap: 10, backgroundColor: colors.bg },
  count: { color: colors.muted, fontSize: 12.5, lineHeight: 16, fontWeight: '500', textAlign: 'right' },
  searchRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  imgBox: { aspectRatio: 63 / 88, backgroundColor: colors.surfaceAlt, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  img: { width: '100%', height: '100%' },
  noImg: { color: colors.muted, fontSize: 11 },
  name: { color: colors.text, fontSize: 12.5, fontWeight: '600', marginTop: 6 },
  nameWide: { fontSize: 14.5 },
  meta: { color: colors.muted, fontSize: 11.5 },
  version: { color: colors.text, fontSize: 11.5, fontWeight: '500' },
  price: { color: colors.text, fontSize: 12.5, fontWeight: '700', marginTop: 1 },
}));
