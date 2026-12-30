import { useEffect } from 'react';
import { router, Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { FONT, useColors } from '../../lib/theme';
import { navHeader } from '../../components/AppHeader';
import { useSettings } from '../../lib/settings';
import { useAsync } from '../../lib/useAsync';
import { daysUntil, loadReleases, releaseIn } from '../../lib/releases';
import { getAppLang, t, takeReopenMenu } from '../../lib/i18n';
import { scheduleReleaseReminders } from '../../lib/notifications';
import { getTcg } from '../../api';

// L'appli s'ouvre sur l'Accueil (premier onglet de la barre).
export const unstable_settings = { initialRouteName: '(explore)' };

// Icône pleine pour l'onglet affiché, au trait pour les autres.
const tabIcon = (name) => function TabIcon({ color, focused }) {
  return <Ionicons name={focused ? name : `${name}-outline`} color={color} size={23} />;
};

export default function TabsLayout() {
  const colors = useColors();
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
        tabBarStyle: { backgroundColor: colors.bg, borderTopColor: colors.border, elevation: 0 },
        tabBarLabelStyle: { fontFamily: FONT, fontSize: 11, fontWeight: '600' },
        tabBarAllowFontScaling: false, // cinq onglets : un texte agrandi couperait leurs noms
        tabBarActiveTintColor: colors.text,
        tabBarInactiveTintColor: colors.muted,
        sceneStyle: { backgroundColor: colors.bg },
      }}
    >
      {/* « Accueil », « Ma collection » et « Profil » : en-têtes gérés par la pile d'écrans de l'onglet ; « Scanner » : image plein écran. */}
      <Tabs.Screen name="(explore)" options={{ title: t('Accueil'), headerShown: false, tabBarIcon: tabIcon('home') }} />
      <Tabs.Screen name="(owned)" options={{ title: t('Ma collection'), headerShown: false, tabBarIcon: tabIcon('albums') }} />
      <Tabs.Screen name="scan" options={{ title: t('Scanner'), headerShown: false, tabBarIcon: tabIcon('scan') }} />
      <Tabs.Screen
        name="releases"
        options={{
          title: t('Sorties'),
          headerTitle: t('Prochaines sorties'),
          tabBarIcon: tabIcon('calendar'),
          tabBarBadge: dueSoon || undefined,
          tabBarBadgeStyle: { backgroundColor: colors.heart, color: '#fff' },
        }}
      />
      <Tabs.Screen name="menu" options={{ title: t('Profil'), headerShown: false, tabBarIcon: tabIcon('person') }} />
    </Tabs>
  );
}
