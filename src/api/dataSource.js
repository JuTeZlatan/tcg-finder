// Données produites par le script de collecte (pipeline/) : publiées chaque jour en ligne (DATA_URL, GitHub Pages)
// et intégrées à l'appli au moment de la compilation (assets/data).
// Chaque fichier téléchargé est gardé sur le téléphone avec le numéro de la publication dont il vient (date de
// meta.json, un fichier de quelques octets relu au plus une fois par heure) : tant qu'il n'y a pas de nouvelle
// publication, la copie sert telle quelle ; dès qu'il y en a une, le fichier du jour est demandé (4 s au plus, la copie
// sert si le réseau est lent ou absent). Tous les fichiers affichés datent donc du même jour (prix et courbe d'accord),
// et chaque téléphone ne télécharge un fichier qu'une fois par jour, seulement s'il s'en sert.
// Sans copie : en ligne (délai maximum de 15 s), sinon les données intégrées.
import { Directory, File, Paths } from 'expo-file-system';
import { cleanFolder, fetchWithTimeout, troubles } from './http';
import { DATA_URL } from '../config';
import { ageOf } from '../lib/age';

// Dossier « cache » du téléphone : rien d'irremplaçable, et hors de la sauvegarde automatique d'Android (limitée à 25 Mo
// par appli : au-delà, plus rien n'est sauvegardé, collection comprise).
let dir = null;
const cacheFile = (path) => {
  if (!dir) {
    dir = new Directory(Paths.cache, 'data-cache');
    if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  }
  return new File(dir, path.replace(/[^A-Za-z0-9._-]/g, '_'));
};

const STALE_TIMEOUT = 4000;
const CHECK_EVERY = 3600 * 1000;
// Juste après une publication, le réseau de GitHub peut encore servir les fichiers de la veille (10 min au plus) :
// ce qui est téléchargé pendant ce temps n'est pas rattaché à la nouvelle publication (redemandé plus tard).
const SETTLING = 11 * 60000;
const OLD = 24 * 3600 * 1000;

let known = null; // { at, ok, id, settled } : dernière publication vue
let asking = null;
async function ask() {
  try {
    const res = await fetchWithTimeout(`${DATA_URL}/meta.json`, { headers: { Accept: 'application/json' } }, STALE_TIMEOUT);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { generatedAt } = await res.json();
    if (!generatedAt) throw new Error('meta.json');
    const age = Date.parse(res.headers?.get?.('date') || '') - Date.parse(res.headers?.get?.('last-modified') || '');
    known = { at: Date.now(), ok: true, id: String(generatedAt), settled: !(age < SETTLING) };
  } catch {
    known = { at: Date.now(), ok: false, id: known?.id ?? null, settled: false };
  }
  return known;
}
// Dernière publication (`ok: false` : site injoignable).
export async function publication() {
  const wait = !known ? 0 : !known.ok ? 60000 : known.settled ? CHECK_EVERY : SETTLING;
  if (known && ageOf(known.at) < wait) return known;
  asking ??= ask().finally(() => { asking = null; });
  return asking;
}

// (numéro de publication écrit devant les données, telles que reçues : rien à recalculer)
function saveCopy(path, id, text) {
  try {
    cacheFile(path).write(`{"v":${JSON.stringify(id)},"data":${text}}`)?.catch(() => {});
  } catch {
    // copie impossible (espace disque…) : sans conséquence, la prochaine ouverture réessaiera
  }
}

async function readCopy(path) {
  try {
    const f = cacheFile(path);
    if (!f.exists) return null;
    const { v, data } = JSON.parse(await f.text());
    return data === undefined ? null : { v, data, at: f.lastModified ?? 0 };
  } catch {
    return null;
  }
}

const inflight = new Map(); // fichier → téléchargement en cours, partagé
function download(path, timeout) {
  if (!inflight.has(path)) {
    inflight.set(path, (async () => {
      const pub = known;
      const res = await fetchWithTimeout(`${DATA_URL}/${path}`, { headers: { Accept: 'application/json' } }, timeout);
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      const text = await res.text();
      const data = JSON.parse(text);
      saveCopy(path, pub?.ok && pub.settled ? pub.id : null, text);
      return data;
    })().finally(() => inflight.delete(path)));
  }
  return inflight.get(path);
}

const isFresh = (copy, pub) => (pub.ok && pub.settled ? copy.v === pub.id : ageOf(copy.at) < OLD);

// `path` : fichier publié (ex. « onepiece/fr/sets.json ») ; `bundled()` : la même donnée intégrée à l'appli.
export async function loadData(path, bundled) {
  if (!DATA_URL) return bundled();
  const [copy, pub] = await Promise.all([readCopy(path), publication()]);
  if (copy && isFresh(copy, pub)) return copy.data;
  try {
    return await download(path, copy ? STALE_TIMEOUT : undefined);
  } catch (e) {
    if (e?.status !== 404) troubles.files++; // (fichier qui n'existe pas : ce n'est pas une panne)
    return copy ? copy.data : bundled();
  }
}

// Ménage : fichiers qui n'ont plus servi depuis longtemps, et ancien emplacement (dossier sauvegardé par Android).
export async function cleanDataCache() {
  try {
    const old = new Directory(Paths.document, 'data-cache');
    if (old.exists) old.delete();
  } catch {
    // réessayé à la prochaine ouverture
  }
  return cleanFolder(new Directory(Paths.cache, 'data-cache'), 45 * 86400000);
}
