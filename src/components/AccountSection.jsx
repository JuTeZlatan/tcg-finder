// Section « Compte » du menu : connexion (Google ou e-mail) pour sauvegarder la collection en ligne, et déconnexion.
import { useState } from 'react';
import { ActivityIndicator, Alert, Pressable, View } from 'react-native';
import { Text, TextInput } from './Text';
import { Button, Group, Row } from './ui';
import { Ionicons } from '@expo/vector-icons';
import { authErrorMessage, resendVerification, resetPassword, signInWithEmail, signInWithGoogle, signOut, signUpWithEmail } from '../lib/firebase';
import { useSync } from '../lib/sync';
import { radius, themedStyles, useColors } from '../lib/theme';
import { locale, t } from '../lib/i18n';

function syncLabel(status) {
  if (status.state === 'syncing') return t('Sauvegarde en cours…');
  if (status.state === 'error') return t('Sauvegarde impossible : {0}', { 0: status.error });
  if (status.at) return t('Collection sauvegardée à {0}', { 0: new Date(status.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) });
  return t('Collection sauvegardée automatiquement');
}

export default function AccountSection() {
  const styles = useStyles();
  const colors = useColors();
  const { user, verified, checkVerified, status, syncNow } = useSync();
  const [form, setForm] = useState(null); // null, 'signin' ou 'signup'
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState(null);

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

  if (user === undefined) return null;

  const askSignOut = () => Alert.alert(t('Se déconnecter ?'), t('Ta collection reste sur ce téléphone et dans ton compte.'), [
    { text: t('Annuler'), style: 'cancel' },
    { text: t('Se déconnecter'), style: 'destructive', onPress: () => signOut() },
  ]);

  // Compte e-mail pas encore confirmé : la sauvegarde attend le clic sur le lien reçu.
  if (user && !verified) {
    return (
      <View style={styles.block}>
        <View style={styles.row}>
          <Ionicons name="mail-unread-outline" size={20} color={colors.text} />
          <Text style={[styles.title, { flex: 1 }]}>{t('Confirme ton adresse e-mail')}</Text>
        </View>
        <Text style={styles.muted}>
          {t('Un lien a été envoyé à {email}. Ouvre-le (pense aux spams), puis reviens ici : la sauvegarde démarrera ensuite.', { email: user.email })}
        </Text>
        <Button
          label={t('J’ai confirmé mon adresse')}
          disabled={busy}
          onPress={() => attempt(async () => {
            if (!(await checkVerified())) setMessage({ error: true, text: t('Adresse pas encore confirmée : ouvre le lien reçu par e-mail.') });
          })}
        />
        <Button
          kind="soft" style={styles.soft} icon="refresh" label={t('Renvoyer l’e-mail')}
          disabled={busy}
          onPress={() => attempt(async () => {
            await resendVerification();
            setMessage({ text: t('Nouvel e-mail de confirmation envoyé.') });
          })}
        />
        <Pressable onPress={askSignOut} hitSlop={8}>
          <Text style={styles.quiet}>{t('Se déconnecter')}</Text>
        </Pressable>
        {busy ? <ActivityIndicator color={colors.accent} /> : null}
        {message ? <Text style={[styles.muted, message.error && { color: colors.danger }]}>{message.text}</Text> : null}
      </View>
    );
  }

  if (user) {
    return (
      <View style={styles.block}>
        <View style={styles.row}>
          <Ionicons name="cloud-done" size={20} color={colors.success} />
          <View style={{ flex: 1 }}>
            <Text style={styles.title} numberOfLines={1}>{user.email || user.displayName || t('Compte connecté')}</Text>
            <Pressable onPress={syncNow} disabled={status.state === 'syncing'}>
              <Text style={[styles.muted, status.state === 'error' && { color: colors.danger }]}>{syncLabel(status)}</Text>
            </Pressable>
          </View>
          {status.state === 'syncing' ? <ActivityIndicator size="small" color={colors.accent} /> : null}
        </View>
        <Button kind="soft" style={styles.soft} icon="log-out-outline" label={t('Se déconnecter')} onPress={askSignOut} />
      </View>
    );
  }

  return (
    <View style={styles.block}>
      <Text style={styles.muted}>{t('Connecte-toi pour sauvegarder ta collection et la retrouver sur un autre téléphone.')}</Text>
      {!form ? (
        <>
          <Button icon="logo-google" label={t('Se connecter avec Google')} onPress={() => attempt(signInWithGoogle)} disabled={busy} />
          <Button kind="soft" style={styles.soft} icon="mail-outline" label={t('Se connecter avec un e-mail')} onPress={() => setForm('signin')} disabled={busy} />
        </>
      ) : (
        <>
          <TextInput
            style={styles.input}
            value={email}
            onChangeText={setEmail}
            placeholder={t('E-mail')}
            placeholderTextColor={colors.muted}
            autoCapitalize="none"
            autoComplete="email"
            keyboardType="email-address"
          />
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder={form === 'signup' ? t('Mot de passe (6 caractères min.)') : t('Mot de passe')}
            placeholderTextColor={colors.muted}
            secureTextEntry
            autoComplete={form === 'signup' ? 'new-password' : 'current-password'}
          />
          <Button
            label={form === 'signup' ? t('Créer mon compte') : t('Se connecter')}
            disabled={busy || !email || !password}
            onPress={() => attempt(() => (form === 'signup' ? signUpWithEmail : signInWithEmail)(email, password))}
          />
          <View style={styles.links}>
            <Pressable onPress={() => { setForm(form === 'signup' ? 'signin' : 'signup'); setMessage(null); }}>
              <Text style={styles.link}>{form === 'signup' ? t('J’ai déjà un compte') : t('Créer un compte')}</Text>
            </Pressable>
            {form === 'signin' ? (
              <Pressable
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
          <Pressable onPress={() => { setForm(null); setMessage(null); }} hitSlop={8}>
            <Text style={styles.quiet}>{t('Retour')}</Text>
          </Pressable>
        </>
      )}
      {busy ? <ActivityIndicator color={colors.accent} /> : null}
      {message ? <Text style={[styles.muted, message.error && { color: colors.danger }]}>{message.text}</Text> : null}
    </View>
  );
}

// Boutons du menu (sous « Langue ») : tout effacer (téléphone et compte en ligne), supprimer le compte.
export function DataActions() {
  const styles = useStyles();
  const colors = useColors();
  const { user, verified, resetAll, deleteAccount } = useSync();
  const [busy, setBusy] = useState(false);
  const [password, setPassword] = useState(null); // null : champ caché ; texte : mot de passe demandé (compte e-mail)
  const [message, setMessage] = useState(null);
  if (user === undefined) return null;
  const online = !!user && verified;

  const act = async (fn, done) => {
    setBusy(true);
    setMessage(null);
    try {
      const result = await fn();
      setMessage({ text: typeof done === 'function' ? done(result) : done });
      return true;
    } catch (e) {
      if (e?.code === 'needs-password') setPassword('');
      else setMessage({ error: true, text: authErrorMessage(e) });
      return false;
    } finally {
      setBusy(false);
    }
  };
  const askReset = () => Alert.alert(
    t('Tout effacer ?'),
    online
      ? t('Ta collection, ta liste de souhaits, tes alertes et ton profil seront effacés de ce téléphone et de ton compte en ligne. C’est définitif.')
      : t('Ta collection, ta liste de souhaits, tes alertes et ton profil seront effacés de ce téléphone. C’est définitif.'),
    [
      { text: t('Annuler'), style: 'cancel' },
      { text: t('Tout effacer'), style: 'destructive', onPress: () => act(resetAll, (n) => (n == null
        ? t('Toutes tes données ont été effacées.')
        : t('Toutes tes données ont été effacées (en ligne : {n} cartes supprimées).', { n }))) },
    ],
  );
  const remove = async (pw) => {
    if (await act(() => deleteAccount(pw), t('Ton compte et toutes ses données ont été supprimés.'))) setPassword(null);
  };
  const askDelete = () => Alert.alert(
    t('Supprimer ton compte ?'),
    t('Ton compte et toutes ses données en ligne seront supprimés définitivement, ainsi que les données de ce téléphone. Cette action est irréversible.'),
    [
      { text: t('Annuler'), style: 'cancel' },
      { text: t('Supprimer mon compte'), style: 'destructive', onPress: () => remove() },
    ],
  );

  return (
    <View style={{ gap: 12 }}>
      <Group>
        <Row danger icon="refresh-circle-outline" label={online ? t('Réinitialiser mon compte') : t('Réinitialiser mes données')} onPress={busy ? undefined : askReset} />
        {user ? <Row danger icon="trash-outline" label={t('Supprimer mon compte')} onPress={busy ? undefined : askDelete} /> : null}
      </Group>
      {password !== null ? (
        <View style={styles.block}>
          <Text style={styles.muted}>{t('Pour supprimer ton compte, confirme ton mot de passe.')}</Text>
          <TextInput
            style={styles.input}
            value={password}
            onChangeText={setPassword}
            placeholder={t('Mot de passe')}
            placeholderTextColor={colors.muted}
            secureTextEntry
            autoComplete="current-password"
          />
          <Button kind="danger" style={{ backgroundColor: colors.dangerSoft }} label={t('Supprimer définitivement')} disabled={busy || !password} onPress={() => remove(password)} />
          <Pressable onPress={() => setPassword(null)} hitSlop={8}>
            <Text style={styles.quiet}>{t('Annuler')}</Text>
          </Pressable>
        </View>
      ) : null}
      {busy ? <ActivityIndicator color={colors.accent} /> : null}
      {message ? <Text style={[styles.muted, message.error && { color: colors.danger }]}>{message.text}</Text> : null}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  block: { backgroundColor: colors.surface, borderRadius: radius, padding: 16, gap: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { color: colors.text, fontWeight: '600', fontSize: 15.5 },
  muted: { color: colors.muted, fontSize: 13.5, lineHeight: 19 },
  quiet: { color: colors.muted, fontSize: 14.5, fontWeight: '600', textAlign: 'center' },
  soft: { backgroundColor: colors.surfaceAlt }, // boutons posés sur le cadre gris
  input: { height: 50, color: colors.text, backgroundColor: colors.surfaceAlt, borderRadius: 25, paddingHorizontal: 18, fontSize: 15.5, fontWeight: '500' },
  links: { flexDirection: 'row', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 },
  link: { color: colors.text, fontWeight: '600', fontSize: 14 },
}));
