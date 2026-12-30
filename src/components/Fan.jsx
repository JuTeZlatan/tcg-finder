// Cartes en éventail (une à trois), la première devant : haut de « Ma collection ».
// `cards` : [{ image, label, open }].
import { useEffect, useState } from 'react';
import { Animated, Pressable, StyleSheet, View } from 'react-native';
import { useReducedMotion } from 'react-native-reanimated';
import CardImage from './CardImage';

const PLACES = { 1: [0], 2: [-0.55, 0.55], 3: [0, -1, 1] }; // place de chaque carte : 0 au centre, ±1 sur les côtés

export default function Fan({ cards, height }) {
  const still = useReducedMotion();
  const h = height - 14;
  const w = h * (63 / 88);
  const [open] = useState(() => new Animated.Value(still ? 1 : 0));
  useEffect(() => {
    Animated.spring(open, { toValue: 1, friction: 8, tension: 46, useNativeDriver: true }).start();
  }, [open]);
  return (
    <View style={{ height, alignItems: 'center' }}>
      {cards.map((c, n) => {
        const k = PLACES[cards.length][n];
        const side = Math.abs(k);
        return (
          <Animated.View
            key={n}
            style={[styles.card, {
              width: w, height: h, borderRadius: w * 0.05, zIndex: cards.length - n,
              transform: [
                { translateX: open.interpolate({ inputRange: [0, 1], outputRange: [0, k * w * 0.6] }) },
                { translateY: side * h * 0.05 },
                { rotate: open.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${k * 9}deg`] }) },
                { scale: 1 - side * 0.16 },
              ],
            }]}
          >
            <Pressable onPress={c.open} accessibilityRole="button" accessibilityLabel={c.label || undefined} style={{ flex: 1, overflow: 'hidden', borderRadius: w * 0.05 }}>
              <CardImage source={c.image} style={{ width: '100%', height: '100%' }} contentFit="cover" transition={150} />
            </Pressable>
          </Animated.View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { position: 'absolute', top: 2, backgroundColor: '#2A2933', boxShadow: '0 14px 30px rgba(0,0,0,0.45)' },
});
