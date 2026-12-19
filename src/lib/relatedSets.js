// Séries de promos ou de cartes d'événement d'une extension (One Piece « OP05: … Release Event Cards », Dragon Ball
// « Brightness of Hope Release Event Cards » / « … Pre-Release Cards », Star Wars Unlimited « Spark of Rebellion:
// Weekly Play Promos »…) : séries à part chez les éditeurs et sites de prix, rattachées ici à leur extension pour
// qu'elle les propose (« Promos de l'extension »). Lien par le code de l'extension (OP-05 ↔ tcg-OP05 ANN, FB11 ↔
// FB11_PR, SOR ↔ SOR-WPP, HMW ↔ HMWP, DBS-B20 ↔ DBS-B20PRE), qui ne dépend pas de la langue des noms.

// Série de promos ou d'événement (nom anglais des sites de prix, gardé dans toutes les langues).
const PROMO_LIKE = /release event|pre-?release|weekly play|promo|anniversary tournament|championship|judge/i;
// Suffixe de code de ces séries : « _PR », « PRE », « RE », « ANN », « -WPP », « P ».
const SUFFIX = /(?:PRE|PR|RE|ANN|WPP|P)$/i;
const norm = (s) => String(s || '').replace(/^tcg-/i, '').replace(/[\s_.-]+/g, '').toUpperCase();
// Code écrit en tête du nom (« OP15-EB04: Adventure on Kami's Island … » → OP15EB04).
const nameCode = (name) => norm(String(name || '').match(/^([A-Z0-9]+(?:-[A-Z0-9]+)*)\s*:/i)?.[1] || '');
const idCode = (id) => norm(String(id || '').replace(/^tcg-/i, '').split(' ')[0]);

const codesOfChild = (s) => {
  const out = new Set();
  const fromName = nameCode(s.name);
  if (fromName) out.add(fromName);
  const own = idCode(s.id);
  out.add(own);
  const bare = norm(String(s.id).replace(/^tcg-/i, '')).replace(SUFFIX, '');
  if (bare.length >= 2) out.add(bare);
  return out;
};

// Nom sans code ni mention de promo / d'événement (« History of Z Pre-Release Cards » → « history of z ») : lien de
// secours quand le code diffère (BT26 ↔ BT26-2).
const PROMO_TAIL = /\s*[:\-–]?\s*(?:weekly play promos|weekly play|release event cards|release event|pre-?release cards|pre-?release|prerelease promos|promos?)\s*(?:\([^)]*\))?\s*$/i;
const bareName = (name) => String(name || '').replace(/^[A-Z0-9]+(?:-[A-Z0-9]+)*\s*:\s*/i, '').replace(PROMO_TAIL, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

// Séries rattachées à l'extension setId, parmi `sets` (liste des extensions du jeu dans la langue des cartes).
export function childSetsOf(sets, setId) {
  const parent = (sets || []).find((s) => String(s.id) === String(setId));
  if (!parent || PROMO_LIKE.test(parent.name)) return [];
  const own = new Set([idCode(parent.id), nameCode(parent.name)].filter((c) => c.length >= 2));
  const ownName = bareName(parent.name);
  return (sets || []).filter((s) => {
    if (String(s.id) === String(setId) || !PROMO_LIKE.test(s.name)) return false;
    return [...codesOfChild(s)].some((c) => own.has(c)) || (ownName.length > 3 && bareName(s.name) === ownName);
  });
}
