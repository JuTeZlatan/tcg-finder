// Sauvegarde de la collection et du profil sur le compte (Firestore), dans les deux sens :
// - à la connexion, la collection du téléphone et celle du compte sont fusionnées (pour chaque carte, la modification
//   la plus récente l'emporte ; une carte retirée reste retirée) ;
// - ensuite, chaque changement est envoyé quelques secondes après.
// Données : users/{uid} (profil, réglages, historique de valeur), users/{uid}/items/{carte},
// users/{uid}/photos/{id} (photos des cartes « Autres » et de l'avatar, réduites, en base64 : sans Firebase Storage).
// Les prix des cartes du catalogue ne sont pas envoyés : chaque téléphone les recalcule.
// Données du téléphone qui n'appartiennent pas au compte qui se connecte (appli utilisée sans compte, ou données d'un
// autre compte restées après une déconnexion) : on demande d'abord s'il faut les transférer sur ce compte (fusion)
// ou les effacer (le compte garde seulement ses propres données).
import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { collection, deleteDoc, doc, getDoc, getDocs, getDocsFromServer, setDoc, writeBatch } from 'firebase/firestore';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Directory, File, Paths } from 'expo-file-system';
import { confirmIdentity, db, deleteAuthAccount, isVerified, onUser } from './firebase';
import { useCollection } from './collection';
import { syncedCustom } from './pcRefresh';
import { useSettings } from './settings';
import { plural, t } from './i18n';

const PUSH_DELAY = 3000;
const RETRY_DELAY = 30000; // nouvel essai après un échec (réseau…)
const SYNCED_SETTINGS = ['pseudo', 'avatar', 'setView', 'priceSource', 'currency', 'scanSound', 'scanVibrate', 'followed', 'wishlist', 'alerts', 'collectionWatch', 'updatedAt'];
const PRICE_FIELDS = ['price', 'priceAt', 'divergent'];

const BACK_WIDTH = 400; // dos d'une carte Hobby : plus petit que le recto (place partagée entre tous les comptes)

const docId = (key) => encodeURIComponent(key);
const isLocalFile = (uri) => typeof uri === 'string' && uri.startsWith('file:');
const fileName = (uri) => uri.split('/').pop();
// JSON aux clés triées : pour comparer une carte du téléphone avec sa copie en ligne.
const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x));

// Ce qui part en ligne pour une carte : sans les prix du catalogue ni le chemin local de la photo.
function payloadOf(item) {
  // Carte Hobby : le prix enregistré avec elle, pas sa cote du jour (elle serait renvoyée chaque jour).
  const out = item.tcg === 'custom' ? syncedCustom(item) : { ...item };
  // (valeur saisie à la main des cartes « Autres » et des exemplaires gradés : gardée)
  if (item.tcg !== 'custom' && !item.grading) for (const f of PRICE_FIELDS) delete out[f];
  if (isLocalFile(item.image)) {
    out.photo = fileName(item.image);
    delete out.image;
  }
  if (isLocalFile(item.custom?.back)) {
    out.photoBack = fileName(item.custom.back);
    out.custom = { ...out.custom, back: null };
  }
  return JSON.parse(JSON.stringify(out)); // Firestore refuse les `undefined`
}

function profilePayload(settings) {
  const out = {};
  for (const k of SYNCED_SETTINGS) out[k] = settings[k] ?? null;
  if (out.avatar?.type === 'photo') out.avatar = { type: 'photo', photo: fileName(out.avatar.uri) };
  return JSON.parse(JSON.stringify(out));
}

// Photo réduite (500 px de large, JPEG) : tient largement dans un document Firestore (1 Mo maximum).
async function photoBase64(uri, width = 500) {
  const ref = await ImageManipulator.manipulate(uri).resize({ width }).renderAsync();
  const res = await ref.saveAsync({ compress: 0.6, format: SaveFormat.JPEG, base64: true });
  return res.base64;
}

// Photo téléchargée du compte, rangée avec les autres photos de l'appli (même nom de fichier que sur l'autre téléphone).
async function restorePhoto(uid, name, folder) {
  const dir = new Directory(Paths.document, folder);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const file = new File(dir, name);
  if (file.exists) return file.uri;
  const snap = await getDoc(doc(db, 'users', uid, 'photos', docId(name)));
  if (!snap.exists()) return null;
  file.write(snap.data().data, { encoding: 'base64' });
  return file.uri;
}

// Propriétaire des données du téléphone : identifiant du compte, « guest » (utilisées sans compte), absent (appli
// antérieure à ce choix, déjà connectée : données considérées comme celles du compte).
const OWNER_KEY = 'data.owner';
// Dernière réinitialisation du compte déjà appliquée sur ce téléphone (date, voir resetAt dans users/{uid}).
const RESET_KEY = 'data.resetSeen';
const GUEST = 'guest';

// Données saisies sur le téléphone (cartes, liste de souhaits, alertes, sorties suivies, profil).
function localData(state, settings) {
  const cards = Object.keys(state.items || {}).length;
  const other = Object.keys(settings.wishlist || {}).length + Object.keys(settings.alerts || {}).length + (settings.followed || []).length;
  return { cards, any: cards > 0 || other > 0 || !!settings.pseudo || !!settings.avatar };
}

// Question posée à la connexion : 'transfer' ou 'erase' (effacement confirmé une seconde fois : irréversible).
function askTransfer({ email, otherAccount, cards }) {
  return new Promise((resolve) => {
    let confirmErase = null;
    const ask = () => Alert.alert(
      t('Transférer les données de ce téléphone ?'),
      [
        otherAccount
          ? t('Ce téléphone contient les données d’un autre compte ({cards}, liste de souhaits, alertes…).', { cards: plural(cards, '{n} carte', '{n} cartes') })
          : t('Tu as utilisé l’appli sans compte ({cards}, liste de souhaits, alertes…).', { cards: plural(cards, '{n} carte', '{n} cartes') }),
        t('Les transférer sur le compte {email} ? Sinon, elles seront effacées de ce téléphone et le compte gardera seulement ses propres données.', { email: email || '' }),
      ].join('\n\n'),
      [
        { text: t('Ne pas transférer'), style: 'destructive', onPress: () => confirmErase() },
        { text: t('Transférer'), onPress: () => resolve('transfer') },
      ],
      { cancelable: false },
    );
    confirmErase = () => Alert.alert(
      t('Effacer les données de ce téléphone ?'),
      t('Les cartes, la liste de souhaits et les alertes saisies sur ce téléphone seront effacées définitivement.'),
      [
        { text: t('Retour'), style: 'cancel', onPress: ask },
        { text: t('Effacer'), style: 'destructive', onPress: () => resolve('erase') },
      ],
      { cancelable: false },
    );
    ask();
  });
}

const SyncContext = createContext(null);

export function SyncProvider({ children }) {
  const collectionApi = useCollection();
  const { loaded, state, getState, applySync, refreshPrices } = collectionApi;
  const { settings, loaded: settingsLoaded, update: updateSettings } = useSettings();
  const [user, setUser] = useState(undefined); // undefined = pas encore connu
  const [status, setStatus] = useState({ state: 'idle', at: null, error: null });
  const [retry, setRetry] = useState(0); // nouvel essai de la fusion de connexion après un échec
  const failed = useRef(false);
  useEffect(() => {
    failed.current = status.state === 'error';
  }, [status]);
  const ready = useRef(false); // fusion initiale terminée : les envois peuvent commencer
  const sent = useRef({ items: {}, profile: null, photos: new Set() }); // dernier état envoyé
  // Date de la dernière réinitialisation du compte (gardée dans sa fiche : les autres téléphones effacent alors leur copie
  // au lieu de la renvoyer) ; sauvegarde en cours (attendue avant un effacement).
  const resetAt = useRef(0);
  const busy = useRef(Promise.resolve());
  const timer = useRef(null);
  const settingsRef = useRef(settings);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  // Compte e-mail : rien n'est sauvegardé tant que l'adresse n'est pas confirmée.
  const [verified, setVerified] = useState(false);
  useEffect(() => onUser((u) => {
    setUser(u || null);
    isVerified(u).then(setVerified);
    // Personne de connecté : les données saisies désormais sont « sans compte » (sauf si elles ont déjà un compte).
    if (!u) AsyncStorage.getItem(OWNER_KEY).then((o) => { if (!o) AsyncStorage.setItem(OWNER_KEY, GUEST); }).catch(() => {});
  }), []);
  const choice = useRef(null); // question en cours : { uid, promise } (une seule fois par connexion)
  const checkVerified = useCallback(async () => {
    const ok = await isVerified(user, true);
    setVerified(ok);
    return ok;
  }, [user]);

  // Envoie ce qui a changé depuis le dernier envoi.
  const push = useCallback(async (uid) => {
    const s = getState();
    const writes = [];
    const nextItems = { ...sent.current.items };
    for (const item of Object.values(s.items)) {
      const id = docId(item.key);
      const json = stable(payloadOf(item));
      if (nextItems[id] !== json) {
        writes.push([doc(db, 'users', uid, 'items', id), payloadOf(item)]);
        nextItems[id] = json;
      }
      if (isLocalFile(item.image)) writes.push(['photo', item.image]);
      if (isLocalFile(item.custom?.back)) writes.push(['photo', item.custom.back, BACK_WIDTH]);
    }
    for (const [key, at] of Object.entries(s.deleted || {})) {
      const id = docId(key);
      if (s.items[key] || nextItems[id] === `deleted:${at}`) continue;
      writes.push([doc(db, 'users', uid, 'items', id), { key, deleted: true, updatedAt: at }]);
      nextItems[id] = `deleted:${at}`;
    }
    const profile = { ...profilePayload(settingsRef.current), history: s.history, resetAt: resetAt.current || null };
    const profileJson = JSON.stringify(profile);
    if (profileJson !== sent.current.profile) writes.push([doc(db, 'users', uid), profile]);
    if (settingsRef.current.avatar?.type === 'photo') writes.push(['photo', settingsRef.current.avatar.uri]);

    // Photos : envoyées une seule fois chacune (le nom du fichier change quand la photo change).
    const photos = writes.filter(([w, uri]) => w === 'photo' && !sent.current.photos.has(fileName(uri)));
    for (const [, uri, width] of photos) {
      try {
        const data = await photoBase64(uri, width);
        await setDoc(doc(db, 'users', uid, 'photos', docId(fileName(uri))), { data });
      } catch {
        // photo illisible : la carte est quand même sauvegardée
      }
      sent.current.photos.add(fileName(uri));
    }
    const docs = writes.filter(([w]) => w !== 'photo');
    for (let i = 0; i < docs.length; i += 400) {
      const batch = writeBatch(db);
      for (const [ref, data] of docs.slice(i, i + 400)) batch.set(ref, data);
      await batch.commit();
    }
    sent.current.items = nextItems;
    sent.current.profile = profileJson;
  }, [getState]);

  const run = useCallback(async (uid, job) => {
    setStatus((s) => ({ ...s, state: 'syncing', error: null }));
    try {
      const p = job();
      busy.current = p.catch(() => {});
      await p;
      setStatus({ state: 'ok', at: Date.now(), error: null });
      return true;
    } catch (e) {
      setStatus({ state: 'error', at: Date.now(), error: e?.code === 'permission-denied' ? t('Accès refusé par Firebase (règles Firestore).') : e?.message || t('Erreur') });
      return false;
    }
  }, []);

  // Données de ce téléphone effacées : collection, historique, liste de souhaits, alertes, sorties suivies, pseudo,
  // avatar et photos (les préférences de l'appli restent : devise, son, langue…).
  const eraseLocal = useCallback(async () => {
    for (const item of Object.values(getState().items)) {
      for (const uri of [item.image, item.custom?.back]) if (isLocalFile(uri)) try { new File(uri).delete(); } catch { /* déjà absente */ }
    }
    if (settingsRef.current.avatar?.type === 'photo') try { new File(settingsRef.current.avatar.uri).delete(); } catch { /* déjà absente */ }
    applySync(() => ({ items: {}, history: [], pricesUpdatedAt: null, deleted: {} }));
    const cleared = { pseudo: '', avatar: null, followed: [], wishlist: {}, alerts: {}, collectionWatch: { enabled: false, percent: 20, minPrice: 5 }, updatedAt: 0 };
    updateSettings(cleared, { fromSync: true });
    settingsRef.current = { ...settingsRef.current, ...cleared };
    await new Promise((r) => setTimeout(r, 300)); // laisse React appliquer l'effacement
  }, [getState, applySync, updateSettings]);

  // Toutes les données du compte en ligne supprimées : cartes, photos, puis la fiche du compte (users/{uid}), remplacée
  // par le seul repère de réinitialisation (`mark`) quand le compte est gardé. Vérifié : plus aucune carte en ligne.
  // Listes lues sur le serveur (jamais dans le cache du téléphone, qui peut être incomplet). Renvoie le nombre de cartes
  // supprimées en ligne.
  const eraseCloud = useCallback(async (uid, { mark = false } = {}) => {
    let cards = 0;
    for (const sub of ['items', 'photos']) {
      const snap = await getDocsFromServer(collection(db, 'users', uid, sub));
      if (sub === 'items') cards = snap.docs.filter((d) => !d.data().deleted).length;
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = writeBatch(db);
        for (const d of snap.docs.slice(i, i + 400)) batch.delete(d.ref);
        await batch.commit();
      }
    }
    if (mark) {
      const at = Date.now();
      await setDoc(doc(db, 'users', uid), { resetAt: at });
      resetAt.current = at;
      await AsyncStorage.setItem(RESET_KEY, String(at)).catch(() => {});
    } else {
      await deleteDoc(doc(db, 'users', uid));
    }
    const left = await getDocsFromServer(collection(db, 'users', uid, 'items'));
    if (!left.empty) throw new Error(t('Effacement en ligne incomplet : réessaie.'));
    return cards;
  }, []);

  // Pause de la sauvegarde pendant un effacement (aucun envoi ne doit recréer ce qui vient d'être supprimé).
  const pause = () => {
    ready.current = false;
    clearTimeout(timer.current);
  };

  // « Réinitialiser » : tout effacer, sur ce téléphone et dans le compte en ligne (le compte reste, vide).
  const resetAll = useCallback(async () => {
    pause();
    await busy.current; // sauvegarde déjà lancée : terminée avant d'effacer (elle ne renverra rien après)
    let online = null; // cartes supprimées en ligne (null : pas de compte)
    try {
      if (user && verified) online = await eraseCloud(user.uid, { mark: true });
      await eraseLocal();
      return online;
    } finally {
      sent.current = { items: {}, profile: null, photos: new Set() };
      if (user && verified) ready.current = true; // sauvegarde reprise sur un compte vide
    }
  }, [user, verified, eraseCloud, eraseLocal]);

  // « Supprimer mon compte » : identité reconfirmée, données en ligne supprimées, compte supprimé, puis données de ce
  // téléphone effacées. `password` : comptes e-mail (erreur « needs-password » s'il manque).
  const deleteAccount = useCallback(async (password) => {
    if (!user) return;
    await confirmIdentity(password);
    pause();
    await busy.current;
    try {
      await eraseCloud(user.uid);
      await deleteAuthAccount();
    } catch (e) {
      if (verified) ready.current = true; // compte toujours là : la sauvegarde reprend
      throw e;
    }
    await eraseLocal();
    await AsyncStorage.setItem(OWNER_KEY, GUEST).catch(() => {});
    sent.current = { items: {}, profile: null, photos: new Set() };
  }, [user, verified, eraseCloud, eraseLocal]);

  // Connexion : fusion du téléphone et du compte, puis premier envoi.
  useEffect(() => {
    ready.current = false;
    sent.current = { items: {}, profile: null, photos: new Set() };
    if (!user || !verified || !loaded || !settingsLoaded) return;
    const uid = user.uid;
    let cancelled = false;
    let retryTimer = null;
    run(uid, async () => {
      // Données du téléphone d'un autre propriétaire (sans compte, autre compte) : transférer ou effacer ?
      const owner = await AsyncStorage.getItem(OWNER_KEY).catch(() => null);
      let mode = 'sync';
      const mine = localData(getState(), settingsRef.current);
      if (owner && owner !== uid && mine.any) {
        if (choice.current?.uid !== uid) {
          choice.current = { uid, promise: askTransfer({ email: user.email || user.displayName, otherAccount: owner !== GUEST, cards: mine.cards }) };
        }
        mode = await choice.current.promise;
      }
      if (cancelled) return;
      if (mode === 'erase') {
        await eraseLocal();
        if (cancelled) return;
      }
      const [profileSnap, itemsSnap, photosSnap] = await Promise.all([
        getDoc(doc(db, 'users', uid)),
        getDocs(collection(db, 'users', uid, 'items')),
        getDocs(collection(db, 'users', uid, 'photos')),
      ]);
      if (cancelled) return;
      for (const p of photosSnap.docs) sent.current.photos.add(decodeURIComponent(p.id));

      // Compte réinitialisé depuis un autre téléphone (ou avant une réinstallation) : la copie de ce téléphone date
      // d'avant, elle est effacée au lieu d'être renvoyée. Cartes en ligne antérieures à la réinitialisation (renvoyées
      // par une ancienne copie) : supprimées.
      const markedAt = profileSnap.exists() ? profileSnap.data().resetAt || 0 : 0;
      resetAt.current = markedAt;
      const seen = Number(await AsyncStorage.getItem(RESET_KEY).catch(() => 0)) || 0;
      if (markedAt > seen && mode !== 'transfer') {
        await eraseLocal();
        await AsyncStorage.setItem(RESET_KEY, String(markedAt)).catch(() => {});
        if (cancelled) return;
      }
      const stale = itemsSnap.docs.filter((d) => markedAt && (d.data().updatedAt || d.data().addedAt || 0) < markedAt);
      for (let i = 0; i < stale.length; i += 400) {
        const batch = writeBatch(db);
        for (const d of stale.slice(i, i + 400)) batch.delete(d.ref);
        await batch.commit();
      }
      const staleIds = new Set(stale.map((d) => d.id));

      // Cartes : la version la plus récente de chaque carte l'emporte.
      const remote = itemsSnap.docs.filter((d) => !staleIds.has(d.id)).map((d) => [d.id, d.data()]);
      const local = getState();
      const incoming = [];
      for (const [id, r] of remote) {
        const key = r.key;
        const mine = local.items[key];
        const mineAt = mine ? mine.updatedAt || mine.addedAt || 0 : local.deleted?.[key] || 0;
        if ((r.updatedAt || 0) > mineAt) incoming.push(r);
        // ce qui est identique en ligne n'a pas besoin d'être renvoyé
        sent.current.items[id] = r.deleted ? `deleted:${r.updatedAt}` : stable(r);
      }
      // Photos des cartes reçues : téléchargées avant d'afficher les cartes.
      for (const r of incoming) {
        if (r.photo) r.image = (await restorePhoto(uid, r.photo, 'cards').catch(() => null)) || null;
        if (r.photoBack) r.custom = { ...r.custom, back: (await restorePhoto(uid, r.photoBack, 'cards').catch(() => null)) || null };
      }
      if (incoming.length) {
        applySync((prev) => {
          const items = { ...prev.items };
          const deleted = { ...prev.deleted };
          for (const r of incoming) {
            if (r.deleted) {
              delete items[r.key];
              deleted[r.key] = r.updatedAt;
            } else {
              const { photo, photoBack, ...rest } = r;
              const old = items[r.key];
              // prix du catalogue gardés s'ils sont déjà connus, sinon recalculés plus bas
              items[r.key] = { ...rest, price: rest.price ?? old?.price ?? null, priceAt: old?.priceAt ?? null, ...(old?.quote ? { quote: old.quote } : {}) };
              delete deleted[r.key];
            }
          }
          return { ...prev, items, deleted };
        });
      }

      // Profil : réglages les plus récents ; historique de valeur complété avec les jours manquants.
      const profile = profileSnap.exists() ? profileSnap.data() : null;
      // Transfert : listes réunies (liste de souhaits, alertes, sorties suivies), pseudo et avatar du compte gardés
      // s'il en a.
      if (profile && mode === 'transfer') {
        const local = settingsRef.current;
        const patch = {
          wishlist: { ...(profile.wishlist || {}), ...(local.wishlist || {}) },
          alerts: { ...(profile.alerts || {}), ...(local.alerts || {}) },
          followed: [...new Set([...(profile.followed || []), ...(local.followed || [])])],
          pseudo: profile.pseudo || local.pseudo || '',
        };
        if (profile.avatar?.type === 'photo') {
          const uri = await restorePhoto(uid, profile.avatar.photo, 'profile').catch(() => null);
          patch.avatar = uri ? { type: 'photo', uri } : local.avatar;
        } else patch.avatar = profile.avatar || local.avatar || null;
        updateSettings(patch); // date du jour : envoyé au compte
        settingsRef.current = { ...settingsRef.current, ...patch };
      }
      if (profile && mode !== 'transfer') {
        if ((profile.updatedAt || 0) > (settingsRef.current.updatedAt || 0)) {
          const patch = {};
          for (const k of SYNCED_SETTINGS) if (k in profile) patch[k] = profile[k];
          if (profile.avatar?.type === 'photo') {
            const uri = await restorePhoto(uid, profile.avatar.photo, 'profile').catch(() => null);
            patch.avatar = uri ? { type: 'photo', uri } : null;
          }
          updateSettings(patch, { fromSync: true });
          settingsRef.current = { ...settingsRef.current, ...patch };
        }
      }
      // Historique de valeur : complété avec les jours connus du compte.
      if (profile) {
        if (profile.history?.length) {
          applySync((prev) => {
            const byDate = new Map(profile.history.map((h) => [h.date, h]));
            for (const h of prev.history) byDate.set(h.date, h);
            return { ...prev, history: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-365) };
          });
        }
      }
      // laisse React appliquer la fusion avant le premier envoi
      await new Promise((r) => setTimeout(r, 300));
      if (cancelled) return;
      // Cartes reçues : prix du catalogue recalculés (non gardés en ligne), une fois la fusion appliquée.
      if (incoming.some((r) => !r.deleted && r.tcg !== 'custom')) refreshPrices();
      await push(uid);
      await AsyncStorage.setItem(OWNER_KEY, uid).catch(() => {}); // données du téléphone = celles de ce compte
      ready.current = true;
    }).then((ok) => {
      // Échec (pas de réseau au lancement…) : nouvel essai un peu plus tard, sans attendre un autre changement.
      if (!ok && !cancelled) retryTimer = setTimeout(() => setRetry((n) => n + 1), RETRY_DELAY);
    });
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
    };
  }, [user, verified, loaded, settingsLoaded, getState, applySync, updateSettings, refreshPrices, push, run, eraseLocal, retry]);

  // Chaque changement (collection ou profil) : envoi groupé quelques secondes plus tard.
  useEffect(() => {
    if (!user || !ready.current) return;
    clearTimeout(timer.current);
    // Envoi échoué : renvoyé tout seul un peu plus tard (jusqu'à réussir, ou jusqu'au prochain changement).
    const send = (delay) => {
      timer.current = setTimeout(async () => {
        if (!(await run(user.uid, () => push(user.uid))) && ready.current) send(RETRY_DELAY);
      }, delay);
    };
    send(PUSH_DELAY);
    return () => clearTimeout(timer.current);
  }, [user, state, settings, push, run]);

  const syncNow = useCallback(() => user && ready.current && run(user.uid, () => push(user.uid)), [user, push, run]);

  // Retour dans l'appli après un échec (réseau revenu entre-temps) : nouvel essai tout de suite.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active' || !failed.current || !user) return;
      if (ready.current) run(user.uid, () => push(user.uid));
      else setRetry((n) => n + 1);
    });
    return () => sub.remove();
  }, [user, push, run]);

  // ready n’est lu que dans syncNow (au toucher), jamais pendant le rendu.
  // eslint-disable-next-line react-hooks/refs
  return createElement(SyncContext.Provider, { value: { user, verified, checkVerified, status, syncNow, resetAll, deleteAccount } }, children);
}

export const useSync = () => useContext(SyncContext);
