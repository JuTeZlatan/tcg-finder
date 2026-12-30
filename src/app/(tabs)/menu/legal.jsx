// Conditions d'utilisation ou politique de confidentialité (même texte que la page en ligne).
import { ScrollView } from 'react-native';
import { Stack, useLocalSearchParams } from 'expo-router';
import LegalDocument from '../../../components/LegalDocument';
import { t } from '../../../lib/i18n';

export default function LegalScreen() {
  const doc = useLocalSearchParams().doc === 'privacy' ? 'privacy' : 'terms';
  return (
    <>
      <Stack.Screen options={{ title: doc === 'terms' ? t('Conditions d’utilisation') : t('Politique de confidentialité') }} />
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4, paddingBottom: 32 }}>
        <LegalDocument doc={doc} showTitle={false} />
      </ScrollView>
    </>
  );
}
