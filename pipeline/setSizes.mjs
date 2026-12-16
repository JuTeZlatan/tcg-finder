// Nombre exact de cartes de chaque extension Pokémon, dans chaque langue : celles que l'appli affiche sur la page de
// l'extension (cartes TCGdex, cartes reprises d'une autre langue ou de TCGplayer, secrètes comprises), calculées par le
// code même de l'appli (src/api/pokemon.js, exécuté dans Node). La liste des extensions montre ainsi le même nombre
// que la page. 0 : extension sans aucune carte dans aucune langue (TCGdex n'en connaît que le nom) → masquée.
//   pokemon/set-sizes.json : { langue: { extension: nombre } }
// Après build.mjs (lit les données du jour dans le dossier publié) :
//   node --import ./scripts/node-app/register.mjs pipeline/setSizes.mjs site
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { join, normalize } from 'node:path';
import { writeJSON } from './lib.mjs';

const outDir = process.argv[2] || 'pipeline/out';
const server = http.createServer(async (req, res) => {
  try {
    const path = normalize(decodeURIComponent(req.url.split('?')[0])).replace(/^([/\\])+/, '');
    res.end(await readFile(join(outDir, path)));
  } catch {
    res.writeHead(404);
    res.end();
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
process.env.EXPO_PUBLIC_DATA_URL = process.env.DATA_FROM || `http://127.0.0.1:${server.address().port}`;

const { TCGS } = await import('../src/api/index.js');
const pokemon = TCGS.find((x) => x.id === 'pokemon');
const sizes = {};
let failed = 0;
for (const lang of pokemon.languages) {
  const t = Date.now();
  const sets = await pokemon.getSets(lang).catch(() => []);
  const out = {};
  let next = 0;
  await Promise.all(Array.from({ length: 8 }, async () => {
    while (next < sets.length) {
      const s = sets[next++];
      // Extension illisible ce jour-là (panne passagère) : pas de nombre, l'appli garde celui de TCGdex.
      try {
        out[s.id] = (await pokemon.getCards(s.id, lang)).length;
      } catch {
        failed++;
      }
    }
  }));
  sizes[lang] = out;
  const empty = Object.entries(out).filter(([, n]) => !n).map(([id]) => id);
  console.log(`  pokemon/${lang} : ${Object.keys(out).length}/${sets.length} extensions comptées, ${empty.length} sans aucune carte (masquées)${empty.length ? ` : ${empty.join(', ')}` : ''} (${((Date.now() - t) / 1000).toFixed(0)} s)`);
}
server.close();
await writeJSON(`${outDir}/pokemon/set-sizes.json`, sizes);
if (failed) console.log(`::warning::nombre de cartes : ${failed} extension(s) illisible(s), nombre TCGdex gardé`);
