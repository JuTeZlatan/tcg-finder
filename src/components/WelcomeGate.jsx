// Écran d'accueil et de connexion, affiché au lancement avant l'appli tant qu'aucun compte n'est connecté
// (et que l'utilisateur n'a pas choisi « Continuer sans compte », choix gardé dans les réglages : `guest`).
// Mur de cartes de tous les jeux, incliné, qui défile lentement sur fond noir ; dessous, la promesse de l'appli puis la
// connexion Google en un geste, e-mail, ou sans compte. Toujours sombre, quel que soit le thème.
// Posé par-dessus l'appli (src/app/_layout.jsx) : l'appli se charge derrière et apparaît dès la connexion.
import { useEffect, useState } from 'react';
import { ActivityIndicator, Animated, BackHandler, Easing, KeyboardAvoidingView, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import { useKeyboardOpen } from '../lib/useKeyboardOpen';
import { StatusBar } from 'expo-status-bar';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { authErrorMessage, resetPassword, signInWithEmail, signInWithGoogle, signUpWithEmail } from '../lib/firebase';
import { useSettings } from '../lib/settings';
import { useSync } from '../lib/sync';
import { SHOWCASE_CARDS } from '../lib/showcase';
import { CARD_BACKS } from '../lib/cardBacks';
import { DarkTheme, themedStyles, useColors } from '../lib/theme';
import { t } from '../lib/i18n';
import CardImage from './CardImage';
import LegalDocument from './LegalDocument';
import { Image } from './RemoteImage';
import { Text, TextInput } from './Text';
import { RoundButton } from './ui';

const INK = '#060608';

export default function WelcomeGate() {
  const { user } = useSync();
  const { settings, loaded, update } = useSettings();
  const colors = useColors();
  const known = loaded && user !== undefined;
  const wanted = !known || (!user && !settings.guest);
  // Compte déjà connecté : fond de l'appli le temps de le savoir, puis plus rien (pas d'éclair noir en thème clair).
  const [opened, setOpened] = useState(false);
  if (known && wanted && !opened) setOpened(true);
  // Disparition en fondu une fois connecté (ou « sans compte ») ; plus rien n'est dessiné ensuite.
  const [shown, setShown] = useState(wanted);
  const [fade] = useState(() => new Animated.Value(1));
  if (wanted && !shown) setShown(true);
  useEffect(() => {
    if (wanted) {
      fade.setValue(1);
      return;
    }
    Animated.timing(fade, { toValue: 0, duration: 350, useNativeDriver: true }).start(() => {
      setShown(false);
      setOpened(false);
    });
  }, [wanted, fade]);
  // Retour Android sur cet écran : on quitte l'appli (rien derrière n'est encore accessible).
  useEffect(() => {
    if (!shown) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      BackHandler.exitApp();
      return true;
    });
    return () => sub.remove();
  }, [shown]);

  if (!shown) return null;
  return (
    <Animated.View style={[StyleSheet.absoluteFill, { zIndex: 1000, elevation: 1000, opacity: fade, backgroundColor: opened ? INK : colors.bg }]} pointerEvents={wanted ? 'auto' : 'none'}>
      {opened ? (
        <DarkTheme>
          {wanted ? <StatusBar style="light" /> : null}
          <CardWall />
          <Welcome onGuest={() => update({ guest: true })} />
        </DarkTheme>
      ) : null}
    </Animated.View>
  );
}

// Trois colonnes de cartes inclinées qui défilent lentement, une sur deux dans l'autre sens. Sous chaque carte : le dos
// du jeu (dans l'appli), visible tant que l'image n'est pas arrivée ou sans réseau. « Réduire les animations » : immobiles.
const COLUMNS = [0, 1, 2].map((c) => SHOWCASE_CARDS.slice(0, 15).filter((_, i) => i % 3 === c));
const GAP = 12;
function CardWall() {
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const w = Math.min(190, width * 0.37);
  const h = w * (88 / 63);
  const loop = (h + GAP) * COLUMNS[0].length;
  const [drift] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (still) return undefined;
    const run = Animated.loop(Animated.timing(drift, { toValue: 1, duration: 60000, easing: Easing.linear, useNativeDriver: true }));
    run.start();
    return () => run.stop();
  }, [drift, still]);
  const wide = w * 3 + GAP * 2;
  return (
    <View style={[StyleSheet.absoluteFill, { overflow: 'hidden' }]} pointerEvents="none" importantForAccessibility="no-hide-descendants">
      <View style={{ position: 'absolute', top: -h * 0.6, left: (width - wide) / 2, width: wide, height: height + h, flexDirection: 'row', gap: GAP, transform: [{ rotate: '-11deg' }] }}>
        {COLUMNS.map((list, c) => (
          <Animated.View key={c} style={{ gap: GAP, transform: [{ translateY: drift.interpolate({ inputRange: [0, 1], outputRange: c === 1 ? [-loop, 0] : [0, -loop] }) }] }}>
            {[...list, ...list].map(([tcg, image], i) => (
              <View key={i} style={{ width: w, height: h, borderRadius: w * 0.047, overflow: 'hidden', backgroundColor: '#1C1B22' }}>
                {CARD_BACKS[tcg] ? <Image source={CARD_BACKS[tcg]} cachePolicy="memory" style={StyleSheet.absoluteFill} contentFit="cover" /> : null}
                <CardImage source={image} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
              </View>
            ))}
          </Animated.View>
        ))}
      </View>
      <View style={[StyleSheet.absoluteFill, { backgroundImage: 'linear-gradient(180deg, rgba(6,6,8,0.78) 0%, rgba(6,6,8,0.5) 5%, rgba(6,6,8,0.12) 14%, rgba(6,6,8,0.6) 52%, rgba(6,6,8,0.96) 74%)' }]} />
    </View>
  );
}

function Welcome({ onGuest }) {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [mode, setMode] = useState(null); // null : choix ; 'signin' / 'signup' : formulaire e-mail
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);
  const [guestAsk, setGuestAsk] = useState(false); // récapitulatif « sans compte » affiché
  const [legal, setLegal] = useState(null); // 'terms' / 'privacy' : texte légal affiché
  // Retour Android : ferme le texte légal, le récapitulatif ou le formulaire e-mail avant de quitter l'appli
  // (écouteur posé après celui de l'écran, donc appelé avant lui).
  useEffect(() => {
    if (!legal && !guestAsk && !mode) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (legal) setLegal(null);
      else if (guestAsk) setGuestAsk(false);
      else setMode(null);
      return true;
    });
    return () => sub.remove();
  }, [legal, guestAsk, mode]);
  const typing = useKeyboardOpen() && !!mode; // clavier ouvert : tout le formulaire tient au-dessus
  const [rise] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(rise, { toValue: 1, duration: 700, delay: 350, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [rise]);

  const attempt = async (fn) => {
    setBusy(true);
    setMessage(null);
    try {
      await fn();
    } catch (e) {
      setMessage({ error: true, text: authErrorMessage(e) });
    } finally {
      setBusy(false);
    }
  };
  const lift = { opacity: rise, transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [28, 0] }) }] };

  return (
    <>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <ScrollView contentContainerStyle={styles.scroll} keyboardShouldPersistTaps="handled" bounces={false}>
        {/* Voile noir qui suit la hauteur du texte (plus long dans certaines langues) : toujours lisible sur les cartes. */}
        <View style={[styles.page, { paddingTop: insets.top + (typing ? 20 : 90), paddingBottom: (typing ? 0 : insets.bottom) + 18 }]}>
        <Animated.View style={[styles.copy, lift]}>
          <Text style={styles.brand}>TCG Finder</Text>
          {typing ? null : <Text style={styles.headline}>{t('Toutes tes cartes. Leur vraie valeur.')}</Text>}
          {!mode ? (
            <>
              <Text style={styles.sub}>{t('Scanne, estime et suis ta collection : Pokémon, Magic, One Piece, Lorcana et bien d’autres.')}</Text>
              <View style={styles.perks}>
                <Perk icon="scan" label={t('Scan instantané')} />
                <Perk icon="trending-up" label={t('Prix chaque jour')} />
                <Perk icon="cloud-done-outline" label={t('Sauvegarde en ligne')} />
              </View>
            </>
          ) : null}
        </Animated.View>

        <Animated.View style={[styles.actions, lift]}>
          {!mode ? (
            <>
              <Pressable style={({ pressed }) => [styles.primary, pressed && styles.pressed]} disabled={busy} onPress={() => attempt(signInWithGoogle)}>
                <Ionicons name="logo-google" size={19} color="#0B0B0D" />
                <Text style={styles.primaryText}>{t('Continuer avec Google')}</Text>
              </Pressable>
              {/* Création de compte par e-mail, en un toucher */}
              <Pressable style={({ pressed }) => [styles.glass, pressed && styles.pressed]} disabled={busy} onPress={() => { setMode('signup'); setMessage(null); }}>
                <Ionicons name="mail" size={18} color="#fff" />
                <Text style={styles.glassText}>{t('Créer un compte avec un e-mail')}</Text>
              </Pressable>
              <View style={styles.links}>
                <Pressable disabled={busy} hitSlop={10} onPress={() => { setMode('signin'); setMessage(null); }}>
                  <Text style={styles.link}>{t('J’ai déjà un compte')}</Text>
                </Pressable>
                <Pressable disabled={busy} hitSlop={10} onPress={() => setGuestAsk(true)}>
                  <Text style={styles.guestText}>{t('Continuer sans compte')}</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <>
              <Text style={styles.formTitle}>{mode === 'signup' ? t('Créer un compte') : t('Se connecter')}</Text>
              <Field icon="mail-outline" value={email} onChangeText={setEmail} placeholder={t('E-mail')} autoCapitalize="none" autoComplete="email" keyboardType="email-address" />
              <Field
                icon="lock-closed-outline"
                value={password}
                onChangeText={setPassword}
                placeholder={mode === 'signup' ? t('Mot de passe (6 caractères min.)') : t('Mot de passe')}
                secureTextEntry
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              />
              <Pressable
                style={({ pressed }) => [styles.primary, (busy || !email || !password) && { opacity: 0.55 }, pressed && styles.pressed]}
                disabled={busy || !email || !password}
                onPress={() => attempt(() => (mode === 'signup' ? signUpWithEmail : signInWithEmail)(email, password))}
              >
                <Text style={styles.primaryText}>{mode === 'signup' ? t('Créer mon compte') : t('Se connecter')}</Text>
              </Pressable>
              <View style={styles.links}>
                <Pressable hitSlop={8} onPress={() => { setMode(mode === 'signup' ? 'signin' : 'signup'); setMessage(null); }}>
                  <Text style={styles.link}>{mode === 'signup' ? t('J’ai déjà un compte') : t('Créer un compte')}</Text>
                </Pressable>
                {mode === 'signin' ? (
                  <Pressable
                    hitSlop={8}
                    onPress={() => (email
                      ? attempt(async () => {
                        await resetPassword(email);
                        setMessage({ text: t('Si un compte existe pour cette adresse, un e-mail vient d’être envoyé : suis son lien pour choisir un nouveau mot de passe (pense aux spams).') });
                      })
                      : setMessage({ error: true, text: t('Indique ton e-mail ci-dessus.') }))}
                  >
                    <Text style={styles.link}>{t('Mot de passe oublié')}</Text>
                  </Pressable>
                ) : null}
              </View>
              <Pressable style={styles.guest} hitSlop={8} onPress={() => { setMode(null); setMessage(null); }}>
                <Ionicons name="arrow-back" size={16} color={colors.muted} />
                <Text style={styles.guestText}>{t('Retour')}</Text>
              </Pressable>
            </>
          )}
          {busy ? <ActivityIndicator color="#fff" /> : null}
          {message ? <Text style={[styles.message, message.error && { color: colors.danger }]}>{message.text}</Text> : null}
          {mode ? <Text style={styles.note}>{t('Ta collection reste sur ton téléphone. Le compte la sauvegarde et la retrouve sur tous tes appareils.')}</Text> : null}
          <Consent onOpen={setLegal} />
        </Animated.View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
    {legal ? <LegalSheet doc={legal} onClose={() => setLegal(null)} /> : null}
    {guestAsk ? (
      <GuestSheet
        onConfirm={onGuest}
        onAccount={() => { setGuestAsk(false); setMode('signup'); setMessage(null); }}
        onClose={() => setGuestAsk(false)}
      />
    ) : null}
    </>
  );
}

// « En continuant, tu acceptes les conditions d'utilisation et la politique de confidentialité » : les deux liens
// ouvrent le texte par-dessus l'écran. Phrase traduite d'un bloc ({terms}, {privacy} : liens), pour l'ordre des mots.
function Consent({ onOpen }) {
  const styles = useStyles();
  const links = { terms: t('conditions d’utilisation'), privacy: t('politique de confidentialité') };
  const parts = t('En continuant, tu acceptes les {terms} et la {privacy}.').split(/\{(terms|privacy)\}/);
  return (
    <Text style={styles.consent}>
      {parts.map((part, i) => (i % 2 ? (
        <Text key={i} style={styles.consentLink} onPress={() => onOpen(part)} suppressHighlighting>{links[part]}</Text>
      ) : part))}
    </Text>
  );
}

function LegalSheet({ doc, onClose }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.legal, { paddingTop: insets.top + 8 }]}>
      <View style={styles.legalBar}>
        <Text style={styles.legalTitle} numberOfLines={1}>{doc === 'terms' ? t('Conditions d’utilisation') : t('Politique de confidentialité')}</Text>
        <RoundButton icon="close" onPress={onClose} label={t('Fermer')} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 18, paddingBottom: insets.bottom + 24 }}>
        <LegalDocument doc={doc} showTitle={false} />
      </ScrollView>
    </View>
  );
}

// « Continuer sans compte » : ce qu'on n'aura pas par rapport à un compte, avant de confirmer.
const GUEST_LIMITS = [
  ['phone-portrait-outline', 'Sauvegarde sur ce téléphone seulement', 'Téléphone perdu, changé ou appli désinstallée : ta collection est perdue.'],
  ['sync-outline', 'Pas de synchronisation', 'Collection, cartes recherchées, alertes et sorties suivies restent sur cet appareil.'],
  ['star-outline', 'Pas d’abonnement', 'Les options supplémentaires (scan Hobby, cotes des cartes Topps…) demandent un compte.'],
  ['shield-checkmark-outline', 'Pas de restauration', 'Aucune copie en ligne pour récupérer tes cartes en cas de problème.'],
];
function GuestSheet({ onConfirm, onAccount, onClose }) {
  const styles = useStyles();
  const colors = useColors();
  const insets = useSafeAreaInsets();
  const [enter] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.spring(enter, { toValue: 1, friction: 8, tension: 60, useNativeDriver: true }).start();
  }, [enter]);
  return (
    <View style={styles.sheetRoot}>
      <Animated.View style={[styles.sheetBackdrop, { opacity: enter }]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel={t('Retour')} />
      </Animated.View>
      <Animated.View style={[styles.sheet, { paddingBottom: insets.bottom + 18, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [500, 0] }) }] }]}>
        <View style={styles.sheetHandle} />
        <Text style={styles.sheetTitle}>{t('Sans compte, tu n’auras pas :')}</Text>
        {GUEST_LIMITS.map(([icon, title, text]) => (
          <View key={title} style={styles.limit}>
            <View style={styles.limitIcon}>
              <Ionicons name={icon} size={18} color={colors.danger} />
            </View>
            <View style={{ flex: 1, gap: 2 }}>
              <Text style={styles.limitTitle}>{t(title)}</Text>
              <Text style={styles.limitText}>{t(text)}</Text>
            </View>
          </View>
        ))}
        <View style={styles.later}>
          <Ionicons name="information-circle-outline" size={18} color="#fff" />
          <Text style={styles.laterText}>{t('Tu pourras créer un compte à tout moment depuis « Profil » : ta collection y sera transférée.')}</Text>
        </View>
        <Pressable style={({ pressed }) => [styles.primary, pressed && styles.pressed]} onPress={onAccount}>
          <Ionicons name="person-add-outline" size={19} color={colors.onAccent} />
          <Text style={styles.primaryText}>{t('Créer un compte gratuit')}</Text>
        </Pressable>
        <Pressable style={styles.guest} onPress={onConfirm} hitSlop={8}>
          <Text style={styles.guestText}>{t('Continuer sans compte quand même')}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

function Perk({ icon, label }) {
  const styles = useStyles();
  return (
    <View style={styles.perk}>
      <Ionicons name={icon} size={14} color="#fff" />
      <Text style={styles.perkText} numberOfLines={1}>{label}</Text>
    </View>
  );
}

function Field({ icon, ...props }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.field}>
      <Ionicons name={icon} size={18} color={colors.muted} />
      <TextInput style={styles.fieldInput} placeholderTextColor={colors.muted} {...props} />
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  scroll: { flexGrow: 1, justifyContent: 'flex-end' },
  page: { paddingHorizontal: 20, gap: 18, backgroundImage: 'linear-gradient(180deg, rgba(6,6,8,0) 0%, rgba(6,6,8,0.88) 34%, #060608 58%)' },
  copy: { gap: 10 },
  brand: { color: 'rgba(255,255,255,0.86)', fontSize: 15, fontWeight: '700', letterSpacing: -0.1 },
  headline: { color: '#fff', fontSize: 33, lineHeight: 37, fontWeight: '700', letterSpacing: -1.2 },
  sub: { color: 'rgba(255,255,255,0.78)', fontSize: 15.5, lineHeight: 22 },
  perks: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4 },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, borderRadius: 16, paddingHorizontal: 12, backgroundColor: 'rgba(255,255,255,0.14)' },
  perkText: { color: '#fff', fontSize: 13, fontWeight: '600' },
  actions: { gap: 12 },
  primary: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 56, borderRadius: 28, paddingHorizontal: 18, backgroundColor: '#fff' },
  primaryText: { color: '#0B0B0D', fontSize: 16.5, fontWeight: '700', textAlign: 'center', flexShrink: 1 },
  glass: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, minHeight: 56, borderRadius: 28, paddingHorizontal: 18, backgroundColor: 'rgba(255,255,255,0.18)' },
  glassText: { color: '#fff', fontSize: 16, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.9 },
  guest: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 8 },
  guestText: { color: 'rgba(255,255,255,0.72)', fontSize: 15, fontWeight: '600', textAlign: 'center' },
  formTitle: { color: '#fff', fontSize: 20, fontWeight: '700', letterSpacing: -0.5 },
  field: { flexDirection: 'row', alignItems: 'center', gap: 10, height: 54, borderRadius: 27, paddingHorizontal: 18, backgroundColor: 'rgba(255,255,255,0.14)' },
  fieldInput: { flex: 1, height: 54, color: '#fff', fontSize: 16, fontWeight: '500' },
  links: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', columnGap: 26, rowGap: 14, paddingVertical: 8 },
  link: { color: '#fff', fontSize: 15, fontWeight: '600', textAlign: 'center' },
  message: { color: '#fff', fontSize: 14, lineHeight: 20 },
  sheetRoot: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' },
  sheetBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.62)' },
  sheet: { backgroundColor: '#17171B', borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, gap: 14 },
  sheetHandle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.22)', marginBottom: 4 },
  sheetTitle: { color: '#fff', fontSize: 21, fontWeight: '700', letterSpacing: -0.5 },
  limit: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  limitIcon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.dangerSoft },
  limitTitle: { color: '#fff', fontSize: 15, fontWeight: '600' },
  limitText: { color: colors.muted, fontSize: 13.5, lineHeight: 19 },
  later: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 14, borderRadius: 18, backgroundColor: 'rgba(255,255,255,0.08)' },
  laterText: { flex: 1, color: '#fff', fontSize: 13.5, lineHeight: 19 },
  consent: { color: 'rgba(255,255,255,0.62)', fontSize: 12.5, lineHeight: 18, textAlign: 'center' },
  consentLink: { color: '#fff', textDecorationLine: 'underline' },
  legal: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.bg },
  legalBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 8 },
  legalTitle: { flex: 1, color: colors.text, fontSize: 21, fontWeight: '700', letterSpacing: -0.5 },
  note: { color: 'rgba(255,255,255,0.62)', fontSize: 12.5, lineHeight: 18 },
}));
