// Écran d'accueil et de connexion, affiché au lancement avant l'appli tant qu'aucun compte n'est connecté
// (et que l'utilisateur n'a pas choisi « Continuer sans compte », choix gardé dans les réglages : `guest`).
// Mise en scène : éventail animé de dos de cartes des grands jeux sur un halo doré, reflet qui passe sur la carte
// du centre, promesse de l'appli et trois atouts ; puis connexion Google en un geste, e-mail, ou sans compte.
// Posé par-dessus l'appli (src/app/_layout.jsx) : l'appli se charge derrière et apparaît dès la connexion.
import { useEffect, useState } from 'react';
import {
  AccessibilityInfo, ActivityIndicator, Animated, BackHandler, Easing, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text,
  TextInput, View, useWindowDimensions,
} from 'react-native';
import { Image } from './RemoteImage';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Defs, LinearGradient, Path, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { authErrorMessage, resetPassword, signInWithEmail, signInWithGoogle, signUpWithEmail } from '../lib/firebase';
import { useSettings } from '../lib/settings';
import { useSync } from '../lib/sync';
import { colors } from '../lib/theme';
import { t } from '../lib/i18n';
import LegalDocument from './LegalDocument';

const GOLD = colors.accent;
const INK = '#07080B';
// Éventail : de gauche à droite, la carte du centre devant.
const FAN = [
  require('../../assets/backs/magic.webp'),
  require('../../assets/backs/yugioh.webp'),
  require('../../assets/backs/pokemon.webp'),
  require('../../assets/backs/onepiece.webp'),
  require('../../assets/backs/lorcana.webp'),
];

export default function WelcomeGate() {
  const { user } = useSync();
  const { settings, loaded, update } = useSettings();
  const known = loaded && user !== undefined;
  const wanted = !known || (!user && !settings.guest);
  // Disparition en fondu une fois connecté (ou « sans compte ») ; plus rien n'est dessiné ensuite.
  const [shown, setShown] = useState(wanted);
  const [fade] = useState(() => new Animated.Value(1));
  if (wanted && !shown) setShown(true);
  useEffect(() => {
    if (wanted) {
      fade.setValue(1);
      return;
    }
    Animated.timing(fade, { toValue: 0, duration: 350, useNativeDriver: true }).start(() => setShown(false));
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
    <Animated.View style={[styles.root, { opacity: fade }]} pointerEvents={wanted ? 'auto' : 'none'}>
      <Backdrop />
      {known ? <Welcome onGuest={() => update({ guest: true })} /> : null}
    </Animated.View>
  );
}

// Fond : noir profond, halo doré derrière les cartes, lueur froide en bas pour la profondeur.
function Backdrop() {
  const { width, height } = useWindowDimensions();
  return (
    <Svg style={StyleSheet.absoluteFill} width={width} height={height}>
      <Defs>
        <RadialGradient id="gold" cx="50%" cy="27%" rx="62%" ry="34%">
          <Stop offset="0" stopColor={GOLD} stopOpacity="0.42" />
          <Stop offset="0.45" stopColor={GOLD} stopOpacity="0.12" />
          <Stop offset="1" stopColor={GOLD} stopOpacity="0" />
        </RadialGradient>
        <RadialGradient id="cold" cx="10%" cy="100%" rx="80%" ry="45%">
          <Stop offset="0" stopColor="#4B5BFF" stopOpacity="0.22" />
          <Stop offset="1" stopColor="#4B5BFF" stopOpacity="0" />
        </RadialGradient>
        <LinearGradient id="veil" x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0.45" stopColor={INK} stopOpacity="0" />
          <Stop offset="0.75" stopColor={INK} stopOpacity="0.85" />
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width={width} height={height} fill={INK} />
      <Rect x="0" y="0" width={width} height={height} fill="url(#gold)" />
      <Rect x="0" y="0" width={width} height={height} fill="url(#cold)" />
      <Rect x="0" y="0" width={width} height={height} fill="url(#veil)" />
    </Svg>
  );
}

function Welcome({ onGuest }) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  // Textes plus longs dans certaines langues (portugais, allemand…) : si la page dépasse l'écran, éventail réduit,
  // pour que tout reste visible sans faire défiler (jusqu'aux liens des conditions).
  const [tight, setTight] = useState(false);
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
  const compact = height < 720 || !!mode || tight; // petits écrans, textes longs et formulaire : éventail réduit

  return (
    <>
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.page, { paddingTop: insets.top + 12, paddingBottom: insets.bottom + 20 }]}
        keyboardShouldPersistTaps="handled"
        bounces={false}
        onContentSizeChange={(_w, h) => {
          if (!mode && h > height + 1) setTight(true);
        }}
      >
        <CardFan compact={compact} />

        <Animated.View style={[styles.copy, lift]}>
          <Wordmark />
          <Text style={styles.headline}>{t('Toutes tes cartes. Leur vraie valeur.')}</Text>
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
                <Ionicons name="logo-google" size={19} color="#1A1A1A" />
                <Text style={styles.primaryText}>{t('Continuer avec Google')}</Text>
              </Pressable>
              <Pressable style={({ pressed }) => [styles.glass, pressed && styles.pressed]} disabled={busy} onPress={() => { setMode('signin'); setMessage(null); }}>
                <Ionicons name="mail-outline" size={19} color={colors.text} />
                <Text style={styles.glassText}>{t('Se connecter avec un e-mail')}</Text>
              </Pressable>
              {/* Création de compte par e-mail, en un toucher */}
              <Pressable style={({ pressed }) => [styles.signup, pressed && styles.pressed]} disabled={busy} onPress={() => { setMode('signup'); setMessage(null); }}>
                <Text style={styles.signupText}>{t('Pas encore de compte ?')} <Text style={styles.link}>{t('Créer un compte avec un e-mail')}</Text></Text>
              </Pressable>
              <Pressable style={styles.guest} disabled={busy} onPress={() => setGuestAsk(true)} hitSlop={8}>
                <Text style={styles.guestText}>{t('Continuer sans compte')}</Text>
                <Ionicons name="arrow-forward" size={16} color={colors.muted} />
              </Pressable>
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
          {busy ? <ActivityIndicator color={GOLD} /> : null}
          {message ? <Text style={[styles.message, message.error && { color: colors.danger }]}>{message.text}</Text> : null}
          {mode ? <Text style={styles.note}>{t('Ta collection reste sur ton téléphone. Le compte la sauvegarde et la retrouve sur tous tes appareils.')}</Text> : null}
          <Consent onOpen={setLegal} />
        </Animated.View>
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
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.legal, { paddingTop: insets.top + 8 }]}>
      <View style={styles.legalBar}>
        <Text style={styles.legalTitle} numberOfLines={1}>{doc === 'terms' ? t('Conditions d’utilisation') : t('Politique de confidentialité')}</Text>
        <Pressable onPress={onClose} hitSlop={10} accessibilityLabel={t('Fermer')}>
          <Ionicons name="close" size={26} color={colors.text} />
        </Pressable>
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
          <Ionicons name="information-circle-outline" size={18} color={GOLD} />
          <Text style={styles.laterText}>{t('Tu pourras créer un compte à tout moment depuis « Profil » : ta collection y sera transférée.')}</Text>
        </View>
        <Pressable style={({ pressed }) => [styles.primary, pressed && styles.pressed]} onPress={onAccount}>
          <Ionicons name="person-add-outline" size={19} color="#1A1A1A" />
          <Text style={styles.primaryText}>{t('Créer un compte gratuit')}</Text>
        </Pressable>
        <Pressable style={styles.guest} onPress={onConfirm} hitSlop={8}>
          <Text style={styles.guestText}>{t('Continuer sans compte quand même')}</Text>
        </Pressable>
      </Animated.View>
    </View>
  );
}

// Éventail de dos de cartes : s'ouvre à l'arrivée, flotte doucement, reflet qui balaie la carte du centre.
// « Supprimer les animations » (réglage d'accessibilité du téléphone) : éventail posé, sans mouvement continu.
function useReduceMotion() {
  const [still, setStill] = useState(false);
  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isReduceMotionEnabled().then((v) => alive && setStill(v)).catch(() => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setStill);
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);
  return still;
}

function CardFan({ compact }) {
  const still = useReduceMotion();
  const { width } = useWindowDimensions();
  const cardW = Math.min(compact ? 104 : 140, width * (compact ? 0.25 : 0.33));
  const cardH = cardW * (88 / 63);
  const [open] = useState(() => new Animated.Value(0));
  const [float] = useState(() => new Animated.Value(0));
  const [shine] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (still) {
      open.setValue(1);
      return undefined;
    }
    Animated.spring(open, { toValue: 1, delay: 120, friction: 6, tension: 38, useNativeDriver: true }).start();
    const floating = Animated.loop(Animated.sequence([
      Animated.timing(float, { toValue: 1, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      Animated.timing(float, { toValue: 0, duration: 2600, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
    ]));
    const shining = Animated.loop(Animated.sequence([
      Animated.delay(900),
      Animated.timing(shine, { toValue: 1, duration: 1400, easing: Easing.inOut(Easing.quad), useNativeDriver: true }),
      Animated.timing(shine, { toValue: 0, duration: 0, useNativeDriver: true }),
      Animated.delay(1800),
    ]));
    floating.start();
    shining.start();
    return () => {
      floating.stop();
      shining.stop();
    };
  }, [open, float, shine, still]);

  const spread = cardW * 0.42;
  return (
    <View style={[styles.fan, { height: cardH * 1.32 }]}>
      <Sparkle size={14} style={{ top: '8%', left: '16%' }} delay={0} still={still} />
      <Sparkle size={10} style={{ top: '20%', right: '14%' }} delay={700} still={still} />
      <Sparkle size={8} style={{ bottom: '12%', left: '10%' }} delay={1400} still={still} />
      <Sparkle size={12} style={{ bottom: '4%', right: '22%' }} delay={2100} still={still} />
      {FAN.map((src, i) => {
        const k = i - 2;
        const lift = float.interpolate({ inputRange: [0, 1], outputRange: [0, (k % 2 ? 1 : -1) * 6 - 4] });
        return (
          <Animated.View
            key={i}
            style={[
              styles.card,
              {
                width: cardW,
                height: cardH,
                zIndex: 10 - Math.abs(k),
                transform: [
                  { translateX: open.interpolate({ inputRange: [0, 1], outputRange: [0, k * spread] }) },
                  { translateY: Animated.add(open.interpolate({ inputRange: [0, 1], outputRange: [0, Math.abs(k) * cardW * 0.1] }), lift) },
                  { rotate: open.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${k * 11}deg`] }) },
                  { scale: 1 - Math.abs(k) * 0.07 },
                ],
              },
            ]}
          >
            <Image source={src} style={StyleSheet.absoluteFill} contentFit="cover" />
            {k === 0 ? (
              <Animated.View
                pointerEvents="none"
                style={[styles.shine, { width: cardW * 0.55, height: cardH * 1.6, transform: [{ translateX: shine.interpolate({ inputRange: [0, 1], outputRange: [-cardW, cardW * 1.4] }) }, { rotate: '18deg' }] }]}
              >
                <Svg width="100%" height="100%">
                  <Defs>
                    <LinearGradient id="shine" x1="0" y1="0" x2="1" y2="0">
                      <Stop offset="0" stopColor="#FFFFFF" stopOpacity="0" />
                      <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity="0.45" />
                      <Stop offset="1" stopColor="#FFFFFF" stopOpacity="0" />
                    </LinearGradient>
                  </Defs>
                  <Rect x="0" y="0" width="100%" height="100%" fill="url(#shine)" />
                </Svg>
              </Animated.View>
            ) : null}
            {k === 0 ? <View pointerEvents="none" style={styles.goldEdge} /> : null}
          </Animated.View>
        );
      })}
    </View>
  );
}

// Petite étoile dorée qui scintille.
function Sparkle({ size, style, delay, still }) {
  const [glow] = useState(() => new Animated.Value(0.15));
  useEffect(() => {
    if (still) {
      glow.setValue(0.8);
      return undefined;
    }
    const loop = Animated.loop(Animated.sequence([
      Animated.delay(delay),
      Animated.timing(glow, { toValue: 1, duration: 900, useNativeDriver: true }),
      Animated.timing(glow, { toValue: 0.15, duration: 1300, useNativeDriver: true }),
    ]));
    loop.start();
    return () => loop.stop();
  }, [glow, delay, still]);
  return (
    <Animated.View pointerEvents="none" style={[{ position: 'absolute', opacity: glow, transform: [{ scale: glow }] }, style]}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        <Path d="M12 0 C13 8 16 11 24 12 C16 13 13 16 12 24 C11 16 8 13 0 12 C8 11 11 8 12 0 Z" fill={GOLD} />
      </Svg>
    </Animated.View>
  );
}

// Emblème (deux cartes inclinées et une étoile, en or) et nom de l'appli.
function Wordmark() {
  return (
    <View style={styles.wordmark}>
      <Svg width={34} height={34} viewBox="0 0 40 40">
        <Defs>
          <LinearGradient id="emblem" x1="0" y1="0" x2="1" y2="1">
            <Stop offset="0" stopColor="#FFE08A" />
            <Stop offset="1" stopColor={GOLD} />
          </LinearGradient>
        </Defs>
        <Rect x="6" y="9" width="17" height="24" rx="3.5" transform="rotate(-14 14.5 21)" fill="none" stroke="url(#emblem)" strokeWidth="2.6" />
        <Rect x="16" y="6" width="17" height="24" rx="3.5" transform="rotate(10 24.5 18)" fill="url(#emblem)" />
        <Path d="M25 12 C25.5 15.5 26.5 16.5 30 17 C26.5 17.5 25.5 18.5 25 22 C24.5 18.5 23.5 17.5 20 17 C23.5 16.5 24.5 15.5 25 12 Z" fill={INK} />
      </Svg>
      <Text style={styles.brand}>
        TCG <Text style={{ color: GOLD }}>Finder</Text>
      </Text>
    </View>
  );
}

function Perk({ icon, label }) {
  return (
    <View style={styles.perk}>
      <View style={styles.perkIcon}>
        <Ionicons name={icon} size={18} color={GOLD} />
      </View>
      <Text style={styles.perkText} numberOfLines={2}>{label}</Text>
    </View>
  );
}

function Field({ icon, ...props }) {
  return (
    <View style={styles.field}>
      <Ionicons name={icon} size={18} color={colors.muted} />
      <TextInput style={styles.fieldInput} placeholderTextColor={colors.muted} {...props} />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: INK, zIndex: 1000, elevation: 1000 },
  page: { flexGrow: 1, paddingHorizontal: 24, justifyContent: 'space-between', gap: 18 },
  fan: { alignItems: 'center', justifyContent: 'center', marginTop: 8 },
  card: {
    position: 'absolute', borderRadius: 10, overflow: 'hidden', backgroundColor: '#111',
    shadowColor: '#000', shadowOpacity: 0.6, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 12,
  },
  goldEdge: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 10, borderWidth: 1.5, borderColor: 'rgba(245, 184, 46, 0.85)' },
  shine: { position: 'absolute', top: '-30%', left: 0 },
  copy: { alignItems: 'center', gap: 10 },
  wordmark: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  brand: { color: colors.text, fontSize: 32, fontWeight: '800', letterSpacing: 0.3 },
  headline: { color: colors.text, fontSize: 21, fontWeight: '700', textAlign: 'center', marginTop: 4 },
  sub: { color: colors.muted, fontSize: 15, lineHeight: 21, textAlign: 'center', paddingHorizontal: 6 },
  perks: { flexDirection: 'row', gap: 10, marginTop: 8, alignSelf: 'stretch' },
  perk: {
    flex: 1, alignItems: 'center', gap: 8, paddingVertical: 12, paddingHorizontal: 6, borderRadius: 16,
    backgroundColor: 'rgba(255,255,255,0.04)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)',
  },
  perkIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(245, 184, 46, 0.12)' },
  perkText: { color: colors.text, fontSize: 12.5, fontWeight: '600', textAlign: 'center' },
  actions: { gap: 12 },
  primary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 56, borderRadius: 18, backgroundColor: GOLD,
    shadowColor: GOLD, shadowOpacity: 0.45, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 8,
  },
  primaryText: { color: '#1A1A1A', fontSize: 16.5, fontWeight: '800' },
  glass: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, height: 56, borderRadius: 18,
    backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.14)',
  },
  glassText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.9 },
  signup: { alignItems: 'center', paddingVertical: 4 },
  signupText: { color: colors.muted, fontSize: 14.5, textAlign: 'center' },
  guest: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 6 },
  guestText: { color: colors.muted, fontSize: 15, fontWeight: '600' },
  formTitle: { color: colors.text, fontSize: 18, fontWeight: '700', textAlign: 'center' },
  field: {
    flexDirection: 'row', alignItems: 'center', gap: 10, height: 54, borderRadius: 16, paddingHorizontal: 16,
    backgroundColor: 'rgba(255,255,255,0.06)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },
  fieldInput: { flex: 1, color: colors.text, fontSize: 16 },
  links: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
  link: { color: GOLD, fontSize: 14, fontWeight: '600' },
  message: { color: colors.text, fontSize: 13.5, textAlign: 'center' },
  sheetRoot: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, justifyContent: 'flex-end' },
  sheetBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: {
    backgroundColor: '#14161C', borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: 22, paddingTop: 10, gap: 14,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.08)',
  },
  sheetHandle: { alignSelf: 'center', width: 42, height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.18)', marginBottom: 4 },
  sheetTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  limit: { flexDirection: 'row', gap: 12, alignItems: 'flex-start' },
  limitIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255, 107, 107, 0.12)' },
  limitTitle: { color: colors.text, fontSize: 15, fontWeight: '700' },
  limitText: { color: colors.muted, fontSize: 13.5, lineHeight: 19 },
  later: { flexDirection: 'row', gap: 10, alignItems: 'flex-start', padding: 12, borderRadius: 14, backgroundColor: 'rgba(245, 184, 46, 0.08)' },
  laterText: { flex: 1, color: colors.text, fontSize: 13.5, lineHeight: 19 },
  consent: { color: colors.muted, fontSize: 12.5, lineHeight: 18, textAlign: 'center', paddingHorizontal: 8 },
  consentLink: { color: colors.text, textDecorationLine: 'underline' },
  legal: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.bg },
  legalBar: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 18, paddingBottom: 8 },
  legalTitle: { flex: 1, color: colors.text, fontSize: 20, fontWeight: '800' },
  note: { color: 'rgba(154, 161, 178, 0.75)', fontSize: 12, lineHeight: 17, textAlign: 'center', marginTop: 4 },
});
