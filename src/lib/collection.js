// Collection personnelle, enregistrée sur le téléphone (fichier, src/lib/fileStore.js).
// Chaque carte garde sa langue, son extension et son dernier prix connu : la collection s'affiche sans réseau,
// et « Mettre à jour les prix » rafraîchit les valeurs depuis les mêmes sources que la recherche.
import { createContext, createElement, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { getTcg, dataLang } from '../api';
import { publication } from '../api/dataSource';
import { renewData, troubles } from '../api/http';
import { DATA_URL } from '../config';
import { averagePrice, getUsdToEur, loadRates } from './prices';
import { gradePatch, refreshQuotes, savedQuote } from './pcRefresh';
import { lookupPrices, priceEnabled } from './webLens';
import { baseFinish, currentFinish, finishesOf } from './finishCore';
import { readStore, writeStore } from './fileStore';
import { cardMoves } from './cardMoves';
import { ageOf } from './age';
import { t } from './i18n';

const STORAGE_KEY = 'collection.v1'; // ancien emplacement (AsyncStorage), repris une fois dans le fichier
const STORE_FILE = 'collection';

// Collection enregistrée sur le téléphone (fichier ; reprise de l'ancien emplacement au premier lancement).
// Ancienne copie illisible : laissée telle quelle (jamais effacée) ; la copie en ligne du compte reste disponible.
export async function loadCollection() {
  const r = await readStore(STORE_FILE);
  if (r.status === 'ok') return r.data;
  let raw = null;
  try {
    raw = await AsyncStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  const data = JSON.parse(raw);
  if (writeStore(STORE_FILE, data)) await AsyncStorage.removeItem(STORAGE_KEY).catch(() => {});
  return data;
}
// `deleted` : cartes retirées (clé → date), pour que la sauvegarde en ligne ne les fasse pas revenir.
const EMPTY = { items: {}, history: [], pricesUpdatedAt: null, deleted: {} };
const today = () => new Date().toISOString().slice(0, 10);
// Jours affichés, dans l'ordre. Un jour à venir (horloge du téléphone avancée ce jour-là) est laissé de côté.
const shownHistory = (history) => history.filter((h) => h.date <= today()).sort((a, b) => a.date.localeCompare(b.date));

// `finish` : version de la carte (foil, reverse…) quand ce n'est pas la version de référence.
export const itemKey = (tcgId, lang, setId, cardId, finish) => `${tcgId}|${lang}|${setId ?? ''}|${cardId}${finish ? `|${finish}` : ''}`;
// Exemplaire gradé (« PSA 9 », « PCA 8.5 ») : rangé à part de la carte brute, avec sa propre valeur.
export const gradingLabel = (g) => (g ? `${g.company} ${g.grade}` : null);
const gradingSuffix = (g) => (g ? `|g:${g.company}-${g.grade}` : '');

// Prix moyen (EUR) + infos d'extension d'une carte, depuis le même connecteur que la recherche.
// `finish`, `base` : version de l'exemplaire (voir currentFinish). `versionMissing` : plus aucun site ne la cote
// aujourd'hui — le dernier prix connu est à garder, jamais remplacé par celui d'une autre version.
export async function fetchCardInfo(tcgId, cardId, setId, lang, finish, base) {
  const tcg = getTcg(tcgId);
  const l = dataLang(tcg, lang);
  const [card, fx] = await Promise.all([(tcg.getCard.fresh || tcg.getCard)(cardId, setId || null, l), getUsdToEur()]); // prix à jour
  const resolvedSetId = setId || card.setId || null;
  let setCount = null;
  let setName = card.setName || null;
  try {
    const set = (await tcg.getSets(l)).find((s) => String(s.id) === String(resolvedSetId));
    setCount = set?.count ?? null;
    setName = setName || set?.name || null;
  } catch {
    // liste des extensions indisponible : la complétion sera calculée plus tard
  }
  const version = currentFinish(card.prices, finish, base);
  const avg = version.missing ? null : averagePrice(card.prices, fx, { finish: version.finish });
  return {
    name: card.name,
    image: card.image,
    rarity: card.details?.find(([k]) => k === 'rarity')?.[1] ?? null,
    setId: resolvedSetId,
    setName,
    setCount,
    price: avg ? Math.round(avg.value * 100) / 100 : null,
    divergent: !!avg?.divergent,
    versionMissing: version.missing,
    version: version.finish,
    // Version de référence du jour ; `several` : la carte en a plusieurs, elle est donc sûre.
    base: baseFinish(card.prices),
    several: finishesOf(card.prices).length > 1,
  };
}

// Ce qui est enregistré avec l'exemplaire : prix (gardé tel quel si sa version n'est plus cotée) et nom de sa version
// de référence (`base`), pour le reconnaître si les versions vendues changent.
function itemPatch({ versionMissing, version, base, several, ...info }, item, { adding = false } = {}) {
  const out = { ...info, priceAt: Date.now() };
  if (versionMissing) for (const k of ['price', 'divergent']) delete out[k];
  if (!item.finish && !item.base && base && (adding || several)) out.base = base;
  return out;
}

const CollectionContext = createContext(null);

const HOBBY_RETRIES = [2 * 60000, 5 * 60000];
const HOUR = 3600 * 1000;
const PATCH_DELAY = 1000; // prix reçus : appliqués ensemble, une fois par seconde (pas un affichage par carte)
const SAVE_DELAY = 3000; // prix reçus : enregistrés peu après ; tout autre changement l'est immédiatement
const RETRY_DELAY = 30 * 60000; // mise à jour des prix incomplète (réseau, site en panne) : pas de nouvel essai avant
const GIVE_UP = 12; // cartes en échec d'affilée : le réseau est coupé, inutile d'essayer les autres

// Carte introuvable sur son site : ce n'est pas une panne, la redemander ne servirait à rien.
const isMissing = (e) => (e?.status >= 400 && e.status < 500 && e.status !== 429) || e?.message === 'Carte introuvable';

export function CollectionProvider({ children }) {
  const [state, setState] = useState(EMPTY);
  const [loaded, setLoaded] = useState(false);
  const [refresh, setRefresh] = useState(null); // { done, total } pendant une mise à jour des prix
  // Dernier état connu, lu par les actions (add, refreshPrices) sans les recréer à chaque changement.
  const stateRef = useRef(state);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    loadCollection()
      .then((data) => data && setState({ ...EMPTY, ...data }))
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  // Enregistrement : tout de suite pour ce que fait l'utilisateur ; peu après pour les prix reçus (une grande collection
  // pèse plusieurs Mo), et au plus tard quand l'appli passe en arrière-plan.
  const urgent = useRef(false);
  const saveTimer = useRef(null);
  const saveFailed = useRef(false);
  const save = useCallback(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = null;
    urgent.current = false;
    if (writeStore(STORE_FILE, stateRef.current)) saveFailed.current = false;
    else if (!saveFailed.current) {
      saveFailed.current = true; // (un seul message, pas un à chaque changement)
      Alert.alert(t('Collection non enregistrée'), t('L’enregistrement sur ce téléphone a échoué. Libère un peu d’espace de stockage, puis rouvre l’appli : tes derniers changements ne sont pas encore gardés.'));
    }
  }, []);
  useEffect(() => {
    if (!loaded) return;
    if (urgent.current) save();
    else saveTimer.current ??= setTimeout(save, SAVE_DELAY);
  }, [state, loaded, save]);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s !== 'active' && saveTimer.current) save(); });
    return () => sub.remove();
  }, [save]);

  // `quiet` : prix reçus, à enregistrer un peu plus tard. Point d'historique du jour (valeur totale) à chaque changement.
  const update = useCallback((fn, { quiet = false } = {}) => {
    if (!quiet) urgent.current = true;
    setState((prev) => {
      const next = fn(prev);
      const value = Object.values(next.items).reduce((s, i) => s + (i.price || 0) * i.qty, 0);
      const history = next.history.filter((h) => h.date !== today());
      history.push({ date: today(), value: Math.round(value * 100) / 100 });
      history.sort((a, b) => a.date.localeCompare(b.date));
      const out = { ...next, history: history.slice(-365) };
      stateRef.current = out; // lu aussitôt par les actions (mise à jour des prix juste après une synchronisation)
      return out;
    });
  }, []);

  const patchItem = useCallback((key, patch) => {
    update((prev) => (prev.items[key] ? { ...prev, items: { ...prev.items, [key]: { ...prev.items[key], ...patch } } } : prev));
  }, [update]);

  // Prix et informations reçus pour une carte : appliqués par groupes (cent cartes scannées à la suite, mise à jour de
  // toute la collection…).
  const received = useRef(new Map()); // clé → changements
  const receivedTimer = useRef(null);
  const applyReceived = useCallback(() => {
    clearTimeout(receivedTimer.current);
    receivedTimer.current = null;
    if (!received.current.size) return;
    const patches = [...received.current];
    received.current = new Map();
    update((prev) => {
      const items = { ...prev.items };
      for (const [key, patch] of patches) if (items[key]) items[key] = { ...items[key], ...patch };
      return { ...prev, items };
    }, { quiet: true });
  }, [update]);
  const receive = useCallback((key, patch) => {
    received.current.set(key, { ...received.current.get(key), ...patch });
    receivedTimer.current ??= setTimeout(applyReceived, PATCH_DELAY);
  }, [applyReceived]);

  // Ajoute `delta` exemplaires d'une carte (summary = ce qu'on connaît déjà : nom, image, numéro…).
  const add = useCallback((tcgId, lang, setId, summary, delta = 1) => {
    // Depuis la recherche, l'extension n'est pas toujours connue : on reprend alors l'exemplaire déjà possédé.
    const existingKey = !setId
      ? Object.values(stateRef.current.items).find((i) => i.tcg === tcgId && i.lang === lang && i.cardId === summary.id && (i.finish ?? null) === (summary.finish ?? null) && gradingLabel(i.grading) === gradingLabel(summary.grading))?.key
      : null;
    const key = existingKey || itemKey(tcgId, lang, setId, summary.id, summary.finish) + gradingSuffix(summary.grading);
    const isNew = !stateRef.current.items[key];
    update((prev) => {
      const existing = prev.items[key];
      const item = existing
        ? { ...existing, qty: existing.qty + delta, updatedAt: Date.now() }
        : {
          key, tcg: tcgId, lang, cardId: summary.id, setId: setId ?? summary.setId ?? null, setName: summary.setName ?? null,
          setCount: null, name: summary.name, number: summary.number ?? null, image: summary.image ?? null,
          rarity: null, qty: delta, price: summary.price ?? null, priceAt: null, purchase: null, finish: summary.finish ?? null, finishName: summary.finishName ?? null,
          grading: summary.grading ?? null,
          addedAt: Date.now(), updatedAt: Date.now(),
        };
      return { ...prev, items: { ...prev.items, [key]: item } };
    });
    // Complète en arrière-plan : prix moyen, extension, nombre de cartes de l'extension.
    if (isNew) {
      fetchCardInfo(tcgId, summary.id, setId ?? summary.setId, lang, summary.finish)
        // Exemplaire gradé : sa valeur est celle saisie ; le prix de la carte brute est gardé à côté (rawPrice).
        .then((info) => {
          const patch = itemPatch(info, summary, { adding: true });
          receive(key, summary.grading
            ? { ...patch, price: summary.price ?? null, rawPrice: info.price, image: summary.image || info.image }
            : { ...patch, image: summary.image || info.image });
        })
        .catch(() => {});
    }
    return key;
  }, [update, receive]);

  const setQty = useCallback((key, qty) => {
    update((prev) => {
      if (!prev.items[key]) return prev;
      const items = { ...prev.items };
      let deleted = prev.deleted;
      if (qty <= 0) {
        delete items[key];
        deleted = { ...prev.deleted, [key]: Date.now() };
      } else items[key] = { ...items[key], qty, updatedAt: Date.now() };
      return { ...prev, items, deleted };
    });
  }, [update]);

  const setPurchase = useCallback((key, purchase) => patchItem(key, { purchase, updatedAt: Date.now() }), [patchItem]);
  // Valeur saisie à la main (exemplaire gradé).
  const setPrice = useCallback((key, price) => patchItem(key, { price, updatedAt: Date.now() }), [patchItem]);

  // Sauvegarde en ligne (src/lib/sync.js) : lecture de l'état complet et fusion avec celui du compte.
  const getState = useCallback(() => stateRef.current, []);
  const applySync = useCallback((fn) => update(fn), [update]);

  // Déplace des exemplaires vers une autre carte ou une autre version : [{ item, setId, cardId, finish }].
  // L'ancien exemplaire est marqué retiré (il disparaît aussi du compte en ligne). Carte d'arrivée déjà possédée :
  // quantités additionnées, sauf si elle vient de ce même déplacement fait sur un autre téléphone (pas de double compte).
  const applyMoves = useCallback((moves) => {
    const now = Date.now();
    const keyOf = ({ item, setId, cardId, finish }) => itemKey(item.tcg, item.lang, setId, cardId, finish) + gradingSuffix(item.grading);
    const todo = moves.filter((m) => stateRef.current.items[m.item.key] && keyOf(m) !== m.item.key);
    if (!todo.length) return;
    // (mise à jour appliquée plus tard par React : cartes à compléter calculées ici)
    const refresh = todo.filter((m) => !stateRef.current.items[keyOf(m)]).map((m) => ({ ...m.item, key: keyOf(m), setId: m.setId, cardId: m.cardId, finish: m.finish }));
    update((prev) => {
      const items = { ...prev.items };
      const deleted = { ...prev.deleted };
      for (const m of todo) {
        const { setId, cardId, finish } = m;
        const item = items[m.item.key];
        if (!item) continue;
        const key = keyOf(m);
        const there = items[key];
        const already = there?.migratedFrom?.includes(item.key);
        // Nom de version : celui de l'ancienne ne vaut plus si l'exemplaire devient la version de référence.
        const finishName = finish ? (finish === item.finish ? item.finishName : null) : gradingLabel(item.grading);
        const { base, ...rest } = item;
        items[key] = there
          ? { ...there, qty: already ? Math.max(there.qty, item.qty) : there.qty + item.qty, purchase: there.purchase ?? item.purchase ?? null, migratedFrom: [...new Set([...(there.migratedFrom || []), item.key])], updatedAt: now }
          : { ...rest, ...(cardId === item.cardId && base ? { base } : {}), key, setId, cardId, finish, finishName, migratedFrom: [...new Set([...(item.migratedFrom || []), item.key])], addedAt: item.addedAt || now, updatedAt: now };
        delete items[item.key];
        deleted[item.key] = now;
        delete deleted[key];
      }
      return { ...prev, items, deleted };
    });
    // Nom, image, extension et prix de la carte d'arrivée (nom traduit, notamment). Photo prise par l'utilisateur gardée.
    for (const i of refresh) {
      const photo = typeof i.image === 'string' && i.image.startsWith('file:') ? i.image : null;
      fetchCardInfo(i.tcg, i.cardId, i.setId, i.lang, i.finish)
        .then((info) => {
          const patch = { ...itemPatch(info, i), image: photo || info.image || i.image };
          receive(i.key, i.grading ? { ...patch, price: i.price, rawPrice: info.price } : patch);
        })
        .catch(() => {});
    }
  }, [update, receive]);

  // Cartes dont l'identifiant ou la version a changé dans le catalogue (src/lib/cardMoves.js) : suivies au lancement,
  // après chaque ajout, et quand la sauvegarde en ligne en ramène une. Un exemplaire n'est jamais retiré autrement
  // que par l'utilisateur.
  const itemKeys = useMemo(() => Object.keys(state.items).sort().join(','), [state.items]);
  useEffect(() => {
    if (!loaded || !itemKeys) return;
    let cancelled = false;
    cardMoves(stateRef.current.items).then((moves) => {
      if (!cancelled) applyMoves(moves);
    }).catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [loaded, itemKeys, applyMoves]);

  // Carte Topps (ex-« Autres », sans catalogue) : toutes les informations sont saisies à la main (pré-remplies par le
  // scan) ; son prix suit la cote PriceCharting choisie, ou reste celui saisi à la main. Rangée par série (« 2023 Topps Chrome »).
  // (`category` : cartes « Autres » enregistrées avant sa suppression du formulaire.)
  const saveCustom = useCallback((fields, existingKey) => {
    const key = existingKey || `custom|en|${fields.series || ''}|c${Date.now()}`;
    const series = [fields.category, [fields.year, fields.series].filter(Boolean).join(' ')].filter(Boolean).join(' · ') || 'Sans série';
    update((prev) => {
      const old = prev.items[key];
      const { pc, quote } = savedQuote(old, fields.pc ?? old?.custom?.pc ?? null, fields.price ?? null);
      const item = {
        ...(old || { key, tcg: 'custom', lang: 'en', cardId: key.split('|').pop(), addedAt: Date.now(), purchase: null }),
        name: fields.name,
        number: fields.number || null,
        image: fields.image || null,
        // Sous le nom : la version (parallèle, numérotation, RC, auto, patch), sinon l'année.
        rarity: [fields.parallel, fields.serial, fields.rookie && 'RC', fields.auto && 'Auto', fields.relic && 'Patch'].filter(Boolean).join(' · ') || (fields.year ? String(fields.year) : null),
        setId: series,
        setName: series,
        setCount: null,
        qty: Math.max(1, fields.qty || 1),
        price: fields.price ?? null,
        purchase: fields.purchase ?? old?.purchase ?? null,
        custom: {
          category: fields.category, series: fields.series, year: fields.year, notes: fields.notes,
          sport: fields.sport, team: fields.team, parallel: fields.parallel, serial: fields.serial,
          rookie: !!fields.rookie, auto: !!fields.auto, relic: !!fields.relic,
          back: fields.back || null, // photo du dos
          // Cote PriceCharting choisie (carte trouvée, cotes en dollars, date, grade suivi)
          pc,
        },
        quote,
        priceAt: Date.now(),
        updatedAt: Date.now(),
      };
      return { ...prev, items: { ...prev.items, [key]: item } };
    });
    return key;
  }, [update]);

  // Carte Hobby : cote (grade) choisie sur sa fiche, suivie ensuite chaque jour.
  const setGrade = useCallback((key, grade) => {
    update((prev) => {
      const patch = prev.items[key] && gradePatch(prev.items[key], grade);
      return patch ? { ...prev, items: { ...prev.items, [key]: { ...prev.items[key], ...patch } } } : prev;
    });
  }, [update]);

  const remove = useCallback((key) => setQty(key, 0), [setQty]);

  // Prix de toute la collection, avec les données du jour. `recompute` : seulement recalculés (site de prix changé), même
  // hors ligne ; `missing` : seulement les cartes jamais chiffrées (reçues du compte). Mise à jour incomplète (réseau, site en panne) : les prix déjà connus restent, la date de mise à jour
  // aussi, et l'appli réessaie plus tard. Renvoie true si tout a été mis à jour.
  const running = useRef(null);
  const failedAt = useRef(0);
  const refreshAll = useCallback(async ({ recompute, missing }) => {
    // (cartes Hobby : à part, voir refreshQuotes plus bas) ; les prix les plus anciens d'abord
    const items = Object.values(stateRef.current.items).filter((i) => i.tcg !== 'custom' && !(missing && i.priceAt)).sort((a, b) => (a.priceAt || 0) - (b.priceAt || 0));
    if (!items.length) return true;
    let done = 0;
    let failed = 0;
    let inRow = 0;
    const moves = [];
    setRefresh({ done, total: items.length });
    if (!recompute) renewData(HOUR);
    const from = DATA_URL ? await publication() : { ok: true, id: null };
    if (!from.ok && !recompute) return false;
    const before = troubles.files + troubles.requests;
    let shown = Date.now();
    // Cartes demandées par paquets aux sites qui le permettent (Scryfall, YGOPRODeck) : une demande pour 75 cartes.
    for (const [key, list] of groupBy(items, (i) => `${i.tcg}|${i.lang}`)) {
      const [tcgId, lang] = key.split('|');
      const tcg = getTcg(tcgId);
      if (tcg?.prefetch) await tcg.prefetch([...new Set(list.map((i) => i.cardId))], dataLang(tcg, lang)).catch(() => {});
    }
    const queue = [...items];
    const worker = async () => {
      while (queue.length) {
        const it = queue.shift();
        try {
          const info = await fetchCardInfo(it.tcg, it.cardId, it.setId, it.lang, it.finish, it.base);
          // Langue sans version officielle (cartes affichées en anglais) : nom officiel anglais repris.
          const fallback = dataLang(getTcg(it.tcg), it.lang) !== it.lang ? { name: info.name, officialName: true } : {};
          const patch = itemPatch(info, it);
          const pricePatch = info.versionMissing ? {} : it.grading ? { rawPrice: info.price } : { price: info.price, divergent: info.divergent };
          // La référence de la carte a changé (normale vendue après coup…) : l'exemplaire garde sa version d'origine.
          if (!it.finish && it.base && info.version && !info.versionMissing) moves.push({ item: it, setId: it.setId, cardId: it.cardId, finish: info.version });
          receive(it.key, { ...fallback, ...pricePatch, ...(patch.base ? { base: patch.base } : {}), priceAt: Date.now(), setCount: info.setCount ?? it.setCount, setName: it.setName || info.setName, rarity: it.rarity || info.rarity });
          inRow = 0;
        } catch (e) {
          // carte momentanément indisponible : on garde l'ancien prix
          if (!isMissing(e)) {
            failed++;
            if (++inRow >= GIVE_UP) queue.length = 0;
          }
        }
        done++;
        if (Date.now() - shown > PATCH_DELAY) {
          shown = Date.now();
          setRefresh({ done, total: items.length });
        }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    applyReceived();
    applyMoves(moves);
    const complete = from.ok && !failed && troubles.files + troubles.requests === before;
    if (complete && !missing) update((prev) => ({ ...prev, pricesUpdatedAt: Date.now(), pricesFrom: from.id }), { quiet: true });
    return complete;
  }, [receive, applyReceived, update, applyMoves]);
  const refreshPrices = useCallback(({ recompute = false, missing = false } = {}) => {
    if (running.current && !recompute && !missing) return running.current; // déjà en cours
    const p = (running.current || Promise.resolve()).then(() => refreshAll({ recompute, missing })).catch(() => false).then((complete) => {
      if (running.current === p) {
        running.current = null;
        setRefresh(null);
      }
      if (!recompute && !missing) failedAt.current = complete ? 0 : Date.now();
      return complete;
    });
    running.current = p;
    return p;
  }, [refreshAll]);

  // Mise à jour automatique dès le démarrage de l'appli, une fois par jour : prix de plus d'un jour, ou nouvelle
  // publication depuis — pas besoin d'ouvrir « Ma collection » ni de bouton.
  // `wake` : retour dans l'appli restée ouverte en arrière-plan (parfois plusieurs jours) — même contrôle, et les données
  // gardées en mémoire depuis plus de 3 heures sont relues (tout de suite si le réseau manquait la dernière fois).
  const [wake, setWake] = useState(0);
  const troublesSeen = useRef(0);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => {
      if (s !== 'active') return;
      const now = troubles.files + troubles.requests;
      if (renewData(now > troublesSeen.current ? 60000 : 3 * HOUR)) troublesSeen.current = now;
      setWake((n) => n + 1);
    });
    return () => sub.remove();
  }, []);
  const checked = useRef(-1);
  useEffect(() => {
    if (!loaded || checked.current === wake || running.current || ageOf(failedAt.current) < RETRY_DELAY) return;
    const first = checked.current < 0;
    checked.current = wake;
    const age = ageOf(state.pricesUpdatedAt);
    const stale = age > 24 * HOUR;
    // Cartes dont la langue n'a plus de version (traduction maison retirée) : nom officiel à reprendre tout de suite.
    const renamed = first && Object.values(state.items).some((i) => i.tcg !== 'custom' && getTcg(i.tcg) && dataLang(getTcg(i.tcg), i.lang) !== i.lang && !i.officialName);
    // Cartes jamais chiffrées (reçues du compte en ligne, qui ne garde pas les prix) : calculées tout de suite.
    const unpriced = first && Object.values(state.items).some((i) => i.tcg !== 'custom' && !i.priceAt);
    if (!Object.keys(state.items).length) return;
    if (stale || renamed || unpriced) refreshPrices();
    else if (age > 3 * HOUR && DATA_URL) {
      publication().then((p) => p.ok && p.settled && p.id !== state.pricesFrom && refreshPrices()).catch(() => {});
    }
  }, [loaded, wake, state.items, state.pricesUpdatedAt, state.pricesFrom, refreshPrices]);

  // Cartes Hobby : cotes de plus d'un jour demandées en une fois au relais, en arrière-plan (src/lib/pcRefresh.js).
  // Cotes que le relais n'a pas encore : au plus une nouvelle demande toutes les 3 heures (ou une carte ajoutée).
  const hobbyAsked = useRef({ at: 0, count: -1, busy: false });
  const hobbyTries = useRef(0);
  const hobbyTimer = useRef(null);
  useEffect(() => () => clearTimeout(hobbyTimer.current), []);
  const hobbyCount = useMemo(() => Object.values(state.items).filter((i) => i.tcg === 'custom').length, [state.items]);
  useEffect(() => {
    const last = hobbyAsked.current;
    if (!loaded || !priceEnabled || !hobbyCount || last.busy) return;
    if (last.count === hobbyCount && Date.now() - last.at < 3 * 3600 * 1000) return;
    hobbyAsked.current = { at: Date.now(), count: hobbyCount, busy: true };
    loadRates()
      .then(() => refreshQuotes({
        items: Object.values(stateRef.current.items),
        ask: lookupPrices,
        apply: (fn) => update((prev) => ({
          ...prev,
          items: Object.fromEntries(Object.entries(prev.items).map(([key, i]) => {
            const patch = fn(i);
            return [key, patch ? { ...i, ...patch } : i];
          })),
        })),
      }))
      .then((r) => {
        if (r.error) hobbyAsked.current.at = 0; // réseau ou relais en panne : nouvel essai au prochain retour dans l'appli
        // Cartes que le relais découvre : redemandées après 2 puis 5 minutes (une fois chacune par ouverture de l'appli).
        const delay = r.missing && !r.error && HOBBY_RETRIES[hobbyTries.current++];
        if (delay) hobbyTimer.current = setTimeout(() => { hobbyAsked.current.at = 0; setWake((n) => n + 1); }, delay);
      })
      .catch(() => { hobbyAsked.current.at = 0; })
      .finally(() => { hobbyAsked.current.busy = false; });
  }, [loaded, wake, hobbyCount, update]);

  // Carte Hobby sans catégorie ni série : « Sans série » (gardé tel quel) affiché dans la langue de l'appli.
  const items = useMemo(() => Object.values(state.items).map((i) => (i.tcg === 'custom' && i.setName === 'Sans série' ? { ...i, setName: t('Sans série') } : i)), [state.items]);
  const value = useMemo(
    () => ({ loaded, items, state, history: shownHistory(state.history), pricesUpdatedAt: state.pricesUpdatedAt, refresh, add, setQty, setPurchase, setPrice, saveCustom, setGrade, remove, refreshPrices, getState, applySync }),
    [loaded, items, state, refresh, add, setQty, setPurchase, setPrice, saveCustom, setGrade, remove, refreshPrices, getState, applySync],
  );
  // stateRef n’est lu que dans les actions (add, refreshPrices), jamais pendant le rendu.
  // eslint-disable-next-line react-hooks/refs
  return createElement(CollectionContext.Provider, { value }, children);
}

export const useCollection = () => useContext(CollectionContext);

// Quantité possédée d'une carte (toutes langues confondues si lang est omis).
export function ownedQty(items, tcgId, cardId, lang) {
  return items
    .filter((i) => i.tcg === tcgId && i.cardId === cardId && (!lang || i.lang === lang))
    .reduce((s, i) => s + i.qty, 0);
}

// ---------- Statistiques ----------
// Gain : seulement sur les cartes dont on connaît à la fois le prix d'achat et le prix actuel (une carte sans prix
// actuel compterait sinon comme entièrement perdue).
export function summarize(items) {
  const s = { cards: 0, unique: 0, value: 0, invested: 0, investedValue: 0, priced: 0 };
  for (const i of items) {
    s.cards += i.qty;
    s.unique++;
    if (i.price != null) { s.value += i.price * i.qty; s.priced++; }
    if (i.purchase != null && i.price != null) {
      s.invested += i.purchase * i.qty;
      s.investedValue += i.price * i.qty;
    }
  }
  s.gain = s.invested ? s.investedValue - s.invested : null;
  s.gainPct = s.invested ? (s.gain / s.invested) * 100 : null;
  return s;
}

export function groupBy(items, keyFn) {
  const map = new Map();
  for (const i of items) {
    const k = keyFn(i);
    if (!map.has(k)) map.set(k, []);
    map.get(k).push(i);
  }
  return map;
}

// Extensions possédées d'un jeu : cartes, complétion (cartes distinctes / taille de l'extension), valeur.
export function setsSummary(items) {
  return [...groupBy(items, (i) => i.setId ?? '?')].map(([setId, list]) => {
    const distinct = new Set(list.map((i) => i.cardId)).size;
    const setCount = Math.max(0, ...list.map((i) => i.setCount || 0)) || null;
    return {
      setId,
      setName: list.find((i) => i.setName)?.setName || setId,
      setCount,
      distinct,
      completion: setCount ? Math.min(1, distinct / setCount) : null,
      langs: [...new Set(list.map((i) => i.lang))],
      lastAdded: Math.max(...list.map((i) => i.addedAt || 0)),
      ...summarize(list),
    };
  });
}
