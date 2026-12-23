// Historique des prix d'une carte (collecté chaque jour, voir pipeline/lib.mjs updateHistory ; avant le début de la
// collecte, jusqu'à février 2024 : archives TCGplayer, pipeline/priceBackfill.mjs) :
// { days: ['2024-02-12', …], points: [[cardmarket €, tcgplayer $], …], fx: [cours USD → EUR du jour, …] }
// → valeurs en euros selon la source choisie.
import { getPreferredSource, sourceKeys } from './prices';

const fileId = (id) => String(id).replace(/[^A-Za-z0-9._-]/g, '_');
// Forme compacte (src/lib/historyCodec.js) : à décoder avec decodeHistory.
export const historyFile = (path, setId) => `history2/${path}/${fileId(setId)}.json`;

// Trou dans les prix d'un site (carte qu'il n'a pas cotée quelques jours) : son dernier prix connu est repris jusqu'à
// son retour, sinon la moyenne des deux sites sauterait à chaque absence.
const GAP_DAYS = 60;
function fillGaps(rows, key) {
  let last = -1;
  rows.forEach((r, i) => {
    if (r[key] == null) return;
    if (last >= 0 && i - last > 1 && Date.parse(r.date) - Date.parse(rows[last].date) <= GAP_DAYS * 86400000) {
      for (let j = last + 1; j < i; j++) if (rows[j].known) { rows[j][key] = rows[last][key]; rows[j][`${key}Old`] = true; }
    }
    last = i;
  });
}

// [{ date, value, cm, tcp, cmOld, tcpOld, sites, alt }] en euros (moyenne des sources retenues, comme le prix affiché), jours sans prix écartés.
// Prix TCGplayer convertis au cours de leur jour (sinon au cours du jour). Cardmarket ne publie pas d'historique :
// avant son premier prix connu, la courbe suit TCGplayer seul (alt: true, montré comme tel), même si Cardmarket seul
// est choisi. cm, tcp : prix de chaque site ce jour-là (cmOld, tcpOld : repris d'un jour précédent), sites : ceux qui font `value` (variations comparées sur les mêmes
// sites, voir changeBetween).
export function historyValues(history, usdToEur, source = getPreferredSource()) {
  if (!history?.points) return [];
  const keys = sourceKeys(source);
  const useCm = keys.includes('cardmarket');
  const useTcp = keys.includes('tcgplayer');
  const rows = history.days.map((date, i) => {
    const [cm, tcp] = history.points[i] || [];
    const rate = history.fx?.[i] || usdToEur;
    return { date, cm: useCm ? cm ?? null : null, tcp: tcp != null ? tcp * rate : null, known: (useCm && cm != null) || tcp != null };
  });
  fillGaps(rows, 'cm');
  fillGaps(rows, 'tcp');
  const firstCm = useCm ? rows.findIndex((r) => r.cm != null) : -1;
  return rows.map((r, i) => {
    if (useCm && firstCm > 0 && i < firstCm) return { date: r.date, value: r.tcp, cm: null, tcp: r.tcp, sites: 'tcp', alt: true };
    const sites = [r.cm != null ? 'cm' : null, useTcp && r.tcp != null ? 'tcp' : null].filter(Boolean);
    return { date: r.date, value: sites.length ? sites.reduce((n, k) => n + r[k], 0) / sites.length : null, cm: r.cm, tcp: r.tcp, cmOld: r.cmOld, tcpOld: r.tcpOld, sites: sites.join('+'), alt: false };
  }).filter((p) => p.value != null);
}

// Variation sur `days` jours : { from, to, diff, pct } par rapport au point le plus proche avant cette date.
// days = Infinity : depuis le premier prix connu.
export function changeOver(values, days) {
  if (values.length < 2) return null;
  const last = values[values.length - 1];
  const limit = Date.parse(last.date) - days * 86400000;
  const before = days === Infinity ? values[0] : [...values].reverse().find((p) => Date.parse(p.date) <= limit);
  return before ? changeBetween(before, last) : null;
}

// Variation d'un point à un autre. Prix qui ne viennent pas des mêmes sites (avant l'historique Cardmarket, ou jour où
// l'un des deux ne cote pas la carte) : comparés sur un site qui a un vrai prix aux deux dates, pour ne pas mesurer
// l'écart entre deux sites, ni des semaines d'absence en un jour, au lieu d'une variation.
export function changeBetween(before, after) {
  const same = before.sites === after.sites;
  const old = [before, after].some((p) => p.cmOld || (p.tcpOld && String(p.sites).includes('tcp')));
  const real = (k) => [before, after].every((p) => p[k] != null && !p[`${k}Old`]);
  const site = same && !old ? 'value' : ['cm', 'tcp'].find(real) || (same ? 'value' : ['cm', 'tcp'].find((k) => before[k] != null && after[k] != null));
  const from = site ? before[site] : null;
  const to = site ? after[site] : null;
  if (from == null || to == null) return null;
  const diff = to - from;
  return { from, to, diff, pct: from ? (diff / from) * 100 : null };
}
