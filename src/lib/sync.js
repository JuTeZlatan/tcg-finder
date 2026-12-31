// Sauvegarde de la collection et du profil sur le compte (Firestore), dans les deux sens :
// - à la connexion, à l'ouverture et au retour dans l'appli, la collection du téléphone et celle du compte sont réunies
//   (pour chaque carte, la modification la plus récente l'emporte ; une carte retirée reste retirée) ;
// - ensuite, chaque changement est envoyé quelques secondes après.
// Données : users/{uid} (profil, réglages, historique de valeur, marque de chaque téléphone), users/{uid}/items/{carte},
// users/{uid}/photos/{id} (photos des cartes Hobby et du profil, réduites, en base64 : sans Firebase Storage).
// Les prix des cartes du catalogue ne sont pas envoyés : chaque téléphone les recalcule.
// Ce qui est lu et écrit, et comment les changements sont réunis : src/lib/syncCore.js.
// Données du téléphone qui n'appartiennent pas au compte qui se connecte (appli utilisée sans compte, ou données d'un
// autre compte restées après une déconnexion) : on demande d'abord s'il faut les transférer sur ce compte (fusion)
// ou les effacer (le compte garde seulement ses propres données).
import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  FieldPath, Timestamp, collection, deleteDoc, doc, getCountFromServer, getDocFromServer, getDocsFromServer, query, serverTimestamp, setDoc, where, writeBatch,
} from 'firebase/firestore';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { Directory, File, Paths } from 'expo-file-system';
import { confirmIdentity, db, deleteAuthAccount, isVerified, onUser } from './firebase';
import { useCollection } from './collection';
import { readStore, writeStore } from './fileStore';
import { createSync, docId, isLocalFile } from './syncCore';
import { useSettings } from './settings';
import { errorText } from './errors';
import { ageOf } from './age';
import { plural, t } from './i18n';

const PUSH_DELAY = 3000;
const RETRY_DELAY = 30000; // nouvel essai après un échec (réseau…)
const CHECK_EVERY = 60000; // retour dans l'appli : au plus une vérification par minute (une lecture)

// Photo réduite (500 px de large, JPEG) : tient largement dans un document Firestore (1 Mo maximum). Une photo quand même
// trop lourde pour les règles de la base (firestore.rules) est réduite davantage : refusée, elle bloquerait toute la sauvegarde.
const PHOTO_MAX = 700000;
async function photoBase64(uri, width = 500) {
  const ref = await ImageManipulator.manipulate(uri).resize({ width }).renderAsync();
  const res = await ref.saveAsync({ compress: 0.6, format: SaveFormat.JPEG, base64: true });
  return res.base64.length > PHOTO_MAX && width > 200 ? photoBase64(uri, Math.round(width * 0.6)) : res.base64;
}

// Photo téléchargée du compte, rangée avec les autres photos de l'appli (même nom de fichier que sur l'autre téléphone).
// Écrite à côté puis renommée : une coupure pendant l'écriture ne laisse pas une photo abîmée.
const photoFile = (name, folder) => {
  const dir = new Directory(Paths.document, folder);
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return new File(dir, name);
};
const files = {
  find: (name, folder) => {
    const file = photoFile(name, folder);
    return file.exists && file.size > 0 ? file.uri : null;
  },
  restore: async (name, folder, data) => {
    const part = photoFile(`${name}.part`, folder);
    await part.write(data, { encoding: 'base64' });
    await part.move(photoFile(name, folder), { overwrite: true });
    return photoFile(name, folder).uri;
  },
  encode: photoBase64,
};

// Base du compte (Firestore). Toujours lue sur le serveur : la copie du téléphone peut être vide ou incomplète.
const itemRef = (uid, id) => doc(db, 'users', uid, 'items', id);
const photoRef = (uid, name) => doc(db, 'users', uid, 'photos', docId(name));
const cloud = {
  profile: async (uid) => {
    const snap = await getDocFromServer(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const data = snap.data();
    return { ...data, syncedAt: data.syncedAt?.toMillis?.() ?? 0 };
  },
  items: async (uid, since) => {
    const all = collection(db, 'users', uid, 'items');
    const snap = await getDocsFromServer(since == null ? all : query(all, where('syncedAt', '>', Timestamp.fromMillis(since))));
    return snap.docs.map((d) => {
      const data = d.data();
      return { id: d.id, data: { ...data, syncedAt: data.syncedAt?.toMillis?.() ?? 0 } };
    });
  },
  photoCount: async (uid) => (await getCountFromServer(collection(db, 'users', uid, 'photos'))).data().count,
  photo: async (uid, name) => {
    const snap = await getDocFromServer(photoRef(uid, name));
    return snap.exists() ? snap.data().data : null;
  },
  putPhoto: (uid, name, data) => setDoc(photoRef(uid, name), { data }),
  commit: async (uid, writes) => {
    const batch = writeBatch(db);
    for (const w of writes) {
      if (w.item) batch.set(itemRef(uid, w.item), { ...w.data, syncedAt: serverTimestamp() });
      else if (w.profile) {
        // Seuls les champs donnés sont remplacés : les marques des autres téléphones restent.
        batch.set(
          doc(db, 'users', uid),
          { ...w.profile, syncedAt: serverTimestamp(), revs: { [w.device]: w.rev } },
          { mergeFields: [...Object.keys(w.profile), 'syncedAt', new FieldPath('revs', w.device)] },
        );
      } else if (w.dropItem) batch.delete(itemRef(uid, w.dropItem));
      else if (w.dropPhoto) batch.delete(photoRef(uid, w.dropPhoto));
    }
    await batch.commit();
  },
};
const store = {
  read: async () => { const r = await readStore('sync'); return r.status === 'ok' ? r.data : null; },
  write: (record) => writeStore('sync', record),
};
// Marque de ce téléphone dans le compte.
const DEVICE_KEY = 'sync.device';
async function deviceId() {
  const known = await AsyncStorage.getItem(DEVICE_KEY).catch(() => null);
  if (known) return known;
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  await AsyncStorage.setItem(DEVICE_KEY, id).catch(() => {});
  return id;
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
  return { cards, any: cards > 0 || other > 0 || !!settings.pseudo || !!settings.avatar || !!settings.cover };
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
  const syncing = useRef(false); // réunion téléphone / compte en cours
  const checkedAt = useRef(0); // dernière lecture du compte
  const [pushes, setPushes] = useState(0); // envoi à programmer (changements faits pendant une réunion)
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

  // Moteur des échanges (src/lib/syncCore.js), avec l'état du téléphone et la base du compte.
  const engine = useRef(null);
  const getEngine = useCallback(async () => {
    const device = await deviceId();
    engine.current ??= createSync({
      cloud,
      files,
      store,
      device,
      app: {
        getState,
        applySync,
        getSettings: () => settingsRef.current,
        updateSettings: (patch) => updateSettings(patch, { fromSync: true }),
        settle: () => new Promise((r) => setTimeout(r, 300)), // laisse React appliquer les changements
      },
    });
    return engine.current;
  }, [getState, applySync, updateSettings]);
  const forget = useCallback(async (uid = null) => (await getEngine()).forget(uid), [getEngine]);

  // Envoie ce qui a changé depuis le dernier envoi.
  const push = useCallback(async (uid) => (await getEngine()).push(uid, { resetAt: resetAt.current }), [getEngine]);

  const run = useCallback(async (uid, job) => {
    setStatus((s) => ({ ...s, state: 'syncing', error: null }));
    try {
      const p = busy.current.then(job); // un échange à la fois
      busy.current = p.catch(() => {});
      await p;
      setStatus({ state: 'ok', at: Date.now(), error: null });
      return true;
    } catch (e) {
      setStatus({ state: 'error', at: Date.now(), error: e?.code === 'permission-denied' ? t('Accès refusé par Firebase (règles Firestore).') : errorText(e) });
      return false;
    }
  }, []);

  // Données de ce téléphone effacées : collection, historique, liste de souhaits, alertes, sorties suivies, pseudo,
  // photos (les préférences de l'appli restent : devise, son, langue…).
  const eraseLocal = useCallback(async () => {
    for (const item of Object.values(getState().items)) {
      for (const uri of [item.image, item.custom?.back]) if (isLocalFile(uri)) try { new File(uri).delete(); } catch { /* déjà absente */ }
    }
    for (const p of [settingsRef.current.avatar, settingsRef.current.cover]) if (p?.type === 'photo') try { new File(p.uri).delete(); } catch { /* déjà absente */ }
    applySync(() => ({ items: {}, history: [], pricesUpdatedAt: null, deleted: {} }));
    const cleared = { pseudo: '', avatar: null, cover: null, followed: [], wishlist: {}, alerts: {}, collectionWatch: { enabled: false, percent: 20, minPrice: 5 }, updatedAt: 0 };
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
      // Horloge du téléphone en avance : l'heure du serveur est prise à la place, sinon les cartes ajoutées ensuite
      // passeraient pour antérieures à l'effacement, donc à supprimer.
      const ref = doc(db, 'users', uid);
      let at = Date.now();
      await setDoc(ref, { resetAt: at, syncedAt: serverTimestamp() });
      const server = (await getDocFromServer(ref)).data()?.syncedAt?.toMillis?.();
      if (server && server < at) {
        at = server;
        await setDoc(ref, { resetAt: at, syncedAt: serverTimestamp() });
      }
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
      await forget(user?.uid ?? null);
      if (user && verified) ready.current = true; // sauvegarde reprise sur un compte vide
    }
  }, [user, verified, eraseCloud, eraseLocal, forget]);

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
    await forget();
  }, [user, verified, eraseCloud, eraseLocal, forget]);

  // Réunion du téléphone et du compte, puis envoi de ce qui a changé ici. `cancelled()` : utilisateur déconnecté entre-temps.
  const exchange = useCallback(async (uid, { transfer = false, cancelled = () => false } = {}) => {
    const sync = await getEngine();
    const profile = await cloud.profile(uid);
    if (cancelled()) return;
    checkedAt.current = Date.now();
    // Compte réinitialisé depuis un autre téléphone (ou avant une réinstallation) : la copie de ce téléphone date
    // d'avant, elle est effacée au lieu d'être renvoyée.
    const markedAt = profile?.resetAt || 0;
    resetAt.current = markedAt;
    const seen = Number(await AsyncStorage.getItem(RESET_KEY).catch(() => 0)) || 0;
    if (markedAt > seen && !transfer) {
      await eraseLocal();
      await sync.forget(uid);
      await AsyncStorage.setItem(RESET_KEY, String(markedAt)).catch(() => {});
      if (cancelled()) return;
    }
    const res = await sync.merge(uid, { profile, transfer, markedAt, cancelled });
    if (!res || cancelled()) return;
    if (res.received) refreshPrices({ missing: true }); // cartes reçues : prix du catalogue recalculés (non gardés en ligne)
    await push(uid);
  }, [getEngine, eraseLocal, refreshPrices, push]);

  // Connexion et ouverture de l'appli : réunion du téléphone et du compte, puis premier envoi.
  useEffect(() => {
    ready.current = false;
    if (!user || !verified || !loaded || !settingsLoaded) return;
    const uid = user.uid;
    let cancelled = false;
    let retryTimer = null;
    syncing.current = true;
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
        await forget(uid);
        if (cancelled) return;
      }
      await exchange(uid, { transfer: mode === 'transfer', cancelled: () => cancelled });
      if (cancelled) return;
      await AsyncStorage.setItem(OWNER_KEY, uid).catch(() => {}); // données du téléphone = celles de ce compte
      ready.current = true;
      setPushes((n) => n + 1); // changements faits pendant la réunion : envoyés eux aussi
    }).then((ok) => {
      syncing.current = false;
      // Échec (pas de réseau au lancement…) : nouvel essai un peu plus tard, sans attendre un autre changement.
      if (!ok && !cancelled) retryTimer = setTimeout(() => setRetry((n) => n + 1), RETRY_DELAY);
    });
    return () => {
      cancelled = true;
      clearTimeout(retryTimer);
    };
  }, [user, verified, loaded, settingsLoaded, getState, exchange, run, eraseLocal, forget, retry]);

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
  }, [user, state, settings, pushes, push, run]);

  // Retour dans l'appli, ou « Collection sauvegardée » touché : cartes ajoutées entre-temps sur un autre téléphone
  // reçues, changements d'ici envoyés.
  const syncNow = useCallback(() => {
    if (!user) return;
    if (!ready.current) {
      if (!syncing.current) setRetry((n) => n + 1);
      return;
    }
    clearTimeout(timer.current);
    run(user.uid, () => exchange(user.uid, { cancelled: () => !ready.current })).then((ok) => ok && setPushes((n) => n + 1));
  }, [user, exchange, run]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && (failed.current || ageOf(checkedAt.current) > CHECK_EVERY)) syncNow();
    });
    return () => sub.remove();
  }, [syncNow]);

  // ready n’est lu que dans syncNow (au toucher), jamais pendant le rendu.
  // eslint-disable-next-line react-hooks/refs
  return createElement(SyncContext.Provider, { value: { user, verified, checkVerified, status, syncNow, resetAll, deleteAccount } }, children);
}

export const useSync = () => useContext(SyncContext);
