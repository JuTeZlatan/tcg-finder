// Logo d'extension (ou symbole, ou image du booster selon le jeu) dans sa case ; masqué s'il ne se charge pas.
// `tint` : symbole monochrome (Magic) recoloré selon le thème ; `icon` : icône du jeu, à la place d'un logo absent ;
// `style` : la case ; `logoStyle` : taille du logo dans la case.
import { useState } from 'react';
import { View } from 'react-native';
import { Image } from './RemoteImage';
import QuickImage from './QuickImage';
import { PHOTO_BLEND, PHOTO_TILE, isProductPhoto } from '../lib/productPhoto';
import { useColors } from '../lib/theme';

const FULL = { width: '100%', height: '100%' };

export default function SetLogo({ uri, tint, owner, lang, icon, style, logoStyle = FULL }) {
  const colors = useColors();
  const [failed, setFailed] = useState(false);
  const tile = [style, { alignItems: 'center', justifyContent: 'center' }];
  if (!uri || failed) return icon ? <View style={tile}><Image source={icon} cachePolicy="memory" style={{ width: '100%', height: '56%', opacity: 0.32 }} contentFit="contain" /></View> : null;
  const photo = isProductPhoto(uri);
  return (
    <View style={[tile, photo && PHOTO_TILE]}>
      <View style={[logoStyle, photo && PHOTO_BLEND]}>
        <QuickImage uri={uri} owner={owner} lang={lang} style={FULL} contentFit="contain" tintColor={tint ? colors.text : undefined} onError={() => setFailed(true)} />
      </View>
    </View>
  );
}
