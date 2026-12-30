// Icônes de la barre du bas, dessinées pour l'appli autour de la carte à collectionner : maison à porte en forme de
// carte, éventail de trois cartes, carte dans le viseur, booster, portrait sur une carte.
// Au trait pour un onglet au repos ; pleine, sur une pastille, pour l'onglet affiché. « Scanner », le geste principal de
// l'appli, garde toujours sa pastille noire (blanche en mode sombre).
import { View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useColors } from '../lib/theme';

const HOUSE = 'M3.4 10.9c0-.95.42-1.85 1.15-2.46l5.4-4.55a3.2 3.2 0 0 1 4.1 0l5.4 4.55c.73.61 1.15 1.51 1.15 2.46v6.9a3.2 3.2 0 0 1-3.2 3.2H6.6a3.2 3.2 0 0 1-3.2-3.2z';
const SCAN = {
  line: ['M3.2 8V6.4a3.2 3.2 0 0 1 3.2-3.2H8M16 3.2h1.6a3.2 3.2 0 0 1 3.2 3.2V8M20.8 16v1.6a3.2 3.2 0 0 1-3.2 3.2H16M8 20.8H6.4a3.2 3.2 0 0 1-3.2-3.2V16'],
  fill: ['M9.8 6.3h4.4a1.9 1.9 0 0 1 1.9 1.9v7.6a1.9 1.9 0 0 1-1.9 1.9H9.8a1.9 1.9 0 0 1-1.9-1.9V8.2a1.9 1.9 0 0 1 1.9-1.9zM12 9.3q.59 2.11 2.7 2.7-2.11.59-2.7 2.7-.59-2.11-2.7-2.7 2.11-.59 2.7-2.7z'],
};
// `line` : tracés au trait ; `fill` : formes pleines (une forme dans une autre y fait un trou). Dessin de 24 × 24.
const ICONS = {
  home: {
    off: { line: [HOUSE], fill: ['M10.8 10.9h2.4a1.2 1.2 0 0 1 1.2 1.2v4.3a1.2 1.2 0 0 1-1.2 1.2h-2.4a1.2 1.2 0 0 1-1.2-1.2v-4.3a1.2 1.2 0 0 1 1.2-1.2z'] },
    on: { line: [HOUSE], fill: [`${HOUSE}M10.7 10.6h2.6a1.3 1.3 0 0 1 1.3 1.3v4.6a1.3 1.3 0 0 1-1.3 1.3h-2.6a1.3 1.3 0 0 1-1.3-1.3v-4.6a1.3 1.3 0 0 1 1.3-1.3z`] },
  },
  cards: {
    off: {
      line: [
        'M9.6 3.2h4.8a1.8 1.8 0 0 1 1.8 1.8v8.4a1.8 1.8 0 0 1-1.8 1.8H9.6a1.8 1.8 0 0 1-1.8-1.8V5a1.8 1.8 0 0 1 1.8-1.8z',
        'M4.99 6.8L4.81 6.85A1.8 1.8 0 0 0 3.54 9.05L6.1 18.61A1.8 1.8 0 0 0 8.3 19.89L12 18.9L15.7 19.89A1.8 1.8 0 0 0 17.9 18.61L20.46 9.05A1.8 1.8 0 0 0 19.19 6.85L19.01 6.8',
      ],
      fill: ['M12 6.9q.51 1.79 2.3 2.3-1.79.51-2.3 2.3-.51-1.79-2.3-2.3 1.79-.51 2.3-2.3z'],
    },
    on: {
      fill: [
        'M9.3 2.4h5.4A2.3 2.3 0 0 1 17 4.7V14a2.3 2.3 0 0 1-2.3 2.3H9.3A2.3 2.3 0 0 1 7 14V4.7a2.3 2.3 0 0 1 2.3-2.3zM12 6.35q.66 2.34 3 3-2.34.66-3 3-.66-2.34-3-3 2.34-.66 3-3z',
        'M5.6 5.7L4.58 5.98A2.5 2.5 0 0 0 2.81 9.04L5.42 18.8A2.5 2.5 0 0 0 8.48 20.56L12 19.62L15.52 20.56A2.5 2.5 0 0 0 18.58 18.8L21.19 9.04A2.5 2.5 0 0 0 19.42 5.98L18.4 5.7V14.2A3.2 3.2 0 0 1 15.2 17.4H8.8A3.2 3.2 0 0 1 5.6 14.2Z',
      ],
    },
  },
  scan: { off: SCAN, on: SCAN },
  booster: {
    off: {
      line: ['M5.3 4l1.34-1.1 1.34 1.1 1.34-1.1 1.34 1.1L12 2.9l1.34 1.1 1.34-1.1 1.34 1.1 1.34-1.1L18.7 4v2.6q-.9 5.4 0 10.8V20l-1.34 1.1-1.34-1.1-1.34 1.1-1.34-1.1L12 21.1 10.66 20l-1.34 1.1-1.34-1.1-1.34 1.1L5.3 20v-2.6q.9-5.4 0-10.8z'],
      fill: ['M12 8.6q.75 2.65 3.4 3.4-2.65.75-3.4 3.4-.75-2.65-3.4-3.4 2.65-.75 3.4-3.4z'],
    },
    on: { fill: ['M4.7 3.7l1.46-1.4 1.46 1.4 1.46-1.4 1.46 1.4L12 2.3l1.46 1.4 1.46-1.4 1.46 1.4 1.46-1.4 1.46 1.4v2.6q-.9 5.7 0 11.4v2.6l-1.46 1.4-1.46-1.4-1.46 1.4-1.46-1.4L12 21.7l-1.46-1.4-1.46 1.4-1.46-1.4-1.46 1.4-1.46-1.4v-2.6q.9-5.7 0-11.4zM12 8q.88 3.12 4 4-3.12.88-4 4-.88-3.12-4-4 3.12-.88 4-4z'] },
  },
  profile: {
    off: {
      line: [
        'M7.8 3h8.4a3.4 3.4 0 0 1 3.4 3.4v11.2a3.4 3.4 0 0 1-3.4 3.4H7.8a3.4 3.4 0 0 1-3.4-3.4V6.4A3.4 3.4 0 0 1 7.8 3z',
        'M14.5 9.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z',
        'M7.7 17.3c.6-2 2.2-3.1 4.3-3.1s3.7 1.1 4.3 3.1',
      ],
    },
    on: { fill: ['M7.7 2.1h8.6a4.2 4.2 0 0 1 4.2 4.2v11.4a4.2 4.2 0 0 1-4.2 4.2H7.7a4.2 4.2 0 0 1-4.2-4.2V6.3a4.2 4.2 0 0 1 4.2-4.2zM15.1 9.3a3.1 3.1 0 1 1-6.2 0 3.1 3.1 0 0 1 6.2 0zM6.9 17.5c.5-2.5 2.5-3.9 5.1-3.9s4.6 1.4 5.1 3.9c.1.6-.3 1.1-.9 1.1H7.8c-.6 0-1-.5-.9-1.1z'] },
  },
};

export const TAB_PILL = { width: 54, height: 30 };

export function TabIcon({ name, color, focused, size = 24 }) {
  const colors = useColors();
  const scan = name === 'scan';
  const ink = scan ? colors.onAccent : color;
  const { line = [], fill = [] } = ICONS[name][focused ? 'on' : 'off'];
  return (
    <View style={[TAB_PILL, { borderRadius: TAB_PILL.height / 2, alignItems: 'center', justifyContent: 'center' }, scan ? { backgroundColor: colors.accent } : focused && { backgroundColor: colors.surfaceAlt }]}>
      <Svg width={size} height={size} viewBox="0 0 24 24">
        {fill.map((d) => <Path key={d} d={d} fill={ink} fillRule="evenodd" />)}
        {line.map((d) => <Path key={d} d={d} fill="none" stroke={ink} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />)}
      </Svg>
    </View>
  );
}
