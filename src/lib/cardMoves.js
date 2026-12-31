// Cartes enregistrées (collection, souhaits, alertes) dont l'identifiant a changé dans le catalogue : elles suivent la
// carte qui les remplace, au lieu de devenir une autre carte ou de sembler ne plus être possédées.
// - moves.json, publié chaque jour (pipeline/keep.mjs) : « carte » ou « carte|version » → [extension, carte, version].
//   Exemple : la version « 30th Celebration » de Palkia 106/106 est devenue la carte 022 de l'extension 30 ans.
// - aliases.json : cartes reprises de TCGplayer en attendant la source officielle (« tcg<produit> », et chez Pokémon
//   extension « tcg-<groupe> ») → [extension, carte] officielle.
import { dataLang, getTcg } from '../api';
import { loadData } from '../api/dataSource';
import { ageOf } from './age';

const PROVISIONAL = /^tcg(\d+)$/;
const KEEP = 3600 * 1000;
const tables = new Map(); // fichier → { at, data }

async function table(path) {
  const known = tables.get(path);
  if (known && ageOf(known.at) < KEEP) return known.data;
  const data = await loadData(path, async () => null).catch(() => null);
  if (data) tables.set(path, { at: Date.now(), data }); // (hors ligne : nouvel essai la prochaine fois)
  return data || {};
}

const folderOf = (tcgId, lang) => {
  if (tcgId === 'pokemon' || tcgId === 'magic') return tcgId;
  const tcg = tcgId === 'custom' || tcgId === 'yugioh' ? null : getTcg(tcgId);
  return tcg ? `${tcgId}/${dataLang(tcg, lang)}` : null;
};

// Nouvelle place d'une carte enregistrée { tcg, lang, setId, cardId, finish } → { setId, cardId, finish } ou null.
export async function moveOf(item) {
  const folder = folderOf(item.tcg, item.lang);
  if (!folder || !item.cardId) return null;
  const moves = await table(`${folder}/moves.json`);
  const aliases = PROVISIONAL.test(String(item.cardId)) ? await table(`${folder}/aliases.json`) : {};
  let at = { setId: item.setId ?? null, cardId: item.cardId, finish: item.finish ?? null };
  for (let i = 0; i < 5; i++) {
    // « v716203-Holofoil » : un tirage du produit vendu à part « v716203 ».
    const own = at.finish && (moves[`${at.cardId}|${at.finish}`] || moves[`${at.cardId}|${at.finish.replace(/^(v\d+)-.*$/, '$1')}`]);
    const to = own || moves[at.cardId] || aliases[String(at.cardId).match(PROVISIONAL)?.[1]];
    if (!to) break;
    const next = { setId: to[0] ?? null, cardId: to[1], finish: own ? to[2] ?? null : at.finish };
    if (next.cardId === at.cardId && next.finish === at.finish && String(next.setId ?? at.setId ?? '') === String(at.setId ?? '')) break;
    at = next;
  }
  const same = at.cardId === item.cardId && at.finish === (item.finish ?? null) && String(at.setId ?? '') === String(item.setId ?? '');
  return same ? null : at;
}

// Déplacements à faire dans la collection : [{ item, setId, cardId, finish }].
export async function cardMoves(items) {
  const moves = [];
  for (const item of Object.values(items)) {
    const to = await moveOf(item);
    if (to) moves.push({ item, ...to });
  }
  return moves;
}
