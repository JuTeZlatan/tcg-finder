// Historique des prix d'une carte (collecté chaque jour, voir pipeline/lib.mjs updateHistory ; avant le début de la
// collecte, jusqu'à février 2024 : archives TCGplayer, pipeline/priceBackfill.mjs) :
// { days: ['2024-02-12', …], points: [[cardmarket €, tcgplayer $], …], fx: [cours USD → EUR du jour, …] }
// → valeurs en euros selon la source choisie.
import { getPreferredSource, sourceKeys } from './prices';

const fileId = (id) => String(id).replace(/[^A-Za-z0-9._-]/g, '_');
// Forme compacte (src/lib/historyCodec.js) : à décoder avec decodeHistory.
export const historyFile = (path, setId) => `history2/${path}/${fileId(setId)}.json`;

// [{ date, value, tcp, alt }] en euros (moyenne des sources retenues, comme le prix affiché), jours sans prix écartés.
// Prix TCGplayer convertis au cours de leur jour (sinon au cours du jour). Cardmarket ne publie pas d'historique :
// avant son premier prix connu, la courbe suit TCGplayer seul (alt: true, montré comme tel), même si Cardmarket seul
// est choisi. tcp : prix TCGplayer du jour en euros (variations comparées sur la même source, voir changeOver).
export function historyValues(history, usdToEur, source = getPreferredSource()) {
  if (!history?.points) return [];
  const keys = sourceKeys(source);
  const useCm = keys.includes('cardmarket');
  const useTcp = keys.includes('tcgplayer');
  const rows = history.days.map((date, i) => {
    const [cm, tcp] = history.points[i] || [];
    const rate = history.fx?.[i] || usdToEur;
    return { date, cm: useCm ? cm ?? null : null, tcp: tcp != null ? tcp * rate : null };
  });
  const firstCm = useCm ? rows.findIndex((r) => r.cm != null) : -1;
  return rows.map((r, i) => {
    if (useCm && firstCm > 0 && i < firstCm) return { date: r.date, value: r.tcp, tcp: r.tcp, alt: true };
    const values = [r.cm, useTcp ? r.tcp : null].filter((v) => v != null);
    return { date: r.date, value: values.length ? values.reduce((a, b) => a + b, 0) / values.length : null, tcp: r.tcp, alt: false };
  }).filter((p) => p.value != null);
}

// Variation sur `days` jours : { from, to, diff, pct } par rapport au point le plus proche avant cette date.
// Point de départ d'avant l'historique Cardmarket (TCGplayer seul) : comparé au prix TCGplayer d'aujourd'hui, pour
// ne pas mesurer l'écart entre deux sites au lieu d'une variation.
// days = Infinity : depuis le premier prix connu.
export function changeOver(values, days) {
  if (values.length < 2) return null;
  const last = values[values.length - 1];
  const limit = Date.parse(last.date) - days * 86400000;
  const before = days === Infinity ? values[0] : [...values].reverse().find((p) => Date.parse(p.date) <= limit);
  return before ? changeBetween(before, last) : null;
}

// Variation d'un point à un autre (même règle : TCGplayer comparé à TCGplayer si l'un des deux est d'avant
// l'historique Cardmarket).
export function changeBetween(before, after) {
  const sameSource = !!before.alt === !!after.alt;
  const from = sameSource ? before.value : before.tcp;
  const to = sameSource ? after.value : after.tcp;
  if (from == null || to == null) return null;
  const diff = to - from;
  return { from, to, diff, pct: from ? (diff / from) * 100 : null };
}
