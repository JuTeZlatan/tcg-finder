import { TCGS } from '../../src/api/index.js';
for (const g of TCGS) {
  try {
    const lang = g.languages.includes('en') ? 'en' : g.languages[0];
    const sets = await g.getSets(lang);
    const s = sets[Math.floor(sets.length / 2)];
    const cards = await g.getCards(s.id, lang);
    const c = cards[Math.min(3, cards.length - 1)];
    console.log(g.id, lang, sets.length, JSON.stringify({ set: { id: s.id, count: s.count, name: s.name } , card: { id: c.id, number: c.number, name: c.name, setId: c.setId } }));
  } catch (e) { console.log(g.id, 'ERR', e.message); }
}
