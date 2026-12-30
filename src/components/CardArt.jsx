// Illustrations tirées des cartes : ce sont elles qui donnent ses couleurs à l'appli.
// - <CardArt> : gros plan sur l'illustration d'une carte (tuile d'un jeu, bandeau d'une extension) ;
// - <Ambient> : couleurs d'une carte, très floues, derrière le haut d'un écran.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Canvas, ColorMatrix, Fill, ImageShader, Rect } from '@shopify/react-native-skia';
import { Image } from './RemoteImage';
import { artWindow } from '../lib/cardFinish';
import { useAmbientOf } from '../lib/cardImages';
import { useColors } from '../lib/theme';

const RATIO = 88 / 63;

// `art` : partie montrée [x, y, largeur, hauteur] (0 à 1), sinon le cadre d'illustration habituel du jeu. `shade` :
// dégradé posé par-dessus (voir SHADES) pour que les textes blancs restent lisibles.
export function CardArt({ image, tcgId, art, color = '#24232B', shade = 'banner', style, pointerEvents, children }) {
  const [box, setBox] = useState(null);
  const [failed, setFailed] = useState(null);
  const [x, y, w, h] = art || artWindow(tcgId);
  // Carte agrandie pour que l'illustration couvre le cadre, centrée sur elle.
  const width = box ? Math.max(box.width / w, box.height / (h * RATIO)) : 0;
  const place = box && {
    position: 'absolute', width, height: width * RATIO,
    left: box.width / 2 - (x + w / 2) * width,
    top: Math.min(0, box.height / 2 - (y + h / 2) * width * RATIO),
  };
  return (
    <View pointerEvents={pointerEvents} style={[{ overflow: 'hidden', backgroundColor: color }, style]} onLayout={(e) => setBox(e.nativeEvent.layout)}>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {box && image && failed !== image ? <Image source={image} style={place} contentFit="cover" transition={200} cachePolicy="memory-disk" recyclingKey={image} onError={() => setFailed(image)} accessible={false} /> : null}
      </View>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundImage: SHADES[shade] || shade }]} />
      {children}
    </View>
  );
}
const SHADES = {
  banner: 'linear-gradient(180deg, rgba(0,0,0,0.42) 0%, rgba(0,0,0,0.08) 38%, rgba(0,0,0,0.82) 100%)',
  locked: 'linear-gradient(180deg, rgba(22,22,28,0.74) 0%, rgba(22,22,28,0.82) 100%)', // jeu sans cartes dans la langue choisie
  tile: 'linear-gradient(180deg, rgba(0,0,0,0.30) 0%, rgba(0,0,0,0.52) 100%)',
  game: 'linear-gradient(180deg, rgba(0,0,0,0.40) 0%, rgba(0,0,0,0.30) 30%, rgba(0,0,0,0.80) 72%, rgba(0,0,0,0.86) 100%)',
};

// `source` : image de la carte ; `fade` : fondu vers le fond de la page en bas (part de la hauteur).
const VIVID = [
  1.10, -0.25, -0.03, 0, 0, -0.12, 0.97, -0.03, 0, 0, -0.12, -0.25, 1.19, 0, 0, 0, 0, 0, 1, 0, // couleurs plus vives, un peu plus sombres
];
const SOFT = { B: 1 / 3, C: 1 / 3 };
export function Ambient({ source, width, height, fade = 0.3, style }) {
  const colors = useColors();
  const amb = useAmbientOf(source);
  return (
    <View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, width, height, backgroundColor: '#1B1A22' }, style]}>
      {/* `key` : dessin refait à la nouvelle taille (la marge du haut n'est connue qu'un instant après l'ouverture). */}
      <Canvas key={`${width}x${Math.round(height)}`} style={{ width, height }}>
        {amb ? (
          <Fill>
            <ImageShader image={amb} fit="fill" rect={{ x: -width * 0.1, y: -height * 0.06, width: width * 1.2, height: height * 1.12 }} tx="clamp" ty="clamp" sampling={SOFT} />
            <ColorMatrix matrix={VIVID} />
          </Fill>
        ) : null}
        <Rect x={0} y={0} width={width} height={height} color="rgba(0,0,0,0.26)" />
      </Canvas>
      <View style={[StyleSheet.absoluteFill, { backgroundImage: `linear-gradient(180deg, ${colors.bg}00 ${Math.round((1 - fade) * 100)}%, ${colors.bg} 100%)` }]} />
    </View>
  );
}
