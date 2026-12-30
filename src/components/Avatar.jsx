// Avatar rond : photo, icône d'un jeu, sinon initiale du pseudo. `glass` : posé sur une illustration.
import { View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { Image } from './RemoteImage';
import { GAME_ICONS } from '../lib/gameIcons';
import { themedStyles, useColors } from '../lib/theme';

export default function Avatar({ avatar, pseudo, size = 72, glass }) {
  const styles = useStyles();
  const colors = useColors();
  const style = [styles.avatar, { width: size, height: size, borderRadius: size / 2 }, glass && styles.glass];
  if (avatar?.type === 'photo') return <Image source={avatar.uri} style={style} contentFit="cover" />;
  if (avatar?.type === 'game' && GAME_ICONS[avatar.id]) {
    return <Image source={GAME_ICONS[avatar.id]} cachePolicy="memory" style={style} contentFit="contain" />;
  }
  return (
    <View style={style}>
      {pseudo ? <Text style={[styles.initial, { fontSize: size * 0.42 }, glass && { color: '#fff' }]}>{[...pseudo][0].toUpperCase()}</Text>
        : <Ionicons name="person" size={size * 0.46} color={glass ? '#fff' : colors.muted} />}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  avatar: { backgroundColor: colors.surface, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  glass: { backgroundColor: 'rgba(255,255,255,0.22)' },
  initial: { color: colors.text, fontWeight: '700' },
}));
