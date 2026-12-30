// Image d'expo-image, avec le nom de l'appli dans la demande pour les sites qui l'exigent : Scryfall (cartes Magic)
// refuse les demandes anonymes (« okhttp », valeur par défaut d'Android). À utiliser partout à la place d'expo-image.
import { Image as ExpoImage } from 'expo-image';

const NEEDS_NAME = /^https:\/\/[\w-]+\.scryfall\.(io|com)\//;
const HEADERS = { 'User-Agent': 'TCGFinder/1.0' };

export const imageHeaders = (uri) => (NEEDS_NAME.test(uri) ? HEADERS : undefined);
export const namedSource = (source) => (typeof source === 'string' && imageHeaders(source) ? { uri: source, headers: HEADERS } : source);

export function Image({ source, ...props }) {
  return <ExpoImage source={namedSource(source)} {...props} />;
}
