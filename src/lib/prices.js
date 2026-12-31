// Prix moyen d'une carte : moyenne des prix de référence de chaque source (Cardmarket, TCGplayer…), en euros.
import { getJSON, memo } from '../api/http';
import { pricesForFinish } from './finishes';
import { locale } from './i18n';
import { canUse } from './premium';
import { ageOf } from './age';

// Taux de change du jour (BCE via Frankfurter), redemandé avec les autres données (src/api/http.js › renewData).
// En cas d'échec : dernier taux connu, sinon taux approximatif, et nouvel essai une minute plus tard (jamais un taux
// approximatif gardé pour toute la durée d'ouverture de l'appli).
const RETRY = 60000;
const rate = (url, read, fallback) => {
  const load = memo(async () => {
    const value = read(await getJSON(url));
    if (!value) throw new Error('taux de change');
    last = value;
    return value;
  });
  let last = fallback;
  let failedAt = 0;
  return () => {
    if (ageOf(failedAt) < RETRY) return Promise.resolve(last);
    const p = load();
    return p.settled ? p : p.catch(() => { failedAt = Date.now(); return last; });
  };
};
export const getUsdToEur = rate('https://api.frankfurter.dev/v1/latest?from=USD&to=EUR', (res) => res?.rates?.EUR, 0.9);

export function toEur(value, currency, usdToEur) {
  if (currency === 'EUR') return value;
  if (currency === 'USD') return value * usdToEur;
  return null; // ex. tickets MTGO : pas une monnaie
}

// Extension sortie il y a moins de 40 jours : peu de ventes, les prix varient encore beaucoup d'un site à l'autre.
export const RECENT_DAYS = 40;
export const isRecentSet = (date) => !!date && Date.now() - Date.parse(date) < RECENT_DAYS * 86400000;

// Sites de prix retenus, choisis dans le menu (chaque site s'ajoute ou s'enlève ; au moins un reste) :
// réglage « cardmarket,tcgplayer » (ancien 'both' = Cardmarket + TCGplayer). Réglage global
// (src/lib/settings.js le tient à jour) : toute l'appli calcule ses prix avec les mêmes sites (moyenne s'il y en a plusieurs).
// (PriceCharting n'en fait pas partie : sa cote ne sert qu'aux cartes Topps, voir collection/custom.jsx.)
export const PRICE_SOURCES = { cardmarket: 'Cardmarket', tcgplayer: 'TCGplayer' };
export const DEFAULT_SOURCES = 'cardmarket,tcgplayer';
// Sites réservés aux abonnés (aucun pour l'instant) : voir src/lib/premium.js.
export const canUseSource = (key) => canUse(key);
// Liste des sites d'un réglage, dans l'ordre du menu.
export const sourceKeys = (source) => {
  const parts = String(source || '').split(',');
  const keys = Object.keys(PRICE_SOURCES).filter((k) => parts.includes(k) && canUseSource(k));
  return keys.length ? keys : DEFAULT_SOURCES.split(',');
};
// Ajoute / enlève un site du réglage (le dernier site retenu ne s'enlève pas).
export const toggleSource = (source, key) => {
  const keys = sourceKeys(source);
  const next = keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key];
  return next.length ? Object.keys(PRICE_SOURCES).filter((k) => next.includes(k)).join(',') : keys.join(',');
};
export const sourceLabel = (source) => sourceKeys(source).map((k) => PRICE_SOURCES[k]).join(' + ');
let preferredSource = DEFAULT_SOURCES;
export const setPreferredSource = (source) => {
  preferredSource = sourceKeys(source).join(',');
};
export const getPreferredSource = () => preferredSource;
// Blocs de prix à afficher / utiliser selon les sites retenus (les autres blocs, ex. eBay, restent affichés).
export const isShownSource = (p, source = preferredSource) => {
  const key = Object.keys(PRICE_SOURCES).find((k) => PRICE_SOURCES[k] === p.source);
  return !key || sourceKeys(source).includes(key);
};

// `recent` : marge d'erreur élargie (écart toléré ×6 au lieu de ×2,5 avant de signaler des prix divergents).
// `finish` : version de la carte (foil, reverse…) ; par défaut la version de référence de chaque site.
// `source` : site(s) retenu(s), par défaut le réglage du menu.
export function averagePrice(prices, usdToEur, { recent = false, finish = null, source = preferredSource } = {}) {
  const refs = pricesForFinish(prices, finish)
    .filter((p) => isShownSource(p, source))
    .filter((p) => p.ref?.value)
    .map((p) => ({ source: p.source ?? p.sourceKey, eur: toEur(p.ref.value, p.ref.currency, usdToEur) }))
    .filter((r) => r.eur != null);
  if (!refs.length) return null;
  const avg = refs.reduce((s, r) => s + r.eur, 0) / refs.length;
  const values = refs.map((r) => r.eur);
  // Sites très éloignés (plus de ×2,5) : souvent une version différente (alternative, réédition) ou un marché peu actif.
  const spread = Math.max(...values) / Math.min(...values);
  return { value: avg, sources: refs.map((r) => r.source), divergent: refs.length > 1 && spread > (recent ? 6 : 2.5) && Math.max(...values) >= 1, recent };
}

// Devise d'affichage choisie dans les réglages (euro, dollar ou livre) : tous les prix sont convertis au taux du jour.
// Les valeurs restent enregistrées en euros (collection, prix d'achat) ; seul l'affichage et la saisie changent.
export const CURRENCIES = { EUR: 'Euro (€)', USD: 'Dollar ($)', GBP: 'Livre (£)' };
export const CURRENCY_SYMBOLS = { EUR: '€', USD: '$', GBP: '£' };
let displayCurrency = 'EUR';
let eurRates = { EUR: 1, USD: 1.1, GBP: 0.85 }; // 1 € = …, remplacé par le taux BCE du jour
const getEurRates = rate('https://api.frankfurter.dev/v1/latest?from=EUR&to=USD,GBP',
  (res) => (res?.rates?.USD && res?.rates?.GBP ? { EUR: 1, ...res.rates } : null), eurRates);
export const setDisplayCurrency = (currency) => {
  displayCurrency = CURRENCIES[currency] ? currency : 'EUR';
};
export const getDisplayCurrency = () => displayCurrency;
export async function loadRates() {
  eurRates = await getEurRates();
  return eurRates;
}

// Convertit d'une devise à une autre (via l'euro) ; null pour ce qui n'est pas une monnaie (tickets MTGO).
export function convert(value, from, to = displayCurrency) {
  if (from === to) return value;
  if (!eurRates[from] || !eurRates[to]) return null;
  return (value / eurRates[from]) * eurRates[to];
}
// Saisie d'un prix (achat, carte « Autres ») : tapée dans la devise affichée, enregistrée en euros.
export const toStoredEur = (value) => (value == null ? null : Math.round(convert(value, displayCurrency, 'EUR') * 100) / 100);
export const fromStoredEur = (value) => (value == null ? null : Math.round(convert(value, 'EUR', displayCurrency) * 100) / 100);

const formatters = {};
// `currency` : devise du prix fourni ; il est affiché converti dans la devise choisie.
// `whole` : sans centimes (repères d'un graphique, où « 10 000,00 € » ne tient pas).
export function formatPrice(value, currency, { whole = false } = {}) {
  if (currency === 'TIX') return `${value.toFixed(2)} tix`;
  const converted = convert(value, currency);
  const shown = converted == null ? currency : displayCurrency;
  const id = `${locale()}|${shown}|${whole}`;
  formatters[id] ??= new Intl.NumberFormat(locale(), {
    style: 'currency', currency: shown, currencyDisplay: 'narrowSymbol', ...(whole ? { minimumFractionDigits: 0, maximumFractionDigits: 0 } : {}),
  });
  // Certains moteurs ignorent narrowSymbol en français (« £GB », « $US ») : symbole court forcé.
  return formatters[id].format(converted ?? value).replace(/£GB|GB£/, '£').replace(/\$US|US\$/, '$');
}
