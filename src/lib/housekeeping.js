// Ménage du téléphone, une fois par ouverture de l'appli, bien après son affichage :
// - copies de données et de réponses qui n'ont plus servi depuis longtemps (src/api) ;
// - photos de cartes Hobby (et de profil) que plus rien n'utilise : photo remplacée, carte retirée, fiche abandonnée.
import { Directory, File, Paths } from 'expo-file-system';
import { cleanDataCache } from '../api/dataSource';
import { cleanHttpCache } from '../api/http';
import { fileName, isLocalFile } from './syncCore';

const KEEP = 7 * 86400000; // une photo récente n'est jamais supprimée (fiche en cours, retrait annulé…)

// Noms des photos encore utilisées : collection, liste de souhaits, alertes, profil.
export function usedPhotos(items, settings) {
  const uris = [
    ...items.flatMap((i) => [i.image, i.custom?.back, i.photoLost, i.backLost]),
    ...Object.values(settings.wishlist || {}).map((w) => w.image),
    ...Object.values(settings.alerts || {}).map((a) => a.image),
    settings.avatar?.uri,
    settings.cover?.uri,
  ];
  return new Set(uris.filter((u) => typeof u === 'string' && u).map((u) => (isLocalFile(u) || !u.includes('/') ? fileName(u) : null)).filter(Boolean));
}

export function cleanPhotos(items, settings, now = Date.now()) {
  const used = usedPhotos(items, settings);
  let removed = 0;
  for (const folder of ['cards', 'profile']) {
    try {
      const dir = new Directory(Paths.document, folder);
      if (!dir.exists) continue;
      for (const f of dir.list()) {
        if (!(f instanceof File) || used.has(decodeURIComponent(f.name)) || used.has(f.name)) continue;
        if (f.lastModified == null || now - f.lastModified < KEEP) continue;
        f.delete();
        removed++;
      }
    } catch {
      // dossier illisible : au prochain ménage
    }
  }
  return removed;
}

// Collection vide : peut-être pas encore relue, ou perdue et sur le point de revenir du compte — aucune photo touchée.
export async function housekeeping({ items, settings }) {
  await cleanHttpCache();
  await cleanDataCache();
  if (items.length) cleanPhotos(items, settings);
}
