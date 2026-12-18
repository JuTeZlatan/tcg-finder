// Ligne qu'on fait glisser vers la gauche pour la supprimer : un fond rouge (corbeille) apparaît dessous ; au-delà
// d'un tiers de la largeur (ou d'un geste vif), la ligne part et onDelete est appelé ; sinon elle revient en place.
// Geste horizontal seulement : le défilement vertical de la liste n'est pas gêné. (PanResponder de React Native :
// aucun module natif en plus.) Lecteurs d'écran : donner aussi une action « Supprimer » à la ligne elle-même.
import { useMemo, useState } from 'react';
import { Animated, PanResponder, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { colors, radius } from '../lib/theme';

// onDelete(item) : fonction stable (useCallback) — le geste n'est pas recréé à chaque rendu de la liste.
export default function SwipeToDelete({ onDelete, item, children }) {
  const { width } = useWindowDimensions();
  const [x] = useState(() => new Animated.Value(0));
  const pan = useMemo(() => {
    const back = () => Animated.spring(x, { toValue: 0, useNativeDriver: true, bounciness: 0 }).start();
    return PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) => g.dx < -12 && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,
      onPanResponderTerminationRequest: () => false,
      onPanResponderMove: (_, g) => x.setValue(Math.min(0, g.dx)),
      onPanResponderRelease: (_, g) => {
        if (g.dx < -width / 3 || (g.dx < -40 && g.vx < -0.8)) {
          Animated.timing(x, { toValue: -width, duration: 160, useNativeDriver: true }).start(() => onDelete(item));
        } else back();
      },
      onPanResponderTerminate: back,
    });
  }, [width, x, onDelete, item]);
  return (
    <View style={styles.wrap}>
      {/* Fond rouge visible seulement pendant le glissé (jamais autour de la carte au repos). */}
      <Animated.View
        style={[styles.under, { opacity: x.interpolate({ inputRange: [-24, 0], outputRange: [1, 0], extrapolate: 'clamp' }) }]}
        importantForAccessibility="no-hide-descendants"
      >
        <Ionicons name="trash-outline" size={22} color="#1A1A1A" />
      </Animated.View>
      <Animated.View style={{ transform: [{ translateX: x }] }} {...pan.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderRadius: radius, overflow: 'hidden' },
  under: {
    position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.danger, borderRadius: radius,
    alignItems: 'flex-end', justifyContent: 'center', paddingRight: 22,
  },
});
