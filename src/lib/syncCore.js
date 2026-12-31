// Moteur de la sauvegarde en ligne (src/lib/sync.js s'en sert avec Firestore), sans React ni Firebase : testable dans Node.
//
// Pensé pour beaucoup d'utilisateurs (la base gratuite compte chaque carte lue ou écrite, tous comptes réunis) :
// - chaque carte en ligne porte la date de son dernier envoi (`syncedAt`, horloge du serveur) et la fiche du compte porte
//   une marque par téléphone (`revs`), changée dans la même écriture que chaque envoi de cartes. Au lancement et au
//   retour dans l'appli, une seule lecture (la fiche) suffit à savoir si un autre téléphone a changé quelque chose ;
//   alors seules les cartes changées sont lues ;
// - tout est relu une fois à la première connexion, puis tous les 14 jours par sécurité, et dès que la marque manque
//   (compte réinitialisé, ancienne version de l'appli) ;
// - les photos ne sont téléchargées que pour les cartes qui n'ont pas encore la leur sur ce téléphone.
// Le téléphone garde le souvenir du dernier échange (`record`, fichier store/sync.json) : ce qui a déjà été envoyé, et
// l'état commun des réglages, pour réunir ce que deux téléphones ont changé chacun de leur côté.
import { syncedCustom } from './pcRefresh';

const FULL_EVERY = 14 * 86400000;
const OVERLAP = 5000; // cartes envoyées au même instant par deux téléphones : relues un peu en arrière
const CLOCK_MARGIN = 5 * 60000; // écart ordinaire entre l'heure d'un téléphone et celle du serveur
const BATCH = 400; // écritures groupées (500 au plus par envoi chez Firestore)
const PRICE_FIELDS = ['price', 'priceAt', 'divergent'];
const BACK_WIDTH = 400; // dos d'une carte Hobby : plus petit que le recto (place partagée entre tous les comptes)
// Photos du profil : photo de profil et photo de fond (réglage → largeur envoyée, sinon la largeur habituelle).
export const PROFILE_PHOTOS = { avatar: undefined, cover: 800 };
export const SYNCED_SETTINGS = ['pseudo', 'avatar', 'cover', 'setView', 'priceSource', 'currency', 'scanSound', 'scanVibrate', 'followed', 'wishlist', 'alerts', 'collectionWatch', 'updatedAt'];

export const docId = (key) => encodeURIComponent(key);
export const isLocalFile = (uri) => typeof uri === 'string' && uri.startsWith('file:');
export const fileName = (uri) => uri.split('/').pop();
// JSON aux clés triées : pour comparer une carte du téléphone avec sa copie en ligne.
export const stable = (v) => JSON.stringify(v, (k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
// Empreinte courte d'un texte (deux calculs indépendants et la longueur).
export function hashOf(s) {
  let a = 5381;
  let b = 52711;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = ((a << 5) + a + c) | 0;
    b = Math.imul(b ^ c, 16777619);
  }
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}.${s.length.toString(36)}`;
}

// Ce qui part en ligne pour une carte : sans les prix du catalogue ni le chemin local de la photo.
export function payloadOf(item) {
  // Carte Hobby : le prix enregistré avec elle, pas sa cote du jour (elle serait renvoyée chaque jour).
  const out = item.tcg === 'custom' ? syncedCustom(item) : { ...item };
  // (valeur saisie à la main des cartes Hobby et des exemplaires gradés : gardée)
  if (item.tcg !== 'custom' && !item.grading) for (const f of PRICE_FIELDS) delete out[f];
  delete out.rawPrice; // prix de la carte brute d'un exemplaire gradé : recalculé chaque jour
  if (isLocalFile(item.image)) {
    out.photo = fileName(item.image);
    delete out.image;
  } else if (item.photoLost) out.photo = item.photoLost;
  if (isLocalFile(item.custom?.back)) {
    out.photoBack = fileName(item.custom.back);
    out.custom = { ...out.custom, back: null };
  } else if (item.backLost) out.photoBack = item.backLost;
  delete out.photoLost;
  delete out.backLost;
  return JSON.parse(JSON.stringify(out)); // Firestore refuse les `undefined`
}
// Empreinte d'une carte : elle n'est renvoyée que si cette empreinte change (pas pour un nombre de cartes d'extension
// ou une date de prix recalculés chaque jour par chaque téléphone).
const hashes = new WeakMap(); // (une carte changée est un nouvel objet : l'empreinte des autres est déjà connue)
export function itemHash(item) {
  let hash = hashes.get(item);
  if (!hash) {
    const { setCount, priceAt, ...out } = payloadOf(item);
    hash = hashOf(stable(out));
    hashes.set(item, hash);
  }
  return hash;
}

const photosOf = (item) => [
  isLocalFile(item.image) && [fileName(item.image), item.image],
  isLocalFile(item.custom?.back) && [fileName(item.custom.back), item.custom.back, BACK_WIDTH],
].filter(Boolean);

// Réglages envoyés : les photos du profil sont rangées avec les autres photos.
export function profilePayload(settings) {
  const out = {};
  for (const k of SYNCED_SETTINGS) out[k] = settings[k] ?? null;
  for (const k of Object.keys(PROFILE_PHOTOS)) if (out[k]?.type === 'photo') out[k] = { type: 'photo', photo: out[k].photo ?? fileName(out[k].uri) };
  return JSON.parse(JSON.stringify(out));
}
// Même empreinte pour la copie en ligne d'une carte (`deleted:…` : carte retirée).
const removedMark = (at) => `deleted:${at}`;
function remoteHash({ syncedAt, setCount, priceAt, ...data }) {
  return data.deleted ? removedMark(data.updatedAt) : hashOf(stable(data));
}
// Champs recalculés par chaque téléphone : ce ne sont pas des changements faits par l'utilisateur.
const VOLATILE = ['price', 'priceAt', 'triggered', 'notifiedPrice', 'notifiedAt', 'basePrice'];
const core = (e) => {
  if (!e || typeof e !== 'object') return e;
  const out = { ...e };
  for (const f of VOLATILE) delete out[f];
  return out;
};
const same = (a, b) => stable(a ?? null) === stable(b ?? null);
const coreMap = (m) => Object.fromEntries(Object.entries(m || {}).map(([k, e]) => [k, core(e)]));
// (prix relevés et valeur du jour laissés de côté : la fiche n'est pas réécrite pour eux seuls)
const profileHash = (p, history) => hashOf(stable({ ...p, wishlist: coreMap(p.wishlist), alerts: coreMap(p.alerts), history: (history || []).map((h) => h.date) }));

// Réglages de deux téléphones réunis. `base` : dernier état commun ; pour chaque réglage, chaque carte recherchée, chaque
// alerte et chaque sortie suivie, ce qui a changé d'un seul côté est gardé ; changé des deux côtés : le plus récent.
// Sans état commun (première connexion de ce téléphone) : les réglages les plus récents.
export function mergeProfile(base, local, remote) {
  const remoteNewer = (remote.updatedAt || 0) > (local.updatedAt || 0);
  if (!base) return remoteNewer ? { ...local, ...remote } : { ...local };
  const pick = (b, l, r) => {
    const mine = !same(core(b), core(l));
    const theirs = !same(core(b), core(r));
    if (mine !== theirs) return mine ? l : r;
    if (!mine && !same(l, r)) return (r?.priceAt || 0) > (l?.priceAt || 0) ? r : l; // seulement un prix plus récent
    return remoteNewer ? r : l;
  };
  const out = {};
  for (const k of SYNCED_SETTINGS) {
    if (k === 'updatedAt') continue;
    if (k === 'wishlist' || k === 'alerts') {
      const maps = [base[k], local[k], remote[k]].map((m) => m || {});
      out[k] = {};
      for (const id of new Set([...Object.keys(maps[1]), ...Object.keys(maps[2])])) {
        const e = pick(maps[0][id], maps[1][id], maps[2][id]);
        if (e != null) out[k][id] = e;
      }
    } else if (k === 'followed') {
      const [b, l, r] = [base[k], local[k], remote[k]].map((x) => new Set(x || []));
      out[k] = [...new Set([...l, ...r])].filter((x) => (l.has(x) && r.has(x)) || !b.has(x));
    } else out[k] = pick(base[k], local[k], remote[k]) ?? null;
  }
  out.updatedAt = Math.max(local.updatedAt || 0, remote.updatedAt || 0);
  return out;
}

const mapLimit = async (list, limit, fn) => {
  const queue = [...list];
  await Promise.all(Array.from({ length: Math.min(limit, queue.length) }, async () => {
    while (queue.length) await fn(queue.shift());
  }));
};
const updatedOf = (i) => i?.updatedAt || i?.addedAt || 0;

// cloud : { profile(uid), items(uid, depuis|null), photoCount(uid), photo(uid, nom), putPhoto(uid, nom, données), commit(uid, écritures) }
//   écritures : { item: id, data } | { profile: données, device, rev } | { dropItem: id } | { dropPhoto: nom }
// app : { getState(), applySync(fn), getSettings(), updateSettings(patch), settle() }
// files : { restore(nom, dossier, données) → adresse, find(nom, dossier) → adresse|null, encode(adresse, largeur) → base64|null }
// store : { read() → record|null, write(record) }
export function createSync({ cloud, app, files, store, device, now = Date.now }) {
  let rec = null;
  const reset = () => { rec = { uid: null, items: {}, photos: {}, base: null, profile: null, revs: null, cursor: 0, fullAt: 0 }; };
  reset();
  const save = () => store.write(rec);

  // Photo du compte → adresse sur le téléphone ; null si elle n'existe pas en ligne. Réseau coupé : erreur (tout sera
  // repris plus tard), jamais une carte enregistrée sans sa photo.
  const restorePhoto = async (uid, name, folder) => {
    const there = files.find(name, folder);
    if (there) return there;
    const data = await cloud.photo(uid, name);
    return data ? files.restore(name, folder, data) : null;
  };

  // Envoie ce qui a changé depuis le dernier envoi.
  async function push(uid, { resetAt = 0 } = {}) {
    const s = app.getState();
    const settings = app.getSettings();
    const writes = []; // [écriture, identifiant, empreinte]
    const photos = [];
    const used = new Set();
    for (const item of Object.values(s.items)) {
      const id = docId(item.key);
      const hash = itemHash(item);
      if (rec.items[id] !== hash) writes.push([{ item: id, data: payloadOf(item) }, id, hash]);
      for (const [name, uri, width] of photosOf(item)) {
        used.add(name);
        if (!(name in rec.photos)) photos.push([name, uri, width, id]);
      }
      for (const name of [item.photoLost, item.backLost]) if (name) used.add(name);
    }
    for (const [key, at] of Object.entries(s.deleted || {})) {
      const id = docId(key);
      if (s.items[key] || rec.items[id] === removedMark(at)) continue;
      writes.push([{ item: id, data: { key, deleted: true, updatedAt: at } }, id, removedMark(at)]);
    }
    const profile = profilePayload(settings);
    for (const [k, width] of Object.entries(PROFILE_PHOTOS)) {
      if (profile[k]?.type !== 'photo') continue;
      used.add(profile[k].photo);
      if (!(profile[k].photo in rec.photos)) photos.push([profile[k].photo, settings[k].uri, width, k]);
    }

    let changed = photos.length > 0;
    try {
      // Photos d'abord : une carte en ligne ne parle jamais d'une photo qui n'y est pas. Envoyées une seule fois chacune
      // (le nom du fichier change quand la photo change).
      await mapLimit(photos, 3, async ([name, uri, width, id]) => {
        const data = await files.encode(uri, width).catch(() => null); // illisible : la carte est quand même sauvegardée
        if (data) await cloud.putPhoto(uid, name, data);
        rec.photos[name] = id;
      });
      // Photos remplacées, ou de cartes retirées : supprimées en ligne.
      const gone = Object.entries(rec.photos).filter(([name, id]) => !used.has(name) && (id in PROFILE_PHOTOS || !s.items[decodeURIComponent(id)] || photosOf(s.items[decodeURIComponent(id)]).length));

      const hash = profileHash(profile, s.history);
      // (fiche sans marque : compte tout neuf, vidé, ou écrit par une ancienne version de l'appli)
      const unmarked = !Object.keys(rec.revs || {}).length;
      const full = writes.length || hash !== rec.profile || unmarked;
      const all = [...gone.map(([name]) => [{ dropPhoto: name }]), ...writes];
      if (!all.length && !full) return 0;
      changed = true;
      // Chaque groupe de cartes part avec la marque de ce téléphone : même coupé au milieu, ce qui est arrivé en ligne
      // sera vu par les autres téléphones. Les réglages partent avec le dernier groupe.
      for (let i = 0; i === 0 || i < all.length; i += BATCH) {
        const part = all.slice(i, i + BATCH);
        const last = i + BATCH >= all.length && full;
        const cards = part.some(([w]) => w.item);
        const rev = cards || (last && unmarked) ? Math.max(now(), (rec.revs?.[device] || 0) + 1) : rec.revs?.[device] ?? 0;
        const mark = cards || last ? [{ profile: last ? { ...profile, history: s.history || [], resetAt: resetAt || null } : {}, device, rev }] : [];
        await cloud.commit(uid, [...part.map(([w]) => w), ...mark]);
        for (const [w, id, h] of part) {
          if (id) rec.items[id] = h;
          if (w.dropPhoto) delete rec.photos[w.dropPhoto];
        }
        if (mark.length) rec.revs = { ...rec.revs, [device]: rev };
        if (last) {
          rec.profile = hash;
          rec.base = profile;
        }
      }
      return all.length;
    } finally {
      if (changed) save(); // (même après un échec : ce qui est déjà parti ne sera pas renvoyé)
    }
  }

  // Réunit le téléphone et le compte. `transfer` : données d'un autre propriétaire versées dans ce compte.
  // Renvoie { received, read } (cartes reçues, cartes lues en ligne).
  async function merge(uid, { profile, transfer = false, markedAt = 0, cancelled = () => false } = {}) {
    if (rec.uid !== uid) rec = (await Promise.resolve(store.read()).catch(() => null)) || rec;
    if (rec.uid !== uid || transfer) {
      reset();
      rec.uid = uid;
    }
    // Cartes envoyées autrefois et absentes de ce téléphone sans y avoir été retirées (fichier de la collection perdu) :
    // tout est relu, elles reviennent du compte.
    const before = app.getState();
    const lost = Object.entries(rec.items).some(([id, h]) => {
      const key = decodeURIComponent(id);
      return !h.startsWith('deleted:') && !before.items[key] && !before.deleted?.[key];
    });
    const full = lost || !profile?.revs || !rec.revs || now() - rec.fullAt > FULL_EVERY;
    if (!full && same(profile.revs, rec.revs)) {
      // Aucune carte changée par un autre téléphone : tout ce qui a été envoyé jusqu'ici est connu. Restent les réglages.
      rec.cursor = Math.max(rec.cursor, profile.syncedAt || 0);
      if (profileHash(profilePayload(profile), profile.history) !== rec.profile) await mergeSettings(uid, profile, false);
      save();
      return { received: 0, read: 0 };
    }
    let remote = await cloud.items(uid, full ? null : Math.max(0, rec.cursor - OVERLAP));
    if (cancelled()) return null;
    const read = remote.length;
    const agreed = rec.items; // état de chaque carte au dernier échange
    // Cartes en ligne antérieures à la dernière réinitialisation du compte (renvoyées par une ancienne copie) : supprimées.
    // (date d'effacement plus récente que le dernier envoi au serveur : horloge fausse, rien n'est supprimé d'après elle)
    if (markedAt && markedAt <= (profile?.syncedAt || Infinity) + CLOCK_MARGIN) {
      const stale = remote.filter((r) => updatedOf(r.data) < markedAt);
      for (let i = 0; i < stale.length; i += BATCH) await cloud.commit(uid, stale.slice(i, i + BATCH).map((r) => ({ dropItem: r.id })));
      remote = remote.filter((r) => updatedOf(r.data) >= markedAt);
    }
    if (full) {
      // Photos en ligne : celles dont parlent les cartes du compte (sans les télécharger). S'il en manque, celles de ce
      // téléphone sont renvoyées.
      const known = {};
      for (const { id, data } of remote) for (const name of [data.photo, data.photoBack]) if (name && !data.deleted) known[name] = id;
      for (const k of Object.keys(PROFILE_PHOTOS)) if (profile?.[k]?.type === 'photo') known[profile[k].photo] = k;
      const count = Object.keys(known).length;
      rec.photos = count && (await cloud.photoCount(uid)) >= count ? known : {};
      rec.items = {};
    } else {
      for (const { id, data } of remote) for (const name of [data.photo, data.photoBack]) if (name && !data.deleted) rec.photos[name] = id;
    }

    // Cartes : ce qui a changé d'un seul côté depuis le dernier échange est gardé, sans regarder les dates (l'horloge
    // d'un téléphone peut avoir été fausse : une carte rajoutée passerait pour plus ancienne que son retrait et
    // disparaîtrait). Changée des deux côtés, ou premier échange : la plus récente, jamais datée d'après son envoi.
    const newer = (s, r) => {
      const item = s.items[r.key];
      const gone = s.deleted?.[r.key];
      if (!item && !gone) return true;
      if (item ? !r.deleted && updatedOf(r) === updatedOf(item) : r.deleted) return false;
      const last = agreed[docId(r.key)];
      const mine = last === (item ? itemHash(item) : removedMark(gone)); // inchangée ici
      const theirs = last === remoteHash(r); // inchangée en ligne
      if (last && mine !== theirs) return mine;
      return Math.min(updatedOf(r), r.syncedAt || Infinity) > Math.min(item ? updatedOf(item) : gone, now());
    };
    const incoming = remote.map((r) => ({ ...r.data })).filter((r) => r.key && newer(app.getState(), r));
    // Photos des cartes reçues : téléchargées avant d'afficher les cartes. Introuvable en ligne : son nom est gardé avec
    // la carte (la copie en ligne n'est pas modifiée pour autant).
    await mapLimit(incoming.filter((r) => !r.deleted && (r.photo || r.photoBack)), 4, async (r) => {
      if (r.photo) {
        r.image = await restorePhoto(uid, r.photo, 'cards');
        if (!r.image) r.photoLost = r.photo;
      }
      if (r.photoBack) {
        const back = await restorePhoto(uid, r.photoBack, 'cards');
        r.custom = { ...r.custom, back };
        if (!back) r.backLost = r.photoBack;
      }
    });
    if (cancelled()) return null;
    if (incoming.length) {
      app.applySync((prev) => {
        const items = { ...prev.items };
        const deleted = { ...prev.deleted };
        for (const r of incoming) {
          if (!newer(prev, r)) continue; // changée sur ce téléphone pendant ce temps
          if (r.deleted) {
            delete items[r.key];
            deleted[r.key] = r.updatedAt;
          } else {
            const { photo, photoBack, syncedAt, ...rest } = r;
            const old = items[r.key];
            // prix du catalogue gardés s'ils sont déjà connus, sinon recalculés ensuite
            items[r.key] = { ...rest, price: rest.price ?? old?.price ?? null, priceAt: old?.priceAt ?? null, ...(old?.quote ? { quote: old.quote } : {}) };
            delete deleted[r.key];
          }
        }
        return { ...prev, items, deleted };
      });
      await app.settle();
      if (cancelled()) return null;
    }
    // Souvenir de ce qui est d'accord des deux côtés : ce qui ne l'est pas (carte changée ici) partira au prochain envoi.
    // Carte écrite par une ancienne version de l'appli (sans date d'envoi) : renvoyée une fois, sinon les autres
    // téléphones, qui ne lisent que les cartes récemment envoyées, ne la verraient pas.
    const s = app.getState();
    for (const { id, data } of remote) {
      const mine = s.items[data.key];
      if (!data.syncedAt) delete rec.items[id];
      else if (data.deleted) {
        if (!mine) rec.items[id] = removedMark(s.deleted?.[data.key] ?? data.updatedAt);
        else delete rec.items[id];
      } else if (mine && updatedOf(mine) === updatedOf(data)) rec.items[id] = itemHash(mine);
      else delete rec.items[id];
      rec.cursor = Math.max(rec.cursor, data.syncedAt || 0);
    }

    if (profile) await mergeSettings(uid, profile, transfer);
    rec.revs = profile?.revs || {};
    if (full) rec.fullAt = now();
    save();
    return { received: incoming.filter((r) => !r.deleted && r.tcg !== 'custom').length, read };
  }

  async function mergeSettings(uid, profile, transfer) {
    const local = app.getSettings();
    const mine = profilePayload(local);
    const theirs = profilePayload(profile);
    let next;
    if (transfer) {
      // Transfert : listes réunies, pseudo et photos de profil du compte gardés s'il en a.
      next = {
        ...mine,
        wishlist: { ...theirs.wishlist, ...mine.wishlist },
        alerts: { ...theirs.alerts, ...mine.alerts },
        followed: [...new Set([...(theirs.followed || []), ...(mine.followed || [])])],
        pseudo: theirs.pseudo || mine.pseudo || '',
        avatar: theirs.avatar || mine.avatar,
        cover: theirs.cover || mine.cover,
        updatedAt: now(),
      };
    } else next = mergeProfile(rec.base, mine, theirs);
    const patch = {};
    for (const k of SYNCED_SETTINGS) if (next[k] != null && !same(next[k], mine[k])) patch[k] = next[k];
    for (const k of Object.keys(PROFILE_PHOTOS)) {
      if (next[k] == null && mine[k] != null) patch[k] = null;
      if (patch[k]?.type !== 'photo') continue;
      const uri = await restorePhoto(uid, patch[k].photo, 'profile');
      if (uri) patch[k] = { type: 'photo', uri };
      else delete patch[k];
    }
    if (Object.keys(patch).length) app.updateSettings({ updatedAt: next.updatedAt, ...patch });
    // Historique de valeur : complété avec les jours connus du compte.
    if (profile.history?.length) {
      const known = new Set((app.getState().history || []).map((h) => h.date));
      if (profile.history.some((h) => !known.has(h.date))) {
        app.applySync((prev) => {
          const byDate = new Map(profile.history.map((h) => [h.date, h]));
          for (const h of prev.history || []) byDate.set(h.date, h);
          return { ...prev, history: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)).slice(-365) };
        });
      }
    }
    await app.settle();
    rec.base = theirs;
    rec.profile = profileHash(theirs, profile.history);
  }

  return {
    push,
    merge,
    // Oublie le dernier échange (compte vidé, déconnexion) : la prochaine fusion relira tout.
    forget: (uid = null) => { reset(); rec.uid = uid; save(); },
    record: () => rec,
  };
}
