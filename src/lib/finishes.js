// Versions d'une carte : calcul dans finishCore.js (partagé avec la collecte), noms affichés ici.
import { t } from './i18n';
export * from './finishCore';

export const FINISH_NAMES = {
  normal: 'Normale', holo: 'Holo', reverse: 'Reverse', foil: 'Foil', etched: 'Etched (gravée)',
  firstEdition: '1re édition', firstEditionHolo: '1re édition holo', unlimited: 'Unlimited', unlimitedHolo: 'Unlimited holo',
  limited: 'Édition limitée', 'cold foil': 'Cold foil', holofoil: 'Holofoil',
};
export const finishName = (f) => (FINISH_NAMES[f] ? t(FINISH_NAMES[f]) : f);

// Nom affiché d'une version (les versions vendues à part, ou les raretés Yu-Gi-Oh!, portent leur propre nom).
export const finishLabel = (prices, f) =>
  (prices || []).flatMap((p) => p.items || []).find((i) => i.variant === f && i.name)?.name || finishName(f);

