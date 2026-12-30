// Profil : avatar et pseudo, compte (sauvegarde en ligne), apparence, réglages, langue, textes légaux, effacement.
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, TextInput } from '../../../components/Text';
import { LightStatusBar } from '../../../components/AppHeader';
import { Ambient } from '../../../components/CardArt';
import KeyboardSpace from '../../../components/KeyboardSpace';
import AccountSection, { DataActions } from '../../../components/AccountSection';
import Avatar from '../../../components/Avatar';
import { Group, Row, Segmented, Sheet } from '../../../components/ui';
import { useSettings } from '../../../lib/settings';
import { summarize, useCollection } from '../../../lib/collection';
import { GAME_ICONS } from '../../../lib/gameIcons';
import { SHOWCASE } from '../../../lib/showcase';
import { formatPrice } from '../../../lib/prices';
import { APP_LANGS, plural, t, useI18n } from '../../../lib/i18n';
import { themedStyles } from '../../../lib/theme';
import { useScrolled } from '../../../lib/useScrolled';

// La photo d'avatar est copiée dans l'espace de l'appli (le cache peut être vidé par le système).
async function keepAvatar(uri) {
  const dir = new Directory(Paths.document, 'profile');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const dest = new File(dir, `avatar-${Date.now()}.jpg`);
  await new File(uri).copy(dest, { overwrite: true });
  return dest.uri;
}

export default function ProfileScreen() {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { settings, update } = useSettings();
  const { appLang, setAppLang } = useI18n();
  const { items } = useCollection();
  const total = useMemo(() => summarize(items), [items]);
  const best = useMemo(() => items.reduce((b, i) => (i.image && (i.price ?? 0) > (b?.price ?? -1) ? i : b), null), [items]);
  const [sheet, setSheet] = useState(null); // null, 'avatar' ou 'language'
  const close = () => setSheet(null);
  const { scrolled, onScroll } = useScrolled(200);

  const setAvatar = (avatar) => {
    update({ avatar });
    close();
  };
  const pickPhoto = async (camera) => {
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return;
    const options = { quality: 0.7, allowsEditing: true, aspect: [1, 1] };
    const res = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync({ ...options, mediaTypes: 'images' });
    if (res.canceled) return;
    const uri = await keepAvatar(res.assets[0].uri).catch(() => res.assets[0].uri);
    setAvatar({ type: 'photo', uri });
  };

  return (
    <KeyboardSpace>
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" onScroll={onScroll} scrollEventThrottle={32}>
      {scrolled ? null : <LightStatusBar />}
      <Ambient source={best?.image || SHOWCASE.pokemon.image} width={width} height={insets.top + 296} fade={0.26} />
      <View style={[styles.head, { paddingTop: insets.top + 26 }]}>
        <Pressable onPress={() => setSheet('avatar')} accessibilityRole="button" accessibilityLabel={t('Changer d’avatar')}>
          <Avatar glass avatar={settings.avatar} pseudo={settings.pseudo} size={88} />
          <View style={styles.edit}><Ionicons name="camera" size={15} color="#0B0B0D" /></View>
        </Pressable>
        <TextInput
          style={styles.pseudo}
          value={settings.pseudo}
          onChangeText={(pseudo) => update({ pseudo })}
          placeholder={t('Ton pseudo')}
          placeholderTextColor="rgba(255,255,255,0.75)"
          maxLength={24}
        />
        <Text style={styles.total}>{plural(total.cards, '{n} carte', '{n} cartes')} · {formatPrice(total.value, 'EUR')}</Text>
      </View>

      <Text style={styles.title}>{t('Compte')}</Text>
      <AccountSection />

      <Text style={styles.title}>{t('Apparence')}</Text>
      <Segmented
        options={[['auto', t('Auto'), 'phone-portrait-outline'], ['light', t('Clair'), 'sunny-outline'], ['dark', t('Sombre'), 'moon-outline']]}
        value={settings.theme}
        onChange={(theme) => update({ theme })}
      />

      <Group>
        <Row icon="options-outline" label={t('Réglages')} onPress={() => router.push('/menu/settings')} />
        <Row icon="language-outline" label={t('Langue')} value={APP_LANGS[appLang]} onPress={() => setSheet('language')} />
        <Row icon="document-text-outline" label={t('Conditions d’utilisation')} onPress={() => router.push('/menu/legal?doc=terms')} />
        <Row icon="shield-checkmark-outline" label={t('Politique de confidentialité')} onPress={() => router.push('/menu/legal?doc=privacy')} />
      </Group>
      {/* Tout effacer (téléphone et compte en ligne) ; supprimer le compte. */}
      <DataActions />
      <Text style={styles.version}>{t('Version {v}', { v: VERSION })}</Text>

      <Sheet visible={sheet === 'avatar'} onClose={close}>
        <Text style={styles.sheetTitle}>{t('Choisir un avatar')}</Text>
        <Group>
          <Row icon="camera-outline" label={t('Photo')} onPress={() => pickPhoto(true)} />
          <Row icon="images-outline" label={t('Galerie')} onPress={() => pickPhoto(false)} />
          <Row icon="close-circle-outline" label={t('Aucun')} onPress={() => setAvatar(null)} />
        </Group>
        <View style={styles.icons}>
          {Object.keys(GAME_ICONS).map((id) => (
            <Pressable key={id} onPress={() => setAvatar({ type: 'game', id })} accessibilityRole="button">
              <Avatar avatar={{ type: 'game', id }} size={48} />
            </Pressable>
          ))}
        </View>
      </Sheet>
      {/* Langue de toute l'appli (textes, dates, nombres). */}
      <Sheet visible={sheet === 'language'} onClose={close} scroll>
        <Text style={styles.sheetTitle}>{t('Langue')}</Text>
        <Group>
          {Object.entries(APP_LANGS).map(([k, label]) => (
            <Row key={k} label={label} selected={appLang === k} onPress={() => { close(); setAppLang(k); }} />
          ))}
        </Group>
      </Sheet>
    </ScrollView>
    </KeyboardSpace>
  );
}

// « 1.0.0 (3) » : version de l'appli et numéro du Play Store (à donner en cas de problème).
const VERSION = [Constants.expoConfig?.version, Constants.expoConfig?.android?.versionCode && `(${Constants.expoConfig.android.versionCode})`].filter(Boolean).join(' ');

const useStyles = themedStyles((colors) => ({
  version: { color: colors.muted, fontSize: 13, textAlign: 'center', paddingTop: 6 },
  page: { paddingHorizontal: 16, paddingBottom: 32, gap: 14 },
  head: { alignItems: 'center', gap: 8, paddingBottom: 34 },
  edit: { position: 'absolute', right: -2, bottom: -2, width: 30, height: 30, borderRadius: 15, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  pseudo: { color: '#fff', fontSize: 26, fontWeight: '700', letterSpacing: -0.7, textAlign: 'center', paddingVertical: 2, minWidth: 180 },
  total: { color: 'rgba(255,255,255,0.86)', fontSize: 14, fontWeight: '500' },
  title: { color: colors.text, fontSize: 19, fontWeight: '700', letterSpacing: -0.4, marginTop: 6 },
  sheetTitle: { color: colors.text, fontSize: 21, fontWeight: '700', letterSpacing: -0.5 },
  icons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'center' },
}));
