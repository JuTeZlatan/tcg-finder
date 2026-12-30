import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider, initialWindowMetrics } from 'react-native-safe-area-context';
import { CardLangProvider } from '../lib/cardLang';
import { CollectionProvider } from '../lib/collection';
import { I18nProvider } from '../lib/i18n';
import { SettingsProvider } from '../lib/settings';
import { SyncProvider } from '../lib/sync';
import { ThemeProvider, useColors, useThemeMode } from '../lib/theme';
import Watchers from '../components/Watchers';
import WelcomeGate from '../components/WelcomeGate';
// Déclare la tâche de fond des alertes de prix (doit être chargée au démarrage, hors composant).
import '../lib/backgroundTasks';

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      {/* Marges de l'écran connues dès la première image (sinon tout se décale juste après l'ouverture). */}
      <SafeAreaProvider initialMetrics={initialWindowMetrics}>
        <I18nProvider>
          {(appLang) => (
            <CardLangProvider>
              <CollectionProvider>
                <SettingsProvider>
                  <ThemeProvider>
                    <SyncProvider>
                      <Watchers />
                      <Screens appLang={appLang} />
                      {/* Écran d'accueil et de connexion, par-dessus l'appli tant qu'aucun compte n'est connecté */}
                      <WelcomeGate />
                    </SyncProvider>
                  </ThemeProvider>
                </SettingsProvider>
              </CollectionProvider>
            </CardLangProvider>
          )}
        </I18nProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

// Changement de langue : les écrans sont redessinés (key), les données restent chargées.
function Screens({ appLang }) {
  const colors = useColors();
  return (
    <>
      <StatusBar style={useThemeMode() === 'dark' ? 'light' : 'dark'} />
      <Stack key={appLang} screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />
    </>
  );
}
