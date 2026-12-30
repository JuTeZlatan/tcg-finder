import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { renewCount, subscribeRenew } from '../api/http';

// Charge une donnée asynchrone. Le résultat est rattaché à la clé des dépendances :
// tant que la réponse pour la clé courante n'est pas arrivée, on est « en chargement ».
// Donnée déjà en mémoire (fonction mémorisée par `memo`, déjà résolue : autre langue préchargée, écran déjà visité) :
// affichée immédiatement, sans passer par l'écran de chargement.
// Données renouvelées (retour dans l'appli après quelques heures, src/api/http.js › renewData) : relues sans écran de
// chargement ; en cas d'échec, ce qui est affiché reste affiché.
export function useAsync(fn, deps) {
  const [attempt, setAttempt] = useState(0);
  const key = JSON.stringify([...deps, attempt]);
  const [state, setState] = useState({ key: null, data: null, error: null });
  const renewal = useSyncExternalStore(subscribeRenew, renewCount, renewCount);

  const promise = useMemo(() => {
    try {
      const p = fn();
      return p && typeof p.then === 'function' ? p : Promise.resolve(p);
    } catch (e) {
      return Promise.reject(e);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, renewal]);

  useEffect(() => {
    let alive = true;
    promise.then(
      (data) => {
        if (alive) setState({ key, data, error: null });
        // Copie gardée sur le téléphone (src/api/http.js → snapshot) : version à jour affichée dès qu'elle arrive,
        // seulement si elle a changé.
        promise.refresh?.then((fresh) => alive && fresh !== undefined && setState({ key, data: fresh, error: null }));
      },
      (error) => alive && setState((prev) => (prev.key === key && prev.data != null ? prev : { key, data: null, error })),
    );
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [promise]);

  const retry = useCallback(() => setAttempt((a) => a + 1), []);
  if (state.key === key) return { loading: false, data: state.data, error: state.error, retry };
  if (promise?.settled) return { loading: false, data: promise.value, error: null, retry };
  return { loading: true, data: null, error: null, retry };
}
