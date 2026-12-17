// Blocs des extensions Pokémon (« séries » TCGdex : Écarlate et Violet, Épée et Bouclier, Soleil et Lune…), dans
// chaque langue de cartes : l'appli range la liste des extensions d'un jeu par bloc.
//   pokemon/series.json : { langue: { names: { bloc: nom }, sets: { extension: bloc }, order: [blocs, du plus ancien au plus récent] } }
// Langues internationales : une série ou une extension que TCGdex n'a pas dans la langue reprend celle de l'anglais
// (mêmes codes d'extension). Chinois : chinois traditionnel (Taïwan), complété par le chinois simplifié (extensions
// propres à la Chine continentale, réunies au chinois dans l'appli).
// Appelé par pokemon.mjs ; seul : node pipeline/pokemonSeries.mjs [dossier]
import { pathToFileURL } from 'node:url';
import { getJSON, writeJSON } from './lib.mjs';

const TCGDEX = 'https://api.tcgdex.net/v2';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Noms que TCGdex n'a qu'en anglais dans ces langues (gardés seulement tant qu'il ne les a pas).
const FILL = { de: { misc: 'Sonstiges', tk: 'Trainer-Kits' }, it: { misc: 'Varie' }, es: { misc: 'Varios' } };

async function seriesOf(lang) {
  const names = {};
  const sets = {};
  const order = [];
  const released = {};
  for (const serie of (await getJSON(`${TCGDEX}/${lang}/series`).catch(() => null)) || []) {
    // Pokémon TCG Pocket (jeu mobile) : ses extensions ne sont pas dans l'appli.
    if (serie.id === 'tcgp') continue;
    const full = await getJSON(`${TCGDEX}/${lang}/series/${encodeURIComponent(serie.id)}`).catch(() => null);
    if (!full) continue;
    names[serie.id] = full.name || serie.name;
    order.push(serie.id);
    released[serie.id] = full.releaseDate || '';
    for (const s of full.sets || []) sets[s.id] = serie.id;
    await sleep(40);
  }
  // Blocs du plus ancien au plus récent : date de sortie du bloc (l'ordre de la liste TCGdex n'est pas toujours
  // chronologique, ex. MEGA avant Écarlate et Violet en japonais), ordre de TCGdex à date égale ou inconnue.
  order.sort((a, b) => (released[a] && released[b] ? released[a].localeCompare(released[b]) : 0));
  return { names, sets, order, released };
}

export async function buildSeries(outDir) {
  const out = {};
  const en = await seriesOf('en');
  out.en = { names: en.names, sets: en.sets, order: en.order };
  for (const lang of ['fr', 'de', 'it', 'es']) {
    const own = await seriesOf(lang);
    out[lang] = { names: { ...en.names, ...FILL[lang], ...own.names }, sets: { ...en.sets, ...own.sets }, order: en.order };
  }
  const ja = await seriesOf('ja');
  out.ja = { names: ja.names, sets: ja.sets, order: ja.order };
  const cn = await seriesOf('zh-cn');
  const tw = await seriesOf('zh-tw');
  const zhReleased = { ...tw.released, ...cn.released };
  const zhOrder = [...new Set([...cn.order, ...tw.order])].sort((a, b) => (zhReleased[a] && zhReleased[b] ? zhReleased[a].localeCompare(zhReleased[b]) : 0));
  out.zh = { names: { ...cn.names, ...tw.names }, sets: { ...cn.sets, ...tw.sets }, order: zhOrder };
  await writeJSON(`${outDir}/pokemon/series.json`, out);
  console.log(`  pokemon : blocs ${Object.entries(out).map(([l, x]) => `${l} ${Object.keys(x.names).length} (${Object.keys(x.sets).length} extensions)`).join(', ')}`);
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await buildSeries(process.argv[2] || 'pipeline/out');
