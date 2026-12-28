// Cartes à ranger AUSSI avec un personnage alors que leur nom ne commence pas par le sien : son sort signature
// (Riftbound « Lightning Rush », étiquette officielle « Kennen »), une carte à deux personnages (« Ace & Newgate »),
// un objet, un événement ou un lieu à son nom (« Jabba's Palace », « Luke's Lightsaber »).
// Sans texte affiché : partagé par l'appli et par la collecte (pipeline/characters.mjs).

// Clé de regroupement : sans accents, ponctuation ni espaces (« Monkey.D.Luffy » = « Monkey D. Luffy »).
const plain = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
export const groupKey = (name) => plain(name).replace(/[^a-z0-9぀-ヿ一-鿿]+/g, '');

const words = (s) => String(s).replace(/[’`´]/g, "'").match(/[\p{L}\p{M}\p{N}]+(?:'[\p{L}\p{M}\p{N}]+)*/gu) || [];
const base = (w) => plain(w).replace(/'s$/, '');
const JOINT = /\s*(?:&|\/\/?|\+)\s*|\s+and\s+/i;
// « Captain Buggy's », « The Beast's » : bien le personnage ; « Bounty Hunter's Quarry » : pas Hunter.
const TITLES = new Set(['the', 'a', 'an', 'captain', 'king', 'queen', 'prince', 'princess', 'lord', 'lady', 'master', 'general', 'doctor', 'dr', 'mr', 'mrs', 'sir', 'super']);
// Nom d'un seul mot, qui est aussi un mot courant (« King », « Cell », « Beast ») : reconnu à son nom écrit au possessif
// (« Beast's Mirror ») ou en fin de phrase après l'un de ces mots (« The Sword of Hercules », « Wish to Porunga »).
const BEFORE = new Set(['of', 'for', 'to', 'with', 'from', 'by', 'is', 'and', 'vs', 'against']);
// Possessifs qui ne désignent personne (« The World's Equilibrium », « Who's Strong »).
const NOT_OWNER = new Set(['world', 'who', 'what', 'that', 'it', 'let', 'he', 'she', 'there', 'here', 'where', 'everyone', 'one', 'emperor', 'king', 'queen']);

// `people` : [{ key, name, count, titled }] — personnages connus : nom, nombre de cartes à leur nom, et si l'une d'elles
// porte un titre (« Kennen, Storm of Shuriken ») : c'est un vrai personnage, pas une créature ou un jeton.
// `shortNames` : cartes à deux personnages écrites en abrégé (One Piece « Ace & Newgate »).
// `anywhere` : noms propres cherchés n'importe où dans le titre (Dragon Ball « Krillin Helping His Family »).
// Renvoie une fonction (nom, { character, official }) → [key, …].
export function characterLinker(people, { shortNames = false, anywhere = false } = {}) {
  const singles = people.filter((p) => !JOINT.test(p.name));
  const byKey = new Map(people.map((p) => [groupKey(p.name), p]));
  // Mot d'un nom (« Vader », « Ace ») → son personnage, s'il a au moins 3 cartes et 80 % de celles qui portent ce mot.
  const byWord = new Map();
  // Noms complets, rangés par premier mot, du plus long au plus court.
  const byFirst = new Map();
  for (const p of singles) {
    const list = words(p.name).map(base);
    for (const w of new Set(list)) if (w.length >= 3) byWord.set(w, [...(byWord.get(w) || []), p]);
    if (groupKey(p.name).length >= 3) byFirst.set(list[0], [...(byFirst.get(list[0]) || []), { list, p }]);
  }
  for (const l of byFirst.values()) l.sort((a, b) => b.list.length - a.list.length);
  const byShort = (w) => {
    const list = byWord.get(w) || [];
    const best = list.reduce((a, b) => (!a || b.count > a.count ? b : a), null);
    return best && best.count >= 3 && best.count >= 0.8 * list.reduce((n, p) => n + p.count, 0) ? best : null;
  };

  return (name, { character = false, official = [] } = {}) => {
    const found = new Set();
    for (const o of official) {
      const p = byKey.get(groupKey(o));
      if (p?.titled) found.add(p.key);
    }
    if (character) {
      // (« Android 17 & Android 18, Future Thugs » : chaque face sans son titre)
      const parts = String(name).split('//').flatMap((face) => face.split(/\s*[,:]/)[0].split(JOINT)).map((s) => s.trim()).filter(Boolean);
      if (parts.length > 1) for (const part of parts) {
        const w = words(part);
        const p = byKey.get(groupKey(part)) || (shortNames && w.length === 1 ? byShort(base(w[0])) : null);
        if (p) found.add(p.key);
      }
      return [...found];
    }
    const list = words(name);
    for (let i = 0; i < list.length; i++) {
      if (list[i][0] === list[i][0].toLowerCase() && !/\p{N}/u.test(list[i][0])) continue; // nom propre seulement
      const hit = (byFirst.get(base(list[i])) || []).find((x) => x.list.every((w, k) => list[i + k] && base(list[i + k]) === w));
      const end = hit ? list[i + hit.list.length - 1] : list[i];
      const before = list[i - 1];
      const alone = !before || before[0] === before[0].toLowerCase() || TITLES.has(plain(before)) || /'s$/i.test(before);
      const owner = alone && (/'s$/i.test(end) || new RegExp(`${end}['’](?:\\s|$)`).test(name));
      if (hit && !(hit.list.length === 1 && NOT_OWNER.has(hit.list[0]))) {
        const last = i + hit.list.length === list.length;
        if (anywhere || hit.list.length > 1 || owner || list.length === 1 || (last && BEFORE.has(plain(list[i - 1] || '')))) {
          found.add(hit.p.key);
          i += hit.list.length - 1;
          continue;
        }
      }
      if (/'s$/i.test(list[i]) && !NOT_OWNER.has(base(list[i]))) {
        const p = byShort(base(list[i]));
        if (p?.titled) found.add(p.key);
      }
    }
    return [...found];
  };
}

// Magic : cartes d'un planeswalker au-delà de ses cartes Planeswalker (sorts, équipements, créatures et emblèmes à son
// nom : « Ajani's Pridemate », « Oath of Teferi »). Noms qui sont aussi des mots courants : « Will, … » ou « Will's … » seulement.
const COMMON_NAMES = new Set(['Will', 'Comet', 'Rowan']);
export const planeswalkerNameQuery = (name) => `name:/\\b${name}${COMMON_NAMES.has(name) ? "(,|'s\\b)" : '\\b'}/`;

// Yu-Gi-Oh! : une carte appartient à un archétype quand son nom (anglais) le contient en entier, comme dans la règle du
// jeu ; YGOPRODeck n'en donne qu'un par carte (« Number 62: Galaxy-Eyes … » : Number ET Galaxy-Eyes).
export function inArchetype(cardName, archetype) {
  if (archetype.length < 3) return false;
  const esc = archetype.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^\\p{L}\\p{N}])${esc}($|[^\\p{L}\\p{N}])`, 'u').test(cardName || '');
}

// Pokémon : carte Dresseur au nom d'une espèce (« Lien Spirituel Dracaufeu », « Poupée Ronflex »), en japonais et en
// chinois, où les mots se suivent sans espace. « ブルーの探索 » (Blue, dresseuse) n'est pas Snubbull, « サンダーマウンテン »
// (mont Foudre) n'est pas Électhor. Les autres langues sont reconnues par le nom anglais de la carte.
export function asianItemOf(cardName, species, lang) {
  if (!species || !cardName?.includes(species)) return false;
  if (lang === 'zh') return species.length >= 3 || cardName === species || cardName === `${species}ex`;
  return new RegExp(`(^|[^ァ-ヶー]|メガ|アンジュ|ドローン|スマホ)${species}($|ドール|フォン|キャップ|ソウルリンク|[^ァ-ヶーの])`).test(cardName);
}
