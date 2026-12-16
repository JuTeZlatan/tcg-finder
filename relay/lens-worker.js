// Relais « à la Google Lens » de TCG Finder (Cloudflare Worker, offre gratuite).
// L'appli envoie la photo d'une carte (JPEG en base64) ; le relais la soumet à Google Cloud Vision (recherche de
// l'image sur le web, « Web Detection ») avec la clé Google gardée ici en secret (jamais dans l'appli), et renvoie :
//   { bestGuess: ['2023 topps chrome lionel messi'], entities: [['Lionel Messi', 1.2], …], titles: ['2023 Topps Chrome Lionel Messi #1 Gold Refractor /50', …] }
// Cote PriceCharting / SportsCardsPro (cartes Topps) : l'appli envoie { price: '2023 Topps Chrome Messi #1', sites: ['s'] }
// (recherche sur SportsCardsPro « s », PriceCharting « p » ou les deux ; cartes seulement) ou { priceId: '123' | 's:123' } (cotes d'une carte) ; le relais interroge l'API PriceCharting avec le jeton gardé ici en
// secret et renvoie { products: [{ id, name, set, prices: { ungraded, grade7, grade8, grade9, grade95, psa10, bgs10,
// cgc10, sgc10 } en dollars (null si absente), sales }] }. Réponses gardées 24 h en cache (cotes mises à jour une fois
// par jour, API limitée à une requête par seconde).
// Mesure du temps (diagnostic des lenteurs) : chaque réponse porte un en-tête Server-Timing et, pour les cotes, un
// champ timing { total, s|p: { cache, queue, api, tries } } en millisecondes ; une ligne par demande dans les journaux
// du Worker (Cloudflare → le Worker → Observabilité / Logs).
// Mise en place : voir relay/README.md. Secrets à définir dans Cloudflare : GOOGLE_KEY, PRICECHARTING_TOKEN.
const MAX_IMAGE = 1_500_000; // base64 (≈ 1,1 Mo de JPEG) : l'appli envoie une photo réduite à 800 px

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

// File d'attente : l'API accepte une requête par seconde. Les appels de ce relais partent un par un, espacés d'au
// moins 1,1 s (sans attendre la réponse du précédent : une réponse lente ne retarde pas les suivants) ; une même recherche demandée par plusieurs utilisateurs à la fois n'est faite qu'une fois (les autres
// attendent sa réponse) ; refus « trop de requêtes », panne passagère ou coupure réseau → nouvel essai après une
// attente croissante, jusqu'à ~40 s, plutôt qu'un échec. Les erreurs ne sont jamais gardées en cache.
const GAP = 1100;
const RETRY_WAITS = [1500, 3000, 5000, 8000, 10000, 12000];
let lastCall = 0;
let queue = Promise.resolve();
const inflight = new Map();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Tour d'un appel : attend que 1,1 s se soit écoulée depuis le départ du précédent (pas sa réponse).
const inTurn = async (fn) => {
  const turn = queue.then(async () => {
    const wait = lastCall + GAP - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
  });
  queue = turn;
  await turn;
  return fn();
};
async function callApi(site, path, env, timing) {
  for (let attempt = 0; ; attempt++) {
    let res;
    let out = null;
    const queued = Date.now();
    try {
      res = await inTurn(() => {
        timing.queue += Date.now() - queued;
        timing.sent = Date.now();
        return fetch(`${SITES[site]}/api/${path}&t=${encodeURIComponent(env.PRICECHARTING_TOKEN)}`, { signal: AbortSignal.timeout(15000) });
      });
      out = await res.json().catch(() => null);
    } catch {
      res = null; // coupure réseau
    }
    if (timing.sent) timing.api += Date.now() - timing.sent;
    timing.tries = attempt + 1;
    if (res?.ok && out?.status === 'success') return { out };
    const message = out?.['error-message'] || (res ? `HTTP ${res.status}` : 'réseau');
    timing.errors.push(message);
    const passing = !res || res.status === 429 || res.status >= 500 || /limit|too many|rate|busy|try again/i.test(message);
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
    const out = await askSite(site, `product?id=${m[2]}`, env, ctx);
    if (out.error) return timed(`PriceCharting : ${out.error}`, 502, started, { [site]: out.timing }, `id ${body.priceId}`);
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

export default {
  async fetch(request, env, ctx) {
    if (request.method !== 'POST') return new Response('POST seulement', { status: 405 });
    let body;
    try {
      body = await request.json();
    } catch {
      return new Response('JSON attendu', { status: 400 });
    }
    if (body && ('price' in body || 'priceId' in body)) return priceCharting(body, env, ctx);
    if (!env.GOOGLE_KEY) return new Response('GOOGLE_KEY manquante', { status: 500 });
    const image = body?.image;
    if (typeof image !== 'string' || !image.length || image.length > MAX_IMAGE) return new Response('image invalide', { status: 400 });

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
