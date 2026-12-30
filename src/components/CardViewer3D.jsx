// Carte en grand, en 3D, plein écran : un objet qu'on tourne au doigt, dans un décor fait de ses propres couleurs
// (src/components/CardScene.jsx). Au dos : le dos réel du jeu (src/lib/cardBacks.js), la seconde face des cartes
// recto-verso, ou la photo du dos des cartes Hobby. Les versions de la carte se choisissent en bas pour comparer leurs
// finitions (src/lib/cardFinish.js).
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { finishesOf, finishLabel, defaultFinish } from '../lib/finishes';
import { backOf } from '../lib/cardBacks';
import { EFFECTS, artWindow, finishEffect, soleFinish } from '../lib/cardFinish';
import { blankBack, cardRatio, useCardImage } from '../lib/cardImages';
import CardScene, { FlatCard, sceneAvailable, useCardMotion } from './CardScene';
import { t } from '../lib/i18n';

export default function CardViewer3D({ visible, onClose, ...card }) {
  return (
    <Modal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <GestureHandlerRootView style={styles.page}>
        <Viewer onClose={onClose} {...card} />
      </GestureHandlerRootView>
    </Modal>
  );
}

function Viewer({ onClose, image, tcgId, prices, rarity, treatment, initialFinish, card, lang, setDate }) {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  // Versions proposées : celles de la carte (prix), sinon une seule.
  const finishes = useMemo(() => finishesOf(prices || []), [prices]);
  const [finish, setFinish] = useState(initialFinish || defaultFinish(finishes) || null);
  // Une seule version vendue (aucun choix proposé) : c'est la finition de la carte, ex. une rare qui n'existe qu'en foil.
  const shown = finish || soleFinish(prices);
  const [zone, kind] = EFFECTS[finishEffect(tcgId, shown, shown ? finishLabel(prices, shown) : '', rarity, treatment)] || EFFECTS.none;

  // Recto et verso ; repli : image de la carte si le recto officiel manque, dos du jeu si la seconde face manque.
  const sides = useMemo(() => backOf(tcgId, card, { lang, setDate }), [tcgId, card, lang, setDate]);
  const [failed, setFailed] = useState({}); // adresses illisibles
  const fail = useCallback((source) => setFailed((f) => ({ ...f, [source]: true })), []);
  const frontSource = sides.front && !failed[sides.front] ? sides.front : image;
  const backSource = [sides.source, sides.fallback].find((s) => s && !failed[s]) || null;
  const front = useCardImage(frontSource, () => fail(frontSource));
  const backImage = useCardImage(backSource, () => fail(backSource));
  const back = backSource ? backImage : blankBack();

  const ratio = cardRatio(front);
  // Verso imprimé dans l'autre sens que le recto (Leaders de Star Wars) : la carte pivote pour le montrer droit.
  const turned = Boolean(back) && back.height() > back.width() !== ratio > 1;
  const centreY = insets.top + 40 + (height - insets.top - insets.bottom - 230) / 2;
  const w = Math.min(width * (ratio < 1 ? 0.84 : 0.74), ((height - insets.top - insets.bottom - 280) * 0.94) / ratio, 460);
  const size = useMemo(() => ({ w, h: w * ratio }), [w, ratio]);

  const [behind, setBehind] = useState(false);
  const [quality, setQuality] = useState(0);
  const onSlow = useCallback(() => setQuality((q) => Math.min(2, q + 1)), []);
  const motion = useCardMotion({ width: Math.min(size.w, size.h), turned, onSide: setBehind, onSlow });
  const flat = !sceneAvailable || failed[image];
  const waiting = !flat && !(front && back);

  return (
    <>
      {flat ? (
        <FlatCard size={size} centreY={centreY} front={frontSource} back={backSource} behind={behind} motion={motion} />
      ) : (
        <CardScene
          width={width} height={height} centreY={centreY} size={size}
          front={front} back={back} turned={turned}
          art={artWindow(tcgId)} zone={zone} kind={kind} motion={motion} quality={quality}
        />
      )}
      {waiting ? <ActivityIndicator color="#fff" size="large" style={[styles.wait, { top: centreY - 18 }]} /> : null}

      <View style={[styles.top, { top: insets.top + 10 }]} pointerEvents="box-none">
        <Pressable style={styles.round} onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('Fermer')}>
          <Ionicons name="close" size={24} color="#fff" />
        </Pressable>
        <View style={{ flex: 1 }} pointerEvents="none" />
        <Pressable style={styles.pill} onPress={() => motion.turnTo(false)} accessibilityRole="button">
          <Ionicons name="scan-outline" size={16} color="#fff" />
          <Text style={styles.pillText}>{t('De face')}</Text>
        </Pressable>
        <Pressable style={styles.pill} onPress={() => motion.turnTo(true)} accessibilityRole="button" accessibilityLabel={t('Retourner la carte')}>
          <Ionicons name="sync" size={16} color="#fff" />
          <Text style={styles.pillText}>{t('Retourner')}</Text>
        </Pressable>
      </View>

      <View style={[styles.bottom, { bottom: insets.bottom + 18 }]} pointerEvents="box-none">
        {finishes.length > 1 ? (
          // Versions sur une ligne qui défile : une carte peut en avoir plus de dix (Yu-Gi-Oh!).
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.versionRow} contentContainerStyle={styles.versionList}>
            {finishes.map((f) => (
              <Pressable key={f} onPress={() => setFinish(f)} style={[styles.chip, f === finish && styles.chipActive]} accessibilityRole="button" accessibilityState={{ selected: f === finish }}>
                <Text style={[styles.chipText, f === finish && styles.chipTextActive]} numberOfLines={1}>{finishLabel(prices, f)}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        <Text style={styles.hint}>
          {behind && !backSource && tcgId === 'custom' ? t('Dos de la carte non photographié') : t('Fais glisser la carte pour la tourner dans tous les sens')}
        </Text>
      </View>
    </>
  );
}

// Couleurs fixes : la scène est sombre, quel que soit le thème de l'appli.
const GLASS = { backgroundColor: 'rgba(255,255,255,0.16)' };
const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#08080B' },
  wait: { position: 'absolute', left: 0, right: 0 },
  top: { position: 'absolute', left: 16, right: 16, flexDirection: 'row', alignItems: 'center', gap: 8 },
  round: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', ...GLASS },
  pill: { height: 44, borderRadius: 22, paddingHorizontal: 15, flexDirection: 'row', alignItems: 'center', gap: 7, ...GLASS },
  pillText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  bottom: { position: 'absolute', left: 0, right: 0, alignItems: 'center', gap: 14 },
  hint: { color: 'rgba(255,255,255,0.78)', fontSize: 13, textAlign: 'center', paddingHorizontal: 24 },
  versionRow: { flexGrow: 0, alignSelf: 'stretch' },
  versionList: { gap: 8, paddingHorizontal: 16, flexGrow: 1, justifyContent: 'center' },
  chip: { paddingVertical: 10, paddingHorizontal: 16, borderRadius: 999, ...GLASS },
  chipActive: { backgroundColor: '#fff' },
  chipText: { color: '#fff', fontWeight: '600', fontSize: 14 },
  chipTextActive: { color: '#17161B' },
});
