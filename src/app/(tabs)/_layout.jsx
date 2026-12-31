import { useEffect } from 'react';
import { useWindowDimensions } from 'react-native';
import { router, Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FONT, useColors } from '../../lib/theme';
import { navHeader } from '../../components/AppHeader';
import ScreenError from '../../components/ScreenError';
import { TAB_PILL, TabIcon } from '../../components/TabIcons';
import { useSettings } from '../../lib/settings';
import { useAsync } from '../../lib/useAsync';
import { daysUntil, loadReleases, releaseIn } from '../../lib/releases';
import { getAppLang, t, takeReopenMenu } from '../../lib/i18n';
import { scheduleReleaseReminders } from '../../lib/notifications';
import { getTcg } from '../../api';

// L'appli s'ouvre sur l'Accueil (premier onglet de la barre). Un écran qui plante est remplacé par un message (aussi dans
// les piles d'écrans des onglets), au lieu de fermer toute l'appli.
export const unstable_settings = { initialRouteName: '(explore)', screenErrorBoundary: ScreenError };

const tabIcon = (name) => function Icon({ color, focused }) {
  return <TabIcon name={name} color={color} focused={focused} />;
};
const BAR = 56; // hauteur de la barre : pastille de l'icône et nom de l'onglet

export default function TabsLayout() {
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  // Juste après un changement de langue, l'appli vient d'être redessinée : on revient sur le profil.
  useEffect(() => {
    if (takeReopenMenu()) router.navigate('/menu');
  }, []);
  // Badge de l'onglet « Sorties » : sorties suivies qui arrivent dans les 7 jours.
  const releases = useAsync(() => loadReleases(), []);
  const followed = new Set(useSettings().settings.followed || []);
  // Rappel à 9 h le jour de sortie de chaque extension suivie (reprogrammé quand la liste change).
  const followedKey = [...followed].sort().join(',');
  useEffect(() => {
    // Nom et date de sortie dans la langue de l'appli (date européenne pour le français…) ; date précise seulement.
    const local = (releases.data || []).map((r) => ({ ...r, ...releaseIn(r, [getAppLang(), 'en']) }));
    const list = local.filter((r) => followedKey.split(',').includes(r.key) && !r.approx && daysUntil(r.date) >= 0);
    scheduleReleaseReminders(list.map((r) => ({ key: r.key, date: r.date, name: r.name, tcgName: getTcg(r.tcg)?.name || '' }))).catch(() => {});
  }, [releases.data, followedKey]);
  const dueSoon = (releases.data || []).filter((r) => followed.has(r.key) && daysUntil(r.date) >= 0 && daysUntil(r.date) <= 7).length;
  return (
    <Tabs
      backBehavior="history" // retour Android : onglet précédent
      screenOptions={{
        header: navHeader,
        tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.border, elevation: 0, height: BAR + insets.bottom },
        tabBarIconStyle: TAB_PILL,
        // Nom d'onglet sur toute la largeur de l'onglet, un peu plus petit sur un écran étroit : « Ma collection » tient en entier.
        tabBarLabelStyle: { fontFamily: FONT, fontSize: Math.min(11, width / 35), fontWeight: '600', marginHorizontal: -5 },
        tabBarAllowFontScaling: false, // cinq onglets : un texte agrandi couperait leurs noms
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.muted,
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      {/* « Accueil », « Ma collection » et « Profil » : en-têtes gérés par la pile d'écrans de l'onglet ; « Scanner » : image plein écran. */}
      <Tabs.Screen name="(explore)" options={{ title: t('Accueil'), headerShown: false, tabBarIcon: tabIcon('home') }} />
      <Tabs.Screen name="(owned)" options={{ title: t('Ma collection'), headerShown: false, tabBarIcon: tabIcon('cards') }} />
      <Tabs.Screen name="scan" options={{ title: t('Scanner'), headerShown: false, tabBarIcon: tabIcon('scan') }} />
      <Tabs.Screen
        name="releases"
        options={{
          title: t('Sorties'),
          headerTitle: t('Prochaines sorties'),
          tabBarIcon: tabIcon('booster'),
          tabBarBadge: dueSoon || undefined,
          tabBarBadgeStyle: { backgroundColor: colors.heart, color: '#fff', end: 3 },
        }}
      />
      <Tabs.Screen name="menu" options={{ title: t('Profil'), headerShown: false, tabBarIcon: tabIcon('profile') }} />
    </Tabs>
  );
}
