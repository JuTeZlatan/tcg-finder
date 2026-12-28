// Identification d'une carte Topps au catalogue des cotes (PriceCharting / SportsCardsPro, par le relais) d'après la
// fiche lue au scan : recherches une à une, de la plus sûre à la plus large, arrêt dès que la carte est identifiée.
// Sans React (testable dans Node) : la fiche (src/app/.../collection/custom.jsx) fournit `lookup` (une recherche) et
// `onAsk` (avancement).
import { SPORTS } from './topps';
import { codeNumber, nameFits, nameInText, numberOwner, pcFallbackQueries, pcNameQueries, pcQueries, rankProducts, parseProduct } from './pcMatch';

export const NON_SPORT = ['Marvel', 'Star Wars', 'Disney', 'Garbage Pail Kids'];
export const numKeyOf = (n) => String(n || '').replace(/[^a-z0-9]/gi, '');

// form : la fiche ; names : autres noms possibles lus sur la carte (scan) ; text : tout le texte lu (recto + dos).
// lookup(q, sites) → { products } | { error } ; onAsk() : appelée à chaque recherche terminée.
// Résultat : { f: la fiche (nom corrigé d'après le catalogue), ranking (`named` : le nom est au catalogue) } ; une recherche en échec → exception
// (aucun choix sur des résultats incomplets).
export async function identifyCard({ form: f0, names = [], text = '', nameSure = false, lookup, onAsk = () => {} }) {
  const seen = new Map();
  // Le site qui correspond à la catégorie d'abord (sport → SportsCardsPro ; Star Wars, Marvel, Disney, Garbage Pail
  // Kids → PriceCharting) ; l'autre seulement si la carte n'y est pas identifiée (catégorie absente ou erronée).
  const order = NON_SPORT.includes(f0.sport) ? [['p'], ['s']] : SPORTS.includes(f0.sport) && f0.sport !== 'Autre' ? [['s'], ['p']] : [['s', 'p']];
  const ask = async (q, sites) => {
    const res = await lookup(q, sites);
    onAsk();
    if (res.error) throw new Error('cote');
    for (const p of res.products || []) seen.set(p.id, p);
    return res.products || [];
  };
  let f = f0;
  let ranking = null;
  let known = false; // nom reconnu au catalogue (sinon : ligne peut-être mal lue)
  const candidates = [...new Set([f0.name, ...names].map((n) => String(n || '').trim()).filter(Boolean))].slice(0, 6);
  search: for (const sites of order) {
    let loose = null;
    let sure = false;
    // 0. Numéro à lettres (« FS-9 ») : lu sans ambiguïté. La carte qui le porte (même année, catégorie, série) et dont
    //    le nom est écrit sur la carte scannée est la bonne, quel que soit le nom deviné (au dos d'une carte Wendy,
    //    « Peter Pan » est le titre du film : il n'est jamais retenu à sa place).
    if (text && codeNumber(f0.number)) {
      for (const q of pcFallbackQueries(f0)) {
        const owner = numberOwner(await ask(q, sites), f0, text);
        if (owner && nameInText(owner, text)) {
          f = { ...f0, name: owner };
          sure = true;
          break;
        }
      }
    }
    // 1. Le nom : chaque nom possible, avec l'année et le numéro ; gardé seulement s'il va avec la fiche.
    //    D'abord un nom dont la carte porte aussi le numéro ; un nom qui va seulement avec l'année et la
    //    catégorie (« Peter Pan » sur une carte Wendy de la même série) n'est gardé qu'en dernier recours.
    if (!sure) {
      for (const name of candidates) {
        const g = { ...f0, name };
        for (const q of pcNameQueries(g)) {
          const found = await ask(q, sites);
          sure = nameFits(found, g, true);
          if (!sure && !loose && nameFits(found, g)) loose = g;
          // Des cartes trouvées mais aucune ne va avec la fiche : ce nom est mal lu, inutile d'élargir.
          if (sure || found.length) break;
        }
        if (sure) {
          f = g;
          break;
        }
      }
    }
    // Aucun nom lu ne porte ce numéro : le catalogue dit à qui il appartient (le nom exact en vient).
    // Un nombre seul peut être une autre donnée de la carte : il ne passe pas devant un nom qui concorde, ni devant un
    // nom lu sur les deux faces et connu du catalogue (She-Hulk, numéro mal lu : jamais remplacée par She-Venom).
    const plain = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (!sure && !loose && nameSure && f0.name && !codeNumber(f0.number)) {
      // Numéro peut-être mal lu : la carte de ce nom, sans le numéro.
      if (nameFits(await ask([f0.name, f0.series, f0.sport, String(f0.year || '').slice(0, 4)].filter(Boolean).join(' '), sites), { ...f0, number: '' })) loose = f0;
    }
    const trusted = nameSure && f0.name && [...seen.values()].some((p) => plain(parseProduct(p).player) === plain(f0.name));
    if (!sure && numKeyOf(f0.number) && (codeNumber(f0.number) || (!loose && !trusted))) {
      for (const q of pcFallbackQueries(f0)) {
        const owner = numberOwner(await ask(q, sites), f0, text);
        if (owner) {
          f = { ...f0, name: owner };
          sure = true;
          break;
        }
      }
    }
    if (!sure && loose) f = loose;
    known = sure || !!loose;
    // 2. Puis les autres recherches, arrêt dès que la carte est identifiée.
    for (const q of pcQueries(f)) {
      ranking = rankProducts([...seen.values()], f);
      if (ranking.card) break search;
      await ask(q, sites);
    }
    ranking = rankProducts([...seen.values()], f);
    if (ranking.card || ranking.choices.length) break;
  }
  // Rien qui concorde par le nom : recherche par le numéro et l'année (nom mal lu sur la carte), sur tous les sites ;
  // une de ces recherches en échec → elles sont ignorées (le classement déjà obtenu reste).
  if (!ranking.card && !ranking.choices.length && pcFallbackQueries(f).length) {
    const sites = order.flat().filter((x, i, a) => a.indexOf(x) === i);
    const answers = await Promise.all(pcFallbackQueries(f).map((q) => lookup(q, sites)));
    if (!answers.some((res) => res.error)) {
      for (const res of answers) for (const p of res.products || []) seen.set(p.id, p);
      ranking = rankProducts([...seen.values()], f);
    }
  }
  ranking.named = known || !!ranking.card;
  return { f, ranking };
}
