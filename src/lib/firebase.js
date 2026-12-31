// Compte et sauvegarde en ligne (Firebase) : connexion Google ou e-mail, données rangées dans Firestore sous users/{uid}.
// La configuration vient de google-services.json (fichier du projet Firebase, à la racine) : rien d'autre à renseigner.
import { initializeApp } from 'firebase/app';
import {
  EmailAuthProvider, GoogleAuthProvider, createUserWithEmailAndPassword, deleteUser, reauthenticateWithCredential, getReactNativePersistence, initializeAuth,
  onAuthStateChanged, sendEmailVerification, sendPasswordResetEmail, signInWithCredential, signInWithEmailAndPassword, signOut as fbSignOut,
} from 'firebase/auth';
import { initializeFirestore } from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import services from '../../google-services.json';
import { errorText } from './errors';
import { ageOf } from './age';
import { getAppLang, t } from './i18n';

const client = services.client.find((c) => c.client_info.android_client_info.package_name === 'com.tcgfinder.app') || services.client[0];
const projectId = services.project_info.project_id;

const app = initializeApp({
  apiKey: client.api_key[0].current_key,
  authDomain: `${projectId}.firebaseapp.com`,
  projectId,
  storageBucket: services.project_info.storage_bucket,
  messagingSenderId: services.project_info.project_number,
  appId: client.client_info.mobilesdk_app_id,
});

// Session gardée sur le téléphone : on reste connecté d'un lancement à l'autre.
export const auth = initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
// E-mails de Firebase (confirmation d'adresse, mot de passe oublié) dans la langue de l'appli, choisie avant chaque envoi.
const MAIL_LANGS = { zh: 'zh-CN', pt: 'pt-PT' };
const inAppLanguage = () => { auth.languageCode = MAIL_LANGS[getAppLang()] || getAppLang(); };
// Sur React Native, le canal temps réel par défaut de Firestore passe mal : on force le « long polling ».
export const db = initializeFirestore(app, { experimentalForceLongPolling: true });

// Identifiant « web » (client OAuth de type 3) : c'est lui que Firebase attend pour vérifier le jeton Google.
const webClientId = client.oauth_client?.find((o) => o.client_type === 3)?.client_id
  || client.services?.appinvite_service?.other_platform_oauth_client?.find((o) => o.client_type === 3)?.client_id;
GoogleSignin.configure({ webClientId });

export const onUser = (cb) => onAuthStateChanged(auth, cb);

// Renvoie null si l'utilisateur a fermé la fenêtre de choix du compte Google.
export async function signInWithGoogle() {
  await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
  const res = await GoogleSignin.signIn();
  if (res.type !== 'success') return null;
  const credential = GoogleAuthProvider.credential(res.data.idToken);
  return (await signInWithCredential(auth, credential)).user;
}

export const signInWithEmail = (email, password) => signInWithEmailAndPassword(auth, email.trim(), password);
// Nouveau compte e-mail : un lien de confirmation est envoyé ; la sauvegarde démarre une fois l'adresse confirmée.
export async function signUpWithEmail(email, password) {
  const { user } = await createUserWithEmailAndPassword(auth, email.trim(), password);
  inAppLanguage();
  await sendEmailVerification(user).catch(() => {});
  return user;
}
export const resendVerification = () => {
  inAppLanguage();
  return sendEmailVerification(auth.currentUser);
};

// Adresse confirmée ? (relit le compte : le lien a pu être ouvert depuis un autre appareil). Google l'est d'office.
export async function isVerified(user, reload) {
  if (!user) return false;
  if (user.providerData.some((p) => p.providerId === 'google.com')) return true;
  if (reload) await user.reload().catch(() => {});
  const ok = auth.currentUser?.emailVerified ?? user.emailVerified;
  if (ok) await renewProof(user).catch(() => {});
  return ok;
}
// Adresse confirmée après la connexion : la preuve de connexion gardée par l'appli (valable une heure) dit encore « pas
// confirmée », et la base en ligne refuserait la sauvegarde. Renouvelée tout de suite, une seule fois.
async function renewProof(user) {
  const { claims } = await user.getIdTokenResult();
  if (!claims.email_verified) await user.getIdToken(true);
}
// Preuve de connexion jointe aux demandes faites au relais (jeton signé par Google, renouvelé tout seul) ; null sans compte.
export async function accountProof(renew = false) {
  await auth.authStateReady();
  return auth.currentUser ? auth.currentUser.getIdToken(renew) : null;
}
export const resetPassword = (email) => {
  inAppLanguage();
  return sendPasswordResetEmail(auth, email.trim());
};

export async function signOut() {
  await GoogleSignin.signOut().catch(() => {});
  await fbSignOut(auth);
}

// Compte Google ?
export const isGoogleUser = (user) => !!user?.providerData?.some((p) => p.providerId === 'google.com');

// Identité reconfirmée (Firebase l'exige pour supprimer un compte connecté depuis plus de quelques minutes) :
// Google sans saisie si possible (sinon choix du compte), e-mail avec le mot de passe. Erreur « needs-password »
// quand le mot de passe est nécessaire et pas encore donné.
const RECENT = 4 * 60 * 1000;
export async function confirmIdentity(password) {
  const user = auth.currentUser;
  if (!user) throw new Error(t('Aucun compte connecté.'));
  if (isGoogleUser(user)) {
    let res = await GoogleSignin.signInSilently().catch(() => null);
    if (res?.type !== 'success') res = await GoogleSignin.signIn();
    if (res?.type !== 'success') throw Object.assign(new Error(t('Suppression annulée.')), { code: 'cancelled' });
    await reauthenticateWithCredential(user, GoogleAuthProvider.credential(res.data.idToken));
    return;
  }
  const last = Date.parse(user.metadata?.lastSignInTime || '') || 0;
  if (!password && ageOf(last) < RECENT) return;
  if (!password) throw Object.assign(new Error(t('Mot de passe nécessaire.')), { code: 'needs-password' });
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
}

// Suppression définitive du compte (identité confirmée juste avant), puis déconnexion de Google.
export async function deleteAuthAccount() {
  await deleteUser(auth.currentUser);
  await GoogleSignin.signOut().catch(() => {});
}

// Messages d'erreur Firebase en clair.
export function authErrorMessage(e) {
  const code = e?.code || '';
  if (code.includes('invalid-email')) return t('Adresse e-mail invalide.');
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return t('E-mail ou mot de passe incorrect. Mot de passe perdu ? Touche « Mot de passe oublié ».');
  if (code.includes('email-already-in-use')) return t('Un compte existe déjà avec cet e-mail : connecte-toi.');
  if (code.includes('weak-password')) return t('Mot de passe trop court (6 caractères minimum).');
  if (code.includes('too-many-requests')) return t('Trop d’essais : réessaie dans quelques minutes.');
  if (code.includes('requires-recent-login')) return t('Pour ta sécurité, reconnecte-toi puis recommence.');
  if (code === 'needs-password' || code === 'cancelled') return e.message;
  if (code.includes('network')) return t('Pas de connexion internet.');
  if (code.includes('DEVELOPER_ERROR') || String(e?.message).includes('DEVELOPER_ERROR')) return t('Connexion Google mal configurée (empreinte SHA de l’appli manquante dans Firebase).');
  return errorText(e);
}
