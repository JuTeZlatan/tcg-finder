// Profil : photo de fond, avatar et pseudo, compte (sauvegarde en ligne), apparence, réglages, langue, textes légaux, effacement.
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { router } from 'expo-router';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import * as ImagePicker from 'expo-image-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, TextInput } from '../../../components/Text';
import { LightStatusBar } from '../../../components/AppHeader';
import { Ambient } from '../../../components/CardArt';
import KeyboardSpace from '../../../components/KeyboardSpace';
import AccountSection, { DataActions } from '../../../components/AccountSection';
import Avatar from '../../../components/Avatar';
import { Image } from '../../../components/RemoteImage';
import { Group, Row, RoundButton, Segmented, Sheet } from '../../../components/ui';
import { useSettings } from '../../../lib/settings';
import { summarize, useCollection } from '../../../lib/collection';
import { GAME_ICONS } from '../../../lib/gameIcons';
import { SHOWCASE } from '../../../lib/showcase';
import { formatPrice } from '../../../lib/prices';
import { APP_LANGS, plural, t, useI18n } from '../../../lib/i18n';
import { themedStyles, useColors } from '../../../lib/theme';
import { useScrolled } from '../../../lib/useScrolled';

// Photos du profil : cadre proposé au moment du choix, et largeur gardée (photo de fond : celle d'un grand écran).
const PHOTOS = { avatar: { aspect: [1, 1], width: 512 }, cover: { aspect: [5, 4], width: 1280 } };

// La photo choisie est réduite puis copiée dans l'espace de l'appli (le cache peut être vidé par le système).
async function keepPhoto(kind, asset) {
  const dir = new Directory(Paths.document, 'profile');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const dest = new File(dir, `${kind}-${Date.now()}.jpg`);
  const { width } = PHOTOS[kind];
  let { uri } = asset;
  if (asset.width > width) {
    try {
      const ref = await ImageManipulator.manipulate(uri).resize({ width }).renderAsync();
      uri = (await ref.saveAsync({ compress: 0.82, format: SaveFormat.JPEG })).uri;
    } catch { /* pas réduite : gardée telle quelle */ }
  }
  await new File(uri).copy(dest, { overwrite: true });
  return dest.uri;
}

// Haut de la page : la photo de fond choisie, sinon les couleurs de la plus belle carte. Assombrie juste ce qu'il faut
// pour l'heure du téléphone et le pseudo, puis fondue dans la page.
function Cover({ uri, card, width, top }) {
  const styles = useStyles();
  const colors = useColors();
  const [lost, setLost] = useState(null); // photo illisible (fichier disparu) : couleurs de la carte
  if (!uri || lost === uri) return <Ambient source={card} width={width} height={top + 296} fade={0.26} />;
  return (
    <View pointerEvents="none" style={[styles.cover, { width, height: top + 262 }]}>
      <Image source={uri} style={StyleSheet.absoluteFill} contentFit="cover" transition={160} onError={() => setLost(uri)} />
      <View style={[StyleSheet.absoluteFill, styles.coverShade]} />
      <View style={[StyleSheet.absoluteFill, { backgroundImage: `linear-gradient(180deg, ${colors.bg}00 80%, ${colors.bg} 100%)` }]} />
    </View>
  );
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
  const [sheet, setSheet] = useState(null); // null, 'avatar', 'cover' ou 'language'
  const close = () => setSheet(null);
  const { scrolled, onScroll } = useScrolled(200);

  // `kind` : 'avatar' ou 'cover' (photo de fond)
  const setPhoto = (kind, value) => {
    update({ [kind]: value });
    close();
  };
  const pickPhoto = async (kind, camera) => {
    if (camera && !(await ImagePicker.requestCameraPermissionsAsync()).granted) return;
    const options = { quality: 0.8, allowsEditing: true, aspect: PHOTOS[kind].aspect };
    const res = camera ? await ImagePicker.launchCameraAsync(options) : await ImagePicker.launchImageLibraryAsync({ ...options, mediaTypes: 'images' });
    if (res.canceled) return;
    const uri = await keepPhoto(kind, res.assets[0]).catch(() => res.assets[0].uri);
    setPhoto(kind, { type: 'photo', uri });
  };

  return (
    <KeyboardSpace>
    <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled" onScroll={onScroll} scrollEventThrottle={32}>
      {scrolled ? null : <LightStatusBar />}
      <Cover uri={settings.cover?.uri} card={best?.image || SHOWCASE.pokemon.image} width={width} top={insets.top} />
      <View style={[styles.head, { paddingTop: insets.top + 26 }]}>
        <Pressable onPress={() => setSheet('avatar')} accessibilityRole="button" accessibilityLabel={t('Changer d’avatar')} style={styles.avatar}>
          <Avatar glass avatar={settings.avatar} pseudo={settings.pseudo} size={88} />
          <View style={styles.edit}><Ionicons name="camera" size={15} color="#0B0B0D" /></View>
        </Pressable>
        <TextInput
          style={styles.pseudo}
          value={settings.pseudo}
          onChangeText={(pseudo) => update({ pseudo })}
          placeholder={t('Ton pseudo')}
          placeholderTextColor="rgba(255,255,255,0.82)"
          maxLength={24}
        />
        <Text style={styles.total}>{plural(total.cards, '{n} carte', '{n} cartes')} · {formatPrice(total.value, 'EUR')}</Text>
        <RoundButton glass icon="image-outline" label={t('Changer la photo de fond')} onPress={() => setSheet('cover')} style={{ position: 'absolute', right: 0, top: insets.top + 10 }} />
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
          <Row icon="camera-outline" label={t('Photo')} onPress={() => pickPhoto('avatar', true)} />
          <Row icon="images-outline" label={t('Galerie')} onPress={() => pickPhoto('avatar', false)} />
          <Row icon="close-circle-outline" label={t('Aucun')} onPress={() => setPhoto('avatar', null)} />
        </Group>
        <View style={styles.icons}>
          {Object.keys(GAME_ICONS).map((id) => (
            <Pressable key={id} onPress={() => setPhoto('avatar', { type: 'game', id })} accessibilityRole="button">
              <Avatar avatar={{ type: 'game', id }} size={48} />
            </Pressable>
          ))}
        </View>
      </Sheet>
      <Sheet visible={sheet === 'cover'} onClose={close}>
        <Text style={styles.sheetTitle}>{t('Photo de fond')}</Text>
        <Group>
          <Row icon="camera-outline" label={t('Photo')} onPress={() => pickPhoto('cover', true)} />
          <Row icon="images-outline" label={t('Galerie')} onPress={() => pickPhoto('cover', false)} />
          {settings.cover ? <Row icon="close-circle-outline" label={t('Retirer la photo')} onPress={() => setPhoto('cover', null)} /> : null}
        </Group>
        <Text style={styles.hint}>{t('Sans photo, le fond prend les couleurs de ta carte la plus chère.')}</Text>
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

const onPhoto = { textShadowColor: 'rgba(0,0,0,0.45)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 10 };

const useStyles = themedStyles((colors) => ({
  version: { color: colors.muted, fontSize: 13, textAlign: 'center', paddingTop: 6 },
  page: { paddingHorizontal: 16, paddingBottom: 32, gap: 14 },
  head: { alignItems: 'center', gap: 8, paddingBottom: 34 },
  edit: { position: 'absolute', right: -2, bottom: -2, width: 30, height: 30, borderRadius: 15, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' },
  // Ombres : lisibles aussi sur une photo de fond très claire.
  avatar: { borderRadius: 44, boxShadow: '0 6px 22px rgba(0,0,0,0.30)' },
  pseudo: { ...onPhoto, color: '#fff', fontSize: 26, fontWeight: '700', letterSpacing: -0.7, textAlign: 'center', paddingVertical: 2, minWidth: 180 },
  total: { ...onPhoto, color: 'rgba(255,255,255,0.92)', fontSize: 14, fontWeight: '500' },
  title: { color: colors.text, fontSize: 19, fontWeight: '700', letterSpacing: -0.4, marginTop: 6 },
  cover: { position: 'absolute', top: 0, left: 0, backgroundColor: '#1B1A22' },
  coverShade: { backgroundImage: 'linear-gradient(180deg, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0.16) 28%, rgba(0,0,0,0.56) 56%, rgba(0,0,0,0.60) 78%, rgba(0,0,0,0.30) 100%)' },
  hint: { color: colors.muted, fontSize: 13, lineHeight: 18 },
  sheetTitle: { color: colors.text, fontSize: 21, fontWeight: '700', letterSpacing: -0.5 },
  icons: { flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'center' },
}));
