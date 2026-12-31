// Affiché à la place d'un écran qui a planté : la barre d'onglets et le reste de l'appli continuent de marcher
// (`screenErrorBoundary` dans src/app/(tabs)/_layout.jsx).
import { StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { Button } from './ui';
import { t } from '../lib/i18n';
import { useColors } from '../lib/theme';

export default function ScreenError({ retry }) {
  const colors = useColors();
  return (
    <View style={[styles.page, { backgroundColor: colors.bg }]}>
      <Ionicons name="refresh-circle-outline" size={52} color={colors.muted} />
      <Text style={[styles.title, { color: colors.text }]}>{t('Cette page a rencontré un problème')}</Text>
      <Text style={[styles.text, { color: colors.muted }]}>{t('Tes cartes sont toujours là. Réessaie, ou reviens à l’accueil.')}</Text>
      <Button icon="refresh" label={t('Réessayer')} onPress={() => retry()} style={styles.button} />
      <Button kind="soft" label={t('Accueil')} onPress={() => { router.navigate('/(tabs)/(explore)'); retry(); }} style={styles.button} />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 12 },
  title: { fontSize: 20, fontWeight: '700', textAlign: 'center' },
  text: { fontSize: 15, lineHeight: 21, textAlign: 'center', marginBottom: 6 },
  button: { alignSelf: 'stretch' },
});
