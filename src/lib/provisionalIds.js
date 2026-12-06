// Cartes reprises de TCGplayer en attendant la source officielle : identifiant provisoire « tcg<produit> » (et, chez
// Pokémon, extension « tcg-<groupe> »). Quand la source officielle ajoute la carte, la collecte publie le rattachement
// produit → [extension, carte] (aliases.json) : les exemplaires enregistrés sous l'ancien identifiant sont alors
// déplacés vers la carte officielle (prix, complétion d'extension, pas de doublon si elle est rajoutée).
import { dataLang, getTcg } from '../api';
import { loadData } from '../api/dataSource';

const PROVISIONAL = /^tcg(\d+)$/;
export const isProvisional = (item) => item.tcg !== 'custom' && PROVISIONAL.test(String(item.cardId));

const aliasFile = (item) => {
  if (item.tcg === 'pokemon') return 'pokemon/aliases.json';
  const tcg = getTcg(item.tcg);
  return tcg ? `${item.tcg}/${dataLang(tcg, item.lang)}/aliases.json` : null;
};

// Déplacements à faire : [{ item, setId, cardId }] (carte officielle différente de celle enregistrée).
export async function provisionalMoves(items) {
  const todo = Object.values(items).filter(isProvisional);
  const files = new Map();
  const moves = [];
  for (const item of todo) {
    const path = aliasFile(item);
    if (!path) continue;
    if (!files.has(path)) files.set(path, loadData(path, async () => ({})).catch(() => ({})));
    const aliases = (await files.get(path)) || {};
    const target = aliases[String(item.cardId).match(PROVISIONAL)[1]];
    if (!target) continue;
    const [setId, cardId] = target;
    if (cardId === item.cardId && String(setId) === String(item.setId ?? '')) continue;
    moves.push({ item, setId, cardId });
  }
  return moves;
}
