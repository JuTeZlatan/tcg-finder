import { useState } from 'react';
import { View } from 'react-native';
import { Text } from '../../../../../components/Text';
import { Segmented } from '../../../../../components/ui';
import { useLocalSearchParams } from 'expo-router';
import { themedStyles } from '../../../../../lib/theme';
import { useSettings } from '../../../../../lib/settings';
import { getTcg, dataLang } from '../../../../../api';
import { useGameLang } from '../../../../../lib/cardLang';
import { useAsync } from '../../../../../lib/useAsync';
import { setNameMap } from '../../../../../lib/setNames';
import CardGrid from '../../../../../components/CardGrid';
import { t } from '../../../../../lib/i18n';

export default function SetScreen() {
  const styles = useStyles();
  const { tcg: tcgId, setId, name } = useLocalSearchParams();
  const tcg = getTcg(tcgId);
  const lang = dataLang(tcg, useGameLang(tcgId).cardLang);
  // « Simplifié » : une carte par numéro. « Master set » : chaque version (normale, reverse, foil, motifs, raretés…).
  // « Promos » : promos de l'extension rangées par l'éditeur dans une série à part (coffrets, collections, cartes
  // d'événement de sortie, Weekly Play…), proposées ici ; chacune s'ouvre et s'ajoute depuis sa propre série.
  const { settings } = useSettings();
  const [mode, setMode] = useState(settings.setView === 'master' ? 'master' : 'simple');
  const promos = useAsync(() => (tcg.getRelatedPromos ? tcg.getRelatedPromos(setId, lang) : Promise.resolve([])), [tcg.id, setId, lang]);
  const promoCount = promos.data?.length || 0;
  const wantNames = promoCount > 0 || !name; // écran ouvert sans le nom (lien direct)
  const names = useAsync(() => (wantNames && tcg.getSets ? Promise.resolve(tcg.getSets(lang)).then(setNameMap) : Promise.resolve(null)), [tcg.id, lang, wantNames]);
  const shown = mode === 'promos' && !promoCount ? 'simple' : mode;
  const master = shown === 'master' && !!tcg.getVersions;
  const chips = [
    ['simple', t('Simplifié')],
    ...(tcg.getVersions ? [['master', t('Master set')]] : []),
    ...(promoCount ? [['promos', t('Promos ({0})', { 0: promoCount })]] : []),
  ];
  const promoSets = shown === 'promos' && names.data ? [...new Set(promos.data.map((c) => names.data.get(String(c.setId)) || c.setId))] : [];
  const toggle = chips.length > 1 ? (
    <View style={{ gap: 8 }}>
      <Segmented options={chips} value={shown} onChange={setMode} />
      {shown === 'promos' ? (
        <Text style={styles.hint}>
          {t('Promos de cette extension, numérotées dans leur propre série ({0}) : chacune y reste une carte à part.', { 0: promoSets.join(', ') || '…' })}
        </Text>
      ) : null}
    </View>
  ) : null;
  return (
    <CardGrid
      title={name || names.data?.get(String(setId)) || setId}
      tcg={tcg}
      lang={lang}
      load={() => (shown === 'promos' ? Promise.resolve(promos.data || []) : master ? tcg.getVersions(setId, lang) : tcg.getCards(setId, lang))}
      deps={[tcg.id, setId, lang, shown]}
      setId={setId}
      headerExtra={toggle}
      setNames={shown === 'promos' ? names.data : undefined}
    />
  );
}

const useStyles = themedStyles((colors) => ({
  hint: { color: colors.muted, fontSize: 12, lineHeight: 17 },
}));
