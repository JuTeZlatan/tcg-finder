import { View } from 'react-native';
import { Text } from './Text';
import LangFlags from './LangFlags';
import { CARD_LANGS, LANG_NAMES, useGameLang } from '../lib/cardLang';
import { t } from '../lib/i18n';
import { themedStyles } from '../lib/theme';

// `langs` : langues proposées (dans l'écran d'un jeu, seulement celles qui existent pour ce jeu) ; par défaut toutes.
// Si la langue choisie n'y est pas, c'est la langue réellement affichée (`shown`, l'anglais) qui est mise en avant.
// `tcgId` : la langue choisie ne vaut que pour ce jeu (le réglage de base ne change pas).
export default function LangToggle({ tcgId, note, langs = CARD_LANGS, shown }) {
  const styles = useStyles();
  const { cardLang, setCardLang } = useGameLang(tcgId);
  const active = langs.includes(cardLang) ? cardLang : shown;
  return (
    <View style={{ gap: 6 }}>
      <View style={styles.row}>
        <LangFlags langs={langs} value={active} onChange={setCardLang} />
        {langs.length < 7 ? <Text style={styles.name} numberOfLines={1}>{t(LANG_NAMES[active] || active)}</Text> : null}
      </View>
      {note ? <Text style={styles.note}>{t(note)}</Text> : null}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  name: { flex: 1, color: colors.muted, fontSize: 13.5, fontWeight: '600', textAlign: 'right' },
  note: { color: colors.muted, fontSize: 12, lineHeight: 16 },
}));
