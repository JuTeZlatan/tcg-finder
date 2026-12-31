// Temps écoulé depuis `at` (millisecondes). Une date dans le futur ne peut venir que d'une horloge de téléphone avancée
// puis remise à l'heure : ce qu'elle date est considéré comme très ancien, donc redemandé. Sans cela, `Date.now() - at`
// est négatif et les prix resteraient figés jusqu'à cette date.
const MARGIN = 5 * 60000; // petits réglages de l'heure par le réseau
export function ageOf(at, now = Date.now()) {
  const age = now - (at || 0);
  return age < -MARGIN ? Infinity : age;
}
