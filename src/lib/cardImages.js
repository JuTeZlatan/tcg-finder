// Images d'une carte pour la scène 3D (src/components/CardScene.jsx). Une image du site est d'abord prise dans le cache
// d'expo-image (celui de la fiche) : un seul téléchargement, et la carte s'ouvre aussi hors ligne.
import { useEffect, useMemo, useState } from 'react';
import { Image } from 'expo-image';
import { Skia, TileMode, useImage } from '@shopify/react-native-skia';
import { imageHeaders } from '../components/RemoteImage';

const RATIO = 88 / 63; // cartes standard (hauteur / largeur)

async function localFile(uri) {
  const file = (path) => (path ? (path.startsWith('file:') ? path : `file://${path}`) : null);
  const cached = file(await Image.getCachePathAsync(uri).catch(() => null));
  if (cached) return cached;
  await Image.prefetch(uri, { cachePolicy: 'disk', headers: imageHeaders(uri) }).catch(() => false);
  return file(await Image.getCachePathAsync(uri).catch(() => null)) || uri;
}

// `source` : adresse, fichier du téléphone ou image intégrée (numéro). Rend l'image, ou null tant qu'elle n'est pas prête.
export function useCardImage(source, onError) {
  const remote = typeof source === 'string' && /^https?:/.test(source);
  const [found, setFound] = useState({ source: null, uri: null });
  useEffect(() => {
    if (!remote) return undefined;
    let on = true;
    localFile(source).then((uri) => on && setFound({ source, uri }));
    return () => { on = false; };
  }, [remote, source]);
  return useImage(remote ? (found.source === source ? found.uri : null) : source ?? null, onError);
}

// Proportions de la carte d'après son image : en hauteur ou en largeur (Leaders et Bases de Star Wars) ; une photo de
// forme inhabituelle est recadrée au format standard.
export function cardRatio(image) {
  if (!image) return RATIO;
  const r = image.height() / image.width();
  if (r < 1) return r > 0.66 && r < 0.78 ? r : 1 / RATIO;
  return r > 1.3 && r < 1.5 ? r : RATIO;
}

// Copie minuscule et très floue de l'image : couleurs du décor et de la lueur (32 × 32).
export function useAmbient(image) {
  return useMemo(() => {
    const surface = image && Skia.Surface.Make(32, 32);
    if (!surface) return null;
    const paint = Skia.Paint();
    paint.setImageFilter(Skia.ImageFilter.MakeBlur(3.2, 3.2, TileMode.Clamp, null));
    surface.getCanvas().drawImageRect(image, Skia.XYWHRect(0, 0, image.width(), image.height()), Skia.XYWHRect(0, 0, 32, 32), paint);
    surface.flush();
    return surface.makeImageSnapshot();
  }, [image]);
}

// Verso d'une carte dont le dos n'a pas été photographié : carton uni, cadre clair.
let blank;
export function blankBack() {
  if (blank !== undefined) return blank;
  const surface = Skia.Surface.Make(315, 440);
  if (!surface) return (blank = null);
  const c = surface.getCanvas();
  c.drawColor(Skia.Color('#24232B'));
  const line = Skia.Paint();
  line.setAntiAlias(true);
  line.setStyle(1); // contour
  line.setStrokeWidth(5);
  line.setColor(Skia.Color('#4A4857'));
  c.drawRRect(Skia.RRectXY(Skia.XYWHRect(20, 20, 275, 400), 14, 14), line);
  c.drawRRect(Skia.RRectXY(Skia.XYWHRect(107, 180, 101, 76), 14, 14), line); // appareil photo
  c.drawCircle(157.5, 218, 20, line);
  surface.flush();
  blank = surface.makeImageSnapshot();
  return blank;
}
