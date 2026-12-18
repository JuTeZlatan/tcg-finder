// Marque d'une série de cartes Hobby (titre de fiche ou série du catalogue des cotes) : la table des tirages est
// rangée par année et par marque (hobby/printruns/<année>-<marque>.json), l'appli ne lit que le fichier utile.
// Partagé par la collecte (pipeline/printRuns.mjs) et l'appli (src/lib/printRunTable.js). null : marque non nommée.
export function brandOf(title) {
  const w = String(title || '').toLowerCase();
  if (/\bbowman\b/.test(w)) return 'bowman';
  if (/\btopps\b/.test(w)) return 'topps';
  if (/\b(panini|donruss|prizm|select|mosaic|optic|contenders|national treasures|flawless|immaculate|spectra|obsidian|chronicles|absolute|certified|prestige|hoops|phoenix|origins|noir|one and one|zenith|elite)\b/.test(w)) return 'panini';
  if (/\bupper deck\b|\bud\b/.test(w)) return 'upperdeck';
  if (/\bleaf\b/.test(w)) return 'leaf';
  if (/\b(skybox|fleer)\b/.test(w)) return 'skybox';
  return null;
}
