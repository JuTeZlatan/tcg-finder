// Magic : planeswalkers (onglet « Planeswalkers » de l'appli) — Jace, Chandra, Liliana… d'après Scryfall.
// Pour chacun : illustration de l'impression la plus récente (icône) et nombre d'impressions.
// Sortie : pipeline/out/magic/planeswalkers.json = [[nom, illustration, nombre, autres cartes à son nom], …]
import { planeswalkerNameQuery } from '../src/lib/characterLinks.js';
import { getJSON, previousJSON, sleep, writeJSON } from './lib.mjs';

const SCRYFALL = 'https://api.scryfall.com';

export async function build(outDir) {
  console.log('Magic (planeswalkers)…');
  const types = (await getJSON(`${SCRYFALL}/catalog/planeswalker-types`)).data;
  // Recherche Scryfall : 2 par seconde au plus, sinon l'accès est coupé 30 s. En panne : la ligne de la veille est gardée.
  const search = async (q, extra = '') => {
    await sleep(550);
    return getJSON(`${SCRYFALL}/cards/search?q=${encodeURIComponent(q)}&unique=prints${extra}`).catch(() => undefined);
  };
  const before = new Map(((await previousJSON('magic/planeswalkers.json')) || []).map((row) => [row[0], row]));
  const out = [];
  for (const type of types) {
    const res = await search(`t:planeswalker t:"${type}" game:paper`, '&order=released&dir=desc');
    if (res === null) continue; // aucun planeswalker de ce type en carte papier
    const others = await search(`${planeswalkerNameQuery(type)} -(t:planeswalker t:"${type}") game:paper`);
    const old = before.get(type);
    const first = res?.data?.[0];
    if (!first && !old) continue;
    const art = first ? first.image_uris?.art_crop ?? first.card_faces?.[0]?.image_uris?.art_crop ?? null : old[1];
    out.push([type, art, res?.total_cards ?? old[2], others === undefined ? old?.[3] || 0 : others?.total_cards || 0]);
  }
  out.sort((a, b) => a[0].localeCompare(b[0]));
  await writeJSON(`${outDir}/magic/planeswalkers.json`, out);
  // Cartes fusionnées par Scryfall (ancien identifiant → nouveau) : suivies dans les collections (src/lib/cardMoves.js).
  const moves = (await previousJSON('magic/moves.json')) || {};
  let page = `${SCRYFALL}/migrations`;
  while (page) {
    const res = await getJSON(page, { allowMissing: true }).catch(() => null);
    for (const m of res?.data || []) if (m.migration_strategy === 'merge' && m.new_scryfall_id) moves[m.old_scryfall_id] = [null, m.new_scryfall_id];
    page = res?.has_more ? res.next_page : null;
    await sleep(110);
  }
  await writeJSON(`${outDir}/magic/moves.json`, moves);
  console.log(`  magic : ${Object.keys(moves).length} cartes fusionnées par Scryfall suivies`);
  console.log(`  magic : ${out.length} planeswalkers`);
}
