// Données de l'appli enregistrées dans des fichiers (dossier de l'appli), et non dans AsyncStorage : sur Android,
// AsyncStorage est limité à 6 Mo au total et une valeur de plus de 2 Mo ne peut plus être relue (une grande collection
// aurait été perdue sans message).
// Écriture sûre : le nouveau contenu est d'abord écrit à côté, puis remplace l'ancien d'un coup (une coupure pendant
// l'écriture laisse l'ancienne version intacte). Un fichier illisible n'est jamais écrasé : il est mis de côté.
import { Directory, File, Paths } from 'expo-file-system';

const folder = () => {
  const dir = new Directory(Paths.document, 'store');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
};
const fileOf = (name, suffix = '') => new File(folder(), `${name}${suffix}.json`);

// { status: 'ok', data } | { status: 'none' } (jamais enregistré) | { status: 'bad' } (illisible, mis de côté)
export async function readStore(name) {
  let target;
  let tmp;
  try {
    target = fileOf(name);
    tmp = fileOf(name, '.tmp');
    // (coupure entre la suppression de l'ancien fichier et la mise en place du nouveau : le nouveau est complet)
    const source = target.exists ? target : tmp.exists ? tmp : null;
    if (!source) return { status: 'none' };
    return { status: 'ok', data: JSON.parse(await source.text()) };
  } catch {
    try {
      if (target?.exists) target.moveSync(fileOf(name, `.unreadable-${Date.now()}`));
    } catch {
      // impossible de le déplacer : il sera remplacé par la prochaine écriture
    }
    return { status: 'bad' };
  }
}

// true si enregistré.
export function writeStore(name, data) {
  try {
    const tmp = fileOf(name, '.tmp');
    tmp.writeSync(JSON.stringify(data));
    tmp.moveSync(fileOf(name), { overwrite: true });
    return true;
  } catch {
    return false;
  }
}
