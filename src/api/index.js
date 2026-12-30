// Chaque TCG expose la même interface :
//   getSets(lang), getCards(setId, lang), searchCards(query, lang), getCard(cardId, setId, lang)
// - Pokémon, Magic, Yu-Gi-Oh! : API publiques interrogées en direct (plus quelques prix collectés chaque jour).
// - One Piece, Riftbound, Lorcana, Dragon Ball Super : fichiers produits chaque jour par le script de collecte (pipeline/).
// `languages` liste les versions de cartes disponibles ; sinon on retombe sur l'anglais.
// Onglet « personnages » (à côté des extensions) : charactersLabel, getCharacters(lang), getCharacterCards(id, lang).
import pokemon from './pokemon';
import magic from './magic';
import yugioh from './yugioh';
import { createStaticTcg } from './staticTcg';
import { memo, snapshot } from './http';
import { versionsOfCard } from '../lib/masterSet';

// Personnage d'une carte des jeux collectés (null : action, lieu, objet… qui ne représentent pas un personnage).
const typeOf = (c) => String(c.details?.find(([k]) => k === 'type' || k === 'Card Type')?.[1] || '');
const detailOf = (c, key) => String(c.details?.find(([k]) => k === key)?.[1] || '');
// Retire les mentions entre parenthèses, même imbriquées (« Goku Black (Gold Stamped (01)) » → « Goku Black »).
const withoutTags = (name) => String(name).replace(/\s*\(.*$/, '').trim();
const ONE_PIECE_CHARACTER = /^(leader|personnage|character|リーダー|キャラクター)$/i;
// Type « personnage » dans chaque langue des cartes (Charakter en allemand, Personaggio en italien).
const LORCANA_CHARACTER = /^(personnage|character|charakter|personaggio)/i;
const DBS_CHARACTER = /^(z-)?(leader|battle|unison)$/i;
// « SS4 Son Goku, Cross Dimensional… » → « Son Goku » ; « Son Gohan : Future » → « Son Gohan »
const dbsName = (name) => withoutTags(name).split(/\s*(?:[,:]|\/\/)\s*/)[0].replace(/^(SS\d|SSB|SSG|SSR|SS|Super Saiyan( God)?( Blue)?( \d)?)\s+/i, '').trim();

const onepiece = createStaticTcg({
  id: 'onepiece',
  name: 'One Piece',
  tagline: 'One Piece Card Game',
  color: '#D62828',
  // Chinois : site officiel de Taïwan (chinois traditionnel). Coréen et chinois simplifié : pas de liste officielle en ligne.
  languages: ['fr', 'en', 'ja', 'zh'],
  source: { name: 'Bandai, Cardmarket, TCGplayer' },
  characters: {
    label: 'Personnages',
    of: (c) => (ONE_PIECE_CHARACTER.test(typeOf(c)) ? withoutTags(c.name) : null),
    titled: () => true,
    links: { shortNames: true }, // « Ace & Newgate » : Portgas.D.Ace et Edward.Newgate
  },
  note: {
    fr: 'Les cartes françaises existent à partir d’OP-09.',
    ja: 'Prix des versions japonaises : ceux des cartes internationales de même code (les extensions sorties seulement au Japon n’ont pas encore de prix).',
    zh: 'Cartes chinoises (chinois traditionnel, site officiel de Taïwan). Prix : ceux des cartes internationales de même code.',
  },
});
const riftbound = createStaticTcg({
  id: 'riftbound',
  facetNames: { color: 'Domaine' }, // filtres d'une extension (src/components/FilterSheet.jsx)
  name: 'Riftbound',
  tagline: 'League of Legends TCG',
  color: '#0AC8B9',
  // Pas de français officiel pour l'instant (galerie Riot en bêta) : cartes anglaises, sans traduction maison.
  languages: ['en', 'zh'],
  englishFallback: true,
  source: { name: 'Riot Games, Riftcodex, Cardmarket, TCGplayer' },
  // Champions : cartes « Nom - Titre » (noms anglais, aussi pour regrouper les cartes chinoises).
  characters: {
    label: 'Personnages',
    keyLang: 'en',
    // « Sett - Kingpin », « Sett, Brawler » (cartes ajoutées depuis TCGplayer) → « Sett ».
    of: (c) => (c.name.includes(' - ') || /unit|legend|champion/i.test(typeOf(c)) || (!typeOf(c) && c.name.includes(', '))
      ? withoutTags(c.name).split(/ - |, /)[0].trim() || null
      : null),
    // Sort, équipement ou compagnon signature d'un champion (« Lightning Rush », « Tibbers ») : étiquette officielle.
    officialOf: (c) => (/ - |, /.test(c.name) ? [] : detailOf(c, 'Tags').split(', ').filter(Boolean)),
  },
  note: {
    zh: 'Galerie officielle en chinois simplifié. Prix : ceux des cartes internationales de même numéro.',
  },
});
const lorcana = createStaticTcg({
  id: 'lorcana',
  facetNames: { color: 'Encre' },
  name: 'Lorcana',
  tagline: 'Disney Lorcana TCG',
  color: '#3D6FD9',
  // LorcanaJSON : anglais, français, allemand, italien (pas d'espagnol, de japonais ni de chinois).
  languages: ['fr', 'en', 'de', 'it'],
  source: { name: 'LorcanaJSON, Cardmarket, TCGplayer' },
  // Sans type (cartes reprises de TCGplayer, noms anglais) : un personnage s'écrit toujours « Nom - Titre ».
  characters: { label: 'Personnages', of: (c) => (LORCANA_CHARACTER.test(typeOf(c)) || (!typeOf(c) && / - /.test(c.name)) ? withoutTags(c.name.split(' - ')[0]) : null) },
});
const dbsfw = createStaticTcg({
  id: 'dbsfw',
  name: 'Dragon Ball Fusion World',
  tagline: 'Dragon Ball Super Card Game Fusion World',
  color: '#F28C28',
  // Japonais : noms et images du site officiel japonais (prix des cartes anglaises de même code).
  languages: ['en', 'ja'],
  source: { name: 'TCGplayer, Cardmarket' },
  characters: { label: 'Personnages', keyLang: 'en', resolveSuffix: true, titled: () => true, links: { anywhere: true }, of: (c) => (DBS_CHARACTER.test(typeOf(c)) ? dbsName(c.name) || null : null) },
});
const dbsmasters = createStaticTcg({
  id: 'dbsmasters',
  name: 'Dragon Ball Masters',
  tagline: 'Dragon Ball Super Card Game Masters',
  color: '#E0B000',
  languages: ['en'],
  source: { name: 'TCGplayer, Cardmarket' },
  characters: {
    label: 'Personnages',
    resolveSuffix: true,
    titled: () => true,
    links: { anywhere: true },
    of: (c) => (DBS_CHARACTER.test(typeOf(c)) ? dbsName(c.name) || null : null),
    // « Son Goku: GT/Vegeta: GT » (champ officiel) : Son Goku et Vegeta.
    officialOf: (c) => detailOf(c, 'Character').split('/').map(dbsName).filter(Boolean),
  },
});

const swu = createStaticTcg({
  id: 'swu',
  facetNames: { color: 'Aspect' },
  name: 'Star Wars Unlimited',
  tagline: 'Star Wars: Unlimited TCG',
  color: '#3A5BD9',
  // Base officielle : français, anglais, allemand, italien, espagnol (pas de version japonaise, chinoise ni coréenne).
  languages: ['fr', 'en', 'de', 'it', 'es'],
  source: { name: 'Fantasy Flight Games, Cardmarket, TCGplayer' },
  // Leaders et unités « Nom - Titre » (noms anglais, aussi pour regrouper les cartes françaises : Dark Vador = Darth Vader).
  characters: { label: 'Personnages', keyLang: 'en', of: (c) => (/leader|unit/i.test(typeOf(c)) ? withoutTags(c.name.split(' - ')[0]) : null) },
  note: { fr: 'Cartes françaises : noms, textes et images officiels. Prix : ceux des cartes de même numéro.' },
});
const cyberpunk = createStaticTcg({
  id: 'cyberpunk',
  name: 'Cyberpunk',
  tagline: 'Cyberpunk TCG',
  color: '#D6187A',
  // Les cartes françaises existent, mais sans source publique de leurs noms et images : affichage en anglais.
  languages: ['en'],
  englishFallback: true,
  source: { name: 'Cardmarket, TCGplayer' },
  characters: { label: 'Personnages', of: (c) => (/legend|unit/i.test(typeOf(c)) ? withoutTags(c.name.split(' - ')[0]) : null) },
});
const naruto = createStaticTcg({
  id: 'naruto',
  facetNames: { color: 'Groupe' },
  name: 'Naruto Mythos',
  tagline: 'Naruto Mythos TCG',
  color: '#E8590C',
  languages: ['fr', 'en'],
  source: { name: 'Naruto Mythos TCG' },
  characters: { label: 'Personnages', keyLang: 'en', of: (c) => (/character/i.test(typeOf(c)) ? withoutTags(c.name.split(' - ')[0]) : null) },
  note: {
    fr: 'Cartes françaises publiées à partir du set 1. Pas encore de prix : aucune place de marché ne liste ces cartes.',
    en: 'Pas encore de prix : aucune place de marché ne liste ces cartes.',
  },
});

yugioh.note = { fr: 'Textes en français ; les images restent en anglais (pas de source FR).' };
magic.note = {
  fr: 'Nom, texte et image en français sur la fiche quand l’impression française existe.',
  ja: 'Nom, texte et image en japonais sur la fiche quand l’impression existe. Prix : ceux de la version anglaise.',
  zh: 'Nom, texte et image en chinois sur la fiche quand l’impression existe. Prix : ceux de la version anglaise.',
};

export const TCGS = [pokemon, magic, yugioh, onepiece, lorcana, riftbound, dbsfw, dbsmasters, swu, cyberpunk, naruto];

// Master set d'un personnage (Pokémon, héros, planeswalker…) : chaque version (normale, reverse, foil, motifs…) de
// chacune de ses cartes, les mêmes que dans le master set des extensions. Les cartes portent leurs prix.
for (const tcg of TCGS) {
  if (!tcg.getCharacterCards || tcg.getCharacterVersions) continue;
  tcg.getCharacterVersions = memo(async (id, lang) =>
    (await tcg.getCharacterCards(id, lang)).flatMap((c) => versionsOfCard(c, c.prices || [])));
}
// Écrans instantanés même après une fermeture de l'appli : résultat de chaque écran gardé sur le téléphone
// (src/api/http.js → snapshot), recalculé en arrière-plan.
const SCREEN_DATA = ['getSets', 'getCards', 'getVersions', 'getCharacters', 'getCharacterCards', 'getCharacterVersions', 'getCard'];
for (const tcg of TCGS) {
  for (const name of SCREEN_DATA) if (tcg[name]) tcg[name] = snapshot(`${tcg.id}.${name}`, tcg[name]);
}
// Topps (sport, Marvel, Star Wars, Disney…, ex-« Autres ») : sans catalogue, saisies à la main (pré-remplies par le scan), présentes
// seulement dans la collection. Identifiant « custom » gardé : les cartes déjà saisies restent dans la collection.
export const CUSTOM_TCG = { id: 'custom', name: 'Topps', tagline: 'Cartes Topps : sport, Marvel, Star Wars…', color: '#E31837', languages: ['en'] };
export const getTcg = (id) => (id === 'custom' ? CUSTOM_TCG : TCGS.find((t) => t.id === id));
// Jeu ouvert dans une langue : cartes dans cette langue, ou affichées en anglais en attendant une version officielle.
export const hasLang = (tcg, lang) => tcg.languages.includes(lang) || !!tcg.englishFallback;
export const dataLang = (tcg, lang) => (tcg.languages.includes(lang) ? lang : 'en');
// Langue d'un exemplaire de la collection : celle choisie, même quand le jeu n'a pas de données dans cette langue
// (Riftbound, Cyberpunk en français : données anglaises affichées, exemplaire bien rangé en français).
export const copyLang = (tcg, lang) => (hasLang(tcg, lang) ? lang : dataLang(tcg, lang));

// Message affiché sous le sélecteur de langue pour un jeu donné.
export function langNote(tcg, lang) {
  if (!tcg.languages.includes(lang)) {
    return tcg.englishFallback
      ? 'Pas encore de cartes dans cette langue : affichage en anglais, et tes cartes sont ajoutées dans la langue choisie.'
      : 'Pas de version dans cette langue pour ce jeu : cartes affichées en anglais.';
  }
  return tcg.note?.[lang] ?? null;
}
