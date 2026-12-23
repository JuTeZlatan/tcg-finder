// Prix d'une carte Pokémon (lignes Cardmarket, TCGplayer et versions vendues à part), partagés par l'appli
// (src/api/pokemon.js) et la collecte quotidienne (historique des prix de chaque version, pipeline/pokemon.mjs).
import { cardmarketRef } from '../lib/priceRef.js';
import { defaultFinish } from '../lib/finishCore.js';

const num = (v) => {
  const n = typeof v === 'string' ? parseFloat(v) : v;
  return Number.isFinite(n) && n > 0 ? n : null;
};

// Clés Cardmarket de TCGdex → [clé de prix, variante]
const CM_KEYS = {
  trend: ['trend'], avg: ['avg'], low: ['low'], avg7: ['avg7'], avg30: ['avg30'],
  'trend-holo': ['trend', 'holo'], 'avg-holo': ['avg', 'holo'], 'low-holo': ['low', 'holo'],
  'avg7-holo': ['avg7', 'holo'], 'avg30-holo': ['avg30', 'holo'],
};
export const TCP_VARIANTS = {
  normal: 'normal', holofoil: 'holo', 'reverse-holofoil': 'reverse', '1st-edition': 'firstEdition',
  '1st-edition-holofoil': 'firstEditionHolo', unlimited: 'unlimited', 'unlimited-holofoil': 'unlimitedHolo',
};

// Versions vendues à part, à choisir à l'ajout comme les autres versions (chacune est une carte à collectionner).
// Un produit peut regrouper plusieurs tirages (Shadowless : 1re édition et Unlimited) : une version par tirage,
// au prix du marché, sinon de l'annonce la moins chère (1re édition rarement vendue).
const PRINTING_NAMES = { '1st Edition Holofoil': '1re édition', '1st Edition': '1re édition', 'Unlimited Holofoil': 'Unlimited', Unlimited: 'Unlimited', 'Reverse Holofoil': 'Reverse' };
export function versionsBlock(list) {
  const items = (list || []).flatMap(([productId, label, entries]) => {
    const priced = entries.filter(([, m, low]) => num(m) || num(low));
    // Version qui vient de sortir, sans prix encore : proposée quand même (prix « — »), jamais cachée.
    if (!priced.length) return [{ label: 'market', variant: `v${productId}`, name: label, value: null, currency: 'USD' }];
    return priced.map(([sub, market, low]) => ({
      label: num(market) ? 'market' : 'low',
      variant: priced.length > 1 ? `v${productId}-${sub}` : `v${productId}`,
      name: priced.length > 1 ? `${label} · ${PRINTING_NAMES[sub] || sub}` : label,
      value: num(market) || num(low),
      currency: 'USD',
    }));
  });
  return items.length ? [{ source: 'TCGplayer', versions: true, items }] : [];
}

export const variantOf = (subType) => {
  const k = String(subType).toLowerCase().replace(/ /g, '-');
  return TCP_VARIANTS[k] || k;
};

// `variants` : versions de la carte selon TCGdex (normal, reverse, holo…).
export function prices(pricing, collected, variants) {
  const out = [];
  const tp = pricing?.tcgplayer;
  let tpItems = [];
  let tpUpdated = tp?.updated;
  let tpUrl = null;
  if (tp) {
    for (const [key, p] of Object.entries(tp)) {
      if (!p || typeof p !== 'object') continue;
      const variant = TCP_VARIANTS[key] || key;
      if (num(p.marketPrice)) tpItems.push({ label: 'market', variant, value: num(p.marketPrice), currency: tp.unit || 'USD' });
      if (num(p.lowPrice)) tpItems.push({ label: 'low', variant, value: num(p.lowPrice), currency: tp.unit || 'USD' });
    }
  }
  // TCGdex sans prix TCGplayer : prix collectés chaque jour (TCGCSV).
  if (!tpItems.some((i) => i.label === 'market') && collected) {
    const [productId, entries] = collected;
    tpItems = [];
    for (const [sub, market, low] of entries) {
      const variant = variantOf(sub);
      if (num(market)) tpItems.push({ label: 'market', variant, value: num(market), currency: 'USD' });
      if (num(low)) tpItems.push({ label: 'low', variant, value: num(low), currency: 'USD' });
    }
    tpUpdated = null;
    tpUrl = `https://www.tcgplayer.com/product/${productId}`;
  }
  // Prix de référence : celui de la version proposée par défaut sur la fiche (src/lib/finishCore.js, même règle) —
  // la normale, sinon le tirage courant (Unlimited) plutôt que la 1re édition, sinon la holo — et jamais celui d'une
  // autre version vendue aussi (reverse d'une carte holo…). Sans vente récente de celle-ci : première version vendue.
  const tpVariant = defaultFinish([...new Set(tpItems.map((i) => i.variant))].sort((a, b) => (a === 'holo' ? -1 : b === 'holo' ? 1 : 0)));
  const tpMain = tpItems.find((i) => i.label === 'market' && i.variant === tpVariant) || tpItems.find((i) => i.label === 'market');
  // Carte uniquement en version holo chez TCGplayer : on compare avec le prix holo de Cardmarket.
  const foilOnly = tpItems.length > 0 && !tpItems.some((i) => i.variant === 'normal');

  const cm = pricing?.cardmarket;
  if (cm) {
    // Champs « -holo » de Cardmarket : version reverse de la carte. Les autres : la version principale
    // (holo si la carte n'existe pas en normale chez TCGplayer), pour comparer les mêmes versions entre sites.
    const items = Object.entries(CM_KEYS)
      .map(([k, [label, variant]]) => ({ label, variant: variant ? 'reverse' : foilOnly ? 'holo' : undefined, value: num(cm[k]), currency: cm.unit || 'EUR' }))
      .filter((i) => i.value)
      // Carte sans version reverse (Full Art, secrètes…) : les champs « -holo » de Cardmarket n'ont pas de sens.
      .filter((i) => !(i.variant === 'reverse' && variants?.reverse === false && !tpItems.some((t) => t.variant === 'reverse')));
    // Référence : les champs principaux (les champs « -holo » sont la reverse chez Pokémon, jamais la carte elle-même).
    const ref = cardmarketRef(cm);
    if (items.length) out.push({ source: 'Cardmarket', updated: cm.updated, items, ref: ref && { value: ref, currency: cm.unit || 'EUR' } });
  }
  if (tpItems.length) {
    out.push({ source: 'TCGplayer', updated: tpUpdated, items: tpItems, ref: tpMain && { value: tpMain.value, currency: 'USD' }, url: tpUrl });
  }
  return out;
}

