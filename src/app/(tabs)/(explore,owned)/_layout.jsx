// Pile d'écrans des onglets « Explorer » et « Ma collection » : les mêmes écrans (jeu, extension, fiche,
// collection…) servent aux deux onglets, chacun avec sa propre pile. On reste donc dans l'onglet d'où l'on vient,
// et la barre d'onglets reste visible sur tous les écrans.
import { Stack } from 'expo-router';
import { navHeader } from '../../../components/AppHeader';
import { useColors } from '../../../lib/theme';
import { t } from '../../../lib/i18n';

export const unstable_settings = {
  anchor: 'index',
  owned: { anchor: 'collection' },
};

// Écrans à bandeau illustré : leur bouton retour est posé sur l'image (src/components/Banner.jsx).
const BANNERS = ['index', '[tcg]/index', '[tcg]/set/[setId]', '[tcg]/character/[charId]', '[tcg]/card/[cardId]', 'collection/[tcg]/index', 'collection/[tcg]/[setId]'];

export default function TabStack() {
  const colors = useColors();
  return (
    <Stack screenOptions={{ header: navHeader, contentStyle: { backgroundColor: colors.bg } }}>
      {BANNERS.map((name) => <Stack.Screen key={name} name={name} options={{ headerShown: false }} />)}
      <Stack.Screen name="collection" options={{ title: t('Ma collection') }} />
    </Stack>
  );
}
