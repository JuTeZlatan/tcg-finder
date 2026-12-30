import { ActivityIndicator, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Text } from './Text';
import { Button } from './ui';
import { errorText } from '../lib/errors';
import { t } from '../lib/i18n';
import { radius, themedStyles, useColors } from '../lib/theme';

export function Loading({ text }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.row}>
      <ActivityIndicator color={colors.accent} />
      <Text style={styles.muted}>{text ?? t('Chargement…')}</Text>
    </View>
  );
}

export function ErrorView({ error, onRetry }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.error}>
      <View style={styles.errorRow}>
        <Ionicons name="cloud-offline-outline" size={20} color={colors.danger} />
        <Text style={styles.errorText}>{t('Impossible de charger les données : {error}', { error: errorText(error) })}</Text>
      </View>
      {onRetry ? <Button label={t('Réessayer')} icon="refresh" onPress={onRetry} /> : null}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 16 },
  muted: { color: colors.muted },
  error: { backgroundColor: colors.dangerSoft, borderRadius: radius, padding: 16, gap: 14 },
  errorRow: { flexDirection: 'row', gap: 10 },
  errorText: { flex: 1, color: colors.text, lineHeight: 20 },
}));
