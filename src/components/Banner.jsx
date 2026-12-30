// Écran à bandeau illustré (jeu, extension, personnage) : le gros plan d'une carte en haut, avec le titre et les
// chiffres, puis les commandes (recherche, onglets, filtres) et la liste. En faisant défiler, le bandeau se replie en
// une barre (retour, titre) ; les commandes restent visibles.
// `render(liste)` : la liste, avec les propriétés à lui donner ; `listKey` : change quand la liste est remplacée.
import { useEffect, useState } from 'react';
import { Animated, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BannerBar } from './AppHeader';
import { CardArt } from './CardArt';
import { Text } from './Text';
import { themedStyles } from '../lib/theme';

const BAR = 60; // barre repliée, sous l'heure

export default function BannerScreen({ image, tcgId, art, color, title, logo, right, children, controls, listKey, height = 212, render }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const [y] = useState(() => new Animated.Value(0));
  const [controlsHeight, setControlsHeight] = useState(56);
  useEffect(() => y.setValue(0), [y, listKey]);
  const full = insets.top + height;
  const fold = height - BAR;
  const [onScroll] = useState(() => Animated.event([{ nativeEvent: { contentOffset: { y } } }], { useNativeDriver: true }));
  const at = (from, to, a, b) => y.interpolate({ inputRange: [from, to], outputRange: [a, b], extrapolate: 'clamp' });
  return (
    <View style={{ flex: 1 }}>
      {render({ onScroll, scrollEventThrottle: 16, style: { flex: 1 }, top: full + controlsHeight })}
      <Animated.View pointerEvents="box-none" style={[styles.head, { transform: [{ translateY: at(0, fold, 0, -fold) }] }]}>
        <CardArt pointerEvents="box-none" image={image} tcgId={tcgId} art={art} color={color} style={{ height: full }}>
          <Animated.View pointerEvents="box-none" style={[styles.bottom, { opacity: at(fold * 0.35, fold * 0.8, 1, 0) }]}>
            {logo}
            {title && !logo ? <Text style={styles.title} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75}>{title}</Text> : null}
            {children}
          </Animated.View>
          <Animated.View pointerEvents="none" style={[styles.shade, { opacity: at(fold * 0.5, fold, 0, 1) }]} />
          <Animated.View pointerEvents="box-none" style={{ transform: [{ translateY: at(0, fold, 0, fold) }] }}>
            <BannerBar right={right} title={<Animated.Text style={[styles.small, { opacity: at(fold * 0.7, fold, 0, 1) }]} numberOfLines={1}>{title}</Animated.Text>} />
          </Animated.View>
        </CardArt>
        <View style={styles.controls} onLayout={(e) => setControlsHeight(e.nativeEvent.layout.height)}>{controls}</View>
      </Animated.View>
    </View>
  );
}

// Avancement et chiffres, en blanc sur l'illustration.
export function BannerProgress({ value, text }) {
  const styles = useStyles();
  return (
    <>
      {value != null ? (
        <View style={styles.track}><View style={[styles.fill, { width: `${Math.max(value > 0 ? 1.5 : 0, Math.min(1, value) * 100)}%` }]} /></View>
      ) : null}
      {text ? <Text style={styles.text} numberOfLines={2}>{text}</Text> : null}
    </>
  );
}

const useStyles = themedStyles((colors) => ({
  head: { position: 'absolute', top: 0, left: 0, right: 0 },
  bottom: { position: 'absolute', left: 16, right: 16, bottom: 14, gap: 6 },
  title: { color: '#fff', fontSize: 28, lineHeight: 33, fontWeight: '700', letterSpacing: -0.8 },
  small: { color: '#fff', fontFamily: 'Instrument Sans', fontSize: 18, fontWeight: '700', letterSpacing: -0.4 },
  shade: { position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.38)' },
  text: { color: 'rgba(255,255,255,0.92)', fontSize: 13.5, fontWeight: '500' },
  track: { height: 5, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden', marginTop: 2 },
  fill: { height: 5, borderRadius: 3, backgroundColor: '#fff' },
  controls: { backgroundColor: colors.bg, paddingHorizontal: 16, paddingTop: 12, paddingBottom: 8, gap: 10 },
}));
