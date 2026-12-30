// Thème de l'appli : clair ou sombre, suivant le téléphone ou le choix fait dans « Profil » (réglage `theme`).
// L'accent est le noir (clair) ou le blanc (sombre) : ce sont les illustrations des cartes qui donnent la couleur.
// - `useColors()` : couleurs du thème affiché ;
// - `themedStyles((colors) => ({ … }))` : feuille de styles des deux thèmes, à lire dans un composant (`useStyles()`).
import { createContext, createElement, useContext, useEffect } from 'react';
import { Appearance, StyleSheet, useColorScheme } from 'react-native';
import * as SystemUI from 'expo-system-ui';
import { useSettings } from './settings';

const light = {
  bg: '#FFFFFF',
  surface: '#F3F3F5', // cartes, champs, boutons ronds
  surfaceAlt: '#E8E8ED', // sur une carte : pistes, boutons, images qui chargent
  raised: '#FFFFFF', // panneaux qui montent du bas
  border: '#E4E4EA',
  text: '#0B0B0D',
  muted: '#67676F',
  accent: '#0B0B0D',
  onAccent: '#FFFFFF',
  danger: '#C42B2F',
  success: '#147A48',
  dangerSoft: '#FBE4E4',
  successSoft: '#DDF3E7',
  backdrop: 'rgba(10,10,14,0.42)',
};
const dark = {
  bg: '#000000',
  surface: '#161619',
  surfaceAlt: '#26262B',
  raised: '#121215',
  border: '#2A2A30',
  text: '#FFFFFF',
  muted: '#9C9CA6',
  accent: '#FFFFFF',
  onAccent: '#0B0B0D',
  danger: '#FF6F72',
  success: '#4ED08F',
  dangerSoft: '#3A1A1C',
  successSoft: '#12321F',
  backdrop: 'rgba(0,0,0,0.62)',
};
// Badge « ×2 » posé sur une carte possédée, cœur, corbeille : mêmes couleurs dans les deux thèmes, texte blanc.
const shared = { owned: '#17824F', heart: '#E5484D' };
const THEMES = { light: { ...light, ...shared }, dark: { ...dark, ...shared } };
export const darkColors = THEMES.dark; // écrans toujours sombres (appareil photo)

export const radius = 18;
export const FONT = 'Instrument Sans';

const ThemeContext = createContext('dark');

// `theme` des réglages : 'auto' (comme le téléphone), 'light' ou 'dark'. Rien n'est affiché avant la lecture des
// réglages (quelques millièmes de seconde, sous l'écran de démarrage) : pas d'éclair blanc en mode sombre.
export function ThemeProvider({ children }) {
  const { settings, loaded } = useSettings();
  const system = useColorScheme();
  const forced = settings.theme === 'light' || settings.theme === 'dark' ? settings.theme : null;
  const mode = forced || (system === 'dark' ? 'dark' : 'light');
  // Parties dessinées par le téléphone (clavier, fenêtres, barres) dans le même thème.
  useEffect(() => {
    if (loaded) Appearance.setColorScheme(forced || 'unspecified');
  }, [loaded, forced]);
  useEffect(() => {
    SystemUI.setBackgroundColorAsync(THEMES[mode].bg).catch(() => {});
  }, [mode]);
  return loaded ? createElement(ThemeContext.Provider, { value: mode }, children) : null;
}

// Partie de l'appli dans un thème donné. `DarkTheme` : toujours sombre (appareil photo, écran de connexion).
export const ThemeScope = ({ mode, children }) => createElement(ThemeContext.Provider, { value: mode }, children);
export const DarkTheme = ({ children }) => createElement(ThemeScope, { mode: 'dark' }, children);

export const useThemeMode = () => useContext(ThemeContext);
export const useColors = () => THEMES[useContext(ThemeContext)];

export function themedStyles(make) {
  const sheets = {};
  return function useStyles() {
    const mode = useContext(ThemeContext);
    sheets[mode] ||= StyleSheet.create(make(THEMES[mode], mode));
    return sheets[mode];
  };
}

// Espace insécable : le « % » ne passe jamais seul à la ligne.
export const percent = (v) => `${Math.round(v * 100)} %`;
