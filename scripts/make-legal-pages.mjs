// Pages publiques des conditions d'utilisation et de la politique de confidentialité (adresses à donner à Google Play),
// produites depuis le même texte que l'appli (src/legal/content.js), dans les 7 langues :
//   <dossier>/terms.html, <dossier>/privacy.html, <dossier>/index.html
// et de la page « Supprimer son compte » (src/legal/deleteAccount.js) : <dossier>/delete-account.html
// Langue : ?lang=xx (lien depuis l'appli), sinon celle du navigateur, sinon l'anglais.
// Lancé par la collecte du jour (.github/workflows/data.yml) :
//   node --import ./scripts/node-app/register.mjs scripts/make-legal-pages.mjs site/legal
import { mkdir, writeFile } from 'node:fs/promises';
import { LEGAL_CONTACT, LEGAL_LANGS, LEGAL_UPDATED, legalDoc } from '../src/legal/content.js';
import { DELETE_ACCOUNT } from '../src/legal/deleteAccount.js';

const out = process.argv[2] || 'site/legal';
const NAMES = { fr: 'Français', en: 'English', de: 'Deutsch', es: 'Español', it: 'Italiano', pt: 'Português', zh: '中文' };
const LOCALES = { fr: 'fr-FR', en: 'en-GB', de: 'de-DE', es: 'es-ES', it: 'it-IT', pt: 'pt-PT', zh: 'zh-CN' };
const UPDATED = { fr: 'Dernière mise à jour : ', en: 'Last updated: ', de: 'Zuletzt aktualisiert: ', es: 'Última actualización: ', it: 'Ultimo aggiornamento: ', pt: 'Última atualização: ', zh: '最后更新：' };
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const mail = (s) => esc(s).replaceAll(LEGAL_CONTACT, `<a href="mailto:${LEGAL_CONTACT}">${LEGAL_CONTACT}</a>`);
const date = (l) => new Date(`${LEGAL_UPDATED}T12:00:00Z`).toLocaleDateString(LOCALES[l], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

// « Supprimer son compte » : noms des boutons pris dans les traductions de l'appli (ils changent avec elles).
const BUTTONS = { profile: 'Profil', delete: 'Supprimer mon compte', confirm: 'Supprimer définitivement' };
const words = Object.fromEntries(await Promise.all(LEGAL_LANGS.map(async (l) => [l, l === 'fr' ? {} : (await import(`../src/translations/${l}.js`)).default])));
function deleteDoc(l) {
  const d = DELETE_ACCOUNT[l];
  const label = (k) => {
    const text = l === 'fr' ? BUTTONS[k] : words[l][BUTTONS[k]];
    if (!text) throw new Error(`bouton « ${BUTTONS[k]} » non traduit en ${l}`);
    return text;
  };
  const fill = (s) => s.replaceAll('{email}', LEGAL_CONTACT).replace(/\{(profile|delete|confirm)\}/g, (_, k) => label(k));
  return { ...d, sections: d.sections.map(([h, ps]) => [h, ps.map(fill)]) };
}
const DOCS = { terms: (l) => legalDoc('terms', l), privacy: (l) => legalDoc('privacy', l), 'delete-account': deleteDoc };

function page(doc) {
  const blocks = LEGAL_LANGS.map((l) => {
    const { title, sections, intro, mail: button, subject } = DOCS[doc](l);
    const others = Object.keys(DOCS).filter((d) => d !== doc);
    return `<article lang="${l}" data-lang="${l}" hidden>
  <h1>${esc(title)}</h1>
  <p class="updated">${UPDATED[l]}${date(l)}</p>${intro ? `
  <p>${esc(intro)}</p>
  <p><a class="button" href="mailto:${LEGAL_CONTACT}?subject=${encodeURIComponent(subject)}">${esc(button)}</a></p>` : ''}
${sections.map(([h, ps], i) => `  <section id="s${i + 1}"><h2>${esc(h)}</h2>${ps.map((p) => `<p>${mail(p)}</p>`).join('')}</section>`).join('\n')}
${others.map((d) => `  <p class="other"><a href="${d}.html?lang=${l}">${esc(DOCS[d](l).title)} →</a></p>`).join('\n')}
</article>`;
  }).join('\n');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>TCG Finder – ${esc(DOCS[doc]('en').title)}</title>
<style>
  :root { color-scheme: dark; }
  body { margin: 0; background: #07080B; color: #E8EAF0; font: 16px/1.6 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
  main { max-width: 760px; margin: 0 auto; padding: 28px 20px 60px; }
  header { display: flex; align-items: center; gap: 10px; font-weight: 800; font-size: 20px; }
  header b { color: #F5B82E; }
  nav { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0 8px; }
  nav a { color: #9AA0AE; text-decoration: none; border: 1px solid #262A35; border-radius: 999px; padding: 4px 12px; font-size: 14px; }
  nav a.on { color: #F5B82E; border-color: #F5B82E; }
  h1 { font-size: 28px; margin: 18px 0 4px; }
  .updated { color: #9AA0AE; font-size: 14px; margin-top: 0; }
  section { background: #191C23; border-radius: 12px; padding: 4px 18px; margin: 12px 0; }
  h2 { font-size: 18px; margin: 14px 0 6px; }
  p { color: #C5C9D3; }
  a { color: #F5B82E; }
  a[href^="mailto:"] { white-space: nowrap; }
  .button { display: inline-block; background: #F5B82E; color: #07080B; font-weight: 700; text-decoration: none; border-radius: 999px; padding: 12px 22px; margin: 4px 0; }
  a.button { white-space: normal; }
  .other { text-align: center; margin: 10px 0; }
  section + .other { margin-top: 24px; }
</style>
</head>
<body>
<main>
<header><svg width="30" height="30" viewBox="0 0 40 40" aria-hidden="true"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFE08A"/><stop offset="1" stop-color="#F5B82E"/></linearGradient></defs><rect x="6" y="9" width="17" height="24" rx="3.5" transform="rotate(-14 14.5 21)" fill="none" stroke="url(#g)" stroke-width="2.6"/><rect x="16" y="6" width="17" height="24" rx="3.5" transform="rotate(10 24.5 18)" fill="url(#g)"/><path d="M25 12 C25.5 15.5 26.5 16.5 30 17 C26.5 17.5 25.5 18.5 25 22 C24.5 18.5 23.5 17.5 20 17 C23.5 16.5 24.5 15.5 25 12 Z" fill="#07080B"/></svg><span>TCG <b>Finder</b></span></header>
<nav>${LEGAL_LANGS.map((l) => `<a href="?lang=${l}" data-pick="${l}">${NAMES[l]}</a>`).join('')}</nav>
${blocks}
</main>
<script>
  var langs = ${JSON.stringify(LEGAL_LANGS)};
  var asked = new URLSearchParams(location.search).get('lang');
  var nav = (navigator.language || 'en').slice(0, 2).toLowerCase();
  var lang = langs.indexOf(asked) >= 0 ? asked : langs.indexOf(nav) >= 0 ? nav : 'en';
  document.documentElement.lang = lang;
  document.querySelector('article[data-lang="' + lang + '"]').hidden = false;
  document.querySelector('nav a[data-pick="' + lang + '"]').className = 'on';
  document.title = 'TCG Finder – ' + document.querySelector('article[data-lang="' + lang + '"] h1').textContent;
</script>
<noscript><style>article[data-lang="en"] { display: block !important; }</style></noscript>
</body>
</html>
`;
}

await mkdir(out, { recursive: true });
for (const doc of Object.keys(DOCS)) await writeFile(`${out}/${doc}.html`, page(doc));
await writeFile(`${out}/index.html`, `<!DOCTYPE html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>TCG Finder</title>
<body style="background:#07080B;color:#E8EAF0;font:16px system-ui,sans-serif;padding:28px">
<p><a style="color:#F5B82E" href="terms.html">${LEGAL_LANGS.map((l) => esc(legalDoc('terms', l).title)).join(' · ')}</a></p>
<p><a style="color:#F5B82E" href="privacy.html">${LEGAL_LANGS.map((l) => esc(legalDoc('privacy', l).title)).join(' · ')}</a></p>
<p><a style="color:#F5B82E" href="delete-account.html">${LEGAL_LANGS.map((l) => esc(DELETE_ACCOUNT[l].title)).join(' · ')}</a></p>
<p>Contact : <a style="color:#F5B82E" href="mailto:${LEGAL_CONTACT}">${LEGAL_CONTACT}</a></p></body>
`);
console.log(`pages légales : ${Object.keys(DOCS).map((d) => `${out}/${d}.html`).join(', ')} (${LEGAL_LANGS.length} langues)`);
