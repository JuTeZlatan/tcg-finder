// La carte en 3D dans son décor (shader : src/lib/cardScene.js), et ses mouvements, calculés hors du fil JavaScript :
// - glissée au doigt, elle tourne dans tous les sens, continue sur sa lancée et reste où on la laisse ;
// - au repos, elle flotte doucement (elle ne suit pas les mouvements du téléphone : choix de l'utilisateur) ;
// - `turnTo` (retourner, remettre de face) : mouvement de ressort.
// Appareil trop lent : la scène est dessinée avec moins de points (`quality`), les mouvements restent fluides.
import { useCallback, useEffect, useMemo } from 'react';
import { PixelRatio, StyleSheet, View } from 'react-native';
import { Canvas, Fill, FilterMode, Group, ImageShader, MipmapMode, Shader, Skia } from '@shopify/react-native-skia';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useDerivedValue, useFrameCallback, useReducedMotion, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';
import { FOIL_KINDS, FOIL_ZONES, SCENE } from '../lib/cardScene';
import { useAmbient } from '../lib/cardImages';
import { Image } from './RemoteImage';

const effect = Skia.RuntimeEffect.Make(SCENE);
const SMOOTH = { filter: FilterMode.Linear, mipmap: MipmapMode.Linear };
const SOFT = { B: 1 / 3, C: 1 / 3 };
const QUALITIES = [1, 0.75, 0.55];
const SLOW_FRAME = 23; // ms par image, en moyenne : au-delà, la scène est dessinée avec moins de points

const wrap = (a) => {
  'worklet';
  return Math.atan2(Math.sin(a), Math.cos(a));
};
const clamp = (v, m) => {
  'worklet';
  return Math.max(-m, Math.min(m, v));
};

// Orientation de la carte. `width` : sa largeur ; `turned` : verso imprimé dans l'autre sens ; `onSide(dos)` :
// appelé quand la carte change de face ; `onSlow` : images trop lentes à dessiner.
// `inline` : carte posée en haut de sa fiche — elle tourne seulement de gauche à droite (le défilement de la page n'est pas
// gêné), revient d'elle-même sur une face, et s'immobilise après quelques secondes sans y toucher ; `active` : à l'écran.
const SLEEP = 9; // secondes
export function useCardMotion({ width, turned, onSide, onSlow, inline = false, active = true }) {
  const still = useReducedMotion(); // réglage « réduire les animations » du téléphone : pas de mouvement tout seul
  const ax = useSharedValue(still || inline ? 0 : 0.22);
  const ay = useSharedValue(still ? 0 : inline ? -0.6 : -1.15);
  const vx = useSharedValue(0); // vitesses (radians par seconde)
  const vy = useSharedValue(0);
  const goal = useSharedValue({ x: 0, y: 0, on: !still }); // orientation visée (ressort)
  const drag = useSharedValue(false);
  const idle = useSharedValue(0); // ampleur du flottement
  const roll = useSharedValue(0);
  const time = useSharedValue(0);
  const show = useSharedValue(0);
  const ready = useSharedValue(false);
  const ang = useSharedValue([0, 0]);
  const back = useSharedValue(false);
  const pace = useSharedValue({ n: 0, sum: 0 });
  const touched = useSharedValue(0); // moment du dernier geste

  const k = Math.PI / Math.max(1, width); // un glissé sur la largeur de la carte : un demi-tour
  // Carte tournée vers le bas (haut / bas au-delà d'un quart de tour) : la rotation gauche / droite se fait autour de
  // son axe vertical, alors à l'envers à l'écran — le glissé est inversé pour suivre toujours le doigt.
  const side = () => {
    'worklet';
    return Math.cos(ax.value) < 0 ? -1 : 1;
  };
  const grab = () => {
    'worklet';
    drag.value = true;
    goal.value = { x: 0, y: 0, on: false };
    vx.value = 0;
    vy.value = 0;
  };
  const gesture = usePanGesture({
    minDistance: inline ? undefined : 0,
    activeOffsetX: inline ? [-10, 10] : undefined,
    failOffsetY: inline ? [-12, 12] : undefined,
    onBegin: () => {
      'worklet';
      if (!inline) grab();
    },
    onActivate: () => {
      'worklet';
      if (inline) grab();
    },
    onUpdate: (e) => {
      'worklet';
      if (!inline) ax.value -= e.changeY * k;
      ay.value += e.changeX * k * side();
    },
    onDeactivate: (e) => {
      'worklet';
      vx.value = inline ? 0 : clamp(-e.velocityY * k, 14);
      vy.value = clamp(e.velocityX * k * side(), 14);
      if (inline) goal.value = { x: 0, y: Math.round((ay.value + vy.value * 0.16) / Math.PI) * Math.PI, on: true };
    },
    onFinalize: () => {
      'worklet';
      drag.value = false;
      touched.value = time.value;
    },
  });

  const loop = useFrameCallback(({ timeSincePreviousFrame }) => {
    'worklet';
    const ms = Math.min(48, timeSincePreviousFrame || 16);
    const s = ms / 1000;
    if (!ready.value) return;
    const calm = inline && !drag.value && !goal.value.on && time.value - touched.value > SLEEP;
    if (calm && idle.value < 0.01) return;
    time.value += s;
    show.value = Math.min(1, show.value + s / 0.35);
    // Appareil trop lent (moyenne sur 50 images, une fois l'ouverture passée).
    if (time.value > 1 && timeSincePreviousFrame < 400) {
      const p = { n: pace.value.n + 1, sum: pace.value.sum + (timeSincePreviousFrame || 16) };
      if (p.n >= 50) {
        if (p.sum / p.n > SLOW_FRAME) scheduleOnRN(onSlow);
        pace.value = { n: 0, sum: 0 };
      } else pace.value = p;
    }
    if (!drag.value) {
      if (goal.value.on) {
        vx.value += (90 * (goal.value.x - ax.value) - 14 * vx.value) * s;
        vy.value += (90 * (goal.value.y - ay.value) - 14 * vy.value) * s;
        if (Math.abs(vx.value) + Math.abs(vy.value) < 0.01 && Math.abs(goal.value.x - ax.value) + Math.abs(goal.value.y - ay.value) < 0.002) goal.value = { x: 0, y: 0, on: false };
      } else {
        const f = Math.pow(0.994, ms);
        vx.value *= f;
        vy.value *= f;
      }
      ax.value += vx.value * s;
      ay.value += vy.value * s;
    }
    idle.value += ((drag.value || still || calm ? 0 : 1) - idle.value) * Math.min(1, s * (drag.value ? 10 : 1.2));
    const x = ax.value + idle.value * 0.05 * Math.sin(time.value * 0.9);
    const y = ay.value + idle.value * 0.14 * Math.sin(time.value * 0.62);
    ang.value = [x, y];
    const behind = Math.cos(x) * Math.cos(y) < 0;
    if (behind !== back.value) {
      back.value = behind;
      scheduleOnRN(onSide, behind);
    }
    roll.value += ((turned && behind ? Math.PI / 2 : 0) - roll.value) * Math.min(1, s * 7);
  });

  useEffect(() => loop.setActive(active), [loop, active]);

  // Demi-tour (retourner) ou retour de face, par le chemin le plus court.
  const turnTo = (flip) => scheduleOnUI(() => {
    'worklet';
    const x = wrap(ax.get());
    const y = wrap(ay.get());
    ax.set(x);
    ay.set(y);
    goal.set(flip ? { x: Math.round(x / Math.PI) * Math.PI, y: (Math.round(y / Math.PI) + 1) * Math.PI, on: true } : { x: 0, y: 0, on: true });
  });
  const setReady = useCallback((on) => ready.set(on), [ready]);
  return { gesture, ang, roll, time, show, setReady, turnTo };
}

// `children` : dessiné sous la scène tant qu'elle n'est pas prête, et pour recevoir les touchers.
export default function CardScene({ width, height, centreY, size, front, back, turned, art, zone, kind, motion, quality = 0, children }) {
  const amb = useAmbient(front);
  const q = QUALITIES[quality];
  const { ang, roll, time, show, setReady } = motion;
  // Images étirées sur la carte (recadrées si leur forme diffère) : le shader les lit dans ce rectangle.
  const [fr, br] = useMemo(() => {
    const rect = (image, ratio) => Skia.XYWHRect(0, 0, image?.width() || 1, (image?.width() || 1) * ratio);
    const ratio = size.h / size.w;
    return [rect(front, ratio), rect(back, turned ? 1 / ratio : ratio)];
  }, [front, back, turned, size.w, size.h]);
  const fixed = useMemo(() => ({
    frontSize: [fr.width, fr.height],
    backSize: [br.width, br.height],
    res: [width, height],
    centre: [width / 2, centreY],
    px: 1 / (PixelRatio.get() * q),
    zone: art,
    mode: FOIL_ZONES[zone] ?? 0,
    kind: FOIL_KINDS[kind] ?? 0,
    turned: turned ? 1 : 0,
  }), [fr, br, width, height, centreY, q, art, zone, kind, turned]);
  const uniforms = useDerivedValue(() => {
    const grow = 0.9 + 0.1 * (1 - (1 - show.value) ** 3);
    return {
      ...fixed,
      hs: [(size.w / 2) * grow, (size.h / 2) * grow],
      ang: ang.value,
      roll: roll.value,
      time: time.value,
      show: show.value,
    };
  }, [fixed, size.w, size.h]);
  const drawn = Boolean(effect && front && back && amb);
  useEffect(() => setReady(drawn), [drawn, setReady]);
  return (
    <GestureDetector gesture={motion.gesture}>
      <View style={StyleSheet.absoluteFill} collapsable={false}>
        {children}
        {drawn ? (
          <Canvas key={`${width}x${Math.round(height)}`} pointerEvents="none" style={{ position: 'absolute', left: 0, top: 0, width: width * q, height: height * q, transformOrigin: '0 0', transform: [{ scale: 1 / q }] }}>
            <Group transform={[{ scale: q }]}>
              <Fill>
                <Shader source={effect} uniforms={uniforms}>
                  <ImageShader image={front} fit="cover" rect={fr} tx="clamp" ty="clamp" sampling={SMOOTH} />
                  <ImageShader image={back} fit="cover" rect={br} tx="clamp" ty="clamp" sampling={SMOOTH} />
                  <ImageShader image={amb} tx="clamp" ty="clamp" sampling={SOFT} />
                </Shader>
              </Fill>
            </Group>
          </Canvas>
        ) : null}
      </View>
    </GestureDetector>
  );
}
export const sceneAvailable = Boolean(effect);

// Secours (dessin indisponible ou image illisible) : la carte seule, à plat, qui tourne aussi avec le doigt.
export function FlatCard({ size, centreY, front, back, behind, motion, children }) {
  const { ang, setReady } = motion;
  useEffect(() => setReady(true), [setReady]);
  const turn = useAnimatedStyle(() => ({ transform: [{ perspective: 1100 }, { rotateX: `${ang.value[0]}rad` }, { rotateY: `${ang.value[1]}rad` }] }));
  return (
    <GestureDetector gesture={motion.gesture}>
      <View style={[StyleSheet.absoluteFill, { alignItems: 'center' }]} collapsable={false}>
        <Animated.View style={[{ marginTop: centreY - size.h / 2, width: size.w, height: size.h, borderRadius: size.w * 0.047, overflow: 'hidden', backgroundColor: '#24232B' }, turn]}>
          <Image source={behind ? back : front} style={[StyleSheet.absoluteFill, behind && { transform: [{ scaleX: -1 }] }]} contentFit="cover" cachePolicy={typeof (behind ? back : front) === 'number' ? 'memory' : 'disk'} />
        </Animated.View>
        {children}
      </View>
    </GestureDetector>
  );
}
