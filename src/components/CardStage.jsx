// Haut de la fiche d'une carte : la carte en 3D dans ses propres couleurs. On la fait tourner de gauche à droite ; un
// toucher l'ouvre en grand (CardViewer3D.jsx). Tant que le dessin n'est pas prêt : l'image, à plat, à la même place.
import { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useIsFocused } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import CardImage from './CardImage';
import CardScene, { FlatCard, sceneAvailable, useCardMotion } from './CardScene';
import { artWindow, soleFinish } from '../lib/cardFinish';
import { foilOf, useCardFaces } from '../lib/cardFaces';
import { t } from '../lib/i18n';

// `top` : place de l'heure et des boutons ; `visible` : pas encore passée en haut de l'écran.
export default function CardStage({ width, height, top, visible, onOpen, image, tcgId, prices, rarity, treatment, finish, card, lang, setDate }) {
  const { frontSource, backSource, front, back, ratio, turned, failed } = useCardFaces({ image, tcgId, card, lang, setDate });
  const [zone, kind] = foilOf({ tcgId, prices, rarity, treatment, finish: finish || soleFinish(prices) });
  const room = height - top - 34; // le panneau de la fiche recouvre le bas
  const centreY = top + room / 2;
  const h = Math.min(room * 0.9, width * (ratio < 1 ? 0.76 : 0.64) * ratio);
  const size = useMemo(() => ({ w: h / ratio, h }), [h, ratio]);
  const [behind, setBehind] = useState(false);
  const [quality, setQuality] = useState(0);
  const onSlow = useCallback(() => setQuality((q) => Math.min(2, q + 1)), []);
  const focused = useIsFocused();
  const motion = useCardMotion({ width: Math.min(size.w, size.h), turned, onSide: setBehind, onSlow, inline: true, active: focused && visible });
  const flat = !sceneAvailable || failed;
  const ready = front && back;
  const place = { position: 'absolute', left: (width - size.w) / 2, top: centreY - size.h / 2, width: size.w, height: size.h, borderRadius: size.w * 0.047 };
  const touch = <Pressable style={place} onPress={onOpen} accessibilityRole="button" accessibilityLabel={t('Voir la carte en grand')} />;
  return (
    <View style={{ width, height, backgroundColor: '#1B1A22', overflow: 'hidden' }}>
      {flat ? (
        <FlatCard size={size} centreY={centreY} front={frontSource} back={backSource} behind={behind} motion={motion}>{touch}</FlatCard>
      ) : (
        <CardScene
          width={width} height={height} centreY={centreY} size={size} front={front} back={back} turned={turned}
          art={artWindow(tcgId)} zone={zone} kind={kind} motion={motion} quality={quality}
        >
          {ready ? null : <CardImage source={image} style={[place, { overflow: 'hidden' }]} contentFit="cover" />}
          {touch}
        </CardScene>
      )}
      <Pressable style={styles.expand} hitSlop={8} onPress={onOpen} accessible={false}><Ionicons name="expand" size={17} color="#fff" /></Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  expand: { position: 'absolute', right: 16, bottom: 44, width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(20,20,26,0.4)' },
});
