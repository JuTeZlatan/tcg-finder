// Conditions d'utilisation ou politique de confidentialité, dans la langue de l'appli (texte : src/legal/content.js).
// Affiché dans le menu « Profil » et depuis l'écran d'accueil ; la même page est publiée en ligne (lien en bas).
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LEGAL_CONTACT, LEGAL_UPDATED, legalDoc } from '../legal/content';
import { colors, radius } from '../lib/theme';
import { getAppLang, locale, t } from '../lib/i18n';

const DATA_URL = process.env.EXPO_PUBLIC_DATA_URL;
export const legalUrl = (doc, lang = getAppLang()) => (DATA_URL ? `${DATA_URL}/legal/${doc}.html?lang=${lang}` : null);

// Paragraphe dont l'adresse de contact est touchable (ouvre la messagerie).
function Paragraph({ text }) {
  const parts = text.split(LEGAL_CONTACT);
  return (
    <Text style={styles.p}>
      {parts.map((part, i) => (
        <Text key={i}>
          {part}
          {i < parts.length - 1 ? (
            <Text style={styles.link} onPress={() => Linking.openURL(`mailto:${LEGAL_CONTACT}`)}>{LEGAL_CONTACT}</Text>
          ) : null}
        </Text>
      ))}
    </Text>
  );
}

export default function LegalDocument({ doc, showTitle = true }) {
  const { title, sections } = legalDoc(doc, getAppLang());
  const date = new Date(`${LEGAL_UPDATED}T12:00:00Z`).toLocaleDateString(locale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  const url = legalUrl(doc);
  return (
    <View style={{ gap: 14 }}>
      {showTitle ? <Text style={styles.title}>{title}</Text> : null}
      <Text style={styles.updated}>{t('Dernière mise à jour : {date}', { date })}</Text>
      {sections.map(([heading, paragraphs]) => (
        <View key={heading} style={styles.section}>
          <Text style={styles.h}>{heading}</Text>
          {paragraphs.map((p, i) => <Paragraph key={i} text={p} />)}
        </View>
      ))}
      {url ? (
        <Pressable style={styles.web} onPress={() => Linking.openURL(url)}>
          <Ionicons name="open-outline" size={16} color={colors.accent} />
          <Text style={styles.webText}>{t('Voir la version en ligne')}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  title: { color: colors.text, fontSize: 22, fontWeight: '800' },
  updated: { color: colors.muted, fontSize: 13 },
  section: { gap: 6, padding: 14, borderRadius: radius, backgroundColor: colors.surface },
  h: { color: colors.text, fontSize: 16, fontWeight: '700' },
  p: { color: colors.muted, fontSize: 14.5, lineHeight: 21 },
  link: { color: colors.accent, fontWeight: '600' },
  web: { flexDirection: 'row', alignItems: 'center', gap: 8, alignSelf: 'center', paddingVertical: 8 },
  webText: { color: colors.accent, fontSize: 14.5, fontWeight: '600' },
});
