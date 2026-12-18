// Tirages des parallèles des cartes Hobby (Topps, Panini, Upper Deck, Bowman, Leaf…, tous sports et licences) :
// « Orange Refractor #/25 », « Gold Foil /50 », « SuperFractor 1/1 »… L'appli s'en sert pour reconnaître la version
// d'une carte numérotée (02/25 → les parallèles /25 de sa série) : src/lib/printRunTable.js.
// Sources : fiches publiques de checklistinsider.com (2022 →) et checklistcenter.com (2016 →) (robots.txt : lecture permise), lues
// une page par seconde au plus et par site, seulement les pages nouvelles ou modifiées depuis la veille (date du plan
// du site), les plus récentes d'abord ; durée de lecture bornée (PR_BUDGET_MIN), la suite le lendemain.
//   hobby/printruns/<année>-<marque>.json : [{ t: titre, y: [années], u: adresse, l: [[[rubriques], « Orange Foil/25|Black Foil/10… »]] }]
//     (rubriques qui ont la même liste de parallèles réunies : fichiers bien plus légers ; marque : src/lib/printRunBrand.js)
//   hobby/printruns/index.json : { v, files: [« 2026-topps »…] } — lu par l'appli
//   hobby/printruns/state.json : { v, pages: { adresse: date de modification lue } } — pages déjà lues (collecte)
// Seul : node pipeline/printRuns.mjs [dossier]
import { pathToFileURL } from 'node:url';
import { getJSON, getText, PUBLISHED_URL, sleep, writeJSON } from './lib.mjs';
import { brandOf } from '../src/lib/printRunBrand.js';

const VERSION = 2;
// (cardboardconnection.com, plus ancien, répond aux robots par un contrôle Cloudflare : pas lu.)
const SOURCES = ['https://www.checklistinsider.com', 'https://www.checklistcenter.com'];
const PAUSE_MS = 1100;
// Fiches de séries : adresse qui commence par l'année (« /2026-topps-neon-marvel », « /2024-25-panini-prizm-basketball »).
const SET_PAGE = /^\/(?:19[4-9]\d|20[0-4]\d)(?:-\d{2})?-[a-z0-9-]+\/?$/;

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', eacute: 'é' };
const decode = (s) => s.replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ENTITIES[e.toLowerCase()] ?? m;
});

// Texte de l'article, une ligne par paragraphe / élément de liste, titres marqués « ### ».
export function pageText(html) {
  const a = html.search(/<article[\s>]/i);
  const b = html.lastIndexOf('</article>');
  const main = a >= 0 && b > a ? html.slice(a, b) : html;
  return decode(main
    .replace(/<(script|style|noscript|svg|form|nav|aside|figure|select|button)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<h[1-6][^>]*>/gi, '\n### ')
    .replace(/<\/h[1-6]>/gi, '\n')
    .replace(/<(br|li|p|tr|td|th|div|ul|ol|dt|dd|table|section|header)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t ]+/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
}

export function pageTitle(html) {
  const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || html.match(/<meta property="og:title" content="([^"]*)"/i)?.[1] || html.match(/<title>([\s\S]*?)<\/title>/i)?.[1] || '';
  return decode(h1.replace(/<[^>]+>/g, ''))
    .replace(/\s*[|–—-]\s*(Checklist Insider|Checklist Center|Cardboard Connection).*$/i, '')
    .replace(/\b(Checklist|Cards|Card|Set Info|and Odds|Odds|Details|Review|Guide|Hobby Box|Info)\b/gi, ' ')
    .replace(/[,:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function yearsOf(s) {
  const m = String(s).match(/\b(19[4-9]\d|20[0-4]\d)(?:[-/](\d{2}))?\b/);
  if (!m) return [];
  const y = Number(m[1]);
  return m[2] ? [y, y + 1] : [y];
}

// Mots d'une phrase qui précèdent le nom d'un parallèle (« Look for the Gold Refractor /50 ») : seul le nom est gardé,
// soit la suite de mots en capitales (ou chiffres, « & », « of ») qui termine le texte avant le tirage.
const NAME_WORD = /^(?:[A-Z0-9][\w'’.+-]*|&|of|the|and|x)$/;
const NOT_PARALLEL = /\b(box(es)?|packs?|cases?|per|odds|hobby|retail|blaster|mega|jumbo|cello|hanger|checklist|cards?|print run|serial|numbered|limited|break|price|release)\b/i;
const PARALLEL_WORD = /\b(red|orange|yellow|green|blue|purple|pink|black|white|gold|silver|bronze|aqua|teal|magenta|platinum|copper|ruby|emerald|sapphire|padparadscha|navy|maroon|lime|sky|gr[ae]y|brown|violet|turquoise|sepia|rose|amber|cyan|fuchsia|peach|lavender|mint|neon|rainbow|\w*fractors?|refractors?|foils?|prizms?|waves?|shimmer|sparkle|speckle|mojo|holo|lava|geometric|pulsar|ice|cracked|mosaic|velocity|laser|atomic|printing|plates?|etch|chrome|diamante|vinyl|nebula|galaxy|camo|tie-?dye|snake\s?skin|zebra|tiger|peacock|disco|flash|hyper|scope|sonar|raywave|lunar|glow|negative|swirl|diamond|parallel|finite|logo|shock|cosmic|aurora|spectrum|stained glass|lazer|mini-diamond|x-fractor|xfractor)\b/i;
export function cleanName(raw) {
  const words = raw.replace(/[()[\]"“”]/g, ' ').replace(/\s+/g, ' ').trim().split(' ');
  let i = words.length;
  while (i > 0 && NAME_WORD.test(words[i - 1])) i--;
  const kept = words.slice(i);
  while (kept.length && /^(?:of|the|and|&|x)$/i.test(kept[0])) kept.shift();
  const name = kept.join(' ').replace(/\s+(?:-|–)$/, '').trim();
  if (!name || name.length > 60 || name.split(' ').length > 8) return '';
  if (!/[A-Za-z]{2}/.test(name) || /^\d/.test(name)) return '';
  if (NOT_PARALLEL.test(name) && !/\b(fractor|refractor|foil|prizm|parallel|ink|wave|shimmer|sparkle|mojo|holo)\b/i.test(name)) return '';
  // Cartes numérotées une à une dans les listes (« BDS-MS Mark Stone Vegas Golden Knights /25 », « SM 12 OF 20 … »),
  // joueurs et équipes : pas des parallèles. Un parallèle a une couleur ou un nom de technique.
  if (/^[A-Z0-9]{1,6}-[A-Z0-9]+\b/.test(name) || /\b\d{1,3}\b/.test(name) || /\bOF\b/.test(name)) return '';
  if (!PARALLEL_WORD.test(name)) return '';
  return name;
}

// « Orange Refractor - #/25 (Hobby) », « Yellow Foil /275 (1:252 Hobby…) », « Gold (#/50) », « SuperFractor - 1/1 »,
// « Black Neon Etch Refractor (/10) » ; plusieurs par ligne possibles.
const RUN = /([^,;:()•|]{1,90}?)\s*(?:[-–—:]\s*)?[([]?\s*(?:#\s*|numbered\s+(?:to\s+)?|no\.\s*)?(?:\/\s*(\d{1,4})(?![\d/])|\b(1\s*\/\s*1|1-of-1|one-of-one)\b)/gi;
export function parseParallels(lines) {
  const sections = [];
  const out = [];
  const seen = new Set();
  let section = -1;
  let heading = '';
  const open = (name) => {
    sections.push(name);
    section = sections.length - 1;
  };
  for (const line of lines) {
    if (line.startsWith('### ')) {
      const h = line.slice(4).trim();
      if (h && h.length < 90) { heading = h; open(h); }
      continue;
    }
    // Intitulé de liste (« Hobby Exclusive Parallels: », « Chrome Parallels List ») : rubrique plus précise.
    if (/(:$|\bparallels?\b.*\b(list|breakdown)\b)/i.test(line) && line.length < 70 && !/\/\s*\d/.test(line)) {
      const label = line.replace(/:$/, '').trim();
      open(heading && !/^parallels?$/i.test(label) ? `${heading} › ${label}` : heading || label);
      continue;
    }
    for (const m of line.matchAll(RUN)) {
      const name = cleanName(m[1]);
      const run = m[2] ? Number(m[2]) : 1;
      if (!name || !run || run > 9999) continue;
      const key = `${name.toLowerCase()}|${run}|${section}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push([name, run, section]);
    }
  }
  // Rubriques gardées seulement si un parallèle y renvoie (fichiers plus légers), numéros recalculés.
  const used = [...new Set(out.map((p) => p[2]).filter((i) => i >= 0))];
  const remap = new Map(used.map((i, k) => [i, k]));
  return { sections: used.map((i) => sections[i]), parallels: out.map(([n, r, s]) => [n, r, s >= 0 ? remap.get(s) : -1]) };
}

export function parsePage(html, url) {
  const t = pageTitle(html);
  const { sections, parallels } = parseParallels(pageText(html));
  const y = yearsOf(t).length ? yearsOf(t) : yearsOf(new URL(url).pathname);
  return { t, y, u: url, s: sections, p: parallels };
}

// Forme publiée : rubriques qui ont exactement la même liste de parallèles réunies (« Orange Foil/25|Black Foil/10 »).
export function compact(e) {
  const bySection = new Map();
  for (const [name, run, si] of e.p) {
    if (!bySection.has(si)) bySection.set(si, []);
    bySection.get(si).push(`${name}/${run}`);
  }
  const groups = new Map();
  for (const [si, list] of bySection) {
    const k = list.join('|');
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(si >= 0 ? e.s[si] : '');
  }
  return { t: e.t, y: e.y, u: e.u, l: [...groups].map(([k, secs]) => [secs, k]) };
}
const fileOf = (e) => `${e.y[0] || 0}-${brandOf(e.t) || 'autre'}`;

// Plans des articles du site (sitemap_index.xml → post-sitemap*.xml).
async function sitemapPages(host) {
  const pages = [];
  const index = (await getText(`${host}/sitemap_index.xml`, { retries: 2 }).catch(() => null)) || '';
  const maps = [...index.matchAll(/<loc>([^<]*post-sitemap\d*\.xml)<\/loc>/g)].map((m) => decode(m[1]).trim());
  for (const sm of maps) {
    const xml = await getText(sm, { retries: 2 }).catch(() => null);
    if (!xml) continue;
    for (const m of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
      const loc = decode(m[1].match(/<loc>([^<]+)<\/loc>/)?.[1] || '').trim();
      const lastmod = m[1].match(/<lastmod>([^<]+)<\/lastmod>/)?.[1] || '';
      let path = '';
      try { path = new URL(loc).pathname; } catch { continue; }
      if (SET_PAGE.test(path)) pages.push({ url: loc, lastmod, year: yearsOf(path)[0] || 0 });
    }
    await sleep(PAUSE_MS);
  }
  return pages;
}

export async function buildPrintRuns(outDir, { budgetMin = Number(process.env.PR_BUDGET_MIN || 40), log = console.log } = {}) {
  const deadline = Date.now() + budgetMin * 60000;
  // Table de la veille : reprise en entier. Illisible (site injoignable, autre que « absente ») → rien n'est écrit
  // plutôt que de republier une table partielle ; l'appli garde alors sa copie.
  const prev = (await getJSON(`${PUBLISHED_URL}/hobby/printruns/state.json`)) || {};
  const prevIndex = (await getJSON(`${PUBLISHED_URL}/hobby/printruns/index.json`)) || {};
  const fresh = prev.v === VERSION && prevIndex.v === VERSION;
  const pages = fresh ? { ...prev.pages } : {};
  const entries = new Map();
  if (fresh) {
    for (const file of prevIndex.files || []) {
      const list = await getJSON(`${PUBLISHED_URL}/hobby/printruns/${file}.json`);
      if (!list) throw new Error(`tirages ${file} de la veille introuvables`);
      for (const e of list) entries.set(e.u, e);
    }
  }
  log(`Tirages : ${entries.size} séries déjà connues, ${Object.keys(pages).length} pages déjà lues`);

  const stats = { read: 0, withRuns: 0, failed: 0 };
  await Promise.all(SOURCES.map(async (host) => {
    const list = await sitemapPages(host);
    const todo = list
      .filter((p) => !pages[p.url] || (p.lastmod && p.lastmod > pages[p.url]))
      .sort((a, b) => b.year - a.year || b.lastmod.localeCompare(a.lastmod));
    log(`  ${new URL(host).host} : ${list.length} fiches, ${todo.length} à lire`);
    let failures = 0;
    for (const p of todo) {
      if (Date.now() > deadline || failures >= 8) break;
      const html = await getText(p.url, { retries: 2 }).catch(() => undefined);
      if (html === undefined) { failures++; stats.failed++; await sleep(PAUSE_MS * 3); continue; }
      failures = 0;
      stats.read++;
      pages[p.url] = p.lastmod || new Date().toISOString();
      if (html) {
        const e = parsePage(html, p.url);
        if (e.p.length) { entries.set(p.url, compact(e)); stats.withRuns++; } else entries.delete(p.url);
      } else entries.delete(p.url);
      await sleep(PAUSE_MS);
    }
  }));

  const byFile = new Map();
  for (const e of entries.values()) {
    const file = fileOf(e);
    if (!byFile.has(file)) byFile.set(file, []);
    byFile.get(file).push(e);
  }
  const files = [...byFile.keys()].sort().reverse();
  for (const file of files) await writeJSON(`${outDir}/hobby/printruns/${file}.json`, byFile.get(file).sort((a, b) => a.t.localeCompare(b.t)));
  await writeJSON(`${outDir}/hobby/printruns/index.json`, { v: VERSION, generatedAt: new Date().toISOString().slice(0, 10), files });
  await writeJSON(`${outDir}/hobby/printruns/state.json`, { v: VERSION, pages });
  log(`Tirages : ${stats.read} pages lues (${stats.withRuns} avec tirages, ${stats.failed} en échec), ${entries.size} séries au total`);
  return { sets: entries.size, ...stats };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildPrintRuns(process.argv[2] || 'site').catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
