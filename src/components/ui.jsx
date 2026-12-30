// Éléments communs à tous les écrans : boutons, puces, choix en ligne, recherche, panneaux qui montent du bas, lignes.
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, TextInput } from './Text';
import { t } from '../lib/i18n';
import { radius, themedStyles, useColors } from '../lib/theme';

const pressedStyle = { opacity: 0.65 };

// Bouton rond avec une icône ; `glass` : posé sur une illustration (verre sombre, icône blanche dans les deux thèmes).
export function RoundButton({ icon, onPress, label, glass, active, size = 44, badge, style }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [styles.round, { width: size, height: size, borderRadius: size / 2 }, glass && styles.glass, active && styles.roundActive, pressed && pressedStyle, style]}
    >
      <Ionicons name={icon} size={Math.round(size * 0.45)} color={glass ? '#fff' : active ? colors.onAccent : colors.text} />
      {badge ? <Text style={styles.roundBadge}>{badge}</Text> : null}
    </Pressable>
  );
}

// Bouton large. `kind` : 'main' (plein), 'soft' (gris), 'danger'.
export function Button({ icon, label, onPress, kind = 'main', disabled, style }) {
  const styles = useStyles();
  const colors = useColors();
  const color = { main: colors.onAccent, soft: colors.text, danger: colors.danger }[kind];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={({ pressed }) => [styles.button, kind !== 'main' && styles.buttonSoft, disabled && { opacity: 0.45 }, pressed && pressedStyle, style]}
    >
      {icon ? <Ionicons name={icon} size={19} color={color} /> : null}
      <Text style={[styles.buttonText, { color }]} numberOfLines={2}>{label}</Text>
    </Pressable>
  );
}

// `onRemove` : filtre actif, retiré d'un toucher ; `raised` : puce posée sur un cadre gris.
export function Chip({ label, active, onPress, onRemove, raised, children, accessibilityLabel }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={accessibilityLabel} accessibilityState={{ selected: !!active }} style={({ pressed }) => [styles.chip, raised && styles.chipRaised, active && styles.chipActive, pressed && pressedStyle]}>
      {children}
      <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>{label}{onRemove ? '  ✕' : ''}</Text>
    </Pressable>
  );
}

// Puces sur une ligne qui défile jusqu'aux bords de l'écran. `edge` : marge de la page.
export function ChipRow({ children, edge = 16 }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ marginHorizontal: -edge, flexGrow: 0 }} contentContainerStyle={{ gap: 8, paddingHorizontal: edge }}>
      {children}
    </ScrollView>
  );
}

// Choix entre quelques valeurs, sur une ligne. `options` : [[valeur, texte, icône?]] ; `value` : valeur ou liste.
export function Segmented({ options, value, onChange, style }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={[styles.segments, style]}>
      {options.map(([k, label, icon]) => {
        const on = Array.isArray(value) ? value.includes(k) : value === k;
        return (
          <Pressable key={String(k)} onPress={() => onChange(k)} accessibilityRole="button" accessibilityState={{ selected: on }} style={[styles.segment, on && styles.segmentActive]}>
            {icon ? <Ionicons name={icon} size={15} color={on ? colors.onAccent : colors.muted} /> : null}
            <Text style={[styles.segmentText, on && styles.segmentTextActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

// Onglets soulignés. `options` : [[valeur, texte, nombre?]] ; `right` : à droite, sur la même ligne.
export function LineTabs({ options, value, onChange, right, stretch }) {
  const styles = useStyles();
  const { width, fontScale } = useWindowDimensions();
  const below = right && width / fontScale < 385; // petit écran ou texte agrandi : sous les onglets
  return (
    <>
    <View style={styles.lineTabs}>
      {options.map(([k, label, count]) => (
        <Pressable key={String(k)} onPress={() => onChange(k)} accessibilityRole="tab" accessibilityState={{ selected: value === k }} style={[styles.lineTab, stretch && { flex: 1 }, value === k && styles.lineTabActive]}>
          <Text style={[styles.lineTabText, value === k && styles.lineTabTextActive]} numberOfLines={1}>
            {label}{count != null ? <Text style={styles.lineTabCount}>{'  '}{count}</Text> : null}
          </Text>
        </Pressable>
      ))}
      {right && !below ? <View style={styles.lineRight}>{right}</View> : null}
    </View>
    {below ? <View style={styles.lineBelow}>{right}</View> : null}
    </>
  );
}

// Champ de recherche ou de filtre ; `onSubmit` : bouton flèche dès qu'un texte est saisi, sinon croix pour l'effacer.
export function SearchField({ value, onChangeText, onSubmit, placeholder, glass, style, ...props }) {
  const styles = useStyles();
  const colors = useColors();
  const faint = glass ? 'rgba(255,255,255,0.85)' : colors.muted;
  return (
    <View style={[styles.search, glass && styles.searchGlass, style]}>
      <Ionicons name="search" size={18} color={faint} />
      <TextInput
        style={[styles.searchInput, glass && { color: '#fff' }]}
        value={value}
        onChangeText={onChangeText}
        onSubmitEditing={onSubmit}
        returnKeyType={onSubmit ? 'search' : 'done'}
        placeholder={placeholder}
        placeholderTextColor={faint}
        {...props}
      />
      {value ? (
        <Pressable hitSlop={10} onPress={() => onChangeText('')} accessibilityRole="button" accessibilityLabel={t('Effacer')}>
          <Ionicons name="close-circle" size={19} color={faint} />
        </Pressable>
      ) : null}
      {value && onSubmit ? <RoundButton icon="arrow-forward" size={36} active onPress={onSubmit} label={t('Recherche')} /> : null}
    </View>
  );
}

export function Toggle({ value, onChange, label }) {
  const styles = useStyles();
  return (
    <Pressable onPress={() => onChange(!value)} hitSlop={8} accessibilityRole="switch" accessibilityState={{ checked: !!value }} accessibilityLabel={label} style={[styles.toggle, value && styles.toggleOn]}>
      <View style={[styles.knob, value && styles.knobOn]} />
    </Pressable>
  );
}

// Pourcentage de variation, sur fond vert ou rouge.
export function Trend({ value, text, style }) {
  const styles = useStyles();
  return <Text style={[styles.trend, value < 0 && styles.trendDown, style]} numberOfLines={1}>{text}</Text>;
}

// Panneau qui monte du bas de l'écran.
export function Sheet({ visible, onClose, children, scroll, footer }) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <KeyboardAvoidingView style={styles.sheetWrap} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={t('Fermer')} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
          <View style={styles.handle} />
          {scroll ? <ScrollView contentContainerStyle={{ gap: 16, paddingBottom: 6 }} keyboardShouldPersistTaps="handled">{children}</ScrollView> : children}
          {footer}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// Ligne d'une liste de raccourcis ; à mettre dans un <Group>.
export function Row({ icon, label, sub, value, onPress, danger, selected, children }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable onPress={onPress} disabled={!onPress} accessibilityRole={onPress ? 'button' : undefined} accessibilityState={selected != null ? { selected } : undefined} style={({ pressed }) => [styles.row, pressed && pressedStyle]}>
      {icon ? <Ionicons name={icon} size={20} color={danger ? colors.danger : colors.text} /> : null}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={[styles.rowText, danger && { color: colors.danger }]}>{label}</Text>
        {sub ? <Text style={styles.rowSub}>{sub}</Text> : null}
      </View>
      {value != null ? <Text style={styles.rowValue} numberOfLines={1}>{value}</Text> : null}
      {children}
      {selected ? <Ionicons name="checkmark" size={20} color={colors.text} /> : null}
      {onPress && selected == null ? <Ionicons name="chevron-forward" size={17} color={colors.muted} /> : null}
    </Pressable>
  );
}

// Lignes réunies dans un même cadre, séparées par un filet.
export function Group({ children, style }) {
  const styles = useStyles();
  const rows = [children].flat(3).filter(Boolean);
  return (
    <View style={[styles.group, style]}>
      {rows.map((r, i) => <View key={r.key ?? i} style={i ? styles.line : null}>{r}</View>)}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  round: { backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center' },
  roundActive: { backgroundColor: colors.accent },
  roundBadge: {
    position: 'absolute', top: -3, right: -3, minWidth: 18, height: 18, lineHeight: 18, borderRadius: 9, paddingHorizontal: 4, overflow: 'hidden',
    textAlign: 'center', fontSize: 11, fontWeight: '700', color: '#fff', backgroundColor: colors.heart,
  },
  glass: { backgroundColor: 'rgba(20,20,26,0.34)' },
  button: { minHeight: 52, borderRadius: 26, paddingHorizontal: 20, paddingVertical: 8, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, backgroundColor: colors.accent },
  buttonSoft: { backgroundColor: colors.surface },
  buttonText: { fontSize: 15.5, fontWeight: '600', textAlign: 'center', flexShrink: 1 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 38, paddingHorizontal: 15, borderRadius: 19, backgroundColor: colors.surface },
  chipRaised: { backgroundColor: colors.surfaceAlt },
  chipActive: { backgroundColor: colors.accent },
  chipText: { color: colors.text, fontSize: 14, fontWeight: '600' },
  chipTextActive: { color: colors.onAccent },
  segments: { flexDirection: 'row', gap: 3, padding: 4, borderRadius: 23, backgroundColor: colors.surfaceAlt },
  segment: { flex: 1, minHeight: 38, borderRadius: 19, paddingHorizontal: 6, flexDirection: 'row', gap: 6, alignItems: 'center', justifyContent: 'center' },
  segmentActive: { backgroundColor: colors.accent },
  segmentText: { color: colors.muted, fontSize: 14, fontWeight: '600', flexShrink: 1 },
  segmentTextActive: { color: colors.onAccent },
  lineTabs: { flexDirection: 'row', alignItems: 'center', gap: 20, borderBottomWidth: 1, borderBottomColor: colors.border },
  lineTab: { paddingVertical: 10, marginBottom: -1, borderBottomWidth: 2, borderBottomColor: 'transparent', alignItems: 'center' },
  lineBelow: { alignItems: 'flex-end' },
  lineRight: { flex: 1, minWidth: 0, alignItems: 'flex-end' },
  lineTabActive: { borderBottomColor: colors.text },
  lineTabText: { color: colors.muted, fontSize: 15, fontWeight: '600' },
  lineTabTextActive: { color: colors.text },
  lineTabCount: { color: colors.muted, fontSize: 13, fontWeight: '500' },
  search: { height: 48, borderRadius: 24, paddingLeft: 17, paddingRight: 6, flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: colors.surface },
  searchGlass: { backgroundColor: 'rgba(255,255,255,0.2)' },
  searchInput: { flex: 1, color: colors.text, fontSize: 15, fontWeight: '500', paddingVertical: 0, height: 48 },
  toggle: { width: 50, height: 30, borderRadius: 15, padding: 3, backgroundColor: colors.muted },
  toggleOn: { backgroundColor: colors.owned },
  knob: { width: 24, height: 24, borderRadius: 12, backgroundColor: '#fff' },
  knobOn: { alignSelf: 'flex-end' },
  trend: { alignSelf: 'flex-start', overflow: 'hidden', borderRadius: 99, paddingHorizontal: 9, paddingVertical: 3, fontSize: 12.5, fontWeight: '600', color: colors.success, backgroundColor: colors.successSoft },
  trendDown: { color: colors.danger, backgroundColor: colors.dangerSoft },
  sheetWrap: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.backdrop },
  sheet: { backgroundColor: colors.raised, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 20, paddingTop: 10, gap: 14, maxHeight: '88%' },
  handle: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: colors.border },
  group: { backgroundColor: colors.surface, borderRadius: radius, paddingHorizontal: 16 },
  line: { borderTopWidth: 1, borderTopColor: colors.border },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52, paddingVertical: 10 },
  rowText: { color: colors.text, fontSize: 15.5, fontWeight: '600' },
  rowSub: { color: colors.muted, fontSize: 12.5, lineHeight: 17 },
  rowValue: { color: colors.muted, fontSize: 14, maxWidth: 140 },
}));
