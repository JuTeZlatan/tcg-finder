// Sorties d'extensions (onglet « Sorties ») : données collectées chaque jour (pipeline/upcoming.mjs),
// sorties suivies par l'utilisateur, et lien vers l'extension quand ses cartes sont déjà dans l'appli.
import { memo } from '../api/http';
import { loadBundledFile } from '../api/bundledData';
import { loadData } from '../api/dataSource';
import { TCGS, getTcg, dataLang, hasLang } from '../api';
import { t } from './i18n';
import { amazonUrl, ebayUrl } from './marketLinks';

export const DAY = 86400000;
export const SOON_DAYS = 14;

// [{ tcg, name, date, code, image, imageTint, key }]
export const loadReleases = memo(async () => {
  let list = [];
  try {
    list = await loadData('upcoming.json', () => loadBundledFile('upcoming'));
  } catch {
    // pas de données : liste vide
  }
  return list.map((r) => ({ ...r, key: `${r.tcg}|${r.code || r.name}|${r.date}` }));
});

// Nom officiel et date de sortie d'une sortie dans une langue (collectés sur les sites officiels : `names`, `dates`),
// d'après la première langue connue parmi `langs` (langue de l'appli, puis des cartes, puis l'anglais).
export function releaseIn(r, langs) {
  const pick = (map) => (map ? langs.map((l) => map[l]).find(Boolean) : null);
  return { name: pick(r.names) || r.name, date: pick(r.dates) || r.date, translated: !!pick(r.names) };
}

// Jours avant la sortie (0 = aujourd'hui, négatif = déjà sortie). Calcul en dates locales.
export function daysUntil(date) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const [y, m, d] = date.split('-').map(Number);
  return Math.round((new Date(y, m - 1, d) - today) / DAY);
}

export function countdown(days) {
  if (days === 0) return t('Aujourd’hui');
  if (days === 1) return t('Demain');
  if (days > 1) return t('Dans {n} jours', { n: days });
  if (days === -1) return t('Sortie hier');
  return t('Sortie il y a {n} jours', { n: -days });
}

const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const words = (s) => new Set(norm(s).split(' ').filter((w) => w.length > 2));

// Extension de l'appli qui correspond à une sortie (même code, ou nom proche et date voisine), ou null.
export async function findSetForRelease(release, cardLang) {
  const tcg = getTcg(release.tcg);
  if (!tcg) return null;
  const lang = dataLang(tcg, cardLang);
  const sets = await tcg.getSets(lang).catch(() => []);
  const code = norm(release.code).replace(/ /g, '');
  const byCode = code && sets.find((s) => [s.id, `tcg-${release.code}`].some((id) => norm(id).replace(/ /g, '') === code)
    || norm(s.id) === norm(`tcg ${release.code}`));
  if (byCode) return { tcg: tcg.id, setId: byCode.id, name: byCode.name };
  const target = words(release.name);
  const near = (s) => !s.date || Math.abs(Date.parse(s.date) - Date.parse(release.date)) <= 21 * DAY;
  let best = null;
  for (const s of sets) {
    if (!near(s)) continue;
    const w = words(s.name);
    const common = [...target].filter((x) => w.has(x)).length;
    const score = common / Math.max(1, Math.min(target.size, w.size));
    if (score >= 0.6 && (!best || score > best.score)) best = { score, s };
  }
  return best ? { tcg: tcg.id, setId: best.s.id, name: best.s.name } : null;
}

// Accueil : dernière grande extension sortie de chaque jeu disponible dans la langue des cartes, la plus récente d'abord.
// Coffrets, decks et petites séries écartés (moins de MAIN_SET cartes) ; parmi celles sorties à quelques jours près
// (extension et ses cartes d'avant-première), la plus grande. [{ tcg, set }]
const MAIN_SET = 50;
const SAME_RELEASE = 10; // jours
export const latestSets = memo(async (cardLang) => {
  const found = await Promise.all(TCGS.filter((tcg) => hasLang(tcg, cardLang)).map(async (tcg) => {
    const sets = await tcg.getSets(dataLang(tcg, cardLang)).catch(() => []);
    const out = sets.filter((s) => s.count >= MAIN_SET && s.date && daysUntil(s.date) <= 0);
    const newest = Math.max(...out.map((s) => daysUntil(s.date)));
    const set = out.filter((s) => daysUntil(s.date) >= newest - SAME_RELEASE).reduce((b, s) => (s.count > (b?.count ?? 0) ? s : b), null);
    return set && { tcg, set };
  }));
  const list = found.filter(Boolean).sort((a, b) => b.set.date.localeCompare(a.set.date));
  if (!list.length) throw new Error('hors ligne'); // rien de gardé en mémoire : nouvel essai la fois suivante
  return list;
});

// Noms des sorties dans la langue des cartes : l'extension est retrouvée dans la liste anglaise (code ou nom proche),
// puis sous le même identifiant dans la langue choisie. Sans version dans cette langue : nom anglais d'origine.
// Renvoie Map(clé de la sortie → nom affiché).
export async function localizedReleaseNames(releases, cardLang) {
  const names = new Map();
  if (cardLang === 'en') return names;
  await Promise.all(releases.map(async (r) => {
    const tcg = getTcg(r.tcg);
    if (!tcg || dataLang(tcg, cardLang) !== cardLang) return;
    const en = await findSetForRelease(r, 'en').catch(() => null);
    if (!en) return;
    const sets = await tcg.getSets(cardLang).catch(() => []);
    const own = sets.find((s) => String(s.id) === String(en.setId));
    if (own?.name) names.set(r.key, own.name);
  }));
  return names;
}

// Recherches de précommande / d'achat d'une extension (son nom, sans le préfixe de code « ME06: ») ; Amazon : précédé
// du nom du jeu, pour trouver les produits scellés (boosters, coffrets) et non des articles homonymes.
export function releaseLinks(release) {
  const name = release.name.replace(/^[A-Z0-9]+:\s*/, '');
  const q = encodeURIComponent(name);
  const game = getTcg(release.tcg)?.name;
  return [
    { key: 'amazon', label: 'Amazon', url: amazonUrl(encodeURIComponent(game ? `${game} ${name}` : name)) },
    { key: 'ebay', label: 'eBay', url: ebayUrl(q) },
  ];
}
