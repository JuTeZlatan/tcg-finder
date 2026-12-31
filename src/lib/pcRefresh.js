// Prix des cartes Hobby (Topps…) mis à jour une fois par jour avec leur cote PriceCharting / SportsCardsPro.
// Pensé pour beaucoup d'utilisateurs : le relais (relay/lens-worker.js) garde les cotes de tout le monde dans une base
// commune et les redemande lui-même ; un téléphone n'envoie qu'une demande groupée, sans attendre PriceCharting.
//   item.custom.pc : la carte choisie { id, name, set, prices, at, auto, grade, eur } — grade suivi (« ungraded »,
//     « psa10 »… ; nul : prix saisi à la main, jamais modifié) et prix à l'enregistrement. Copié dans le compte en ligne.
//   item.quote : la cote du jour { id, grade, prices, at, past: [[jour, prix en euros]], kept } — reste sur le téléphone
//     (sinon chaque carte serait renvoyée chaque jour dans le compte). kept : passé des grades suivis auparavant.
// Sans React (testable dans Node) : src/lib/collection.js fournit la lecture et l'écriture des cartes.
import { convert } from './prices';
import { ageOf } from './age';

const DAY = 24 * 3600 * 1000;
// Date d'une cote ; dans le futur (horloge du téléphone avancée ce jour-là), elle est ignorée : sinon plus aucune cote ne serait reçue.
const dated = (at, now) => (at && ageOf(at, now) !== Infinity ? at : 0);
const PAST = 400; // jours gardés : courbe et variations de prix d'une carte sur plus d'un an
const CLOSE = 0.02; // écart dû au taux de change du jour de l'enregistrement
export const PC_GRADES = [['ungraded', 'Sans grade'], ['grade7', 'Grade 7'], ['grade8', 'Grade 8'], ['grade9', 'Grade 9'], ['grade95', 'Grade 9.5'], ['psa10', 'PSA 10'], ['bgs10', 'BGS 10'], ['cgc10', 'CGC 10'], ['sgc10', 'SGC 10']];
// Site de la cote : cartes de sport chez SportsCardsPro (site jumeau, identifiants « s:… »), les autres chez PriceCharting.
export const pcSite = (id) => (String(id).startsWith('s:') ? 'SportsCardsPro' : 'PriceCharting');
export const pcUrl = (id) => (String(id).startsWith('s:') ? `https://www.sportscardspro.com/game/${String(id).slice(2)}` : `https://www.pricecharting.com/game/${id}`);
const toEur = (usd) => { const v = usd == null ? null : convert(usd, 'USD', 'EUR'); return v == null ? null : Math.round(v * 100) / 100; };
const dayOf = (at) => new Date(at).toISOString().slice(0, 10);

// Cote suivie par une carte. Cartes enregistrées avant ce suivi (sans `pc.grade`) : celle qui correspond à leur prix.
export function gradeOf(item) {
  const pc = item?.custom?.pc;
  if (!pc?.id) return null;
  if (pc.grade !== undefined) return pc.grade;
  if (item.price == null) return pc.prices?.ungraded == null ? 'ungraded' : null;
  const gaps = PC_GRADES.map(([k]) => [k, toEur(pc.prices?.[k])]).filter(([, v]) => v)
    .map(([k, v]) => [k, Math.abs(v - item.price) / v]).filter(([, gap]) => gap <= CLOSE);
  return gaps.find(([k]) => k === 'ungraded')?.[0] ?? gaps.sort((a, b) => a[1] - b[1])[0]?.[0] ?? null;
}

// Cote du jour d'une carte, seulement si elle est bien celle de la version et du grade choisis.
export function quoteOf(item) {
  const q = item?.quote;
  const pc = item?.custom?.pc;
  return q && pc && String(q.id) === String(pc.id) && q.grade === gradeOf(item) ? q : null;
}

// Fiche ouverte : la carte choisie, avec ses cotes du jour.
export function livePc(item) {
  const pc = item?.custom?.pc;
  if (!pc) return null;
  const q = quoteOf(item);
  return { ...pc, grade: gradeOf(item), ...(q && q.at > dated(pc.at) ? { prices: q.prices, at: q.at } : {}) };
}

// Prix ajouté à un passé (un prix par jour).
function withDay(past, at, price) {
  const out = past.filter(([d]) => d !== dayOf(at));
  if (price != null) out.push([dayOf(at), price]);
  return out.sort(([a], [b]) => a.localeCompare(b)).slice(-PAST);
}
function quoteWith(past, kept, { id, grade, prices, at, price }) {
  const others = Object.entries(kept || {}).filter(([g]) => g !== grade).map(([g, p]) => [g, withDay(p, at, toEur(prices?.[g]))]);
  return { id: String(id), grade, prices, at, past: withDay(past, at, price), ...(others.length ? { kept: Object.fromEntries(others) } : {}) };
}

// Carte enregistrée depuis sa fiche : `pc` complété du prix enregistré. Même version : le passé de chaque grade suivi est
// gardé (changer de grade puis revenir ne vide pas la courbe) ; autre version : il repart de zéro.
export function savedQuote(old, pc, price) {
  if (!pc) return { pc: null, quote: null };
  if (!pc.grade) return { pc: { ...pc, grade: null, eur: null }, quote: null };
  const prev = quoteOf(old);
  const kept = prev && prev.id === String(pc.id) ? { ...prev.kept, [prev.grade]: prev.past } : {};
  return { pc: { ...pc, eur: price ?? null }, quote: quoteWith(kept[pc.grade] || [], kept, { id: pc.id, grade: pc.grade, prices: pc.prices, at: pc.at || Date.now(), price }) };
}

// Cote touchée sur la fiche : elle devient le prix suivi. Champs à modifier, ou null (déjà suivie, ou sans prix).
export function gradePatch(item, grade) {
  const pc = livePc(item);
  const price = toEur(pc?.prices?.[grade]);
  if (price == null || grade === pc.grade) return null;
  const saved = savedQuote(item, { ...pc, grade }, price);
  return { price, custom: { ...item.custom, pc: saved.pc }, quote: saved.quote, updatedAt: Date.now() };
}

// Cartes dont la cote a plus d'un jour.
export const dueItems = (items, now = Date.now()) => items
  .filter((i) => i.tcg === 'custom' && gradeOf(i) && now - Math.max(dated(i.custom.pc.at, now), dated(quoteOf(i)?.at, now)) >= DAY);

// Nouvelle cote reçue pour une carte ({ prices, at }) → champs à modifier, ou null s'il n'y a rien à changer (carte
// retirée, autre version choisie ou prix saisi pendant la demande, cote pas plus récente que celle affichée).
export function quotePatch(item, id, quote) {
  const pc = item?.custom?.pc;
  const grade = gradeOf(item);
  if (!grade || !quote?.prices || String(pc.id) !== String(id)) return null;
  const prev = quoteOf(item);
  if (quote.at <= Math.max(dated(pc.at), dated(prev?.at))) return null;
  const price = toEur(quote.prices[grade]);
  const start = item.price != null && dated(pc.at) ? [[dayOf(pc.at), item.price]] : [];
  return {
    // Grade absent de la cote du jour (aucune vente récente) : l'ancien prix est gardé.
    ...(price != null ? { price } : {}),
    quote: quoteWith(prev ? prev.past : start, prev?.kept, { id, grade, prices: quote.prices, at: quote.at, price }),
    // Cartes d'avant ce suivi : grade reconnu et prix enregistré notés une fois pour toutes.
    ...(pc.grade === undefined ? { custom: { ...item.custom, pc: { ...pc, grade, eur: item.price ?? null } } } : {}),
  };
}

// Une seule demande pour toutes les cartes à mettre à jour, un seul enregistrement. Relais en panne ou cote pas encore
// connue : l'ancien prix est gardé, nouvel essai à la prochaine ouverture. `ask(ids)` → { id: { prices, at } } ou null ;
// `apply(fn)` : fn(carte) → champs à modifier ou null.
export async function refreshQuotes({ items, ask, apply, now = Date.now() }) {
  const due = dueItems(items, now);
  if (!due.length) return { missing: 0 };
  const ids = [...new Set(due.map((i) => String(i.custom.pc.id)))];
  const quotes = await ask(ids);
  if (!quotes) return { missing: ids.length, error: true };
  apply((item) => (item.tcg === 'custom' ? quotePatch(item, item.custom?.pc?.id, quotes[String(item.custom?.pc?.id)]) : null));
  // missing : cartes que le relais ne connaissait pas encore (il les demande dans les minutes qui suivent).
  return { missing: ids.filter((id) => !quotes[id]).length };
}

// Ce qui part dans le compte en ligne : le prix enregistré avec la carte, pas la cote du jour.
export function syncedCustom(item) {
  const { quote, ...out } = item;
  const pc = item.custom?.pc;
  if (pc?.grade && pc.eur != null) out.price = pc.eur;
  return out;
}
