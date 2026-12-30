// Onglet « Profil » : profil et compte, réglages, textes légaux.
import { Stack } from 'expo-router';
import { navHeader } from '../../../components/AppHeader';
import { useColors } from '../../../lib/theme';
import { t } from '../../../lib/i18n';

export const unstable_settings = { anchor: 'index' };

export default function ProfileStack() {
  const colors = useColors();
  return (
    <Stack screenOptions={{ header: navHeader, contentStyle: { backgroundColor: colors.bg } }}>
      <Stack.Screen name="index" options={{ title: t('Profil'), headerShown: false }} />
      <Stack.Screen name="settings" options={{ title: t('Réglages') }} />
    </Stack>
  );
}
