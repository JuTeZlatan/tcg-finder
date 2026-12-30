// Panneau « Trier et filtrer » d'une extension : tri, cartes possédées / manquantes / recherchées, tranches de prix,
// rareté, type et couleur (seulement ce que le jeu fournit). Les choix s'appliquent tout de suite à la grille derrière.
import { Pressable, View } from 'react-native';
import { Text } from './Text';
import { Button, Chip, Sheet } from './ui';
import { EMPTY_FILTERS, FACETS, PRICE_BANDS, SHOWS, SORTS, activeCount } from '../lib/cardFilters';
import { fieldValue } from '../lib/labels';
import { formatPrice } from '../lib/prices';
import { plural, t } from '../lib/i18n';
import { themedStyles } from '../lib/theme';

export const SORT_LABELS = { number: 'Numéro', priceDesc: 'Prix décroissant', priceAsc: 'Prix croissant', name: 'Nom (A → Z)', rarity: 'Rareté (plus rare d’abord)' };
export const SHOW_LABELS = { all: 'Toutes', owned: 'Possédées', missing: 'Manquantes', wished: 'Recherchées' };
const FACET_LABELS = { rarity: 'Rareté', type: 'Type', color: 'Couleur' };

export const bandLabel = ([, min, max]) => (max === Infinity
  ? t('{min} et plus', { min: formatPrice(min, 'EUR') })
  : min === 0 ? t('Moins de {max}', { max: formatPrice(max, 'EUR') }) : `${formatPrice(min, 'EUR')} – ${formatPrice(max, 'EUR')}`);
export const facetLabel = (facet, value) => t(fieldValue(facet, value));

const toggle = (list, v) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

// `facetNames` : nom de la caractéristique propre au jeu (« Attribut » Yu-Gi-Oh!, « Encre » Lorcana…).
export default function FilterSheet({ visible, onClose, filters, onChange, facetOptions, facetNames, hasPrices, hasRarity, resultCount }) {
  const styles = useStyles();
  const set = (patch) => onChange({ ...filters, ...patch });
  const sorts = SORTS.filter((s) => (s.startsWith('price') ? hasPrices : s === 'rarity' ? hasRarity : true));
  return (
    <Sheet visible={visible} onClose={onClose} scroll footer={<Button label={plural(resultCount, 'Voir {n} carte', 'Voir {n} cartes')} onPress={onClose} />}>
      <View style={styles.head}>
        <Text style={styles.title}>{t('Trier et filtrer')}</Text>
        {activeCount(filters) || filters.sort !== 'number' ? (
          <Pressable onPress={() => onChange(EMPTY_FILTERS)} hitSlop={10} accessibilityRole="button">
            <Text style={styles.reset}>{t('Réinitialiser')}</Text>
          </Pressable>
        ) : null}
      </View>
      <Section title={t('Trier par')}>
        {sorts.map((s) => <Chip key={s} label={t(SORT_LABELS[s])} active={filters.sort === s} onPress={() => set({ sort: s })} />)}
      </Section>
      <Section title={t('Afficher')}>
        {SHOWS.map((s) => <Chip key={s} label={t(SHOW_LABELS[s])} active={filters.show === s} onPress={() => set({ show: s })} />)}
      </Section>
      {hasPrices ? (
        <Section title={t('Prix')}>
          {PRICE_BANDS.map((b) => <Chip key={b[0]} label={bandLabel(b)} active={filters.bands.includes(b[0])} onPress={() => set({ bands: toggle(filters.bands, b[0]) })} />)}
        </Section>
      ) : null}
      {FACETS.filter((f) => facetOptions[f]?.length).map((f) => (
        <Section key={f} title={t(facetNames?.[f] || FACET_LABELS[f])}>
          {facetOptions[f].map(({ value, count }) => (
            <Chip key={value} label={`${facetLabel(f, value)} · ${count}`} active={filters[f].includes(value)} onPress={() => set({ [f]: toggle(filters[f], value) })} />
          ))}
        </Section>
      ))}
    </Sheet>
  );
}

function Section({ title, children }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 9 }}>
      <Text style={styles.section}>{title}</Text>
      <View style={styles.chips}>{children}</View>
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { color: colors.text, fontSize: 21, fontWeight: '700', letterSpacing: -0.5, flexShrink: 1 },
  reset: { color: colors.muted, fontWeight: '600' },
  section: { color: colors.muted, fontSize: 13.5, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
}));
