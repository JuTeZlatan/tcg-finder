// Fiche d'une carte (jeux et cartes Hobby) : la carte en 3D en haut, les informations dans un panneau qui remonte par-dessus
// en faisant défiler. Boutons ronds posés sur la carte, puis en-tête du thème (image, nom, prix) une fois la carte passée.
// `card` : carte à montrer (propriétés de CardStage et de CardViewer3D), null : pas d'image ; `waiting` : pas encore chargée ;
// `buttons` : [{ icon, label, onPress, active }] en haut à droite.
import { useState } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import AppHeader, { LightStatusBar, goBack } from './AppHeader';
import CardImage from './CardImage';
import CardStage from './CardStage';
import KeyboardSpace from './KeyboardSpace';
import CardViewer3D from './CardViewer3D';
import { Text } from './Text';
import { RoundButton } from './ui';
import { useScrolled } from '../lib/useScrolled';
import { themedStyles } from '../lib/theme';
import { t } from '../lib/i18n';

const OVER = 28; // le panneau recouvre le bas de l'illustration

export function useStageHeight() {
  const { height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  return insets.top + Math.max(300, Math.min(470, height * 0.5));
}

export default function CardPage({ card, waiting, finish, title, price, buttons = [], scrollRef, children }) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [zoom, setZoom] = useState(false);
  const full = useStageHeight();
  const tall = Boolean(card || waiting);
  const { scrolled, onScroll } = useScrolled(full - insets.top - 84);
  const over = tall && !scrolled; // boutons sur l'illustration
  const actions = buttons.map((b) => <RoundButton key={b.icon + b.label} glass={over} icon={b.icon} label={b.label} onPress={b.onPress} badge={b.badge} />);
  return (
    <View style={styles.page}>
      <KeyboardSpace>
      <ScrollView ref={scrollRef} onScroll={onScroll} scrollEventThrottle={32} keyboardShouldPersistTaps="handled">
        {card ? <CardStage {...card} finish={finish} width={width} height={full} top={insets.top + 2} visible={!scrolled && !zoom} onOpen={() => setZoom(true)} />
          : <View style={tall ? [styles.blank, { height: full }] : { height: insets.top + 62 }} />}
        <View style={[styles.sheet, tall && styles.over]}>{children}</View>
      </ScrollView>
      </KeyboardSpace>
      <View pointerEvents="box-none" style={styles.top}>
        {over ? (
          <View pointerEvents="box-none" style={[styles.bar, { paddingTop: insets.top + 8 }]}>
            <LightStatusBar />
            <RoundButton glass icon="chevron-back" onPress={goBack} label={t('Retour')} />
            <View style={{ gap: 10 }}>{actions}</View>
          </View>
        ) : (
          <AppHeader title={title} onBack={goBack} right={actions}>
            {card ? (
              <View style={styles.small}>
                <CardImage source={card.image} style={styles.thumb} contentFit="cover" />
                <View style={{ flex: 1 }}>
                  <Text style={styles.name} numberOfLines={1}>{title}</Text>
                  {price ? <Text style={styles.price}>{price}</Text> : null}
                </View>
              </View>
            ) : null}
          </AppHeader>
        )}
      </View>
      {zoom && card ? <CardViewer3D visible onClose={() => setZoom(false)} initialFinish={finish} {...card} /> : null}
    </View>
  );
}

// Haut du panneau : nom et précision à gauche, prix à droite, visibles sans faire défiler.
export function CardHead({ name, subtitle, price, priceLabel, note }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.head}>
        <View style={styles.headLeft}>
          <Text style={styles.headName} numberOfLines={4}>{name}</Text>
          {subtitle ? <Text style={styles.muted} numberOfLines={4}>{subtitle.replace(/ · /g, '\u00a0· ')}</Text> : null}
        </View>
        <View style={styles.headRight}>
          {price ? <Text style={styles.headPrice} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>{price}</Text> : null}
          {priceLabel ? <Text style={[styles.muted, { textAlign: 'right' }]} numberOfLines={2}>{priceLabel}</Text> : null}
        </View>
      </View>
      {note ? <Text style={styles.muted}>{note}</Text> : null}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  page: { flex: 1, backgroundColor: colors.bg },
  blank: { backgroundColor: '#1B1A22' },
  sheet: { paddingHorizontal: 16, paddingBottom: 32, gap: 18, backgroundColor: colors.bg },
  over: { marginTop: -OVER, borderTopLeftRadius: OVER, borderTopRightRadius: OVER, paddingTop: 22 },
  top: { position: 'absolute', top: 0, left: 0, right: 0 },
  bar: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', paddingHorizontal: 16 },
  small: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, height: 44 },
  thumb: { width: 30, height: 42, borderRadius: 3, overflow: 'hidden' },
  name: { color: colors.text, fontSize: 15.5, fontWeight: '700' },
  price: { color: colors.muted, fontSize: 13.5, fontWeight: '600' },
  head: { flexDirection: 'row', alignItems: 'flex-start', gap: 14 },
  headLeft: { flex: 1, gap: 4 },
  headRight: { maxWidth: '46%', alignItems: 'flex-end', gap: 4 },
  headName: { color: colors.text, fontSize: 24, lineHeight: 28, fontWeight: '700', letterSpacing: -0.7 },
  headPrice: { color: colors.text, fontSize: 25, lineHeight: 29, fontWeight: '700', letterSpacing: -0.9 },
  muted: { color: colors.muted, fontSize: 13, lineHeight: 18 },
}));
