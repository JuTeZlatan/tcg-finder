// Historique des prix, forme publiée compacte (history2/<chemin>.json), partagée par la collecte (pipeline/lib.mjs,
// pipeline/priceBackfill.mjs) et par l'appli : 4 à 5 fois plus léger que la liste de paires [Cardmarket, TCGplayer]
// (deux ans de points par carte depuis les archives TCGplayer).
// { v: 2, days: ['2024-02-12', …], fx: [cours USD → EUR du jour, …], cards: { clé: [texte Cardmarket €, texte TCGplayer $] } }
// Texte d'une série : un élément par jour de `days`, séparés par des virgules — vide : pas de prix ; sinon le premier
// prix en centimes, puis l'écart en centimes avec le prix précédent ; « x*n » : n fois l'élément x (« *40 » : 40 jours
// sans prix, « 0*12 » : 12 jours sans changement). Éléments vides de la fin omis.

export function encodeSeries(values) {
  const tokens = [];
  let prev = null;
  for (const v of values) {
    if (v == null) { tokens.push(''); continue; }
    const cents = Math.round(v * 100);
    tokens.push(String(prev == null ? cents : cents - prev));
    prev = cents;
  }
  while (tokens.length && tokens[tokens.length - 1] === '') tokens.pop();
  const out = [];
  for (let i = 0; i < tokens.length;) {
    let j = i;
    while (j < tokens.length && tokens[j] === tokens[i]) j++;
    const n = j - i;
    if (n > 2) out.push(`${tokens[i]}*${n}`);
    else for (let k = i; k < j; k++) out.push(tokens[k]);
    i = j;
  }
  return out.join(',');
}

// Valeurs (en unités, ex. 1.23) d'une série ; n : nombre de jours.
export function decodeSeries(text, n) {
  const out = new Array(n).fill(null);
  if (!text) return out;
  let i = 0;
  let prev = null;
  for (const token of String(text).split(',')) {
    const star = token.indexOf('*');
    const item = star >= 0 ? token.slice(0, star) : token;
    const times = star >= 0 ? Number(token.slice(star + 1)) || 1 : 1;
    for (let k = 0; k < times && i < n; k++, i++) {
      if (item === '') continue;
      const cents = prev == null ? Number(item) : prev + Number(item);
      prev = cents;
      out[i] = cents / 100;
    }
  }
  return out;
}

// Forme de travail : { days, fx, cards: { clé: [[cardmarket, tcgplayer], …] } } — accepte aussi l'ancienne forme
// (history/<chemin>.json, paires par jour).
export function decodeHistory(h) {
  if (!h?.days) return null;
  if (h.v !== 2) return { days: h.days, fx: h.fx, cards: h.cards || {}, m: h.m };
  const n = h.days.length;
  const cards = {};
  for (const [key, [cm, tcp]] of Object.entries(h.cards || {})) {
    const a = decodeSeries(cm, n);
    const b = decodeSeries(tcp, n);
    cards[key] = a.map((v, i) => [v, b[i]]);
  }
  return { days: h.days, fx: h.fx, cards, m: h.m };
}

// `m` : méthode de calcul des prix Cardmarket (voir updateHistory, pipeline/lib.mjs), gardée telle quelle.
export function encodeHistory({ days, fx, cards, m }) {
  const out = {};
  for (const [key, series] of Object.entries(cards || {})) {
    out[key] = [encodeSeries(series.map((p) => p?.[0] ?? null)), encodeSeries(series.map((p) => p?.[1] ?? null))];
  }
  return { v: 2, ...(m ? { m } : {}), days, ...(fx?.some((v) => v != null) ? { fx } : {}), cards: out };
}
