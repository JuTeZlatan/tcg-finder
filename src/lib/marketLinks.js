import { getLocales } from 'expo-localization';
import { getAppLang, t } from './i18n';

// Sites marchands du pays du téléphone (région du système), sinon de la langue de l'appli : un Allemand arrive sur
// ebay.de, un Italien sur amazon.it, un Britannique sur vinted.co.uk (jamais les sites français pour tous).
const EBAY = {
  FR: 'www.ebay.fr', BE: 'www.befr.ebay.be', LU: 'www.ebay.fr', CH: 'www.ebay.ch', DE: 'www.ebay.de', AT: 'www.ebay.at', IT: 'www.ebay.it',
  ES: 'www.ebay.es', GB: 'www.ebay.co.uk', IE: 'www.ebay.ie', NL: 'www.ebay.nl', PL: 'www.ebay.pl', US: 'www.ebay.com', CA: 'www.ebay.ca',
  AU: 'www.ebay.com.au', HK: 'www.ebay.com.hk', SG: 'www.ebay.com.sg', MY: 'www.ebay.com.my', PH: 'www.ebay.ph',
};
const EBAY_LANG = { fr: 'www.ebay.fr', de: 'www.ebay.de', it: 'www.ebay.it', es: 'www.ebay.es', en: 'www.ebay.com', pt: 'www.ebay.com', zh: 'www.ebay.com' };
const AMAZON = {
  FR: 'www.amazon.fr', BE: 'www.amazon.com.be', LU: 'www.amazon.fr', CH: 'www.amazon.de', DE: 'www.amazon.de', AT: 'www.amazon.de',
  IT: 'www.amazon.it', ES: 'www.amazon.es', PT: 'www.amazon.es', GB: 'www.amazon.co.uk', IE: 'www.amazon.co.uk', NL: 'www.amazon.nl',
  PL: 'www.amazon.pl', SE: 'www.amazon.se', US: 'www.amazon.com', CA: 'www.amazon.ca', MX: 'www.amazon.com.mx', BR: 'www.amazon.com.br',
  AU: 'www.amazon.com.au', JP: 'www.amazon.co.jp', SG: 'www.amazon.sg',
};
const AMAZON_LANG = { fr: 'www.amazon.fr', de: 'www.amazon.de', it: 'www.amazon.it', es: 'www.amazon.es', en: 'www.amazon.com', pt: 'www.amazon.es', zh: 'www.amazon.com' };
const VINTED = {
  FR: 'www.vinted.fr', BE: 'www.vinted.be', LU: 'www.vinted.lu', DE: 'www.vinted.de', AT: 'www.vinted.at', IT: 'www.vinted.it', ES: 'www.vinted.es',
  PT: 'www.vinted.pt', GB: 'www.vinted.co.uk', IE: 'www.vinted.ie', NL: 'www.vinted.nl', PL: 'www.vinted.pl', CZ: 'www.vinted.cz',
  SE: 'www.vinted.se', FI: 'www.vinted.fi', DK: 'www.vinted.dk', GR: 'www.vinted.gr', RO: 'www.vinted.ro', HU: 'www.vinted.hu',
  SK: 'www.vinted.sk', HR: 'www.vinted.hr', LT: 'www.vinted.lt',
};
const VINTED_LANG = { fr: 'www.vinted.fr', de: 'www.vinted.de', it: 'www.vinted.it', es: 'www.vinted.es', pt: 'www.vinted.pt', en: 'www.vinted.co.uk', zh: 'www.vinted.com' };
function region() {
  try {
    return getLocales()[0]?.regionCode?.toUpperCase() || null;
  } catch {
    return null;
  }
}
const site = (byRegion, byLang) => byRegion[region()] || byLang[getAppLang()] || byLang.en;
// q : recherche déjà encodée (encodeURIComponent).
export const ebayUrl = (q, sold = false) => `https://${site(EBAY, EBAY_LANG)}/sch/i.html?_nkw=${q}${sold ? '&LH_Sold=1&LH_Complete=1' : ''}`;
export const vintedUrl = (q) => `https://${site(VINTED, VINTED_LANG)}/catalog?search_text=${q}`;
export const amazonUrl = (q) => `https://${site(AMAZON, AMAZON_LANG)}/s?k=${q}`;
// Liens de recherche eBay / Vinted pour une carte. On ouvre simplement le site (pas de collecte automatique) :
// les pages publiques d'eBay permettent même d'afficher les ventes réussies.
// La recherche = nom de la carte + son numéro, rien d'autre (c'est ce qui donne les meilleurs résultats),
// sans les mentions ajoutées par les sites de prix (« (OP05 Anniversary) », « (Prize Wall) »…).

// « Ariel - On Human Legs », « Kai'Sa - Daughter of the Void (Signature) » → « Ariel On Human Legs », « Kai'Sa Daughter of the Void »
function searchName(name) {
  return String(name || '')
    .replace(/\s*[([].*?[)\]]/g, '') // mentions entre parenthèses ou crochets
    .replace(/\s+[-–—:]\s+/g, ' ') // « Nom - Titre »
    .replace(/[,;!?"«»]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

// Numéro imprimé sur la carte : OP09-119, LOB-FR001, OGN-299, FB11-004, 4/102, 163…
function numberOf(tcgId, card, lang) {
  const detail = (key) => card.details?.find(([k]) => k === key)?.[1];
  if (tcgId === 'yugioh') {
    // Codes anglais chez YGOPRODeck (MP24-EN001) : MP24-FR001, MP24-DE001, MP24-IT001 sur la carte dans ces langues.
    const code = String(detail('codes') || '').split(',')[0].trim();
    return ['fr', 'de', 'it'].includes(lang) ? code.replace(/-EN(\d)/, `-${lang.toUpperCase()}$1`) : code;
  }
  if (tcgId === 'riftbound') {
    // « OGN-299*/298 » → « OGN-299 » ; numéro sans code (« 199/219 », cartes ajoutées depuis TCGplayer) → « OPP-199 ».
    const n = String(card.number || detail('number') || '').split('/')[0].replace('*', '');
    return /^[A-Z]/i.test(n) || !card.setId ? n : `${String(card.setId).replace(/^tcg-/, '')}-${n}`;
  }
  if (tcgId === 'pokemon') {
    // « 4 / 102 » → « 4/102 » (avec les zéros imprimés : « 004/102 » pour les extensions récentes)
    const [n, total] = String(detail('number') || '').split('/').map((s) => s.trim());
    return n && total ? `${n}/${total.padStart(n.length, '0')}` : n;
  }
  return String(card.number || detail('number') || '').split(' ')[0] || null;
}

// `lang` : langue des cartes choisie (le nom de la carte est déjà dans cette langue).
export function marketQuery(tcgId, card, lang) {
  return [searchName(card.name), numberOf(tcgId, card, lang)].filter(Boolean).join(' ');
}

const linksOf = (text) => {
  const q = encodeURIComponent(text);
  return [
    { key: 'ebay', label: t('Annonces eBay'), icon: 'pricetag-outline', url: ebayUrl(q) },
    { key: 'ebay-sold', label: t('Ventes réussies eBay'), icon: 'checkmark-done-outline', url: ebayUrl(q, true) },
    { key: 'vinted', label: t('Annonces Vinted'), icon: 'storefront-outline', url: vintedUrl(q) },
  ];
};
export const marketLinks = (tcgId, card, lang) => linksOf(marketQuery(tcgId, card, lang));

// Carte Hobby (Topps…) : année, série, nom, parallèle, tirage (« /99 ») et numéro.
export function hobbyLinks(item) {
  const c = item.custom || {};
  const run = String(c.serial || '').split('/')[1]?.trim();
  return linksOf([c.year, c.series, item.name, c.parallel, run && `/${run}`, item.number && `#${item.number}`].filter(Boolean).join(' '));
}

// Exemplaire gradé (« PSA 9 », « PCA 8.5 ») : ventes réussies eBay et annonces Vinted pour estimer sa cote
// (aucune base de prix gradés ouverte : PriceCharting et PSA sont réservés aux abonnés).
export function gradedLinks(tcgId, card, lang, company, grade) {
  const q = encodeURIComponent(`${marketQuery(tcgId, card, lang)} ${company} ${grade}`);
  return [
    { key: 'ebay-sold', label: t('Ventes eBay {grade}', { grade: `${company} ${grade}` }), icon: 'checkmark-done-outline', url: ebayUrl(q, true) },
    { key: 'vinted', label: t('Vinted {grade}', { grade: `${company} ${grade}` }), icon: 'storefront-outline', url: vintedUrl(q) },
  ];
}
