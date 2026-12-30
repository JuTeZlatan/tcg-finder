// Tâches discrètes de l'appli ouverte (rien à l'écran) :
// - liste de souhaits : prix vérifiés à l'ouverture et au retour dans l'appli (au plus toutes les 6 h) ;
// - alertes de prix : de même (au plus toutes les 6 h) ; anciens prix cibles repris en alertes ;
// - surveillance de la collection : après chaque mise à jour des prix de la collection (une fois par jour) ;
// - tâche de fond activée tant qu'il y a quelque chose à surveiller ;
// - toucher une notification ouvre la fiche de la carte (ou la page indiquée).
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { router } from 'expo-router';
import * as Notifications from 'expo-notifications';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSettings, STORAGE_KEY } from '../lib/settings';
import { useCollection } from '../lib/collection';
import { checkWishlistPrices, mergeWishResults } from '../lib/wishlist';
import { checkAlerts, checkCollection, mergeAlertResults, migrateWishlistTargets } from '../lib/priceAlerts';
import { setPriceTask } from '../lib/backgroundTasks';
import { housekeeping } from '../lib/housekeeping';

export default function Watchers() {
  const { settings, loaded, update } = useSettings();
  const { items, pricesUpdatedAt, loaded: collectionLoaded } = useCollection();
  const settingsRef = useRef(settings);
  const itemsRef = useRef(items);
  useEffect(() => {
    settingsRef.current = settings;
    itemsRef.current = items;
  }, [settings, items]);
  const wishCount = Object.keys(settings.wishlist || {}).length;
  const alertCount = Object.keys(settings.alerts || {}).length;
  const watching = !!settings.collectionWatch?.enabled;

  // Ménage des copies et des photos inutilisées, une fois l'appli bien affichée.
  useEffect(() => {
    if (!loaded || !collectionLoaded) return undefined;
    const timer = setTimeout(() => housekeeping({ items: itemsRef.current, settings: settingsRef.current }).catch(() => {}), 30000);
    return () => clearTimeout(timer);
  }, [loaded, collectionLoaded]);

  // Anciens prix cibles de la liste de souhaits → alertes « sous ce prix » (une fois).
  useEffect(() => {
    if (!loaded) return;
    const moved = migrateWishlistTargets(settingsRef.current.wishlist || {}, settingsRef.current.alerts || {});
    if (moved) update(moved);
  }, [loaded, update]);

  useEffect(() => {
    if (loaded) setPriceTask(wishCount > 0 || alertCount > 0 || watching);
  }, [loaded, wishCount, alertCount, watching]);

  // Une vérification à la fois ; son résultat est toujours enregistré, même si une carte est ajoutée ou retirée pendant
  // ce temps (une alerte déjà envoyée repartirait sinon à la prochaine vérification).
  const [wake, setWake] = useState(0);
  const checking = useRef({ wishes: false, alerts: false });
  useEffect(() => {
    if (!loaded || !wishCount || checking.current.wishes) return;
    checking.current.wishes = true;
    checkWishlistPrices(settingsRef.current.wishlist)
      // (simple mise à jour des prix : ne compte pas comme une modification)
      .then((next) => next && update((prev) => ({ wishlist: mergeWishResults(prev.wishlist, next) }), { fromSync: true }))
      .catch(() => {})
      .finally(() => { checking.current.wishes = false; });
  }, [loaded, wishCount, wake, update]);

  useEffect(() => {
    if (!loaded || !alertCount || checking.current.alerts) return;
    checking.current.alerts = true;
    checkAlerts(settingsRef.current.alerts)
      .then((next) => next && update((prev) => ({ alerts: mergeAlertResults(prev.alerts, next) }), { fromSync: true }))
      .catch(() => {})
      .finally(() => { checking.current.alerts = false; });
  }, [loaded, alertCount, wake, update]);

  // Prix de la collection mis à jour (chaque jour à l'ouverture, ou à la demande) : cartes qui ont bougé.
  useEffect(() => {
    if (!loaded || !collectionLoaded || !watching || !pricesUpdatedAt) return;
    checkCollection(itemsRef.current, settingsRef.current.collectionWatch).catch(() => {});
  }, [loaded, collectionLoaded, watching, pricesUpdatedAt]);

  // Retour au premier plan : la tâche de fond a pu vérifier les prix pendant que l'appli attendait en arrière-plan.
  // Ses résultats (alerte envoyée, dernier prix) sont repris, sinon le prochain enregistrement des réglages les
  // effacerait et la même alerte repartirait.
  // Seulement une fois les réglages chargés (au démarrage, l'appli passe au premier plan avant), et seulement si un
  // résultat a changé : les alertes de l'appli restent la référence (ajouts, suppressions, réglages).
  useEffect(() => {
    if (!loaded) return undefined;
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      AsyncStorage.getItem(STORAGE_KEY).then((raw) => {
        const stored = raw ? JSON.parse(raw) : null;
        if (!stored?.alerts) return;
        update((prev) => {
          if (!Object.keys(prev.alerts || {}).length) return null;
          const merged = mergeAlertResults(prev.alerts, stored.alerts);
          return JSON.stringify(merged) !== JSON.stringify(prev.alerts) ? { alerts: merged } : null;
        }, { fromSync: true });
      }).catch(() => {}).finally(() => setWake((n) => n + 1)); // puis nouvelle vérification si elle date de plus de 6 h
    });
    return () => sub.remove();
  }, [loaded, update]);

  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    const data = response?.notification.request.content.data;
    if (data?.cardId && data.tcg) {
      router.push({ pathname: '/[tcg]/card/[cardId]', params: { tcg: data.tcg, cardId: data.cardId, setId: data.setId || '', lang: data.lang || '', finish: data.finish || '' } });
    } else if (data?.url) router.push(data.url);
  }, [response]);

  return null;
}

