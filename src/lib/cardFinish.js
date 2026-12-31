// Finition brillante d'une carte (holo, reverse, texturée, or…) : règles de chaque jeu, zone de la carte qui brille et
// motif de la scène 3D (src/lib/cardScene.js).

// Fenêtre de l'illustration selon le cadre de la carte (fractions) : holo dedans, reverse autour.
const ART_WINDOWS = {
  pokemon: [0.085, 0.105, 0.83, 0.415],
  yugioh: [0.123, 0.185, 0.754, 0.54],
  magic: [0.08, 0.115, 0.84, 0.44],
};
export const artWindow = (tcgId) => ART_WINDOWS[tcgId] || ART_WINDOWS.pokemon;

// Finition → [zone brillante, motif] (FOIL_ZONES et FOIL_KINDS).
export const EFFECTS = {
  none: ['none', 'none'],
  holo: ['art', 'holo'],
  cosmos: ['art', 'cosmos'],
  secret: ['art', 'secret'],
  lines: ['full', 'secret'],
  reverse: ['reverse', 'reverse'],
  foil: ['full', 'foil'],
  coldfoil: ['full', 'holo'],
  textured: ['full', 'textured'],
  gold: ['full', 'gold'],
  etched: ['full', 'etched'],
  galaxy: ['full', 'galaxy'],
  starlight: ['full', 'starlight'],
};

// Finition d'une version, d'après la version choisie (identifiant + libellé), la rareté et le traitement spécial.
// Règles tirées des finitions réelles de chaque jeu (raretés présentes dans les données de l'appli).
export function finishEffect(tcgId, finish, label, rarity, treatment = '') {
  const v = `${finish || ''} ${label || ''}`.toLowerCase();
  const r = String(rarity || '').toLowerCase().trim();
  const tr = String(treatment || '').toLowerCase();
  const foilVersion = /foil|holo/.test(v); // version brillante d'une carte qui existe aussi en normale
  if (/reverse/.test(v)) return 'reverse';
  switch (tcgId) {
    case 'pokemon':
      // Holo : illustration ; ex / V / Radiant / ACE SPEC : toute la carte ; illustrations rares, Ultra, Secrètes,
      // Shiny : texturées ; Hyper Rare (dorées) : or. Raretés écrites dans la langue de la carte (listes complètes :
      // api.tcgdex.net/v2/<langue>/rarities) ; « Magnifique rare » est la Secrète, « Atemberaubend » / « Policrome » /
      // « Increíbles » l'Amazing Rare.
      if (/h[yií]per|\biper|gold/.test(r)) return 'gold';
      if (/illustra|ilustra|ultra|secret|segreto|versteckt|magnifique|shiny|chromati|cromatica|schillernd|variocolor|full ?art|vollkunst|arte complet|black white|noir blanc|bianco e nero|blanca y negra|schwarz-wei|amazing|atemberaubend|policrome|increíble|classi[cq]|colección clásica|mega attack|futuristic|pikachu|rgb/.test(r)) return 'textured';
      if (/dou?ble|doppel|doppia|\bv(max|star)?$|\bex\b|gx|radiant|radieux|strahlend|lucente|ace spec|high-tech|ass-klasse|asso tattico|as táctico|break|prime|primus|primigenia|lv\.x|legend|légende/.test(r)) return 'lines';
      if (/holo|olograf/.test(`${v} ${r}`)) return 'cosmos';
      return 'none';
    case 'yugioh':
      // Super / Ultra Rare : illustration en holo ; Secret / Prismatic / Platinum : illustration en paillettes ;
      // Starlight, Quarter Century, Collector's, Ghost : toute la carte ; Ultimate : relief argenté ; Gold : or.
      // Version choisie (« Super Rare (RA05-EN037) ») ; sans choix, la rareté de l'impression affichée.
      const ygo = v.trim() ? v : r;
      if (/gold/.test(ygo)) return 'gold';
      if (/starlight|quarter century|collector|grand master/.test(ygo)) return 'starlight';
      if (/ghost/.test(ygo)) return 'etched';
      if (/secret|prismatic|platinum/.test(ygo)) return 'secret';
      if (/ultimate/.test(ygo)) return 'etched';
      if (/starfoil/.test(ygo)) return 'galaxy';
      if (/mosaic|shatterfoil|parallel/.test(ygo)) return 'foil';
      if (/super rare|ultra rare/.test(ygo)) return 'holo';
      return 'none';
    case 'magic':
      // Version choisie (foil / etched), puis traitement de l'impression.
      if (/etched/.test(v)) return 'etched';
      if (!/foil/.test(v)) return 'none';
      if (/galaxy|confetti|stars/.test(tr)) return 'galaxy';
      if (/gilded|gold/.test(tr)) return 'gold';
      if (/surge|textured|neon|raised|halo|rainbow|ripple|double ?rainbow|step/.test(tr)) return 'textured';
      if (/silver/.test(tr)) return 'etched';
      return 'foil';
    case 'onepiece':
      // SEC / SP / Manga / Parallèles : texturées ; TR (Treasure Rare) : or ; R, SR, Leader : brillantes.
      if (r === 'tr' || /treasure|gold/.test(v)) return 'gold';
      // (« SP CARD », « SPカード », « SP卡 », « SP SR »… selon la langue)
      if (r === 'sec' || /\bsp(?![a-z])/.test(r) || /sp card|manga|parallel|alternat/.test(v)) return 'textured';
      if (/^(r|sr|l)$|leader/.test(r) || foilVersion) return 'foil';
      return 'none';
    case 'lorcana':
      // Enchantées et Iconiques : texturées ; « cold foil » : seules les zones claires de l'illustration brillent ;
      // Épiques et versions foil : voile arc-en-ciel sur toute la carte. (Raretés dans la langue de la carte ; en allemand,
      // « Episch » est la Super Rare et « Mythisch » l'Épique.)
      if (/enchant|verzaubert|incantat|i[ck]oni/.test(r)) return 'textured';
      if (/cold/.test(v)) return 'coldfoil';
      if (/^epica?$|épique|mythisch/.test(r) || foilVersion) return 'foil';
      return 'none';
    case 'riftbound':
      // Rares et Épiques toujours brillantes ; Showcase (alternative, hors série, signature) : texturées.
      if (/showcase|overnumber|signature|alternat|ultimate/.test(`${r} ${v}`)) return 'textured';
      if (/^(rare|epic)$/.test(r) || foilVersion) return 'foil';
      return 'none';
    case 'swu':
      // Showcase : finition spéciale ; versions foil et Hyperspace foil : arc-en-ciel.
      if (/showcase|prestige/.test(`${r} ${v}`)) return 'textured';
      if (foilVersion) return 'foil';
      return 'none';
    case 'dbsfw':
    case 'dbsmasters':
      // SCR, SPR, God Rare, Concept Rare… : texturées ; SR, Leader : brillantes ; versions foil : brillantes.
      if (/god|gdr/.test(r)) return 'gold';
      if (/secret|scr|special|spr|concept|expansion|dragon ball rare|giant force|son gohan|destroyer|iconic attack|duo power|infinite saiyan|noble hero|ignoble villain|destruction/.test(r)) return 'textured';
      if (/feature rare/.test(r)) return 'foil';
      if (/super rare|^sr$|^l$|leader|^r$/.test(r) || foilVersion) return 'foil';
      return 'none';
    case 'cyberpunk':
      // Secret (S) et Iconic (IL, IO, IS) : relief qui suit le dessin et nom argenté ; Nova (NR) : brillante.
      if (/^(s|il|io|is)$/.test(r)) return 'textured';
      if (/^nr$/.test(r) || foilVersion) return 'foil';
      return 'none';
    case 'naruto':
      // Legendary « Gold 22K », Chibi, POP, variante Gold : or ; Rare Art, Secret, Secret V, Special, Shinobi, Full Art :
      // texturées ; variante Holo : brillante (la rareté seule ne l'est pas).
      if (/legendary|chibi|pop|gold/.test(`${r} ${v} ${tr}`)) return 'gold';
      if (/rare art|secret|special|shinobi|full art/.test(`${r} ${v} ${tr}`)) return 'textured';
      if (/holo/.test(`${v} ${tr}`) || foilVersion) return 'foil';
      return 'none';
    case 'custom':
      // Cartes Hobby : finition du parallèle (« Gold Refractor », « X-Fractor », « Purple Shimmer »…).
      if (/gold|superfractor/.test(tr)) return 'gold';
      if (/fractor|prizm|shimmer|wave|foil|holo|sapphire|lava|mojo|speckle|etch|chrome|pulsar|rainbow|geometric|neon/.test(tr)) return 'foil';
      return 'none';
    default:
      return foilVersion ? 'foil' : 'none';
  }
}

// Finition d'une carte qui n'a qu'une version : la seule vendue, ou « foil » quand toutes ses versions sont
// brillantes (un site dit « foil », l'autre « holofoil »), sinon rien.
export function soleFinish(prices) {
  const variants = [...new Set((prices || []).flatMap((p) => (p.items || []).map((i) => i.variant)).filter(Boolean))];
  if (variants.length === 1) return variants[0];
  return variants.length && variants.every((v) => /foil|holo/i.test(v)) ? 'foil' : null;
}
