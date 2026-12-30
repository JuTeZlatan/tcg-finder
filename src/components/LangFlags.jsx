// Langue des cartes : un drapeau rond par langue, sur une ligne. `glass` : posés sur une illustration.
import { Pressable, View } from 'react-native';
import { Text } from './Text';
import { LANG_NAMES } from '../lib/cardLang';
import { t } from '../lib/i18n';
import { themedStyles } from '../lib/theme';

const FLAGS = { fr: '🇫🇷', en: '🇬🇧', de: '🇩🇪', it: '🇮🇹', es: '🇪🇸', ja: '🇯🇵', zh: '🇨🇳', ko: '🇰🇷' };

export default function LangFlags({ langs, value, onChange, glass, style }) {
  const styles = useStyles();
  return (
    <View style={[styles.row, style]}>
      {langs.map((l) => (
        <Pressable
          key={l}
          onPress={() => onChange(l)}
          hitSlop={4}
          accessibilityRole="button"
          accessibilityLabel={t(LANG_NAMES[l])}
          accessibilityState={{ selected: value === l }}
          style={[styles.flag, glass && styles.glass, value === l && styles.active, value === l && glass && { borderColor: '#fff' }]}
        >
          <Text style={styles.emoji}>{FLAGS[l]}</Text>
        </Pressable>
      ))}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  row: { flexDirection: 'row', gap: 6 },
  flag: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface, borderWidth: 2.5, borderColor: 'transparent' },
  glass: { backgroundColor: 'rgba(255,255,255,0.2)' },
  active: { borderColor: colors.text },
  emoji: { fontSize: 18, lineHeight: 24 },
}));
