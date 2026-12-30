// Relais « à la Google Lens » de TCG Finder (Cloudflare Worker, offre gratuite).
// L'appli envoie la photo d'une carte (JPEG en base64) ; le relais la soumet à Google Cloud Vision (recherche de
// l'image sur le web, « Web Detection ») avec la clé Google gardée ici en secret (jamais dans l'appli), et renvoie :
//   { bestGuess: ['2023 topps chrome lionel messi'], entities: [['Lionel Messi', 1.2], …], titles: ['2023 Topps Chrome Lionel Messi #1 Gold Refractor /50', …] }
// Cote PriceCharting / SportsCardsPro (cartes Topps) : l'appli envoie { price: '2023 Topps Chrome Messi #1', sites: ['s'] }
// (recherche sur SportsCardsPro « s », PriceCharting « p » ou les deux ; cartes seulement) ou { priceId: '123' | 's:123' } (cotes d'une carte) ; le relais interroge l'API PriceCharting avec le jeton gardé ici en
// secret et renvoie { products: [{ id, name, set, prices: { ungraded, grade7, grade8, grade9, grade95, psa10, bgs10,
// cgc10, sgc10 } en dollars (null si absente), sales }] }. Réponses gardées 24 h en cache (cotes mises à jour une fois
// par jour, API limitée à une requête par seconde).
// Base commune des cotes (D1, liaison « DB ») : { priceIds: ['123', 's:456', …] } renvoie d'un coup les cotes connues des
// cartes d'un utilisateur ({ quotes: { id: { prices, at } }, pending }), sans appeler PriceCharting. Les cartes demandées
// par les utilisateurs sont remises à jour une fois par jour par le relais lui-même (déclencheur « cron » chaque minute),
// une seule fois pour tout le monde. Sans DB, le relais marche comme avant, sans mise à jour groupée.
// Mesure du temps (diagnostic des lenteurs) : chaque réponse porte un en-tête Server-Timing et, pour les cotes, un
// champ timing { total, s|p: { cache, queue, api, tries } } en millisecondes ; une ligne par demande dans les journaux
// du Worker (Cloudflare → le Worker → Observabilité / Logs).
// Protection contre les abus (l'adresse du relais est publique) :
//   - reconnaissance d'une photo (payante) : compte TCG Finder obligatoire. L'appli joint la preuve de connexion de
//     Firebase (en-tête Authorization), vérifiée ici avec les clés publiques de Google ; adresse e-mail confirmée ;
//   - photos comptées par compte et pour toute l'appli, par jour et par mois : au-delà de PHOTO_MONTH_MAX, la
//     reconnaissance se met en pause jusqu'au mois suivant (l'appli lit alors seulement le texte de la carte). Compteur
//     indisponible : aucune photo envoyée, donc jamais de dépense non comptée ;
//   - recherches de prix et cartes à suivre : limites larges par compte ou par adresse réseau (une adresse peut être
//     partagée par beaucoup de téléphones). Compteur indisponible : elles passent, un prix n'est jamais bloqué pour ça.
//   Comptes et adresses sont notés sous forme d'empreinte, effacée au bout de deux jours.
// Alerte de dépense : GET /etat renvoie le niveau du mois, relevé par .github/workflows/relay-watch.yml.
// Mise en place : voir relay/README.md. Secrets à définir dans Cloudflare : GOOGLE_KEY, PRICECHARTING_TOKEN ; variable
// facultative : PHOTO_MONTH_MAX (photos par mois au plus, 3 000 sans elle ; 0 : reconnaissance arrêtée).
const MAX_IMAGE = 1_500_000; // base64 (≈ 1,1 Mo de JPEG) : l'appli envoie une photo réduite à 800 px
const MAX_BODY = MAX_IMAGE + 1000;

const PROJECT = 'tcg-finder-e8393'; // projet Firebase de l'appli : seuls ses comptes sont acceptés
const FREE_PHOTOS = 1000; // offertes chaque mois par Google, puis 3,50 $ les 1 000
const PHOTO_MAX = 3000; // par mois, pour toute l'appli (≈ 7 $ au plus)
const PHOTO_DAY_PART = 5; // un jour ne peut pas prendre plus d'un cinquième du mois
const LIMITS = {
  photo: 60, // photos par compte et par jour
  search: 1000, // recherches de prix par compte (ou par adresse sans compte) et par jour
  added: 3000, // cartes nouvelles à suivre, par adresse et par jour
  addedAll: 20000, // … et pour toute l'appli (écritures de la base limitées à 100 000 par jour)
  burst: 120, // demandes par minute et par adresse
  ids: 20000, // cotes lues par minute et par adresse
};

const stripTags = (s) => String(s).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').trim();

// Cotes PriceCharting (en cents de dollar) → dollars. Pour une carte : sans grade, grades 7 à 9.5, PSA / BGS / CGC / SGC 10.
const PRICE_FIELDS = {
  ungraded: 'loose-price', grade7: 'cib-price', grade8: 'new-price', grade9: 'graded-price', grade95: 'box-only-price',
  psa10: 'manual-only-price', bgs10: 'bgs-10-price', cgc10: 'condition-17-price', sgc10: 'condition-18-price',
};
const dollars = (v) => (typeof v === 'number' && v > 0 ? Math.round(v) / 100 : null);
const toProduct = (p) => ({
  id: String(p.id),
  name: p['product-name'] || '',
  set: p['console-name'] || '',
  prices: Object.fromEntries(Object.entries(PRICE_FIELDS).map(([k, f]) => [k, dollars(p[f])])),
  sales: p['sales-volume'] ?? null,
});

// Deux sites, même API et même abonnement : PriceCharting (jeux de cartes, Star Wars, Disney, Garbage Pail Kids…) et
// SportsCardsPro (cartes de sport : foot, baseball, basket…). Identifiants préfixés « s: » pour SportsCardsPro.
const SITES = { p: 'https://www.pricecharting.com', s: 'https://www.sportscardspro.com' };
// Cartes seulement (la recherche renvoie aussi LEGO, Funko POP, jeux vidéo…).
const CARD_SET = /cards|topps|bowman|panini|upper deck|fleer|donruss|garbage pail|chrome|prizm|leaf|score|o-pee-chee|match attax|futera|merlin|finest|stadium club|heritage|pokemon|magic|yugioh|yu-gi-oh|one piece|lorcana|star wars|marvel|disney/i;
const NOT_CARD = /lego|funko|amiibo|skylanders|infinity|comic|coin|figure/i;
const isCard = (p) => CARD_SET.test(p.set) && !NOT_CARD.test(p.set);

// File d'attente : l'API accepte une requête par seconde pour toute l'appli (au-delà, PriceCharting peut couper l'accès).
// Cloudflare fait tourner plusieurs copies du relais en même temps : l'heure de départ du prochain appel est donc gardée
// dans la base commune (table gate), et chaque appel y réserve son tour en une seule opération. Sans base, ou si elle ne
// répond pas : file propre à cette copie. Refus « trop de requêtes », panne passagère ou coupure réseau → nouvel essai
// après une attente croissante, jusqu'à ~40 s, plutôt qu'un échec. Les erreurs ne sont jamais gardées en cache.
const GAP = 1100;
const MAX_WAIT = 45000; // file plus longue : « affluence », l'appli réessaie
const RETRY_WAITS = [1500, 3000, 5000, 8000, 10000, 12000];
let lastCall = 0;
let queue = Promise.resolve();
const inflight = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Base commune : tables créées au premier usage.
//   quotes : une ligne par carte suivie — data (cotes en JSON), at (leur date), due (prochaine demande), wanted
//   (dernière semaine où un utilisateur l'avait dans sa collection).
const HOUR = 3600_000;
const DAY = 24 * HOUR;
let ready = null;
const database = (env) => {
  if (!env.DB) return Promise.resolve(null);
  ready ??= env.DB.batch([
    env.DB.prepare('CREATE TABLE IF NOT EXISTS quotes (id TEXT PRIMARY KEY, data TEXT, at INTEGER NOT NULL, due INTEGER NOT NULL, wanted INTEGER NOT NULL) WITHOUT ROWID'),
    env.DB.prepare('CREATE INDEX IF NOT EXISTS quotes_due ON quotes (due)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS gate (id INTEGER PRIMARY KEY, next INTEGER NOT NULL)'),
    env.DB.prepare('CREATE TABLE IF NOT EXISTS counts (key TEXT PRIMARY KEY, n INTEGER NOT NULL, day INTEGER NOT NULL) WITHOUT ROWID'),
  ]).then(() => true, () => { ready = null; return false; });
  return ready.then((ok) => (ok ? env.DB : null));
};
// Compteurs (table counts) : ajoute `add` à `key` si le total reste dans la limite ; renvoie le nouveau total, ou null si
// la limite est atteinte (rien n'est alors écrit). Une seule opération : exact même avec plusieurs copies du relais.
const today = () => Math.floor(Date.now() / DAY);
async function take(db, key, max, add = 1) {
  if (add > max) return null;
  const row = await db.prepare('INSERT INTO counts (key, n, day) VALUES (?1, ?2, ?3) ON CONFLICT (key) DO UPDATE SET n = n + ?2 WHERE n + ?2 <= ?4 RETURNING n')
    .bind(key, add, today(), max).first();
  return row ? row.n : null;
}
// Empreinte d'un compte ou d'une adresse, différente chaque jour.
async function mark(who) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${today()}|${who}`));
  return [...new Uint8Array(hash).slice(0, 12)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// Adresse réseau de la demande ; en IPv6, le bloc /64 (une ligne ou un téléphone en change à volonté à l'intérieur).
function addressOf(request) {
  const ip = request.headers.get('cf-connecting-ip') || '?';
  if (!ip.includes(':')) return ip;
  const [head, tail] = ip.split('::').map((x) => (x ? x.split(':') : []));
  const groups = tail ? [...head, ...Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  return groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}
// Rafales : comptées en mémoire (propre à chaque copie du relais), sans toucher à la base.
const bursts = new Map();
function tooFast(what, address, max, add = 1) {
  const key = `${what}|${address}`;
  const minute = Math.floor(Date.now() / 60000);
  const b = bursts.get(key);
  if (b?.minute === minute) return (b.n += add) > max;
  if (bursts.size > 5000) bursts.clear();
  bursts.set(key, { minute, n: add });
  return add > max;
}

// Compte connecté : preuve de connexion Firebase (jeton signé par Google, valable une heure) → { uid, confirmed } ou null.
const KEYS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
let keys = { list: [], at: 0, until: 0 };
async function googleKey(kid) {
  const now = Date.now();
  const find = () => keys.list.find((k) => k.kid === kid);
  // Clés relues à leur expiration ; clé inconnue : relues aussi, mais pas plus d'une fois par minute.
  if (now > keys.until || (!find() && now - keys.at > 60_000)) {
    const res = await fetch(KEYS_URL, { signal: AbortSignal.timeout(5000) }).catch(() => null);
    if (!res?.ok) {
      if (find()) return find().ready; // Google injoignable un moment : clé déjà connue gardée
      throw new Error(`clés Google : ${res?.status || 'réseau'}`);
    }
    const age = Number(res.headers.get('cache-control')?.match(/max-age=(\d+)/)?.[1]) || 3600;
    keys = { list: (await res.json()).keys || [], at: now, until: now + age * 1000 };
  }
  const jwk = find();
  if (!jwk) return null;
  jwk.ready ??= crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e }, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  return jwk.ready;
}
const bytes = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
async function accountOf(request) {
  const token = (request.headers.get('authorization') || '').match(/^Bearer ([\w-]+)\.([\w-]+)\.([\w-]+)$/);
  if (!token || token[0].length > 5000) return null;
  let head;
  let claims;
  let signature;
  try {
    [head, claims] = [token[1], token[2]].map((x) => JSON.parse(new TextDecoder().decode(bytes(x))));
    signature = bytes(token[3]);
  } catch {
    return null;
  }
  const now = Date.now() / 1000;
  if (head.alg !== 'RS256' || claims.aud !== PROJECT || claims.iss !== `https://securetoken.google.com/${PROJECT}`) return null;
  if (typeof claims.sub !== 'string' || !claims.sub || !(claims.exp > now) || !(claims.iat < now + 300)) return null;
  const key = await googleKey(head.kid); // (Google injoignable : erreur, traitée par l'appelant)
  if (!key || !(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, signature, new TextEncoder().encode(`${token[1]}.${token[2]}`)))) return null;
  return { uid: claims.sub, confirmed: claims.email_verified === true || !!claims.firebase?.identities?.['google.com'] };
}

// Photos du mois (mois de facturation de Google : heure du Pacifique) et niveau d'alerte :
//   0 : dans la part gratuite ; 1 : 80 % de la part gratuite ; 2 : part gratuite finie, chaque photo est payée ;
//   3 : moitié de la part payante autorisée ; 4 : limite atteinte, reconnaissance en pause jusqu'au mois suivant.
const monthOf = () => new Date(Date.now() - 8 * HOUR).toISOString().slice(0, 7);
const photoMax = (env) => (env.PHOTO_MONTH_MAX == null || env.PHOTO_MONTH_MAX === '' ? PHOTO_MAX : Math.max(0, Number(env.PHOTO_MONTH_MAX) || 0));
function levelOf(n, max) {
  if (n >= max) return 4;
  if (n >= FREE_PHOTOS) return n >= (FREE_PHOTOS + max) / 2 ? 3 : 2;
  return n >= FREE_PHOTOS * 0.8 ? 1 : 0;
}
let state = { at: 0 };
async function usage(env) {
  if (Date.now() - state.at > 60_000) {
    const db = await database(env);
    const row = db && (await db.prepare('SELECT n FROM counts WHERE key = ?1').bind(`photo:${monthOf()}`).first().catch(() => undefined));
    if (!db || row === undefined) return new Response('base indisponible', { status: 503 });
    state = { at: Date.now(), month: monthOf(), level: levelOf(row?.n || 0, photoMax(env)) };
  }
  return Response.json({ month: state.month, level: state.level });
}
// Droit d'envoyer une photo à Google : null si oui, sinon la raison (lue par l'appli) :
//   account : se connecter ; confirm : confirmer son adresse ; day : limite du jour du compte ; pause : limite de l'appli.
async function photoRefused(request, env) {
  let user;
  try {
    user = await accountOf(request);
  } catch (e) {
    console.log(JSON.stringify({ label: 'compte', error: String(e?.message || e) }));
    return 'pause';
  }
  if (!user) return 'account';
  if (!user.confirmed) return 'confirm';
  const db = await database(env);
  if (!db) return 'pause';
  const max = photoMax(env);
  try {
    if ((await take(db, `p:${await mark(user.uid)}`, LIMITS.photo)) == null) return 'day';
    if ((await take(db, `photos:${today()}`, Math.ceil(max / PHOTO_DAY_PART))) == null) return 'pause';
    const n = await take(db, `photo:${monthOf()}`, max);
    if (n == null) return 'pause';
    if (levelOf(n, max) !== levelOf(n - 1, max)) console.log(JSON.stringify({ label: 'ALERTE photos du mois', photos: n, niveau: levelOf(n, max) }));
    return null;
  } catch (e) {
    console.log(JSON.stringify({ label: 'compteur', error: String(e?.message || e) }));
    return 'pause';
  }
}
const refuse = (reason) => Response.json({ refused: reason }, { status: { account: 401, confirm: 403 }[reason] || 429 });
// Recherche de prix permise ? Comptée par compte s'il est connecté (une même adresse sert parfois à des milliers de
// téléphones), sinon par adresse. Au moindre doute, elle passe.
async function searchAllowed(request, env) {
  try {
    const db = await database(env);
    if (!db) return true;
    const user = await accountOf(request).catch(() => null);
    return (await take(db, `s:${await mark(user ? user.uid : addressOf(request))}`, LIMITS.search)) != null;
  } catch {
    return true;
  }
}

// Réserve `n` tours de suite ; heure du premier, ou null si la file dépasse déjà `wait` ms.
async function reserve(db, n, wait) {
  const now = Date.now();
  const row = await db.prepare('INSERT INTO gate (id, next) VALUES (1, ?1 + ?2) ON CONFLICT (id) DO UPDATE SET next = MAX(next, ?1) + ?2 WHERE next <= ?1 + ?3 RETURNING next')
    .bind(now, n * GAP, wait).first();
  return row ? row.next - n * GAP : null;
}
const until = (at) => (at > Date.now() ? sleep(at - Date.now()) : null);
const BUSY = 'affluence';
// Tour d'un appel, puis l'appel lui-même.
const inTurn = async (fn, env) => {
  const db = await database(env);
  if (db) {
    let start;
    try {
      start = await reserve(db, 1, MAX_WAIT);
    } catch {
      start = undefined; // base en panne : file propre à cette copie
    }
    if (start === null) throw new Error(BUSY);
    if (start !== undefined) {
      await until(start);
      return fn();
    }
  }
  const turn = queue.then(async () => {
    const wait = lastCall + GAP - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
  });
  queue = turn;
  await turn;
  return fn();
};
const LIMITED = /limit|too many|rate|busy|try again/i;
// Un appel à l'API, sans file ni nouvel essai.
const fetchApi = (site, path, env) => fetch(`${SITES[site]}/api/${path}&t=${encodeURIComponent(env.PRICECHARTING_TOKEN)}`, { signal: AbortSignal.timeout(15000) });
async function callApi(site, path, env, timing) {
  for (let attempt = 0; ; attempt++) {
    let res;
    let out = null;
    const queued = Date.now();
    try {
      res = await inTurn(() => {
        timing.queue += Date.now() - queued;
        timing.sent = Date.now();
        return fetchApi(site, path, env);
      }, env);
      out = await res.json().catch(() => null);
    } catch (e) {
      if (e?.message === BUSY) return { error: BUSY };
      res = null; // coupure réseau
    }
    if (timing.sent) timing.api += Date.now() - timing.sent;
    timing.tries = attempt + 1;
    if (res?.ok && out?.status === 'success') return { out };
    const message = out?.['error-message'] || (res ? `HTTP ${res.status}` : 'réseau');
    timing.errors.push(message);
    const passing = !res || res.status === 429 || res.status >= 500 || LIMITED.test(message);
    if (!passing || attempt >= RETRY_WAITS.length) return { error: message };
    const wait = Date.now();
    await sleep(RETRY_WAITS[attempt]);
    timing.retryWait += Date.now() - wait;
  }
}
async function askSite(site, path, env, ctx) {
  const started = Date.now();
  const timing = { cache: 'miss', queue: 0, api: 0, retryWait: 0, tries: 0, errors: [] };
  const cacheKey = new Request(`https://cache.tcg-finder/${site}/${path}`);
  const cached = await caches.default.match(cacheKey);
  if (cached) return { ...(await cached.json()), timing: { cache: 'hit', total: Date.now() - started } };
  const key = `${site}/${path}`;
  if (inflight.has(key)) timing.cache = 'shared'; // même recherche déjà en cours : sa réponse est partagée
  if (!inflight.has(key)) {
    inflight.set(key, (async () => {
      const { out, error } = await callApi(site, path, env, timing);
      if (error) return { error };
      const data = { products: path.startsWith('product?') ? [toProduct(out)] : (out.products || []).map(toProduct) };
      data.products.forEach((x) => { x.id = site === 's' ? `s:${x.id}` : x.id; });
      ctx?.waitUntil?.(caches.default.put(cacheKey, Response.json(data, { headers: { 'cache-control': 'public, max-age=86400' } })));
      return data;
    })().finally(() => inflight.delete(key)));
  }
  const data = await inflight.get(key);
  delete timing.sent;
  return { ...data, timing: { ...timing, total: Date.now() - started } };
}

// Réponse JSON avec la mesure du temps (en-tête Server-Timing, champ timing, ligne de journal).
function timed(data, status, started, parts, label) {
  const total = Date.now() - started;
  const metrics = [`total;dur=${total}`];
  for (const [site, x] of Object.entries(parts)) {
    if (!x) continue;
    metrics.push(`${site}-${x.cache};dur=${x.total}`);
    if (x.api) metrics.push(`${site}-api;dur=${x.api}`);
    if (x.queue) metrics.push(`${site}-queue;dur=${x.queue}`);
  }
  console.log(JSON.stringify({ label, status, total, ...parts }));
  const headers = { 'server-timing': metrics.join(', ') };
  return status === 200 ? Response.json({ ...data, timing: { total, ...parts } }, { headers }) : new Response(data, { status, headers });
}

async function priceCharting(body, env, ctx) {
  if (!env.PRICECHARTING_TOKEN) return new Response('PRICECHARTING_TOKEN manquant', { status: 500 });
  const started = Date.now();
  if ('priceId' in body) {
    const m = String(body.priceId).match(/^(s:)?(\d{1,12})$/);
    if (!m) return new Response('id invalide', { status: 400 });
    const site = m[1] ? 's' : 'p';
    // Cote du jour déjà dans la base commune : aucun appel.
    const db = await database(env);
    const row = db && (await db.prepare('SELECT data, at FROM quotes WHERE id = ?1 AND at > ?2').bind(body.priceId, Date.now() - DAY).first().catch(() => null));
    if (row?.data) return timed({ products: [{ ...JSON.parse(row.data), id: body.priceId, at: row.at }] }, 200, started, { base: { cache: 'hit', total: Date.now() - started } }, `id ${body.priceId}`);
    const out = await askSite(site, `product?id=${m[2]}`, env, ctx);
    if (out.error) return timed(`PriceCharting : ${out.error}`, 502, started, { [site]: out.timing }, `id ${body.priceId}`);
    // Carte suivie : sa cote toute fraîche sert à tout le monde.
    const { id, ...fresh } = out.products[0];
    const now = Date.now();
    if (db) ctx?.waitUntil?.(db.prepare('UPDATE quotes SET data = ?2, at = ?3, due = ?4 WHERE id = ?1').bind(id, JSON.stringify(fresh), now, now + DAY - HOUR).run().catch(() => {}));
    return timed({ products: out.products }, 200, started, { [site]: out.timing }, `id ${body.priceId}`);
  }
  const query = typeof body.price === 'string' ? body.price.trim().toLowerCase() : '';
  if (query.length < 3 || query.length > 200) return new Response('recherche invalide', { status: 400 });
  const path = `products?q=${encodeURIComponent(query)}`;
  // sites : ['s'] (cartes de sport), ['p'] (Star Wars, Marvel, Disney…) ou les deux (par défaut).
  const sites = Array.isArray(body.sites) && body.sites.length ? body.sites.filter((x) => x in SITES) : ['s', 'p'];
  const skipped = { error: 'non demandé' };
  const [sports, other] = await Promise.all(['s', 'p'].map((x) => (sites.includes(x) ? askSite(x, path, env, ctx) : skipped)));
  // Un site demandé en échec → échec de toute la recherche (des résultats incomplets pourraient tromper le choix).
  const failed = [sports, other].find((r, i) => r !== skipped && r.error && sites.includes(['s', 'p'][i]));
  const parts = { s: sports.timing, p: other.timing };
  if (failed) return timed(`PriceCharting : ${failed.error}`, 502, started, parts, query);
  const products = [...(sports.products || []), ...(other.products || [])].filter(isCard);
  return timed({ products, sources: { sportscardspro: sports.error || 'ok', pricecharting: other.error || 'ok' } }, 200, started, parts, query);
}

// Cotes des cartes d'un utilisateur, lues dans la base commune. Cartes inconnues : inscrites, demandées dans les minutes
// qui suivent. `wanted` n'est réécrit qu'une fois par semaine (écritures limitées à 100 000 par jour).
const MAX_IDS = 500;
const WEEK = 7 * DAY;
async function collectionQuotes(body, env, address) {
  const db = await database(env);
  if (!db) return new Response('base DB absente', { status: 503 });
  const ids = [...new Set(Array.isArray(body.priceIds) ? body.priceIds.map(String) : [])].filter((x) => /^(s:)?[1-9]\d{0,11}$/.test(x)).slice(0, MAX_IDS);
  if (!ids.length) return new Response('ids invalides', { status: 400 });
  if (tooFast('ids', address, LIMITS.ids, ids.length)) return new Response('trop de demandes', { status: 429 });
  const now = Date.now();
  const list = JSON.stringify(ids);
  let rows;
  try {
    rows = (await db.prepare('SELECT q.id, q.data, q.at, q.wanted FROM json_each(?1) j CROSS JOIN quotes q ON q.id = j.value').bind(list).all()).results;
  } catch {
    return new Response('base indisponible', { status: 503 });
  }
  // Inscriptions : un échec (quota d'écritures du jour atteint) ne prive pas l'utilisateur des cotes connues.
  const known = new Set(rows.map((r) => r.id));
  const missing = ids.filter((x) => !known.has(x));
  const old = rows.filter((r) => r.wanted < now - WEEK).map((r) => r.id);
  const writes = [];
  // Cartes nouvelles au-delà des limites du jour : inscrites un autre jour, les cotes connues sont quand même renvoyées.
  let room = missing.length;
  if (room) {
    try {
      if ((await take(db, `a:${await mark(address)}`, LIMITS.added, room)) == null || (await take(db, `added:${today()}`, LIMITS.addedAll, room)) == null) room = 0;
    } catch {
      room = 0; // écritures du jour épuisées
    }
  }
  if (room) writes.push(db.prepare('INSERT OR IGNORE INTO quotes (id, data, at, due, wanted) SELECT value, NULL, 0, 0, ?2 FROM json_each(?1)').bind(JSON.stringify(missing), now));
  if (old.length) writes.push(db.prepare('UPDATE quotes SET wanted = ?2 WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(old), now));
  if (writes.length) await db.batch(writes).catch((e) => console.log(JSON.stringify({ label: 'inscription', error: String(e?.message || e) })));
  // Assemblé en texte : les cotes sont déjà en JSON dans la base (temps de calcul limité à 10 ms).
  const quotes = rows.filter((r) => r.data).map((r) => `"${r.id}":{"at":${r.at},${r.data.slice(1)}`);
  console.log(JSON.stringify({ label: 'collection', ids: ids.length, known: quotes.length, added: room }));
  return new Response(`{"quotes":{${quotes.join(',')}},"pending":${ids.length - quotes.length}}`, { headers: { 'content-type': 'application/json' } });
}

// Chaque minute : cotes les plus anciennes redemandées, RUN au plus (28 800 cartes différentes par jour), par petits
// groupes et seulement quand personne n'attend — les scans gardent la priorité et au moins la moitié des tours.
const RUN = 20;
const GROUP = 4;
const UNUSED = 60 * DAY; // plus dans aucune collection : oubliée
async function refreshQuotes(env) {
  const db = await database(env);
  if (!db || !env.PRICECHARTING_TOKEN) return;
  const started = Date.now();
  const todo = (await db.prepare('SELECT id, wanted FROM quotes WHERE due <= ?1 ORDER BY due LIMIT ?2').bind(started, RUN).all()).results;
  const forgotten = todo.filter((r) => r.wanted < started - UNUSED);
  if (forgotten.length) await db.prepare('DELETE FROM quotes WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(forgotten.map((r) => r.id))).run();
  const list = todo.filter((r) => r.wanted >= started - UNUSED);
  let done = 0;
  let failed = 0;
  while (list.length && Date.now() - started < 50_000) {
    const start = await reserve(db, Math.min(GROUP, list.length), 0);
    if (start === null) {
      await sleep(GAP); // un scan est en cours : après lui
      continue;
    }
    const group = list.splice(0, GROUP);
    const answers = await Promise.all(group.map(async ({ id }, i) => {
      await until(start + i * GAP);
      try {
        const res = await fetchApi(id.startsWith('s:') ? 's' : 'p', `product?id=${id.replace('s:', '')}`, env);
        const out = await res.json().catch(() => null);
        if (res.ok && out?.status === 'success') return { id, product: toProduct(out) };
        return { id, limited: res.status === 429 || res.status >= 500 || LIMITED.test(out?.['error-message'] || '') };
      } catch {
        return { id, limited: true };
      }
    }));
    const now = Date.now();
    await db.batch(answers.map(({ id, product, limited }) => (product
      ? db.prepare('UPDATE quotes SET data = ?2, at = ?3, due = ?4 WHERE id = ?1').bind(id, JSON.stringify({ name: product.name, set: product.set, prices: product.prices, sales: product.sales }), now, now + DAY - HOUR)
      // Panne : dans une heure ; carte inconnue de PriceCharting : dans une semaine. La cote précédente est gardée.
      : db.prepare('UPDATE quotes SET due = ?2 WHERE id = ?1').bind(id, now + (limited ? HOUR : WEEK)))));
    done += answers.filter((x) => x.product).length;
    failed += answers.filter((x) => !x.product).length;
    if (answers.some((x) => x.limited)) break; // service en difficulté : on laisse la place, suite à la minute suivante
  }
  if (todo.length) console.log(JSON.stringify({ label: 'cotes du jour', done, failed, forgotten: forgotten.length, total: Date.now() - started }));
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(refreshQuotes(env));
    // Une fois par jour : compteurs des jours passés effacés (celui des photos du mois est gardé, sans aucun compte).
    const at = new Date(event.scheduledTime);
    if (at.getUTCHours() === 0 && at.getUTCMinutes() === 5) {
      ctx.waitUntil(database(env).then((db) => db?.prepare("DELETE FROM counts WHERE day < ?1 AND key NOT LIKE 'photo:%'").bind(today() - 1).run()).catch(() => {}));
    }
  },
  async fetch(request, env, ctx) {
    if (request.method === 'GET' && new URL(request.url).pathname === '/etat') return usage(env);
    if (request.method !== 'POST') return new Response('POST seulement', { status: 405 });
    const address = addressOf(request);
    if (tooFast('demandes', address, LIMITS.burst)) return new Response('trop de demandes', { status: 429 });
    if (Number(request.headers.get('content-length')) > MAX_BODY) return new Response('demande trop grande', { status: 413 });
    let body;
    try {
      body = await request.json();
    } catch {
      return new Response('JSON attendu', { status: 400 });
    }
    if (!body || typeof body !== 'object') return new Response('demande invalide', { status: 400 });
    if ('priceIds' in body) return collectionQuotes(body, env, address);
    if ('price' in body || 'priceId' in body) return (await searchAllowed(request, env)) ? priceCharting(body, env, ctx) : new Response('limite du jour', { status: 429 });
    if (!env.GOOGLE_KEY) return new Response('GOOGLE_KEY manquante', { status: 500 });
    const image = body.image;
    // Une photo JPEG en base64, rien d'autre.
    if (typeof image !== 'string' || image.length > MAX_IMAGE || !/^\/9j\/[\w+/]+={0,2}$/.test(image)) return new Response('image invalide', { status: 400 });
    const refused = await photoRefused(request, env);
    if (refused) return refuse(refused);

    const started = Date.now();
    const res = await fetch(`https://vision.googleapis.com/v1/images:annotate?key=${env.GOOGLE_KEY}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requests: [{ image: { content: image }, features: [{ type: 'WEB_DETECTION', maxResults: 15 }] }] }),
    });
    if (!res.ok) return new Response(`Google Vision : ${res.status}`, { status: 502 });
    const web = (await res.json()).responses?.[0]?.webDetection || {};
    const vision = Date.now() - started;
    console.log(JSON.stringify({ label: 'vision', status: 200, total: vision, bytes: image.length }));
    return Response.json({
      timing: { vision },
      bestGuess: (web.bestGuessLabels || []).map((l) => l.label).filter(Boolean),
      entities: (web.webEntities || []).filter((e) => e.description).map((e) => [e.description, e.score ?? 0]),
      titles: [...new Set((web.pagesWithMatchingImages || []).map((p) => stripTags(p.pageTitle || '')).filter(Boolean))],
    });
  },
};
