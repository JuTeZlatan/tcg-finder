// Relais « à la Google Lens » de TCG Finder (Cloudflare Worker, offre gratuite).
// L'appli envoie la photo d'une carte (JPEG en base64) ; le relais la soumet à Google Cloud Vision (recherche de
// l'image sur le web, « Web Detection ») avec la clé Google gardée ici en secret (jamais dans l'appli), et renvoie :
//   { bestGuess: ['2023 topps chrome lionel messi'], entities: [['Lionel Messi', 1.2], …], titles: ['2023 Topps Chrome Lionel Messi #1 Gold Refractor /50', …] }
// Mise en place : voir relay/README.md. Secret à définir dans Cloudflare : GOOGLE_KEY.
const MAX_IMAGE = 1_500_000; // base64 (≈ 1,1 Mo de JPEG) : l'appli envoie une photo réduite à 800 px

const stripTags = (s) => String(s).replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"').trim();

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return new Response('POST seulement', { status: 405 });
    if (!env.GOOGLE_KEY) return new Response('GOOGLE_KEY manquante', { status: 500 });
    let image;
    try {
      ({ image } = await request.json());
    } catch {
      return new Response('JSON attendu', { status: 400 });
    }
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
