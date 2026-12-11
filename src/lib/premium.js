// Options réservées aux abonnés (abonnement à venir) : cote PriceCharting et scan des cartes Topps.
// Un seul point à brancher le jour où l'abonnement existe : en attendant, tout le monde y a accès.
export const isSubscriber = () => true;
export const PREMIUM = { pricecharting: 'pricecharting', toppsScan: 'toppsScan' };
export const canUse = (feature) => !Object.values(PREMIUM).includes(feature) || isSubscriber();
