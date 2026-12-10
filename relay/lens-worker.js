// Relais « à la Google Lens » de TCG Finder (Cloudflare Worker, offre gratuite).
// L'appli envoie la photo d'une carte (JPEG en base64) ; le relais la soumet à Google Cloud Vision (recherche de
// l'image sur le web, « Web Detection ») avec la clé Google gardée ici en secret (jamais dans l'appli), et renvoie :
//   { bestGuess: ['2023 topps chrome lionel messi'], entities: [['Lionel Messi', 1.2], …], titles: ['2023 Topps Chrome Lionel Messi #1 Gold Refractor /50', …] }
// Cote PriceCharting (cartes Topps) : l'appli envoie { price: '2023 Topps Chrome Messi #1' } (recherche : 20 cartes au
// plus) ou { priceId: '123' } (cotes d'une carte) ; le relais interroge l'API PriceCharting avec le jeton gardé ici en
// secret et renvoie { products: [{ id, name, set, prices: { ungraded, grade7, grade8, grade9, grade95, psa10, bgs10,
// cgc10, sgc10 } en dollars (null si absente), sales }] }. Réponses gardées 24 h en cache (cotes mises à jour une fois
// par jour, API limitée à une requête par seconde).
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

async function priceCharting(body, env, ctx) {
  if (!env.PRICECHARTING_TOKEN) return new Response('PRICECHARTING_TOKEN manquant', { status: 500 });
  let path;
  if ('priceId' in body) {
    if (!/^\d{1,12}$/.test(String(body.priceId))) return new Response('id invalide', { status: 400 });
    path = `product?id=${body.priceId}`;
  } else {
    const query = typeof body.price === 'string' ? body.price.trim().toLowerCase() : '';
    if (query.length < 3 || query.length > 200) return new Response('recherche invalide', { status: 400 });
    path = `products?q=${encodeURIComponent(query)}`;
  }
  // Cache (clé sans le jeton)
  const cacheKey = new Request(`https://cache.tcg-finder/pricecharting/${path}`);
  const cached = await caches.default.match(cacheKey);
  if (cached) return cached;
  const res = await fetch(`https://www.pricecharting.com/api/${path}&t=${encodeURIComponent(env.PRICECHARTING_TOKEN)}`);
  let out;
  try {
    out = await res.json();
  } catch {
    return new Response(`PriceCharting : ${res.status}`, { status: 502 });
  }
  if (!res.ok || out.status !== 'success') return new Response(`PriceCharting : ${out['error-message'] || res.status}`, { status: 502 });
  const products = 'priceId' in body ? [toProduct(out)] : (out.products || []).slice(0, 20).map(toProduct);
  const response = Response.json({ products }, { headers: { 'cache-control': 'public, max-age=86400' } });
  ctx?.waitUntil?.(caches.default.put(cacheKey, response.clone()));
  return response;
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

    const res = await fetch(`https://vision.googleapis.com/v1/images:annotate?key=${env.GOOGLE_KEY}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ requests: [{ image: { content: image }, features: [{ type: 'WEB_DETECTION', maxResults: 15 }] }] }),
    });
    if (!res.ok) return new Response(`Google Vision : ${res.status}`, { status: 502 });
    const web = (await res.json()).responses?.[0]?.webDetection || {};
    return Response.json({
      bestGuess: (web.bestGuessLabels || []).map((l) => l.label).filter(Boolean),
      entities: (web.webEntities || []).filter((e) => e.description).map((e) => [e.description, e.score ?? 0]),
      titles: [...new Set((web.pagesWithMatchingImages || []).map((p) => stripTags(p.pageTitle || '')).filter(Boolean))],
    });
  },
};
