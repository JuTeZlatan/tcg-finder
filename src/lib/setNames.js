// Noms d'extension à la place de leurs codes (« cel25-5 », « OP01 ») dans les résultats de recherche, et dates
// d'extension écrites à la façon du pays (« 06/11/2026 » et non « 2026-11-06 »).
import { locale } from './i18n';

// Extensions du jeu (getSets) → Map code → nom.
export const setNameMap = (sets) => new Map((sets || []).map((s) => [String(s.id), s.name]));

// Libellé sous une carte trouvée : le nom de son extension si on le connaît, sinon le texte d'origine.
export function setLabel(card, names) {
  const sub = String(card.subtitle || '');
  if (!names?.size) return card.subtitle;
  const id = String(card.setId ?? sub);
  return names.get(id) || (sub.includes('-') && names.get(sub.slice(0, sub.lastIndexOf('-')))) || card.subtitle;
}

// Dates AAAA-MM-JJ d'un texte → date locale.
export const localDates = (text) =>
  String(text ?? '').replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (_, y, m, d) =>
    new Date(Date.UTC(+y, +m - 1, +d)).toLocaleDateString(locale(), { timeZone: 'UTC' }));
