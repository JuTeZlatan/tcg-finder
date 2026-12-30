// Réglages : prix, devise, scan, langue des cartes, affichage des extensions.
import { ScrollView, View } from 'react-native';
import { Text } from '../../../components/Text';
import { Chip, Group, Segmented, Toggle } from '../../../components/ui';
import { useSettings } from '../../../lib/settings';
import { useCollection } from '../../../lib/collection';
import { CARD_LANGS, LANG_ENDONYMS, useCardLang } from '../../../lib/cardLang';
import { scanFeedback } from '../../../lib/scanFeedback';
import { CURRENCIES, PRICE_SOURCES, sourceKeys, toggleSource } from '../../../lib/prices';
import { t } from '../../../lib/i18n';
import { themedStyles } from '../../../lib/theme';

export default function SettingsScreen() {
  const styles = useStyles();
  const { settings, update } = useSettings();
  const { cardLang, setCardLang } = useCardLang();
  const { refreshPrices } = useCollection();
  const sources = sourceKeys(settings.priceSource);
  const setSource = (k) => {
    const next = toggleSource(settings.priceSource, k);
    if (next === sources.join(',')) return; // dernier site retenu
    update({ priceSource: next });
    refreshPrices({ recompute: true }); // valeur de la collection recalculée avec la nouvelle source
  };
  const line = (label, value, onChange) => (
    <View style={styles.line}>
      <Text style={styles.lineText}>{label}</Text>
      <Toggle label={label} value={value} onChange={onChange} />
    </View>
  );

  return (
    <ScrollView contentContainerStyle={styles.page}>
      <Section title={t('Prix')}>
        {/* Site(s) de prix : toute l'appli suit ce choix (fiches, moyennes, valeur de la collection). */}
        <Text style={styles.label}>{t('Source des prix')}</Text>
        <Segmented options={Object.entries(PRICE_SOURCES).map(([k, label]) => [k, t(label)])} value={sources} onChange={setSource} />
        <Text style={styles.hint}>{t('Touche un site pour l’ajouter ou l’enlever ; avec plusieurs sites, le prix est leur moyenne.')}</Text>
        <Text style={styles.label}>{t('Devise')}</Text>
        <Segmented options={Object.entries(CURRENCIES).map(([k, label]) => [k, t(label)])} value={settings.currency || 'EUR'} onChange={(currency) => update({ currency })} />
      </Section>

      <Section title={t('Scan')}>
        {/* Son et vibration selon la valeur de la carte scannée (moins de 1 €, 1 à 10 €, 10 € et plus). */}
        <Group>
          {line(t('Son à chaque carte scannée'), settings.scanSound !== false, (on) => { update({ scanSound: on }); if (on) scanFeedback(12, { sound: true, vibrate: false }); })}
          {line(t('Vibration à chaque carte scannée'), settings.scanVibrate !== false, (on) => { update({ scanVibrate: on }); if (on) scanFeedback(12, { sound: false, vibrate: true }); })}
        </Group>
      </Section>

      <Section title={t('Cartes')}>
        <Text style={styles.label}>{t('Langue des cartes')}</Text>
        <View style={styles.wrap}>
          {CARD_LANGS.map((l) => <Chip key={l} label={LANG_ENDONYMS[l]} active={cardLang === l} onPress={() => setCardLang(l)} />)}
        </View>
        <Text style={styles.label}>{t('Affichage des extensions')}</Text>
        <Segmented options={[['simple', t('Simplifié')], ['master', t('Master set')]]} value={settings.setView === 'master' ? 'master' : 'simple'} onChange={(setView) => update({ setView })} />
      </Section>
    </ScrollView>
  );
}

function Section({ title, children }) {
  const styles = useStyles();
  return (
    <View style={{ gap: 10 }}>
      <Text style={styles.title}>{title}</Text>
      {children}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  page: { padding: 16, paddingTop: 4, paddingBottom: 32, gap: 26 },
  title: { color: colors.text, fontSize: 19, fontWeight: '700', letterSpacing: -0.4 },
  label: { color: colors.muted, fontSize: 13.5, fontWeight: '600', marginTop: 2 },
  hint: { color: colors.muted, fontSize: 12.5, lineHeight: 17 },
  line: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8 },
  lineText: { flex: 1, color: colors.text, fontSize: 15.5, fontWeight: '600' },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
}));
