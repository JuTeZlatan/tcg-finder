// Langue des cartes (FR / EN / DE / IT / ES / JA / ZH / KO) : version des cartes affichées, pas la langue de l'interface.
// Mémorisée sur le téléphone. Chaque jeu ne propose que les langues dans lesquelles il publie ses cartes.
import { createContext, createElement, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getLocales } from 'expo-localization';

export const CARD_LANGS = ['fr', 'en', 'de', 'it', 'es', 'ja', 'zh', 'ko'];
export const LANG_NAMES = {
  fr: 'Français', en: 'Anglais', de: 'Allemand', it: 'Italien', es: 'Espagnol', ja: 'Japonais', zh: 'Chinois', ko: 'Coréen',
};
// Nom de chaque langue dans cette langue même (choix de la langue des cartes dans le menu), quelle que soit la langue de
// l'appli.
export const LANG_ENDONYMS = {
  fr: 'Français', en: 'English', de: 'Deutsch', it: 'Italiano', es: 'Español', ja: '日本語', zh: '中文', ko: '한국어',
};
const STORAGE_KEY = 'cardLang';

const CardLangContext = createContext(null);

export function CardLangProvider({ children }) {
  // Par défaut : la langue du téléphone si des cartes existent dans cette langue, sinon l'anglais (cartes internationales :
  // un téléphone en portugais, néerlandais, polonais… n'arrive plus sur les cartes françaises).
  const [cardLang, setState] = useState(() => (CARD_LANGS.includes(getLocales()[0]?.languageCode) ? getLocales()[0].languageCode : 'en'));

  useEffect(() => {
    AsyncStorage.getItem(STORAGE_KEY)
      .then((saved) => CARD_LANGS.includes(saved) && setState(saved))
      .catch(() => {});
  }, []);

  // Langue choisie à l'intérieur d'un jeu (onglets « Cartes en » de son écran) : ne vaut que pour ce jeu et ne change pas
  // le réglage de base ; un nouveau réglage de base la remplace.
  const [gameLangs, setGameLangs] = useState({});
  const setCardLang = (lang) => {
    setState(lang);
    setGameLangs({});
    AsyncStorage.setItem(STORAGE_KEY, lang).catch(() => {});
  };
  const setGameLang = (tcgId, lang) => setGameLangs((g) => ({ ...g, [tcgId]: lang }));

  return createElement(CardLangContext.Provider, { value: { cardLang, setCardLang, gameLangs, setGameLang } }, children);
}

// Réglage de base (Réglages, accueil d'Explorer).
export const useCardLang = () => useContext(CardLangContext);
// Langue des cartes dans l'écran d'un jeu (et ses extensions, personnages, fiches) : celle choisie dans ce jeu, sinon le
// réglage de base. `setCardLang` ne change que ce jeu ; `baseLang` : le réglage de base.
export function useGameLang(tcgId) {
  const { cardLang, gameLangs, setGameLang } = useContext(CardLangContext);
  return { cardLang: gameLangs[tcgId] ?? cardLang, baseLang: cardLang, setCardLang: (lang) => setGameLang(tcgId, lang) };
}
