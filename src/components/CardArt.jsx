// Illustrations tirées des cartes : ce sont elles qui donnent ses couleurs à l'appli.
// - <CardArt> : gros plan sur l'illustration d'une carte (tuile d'un jeu, bandeau d'une extension) ;
// - <Ambient> : couleurs d'une carte, très floues, derrière le haut d'un écran.
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Image } from './RemoteImage';
import { artWindow } from '../lib/cardFinish';
import { useAmbientUri } from '../lib/cardImages';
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
export function Ambient({ source, width, height, fade = 0.3, style }) {
  const colors = useColors();
  const uri = useAmbientUri(source);
  return (
    <View pointerEvents="none" style={[{ position: 'absolute', top: 0, left: 0, width, height, backgroundColor: '#1B1A22' }, style]}>
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="fill" transition={160} /> : null}
      <View style={[StyleSheet.absoluteFill, { backgroundImage: `linear-gradient(180deg, ${colors.bg}00 ${Math.round((1 - fade) * 100)}%, ${colors.bg} 100%)` }]} />
    </View>
  );
}
