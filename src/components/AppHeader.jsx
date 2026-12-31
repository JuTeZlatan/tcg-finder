// En-tête des écrans : bouton retour rond, titre, boutons à droite (`headerRight`). Utilisé par les piles d'écrans
// (src/app/…/_layout.jsx) et par les onglets ; les écrans à bandeau illustré ont le leur (<BannerBar>).
import { View } from 'react-native';
import { router, useIsFocused } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './Text';
import { RoundButton } from './ui';
import { t } from '../lib/i18n';
import { themedStyles } from '../lib/theme';

// `children` : à la place du titre.
export default function AppHeader({ title, onBack, right, children }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.bar, { paddingTop: insets.top + 8 }]}>
      {onBack ? <RoundButton icon="chevron-back" onPress={onBack} label={t('Retour')} /> : null}
      {children || <Text style={[styles.title, !onBack && styles.big]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{title}</Text>}
      {right}
    </View>
  );
}

// En-tête d'une pile d'écrans ou des onglets (option `header` de React Navigation).
// (titre donné par l'écran lui-même : vide si l'écran n'a pas pu s'afficher)
export const navHeader = ({ options, back, navigation }) => (
  <AppHeader
    title={typeof options.headerTitle === 'string' ? options.headerTitle : options.title ?? ''}
    onBack={back ? () => navigation.goBack() : undefined}
    right={options.headerRight?.({})}
  />
);

export const goBack = () => (router.canGoBack() ? router.back() : router.navigate('/'));

// Boutons posés sur une illustration, en haut de l'écran ; heure et icônes du téléphone en blanc tant qu'il est affiché.
export function BannerBar({ onBack = goBack, title, right }) {
  const insets = useSafeAreaInsets();
  return (
    <View pointerEvents="box-none" style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16, paddingTop: insets.top + 8 }}>
      <LightStatusBar />
      <RoundButton glass icon="chevron-back" onPress={onBack} label={t('Retour')} />
      <View pointerEvents="none" style={{ flex: 1 }}>{title}</View>
      {right}
    </View>
  );
}

export const LightStatusBar = () => (useIsFocused() ? <StatusBar style="light" /> : null);

const useStyles = themedStyles((colors) => ({
  bar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 10, backgroundColor: colors.bg },
  title: { flex: 1, color: colors.text, fontSize: 21, fontWeight: '700', letterSpacing: -0.5, lineHeight: 44 },
  big: { fontSize: 27, letterSpacing: -0.8 },
}));
