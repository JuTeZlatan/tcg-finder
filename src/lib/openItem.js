import { router } from 'expo-router';

// Ouvre la fiche d'une carte de la collection, dans la langue de l'exemplaire (pas celle choisie dans l'appli).
// Cartes Hobby (Topps…) : même adresse, leur fiche vient de la collection (src/components/HobbyCard.jsx).
export function openItem(item) {
  router.push({ pathname: '/[tcg]/card/[cardId]', params: { tcg: item.tcg, cardId: item.cardId, setId: item.setId ?? '', finish: item.finish || item.base || '', lang: item.lang ?? '' } });
}
