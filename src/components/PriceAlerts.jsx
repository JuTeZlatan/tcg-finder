// Fiche d'une carte : ses alertes de prix (src/lib/priceAlerts.js) et la création d'une nouvelle alerte.
// Quatre règles : sous un montant, au-dessus d'un montant, baisse de N %, hausse de N %, avec des valeurs proposées
// d'après le prix actuel. Une alerte suit la version affichée (normale, foil…) et la langue de collection.
import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { Text, TextInput } from './Text';
import { Button, RoundButton } from './ui';
import { router } from 'expo-router';
import { ALERT_KINDS, distanceOf, isPercentKind, ruleText, useAlerts } from '../lib/priceAlerts';
import { askNotificationPermission } from '../lib/notifications';
import { CURRENCY_SYMBOLS, formatPrice, fromStoredEur, getDisplayCurrency, toStoredEur } from '../lib/prices';
import { locale, t } from '../lib/i18n';
import { radius, themedStyles, useColors } from '../lib/theme';

const KIND_LABELS = { below: 'Passe sous', above: 'Passe au-dessus', drop: 'Baisse de', rise: 'Hausse de' };
const PERCENTS = [10, 20, 30, 50];
// Montants proposés : écart au prix actuel (−10 % … pour « sous », +10 % … pour « au-dessus »).
const STEPS = { below: [-0.1, -0.2, -0.3], above: [0.1, 0.25, 0.5] };
const round = (v) => (v >= 10 ? Math.round(v) : Math.round(v * 100) / 100);

export default function PriceAlerts({ tcgId, lang, setId, card, finish, finishName, unitPrice }) {
  const styles = useStyles();
  const colors = useColors();
  const { forCard, add, setPaused, remove } = useAlerts();
  const mine = forCard(tcgId, lang, card.id, finish);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('below');
  const [text, setText] = useState('');

  const percent = isPercentKind(kind);
  const presets = percent
    ? PERCENTS.map((p) => ({ label: `${p} %`, value: String(p) }))
    : unitPrice ? STEPS[kind].map((s) => {
      const v = round(fromStoredEur(unitPrice * (1 + s)));
      return { label: `${String(v).replace('.', ',')} ${CURRENCY_SYMBOLS[getDisplayCurrency()]}`, value: String(v).replace('.', ',') };
    }) : [];

  const create = () => {
    const v = parseFloat(text.replace(',', '.'));
    if (!Number.isFinite(v) || v <= 0 || (percent && v >= 100 && kind === 'drop')) return;
    add({
      tcg: tcgId, lang, cardId: card.id, setId: setId ?? null, finish: finish ?? null, finishName: finishName ?? null,
      name: card.name, image: card.image ?? null, number: card.number ?? null,
      kind, value: percent ? v : toStoredEur(v), price: unitPrice ?? null,
    });
    askNotificationPermission();
    setOpen(false);
    setText('');
  };

  return (
    <View style={styles.box}>
      <View style={styles.head}>
        <Text style={styles.title}>{t('Alertes de prix')}</Text>
        <Pressable onPress={() => router.push('/collection/alerts')} hitSlop={8}>
          <Text style={styles.link}>{t('Toutes')}</Text>
        </Pressable>
      </View>

      {mine.map((a) => {
        const distance = distanceOf({ ...a, price: unitPrice ?? a.price });
        return (
          <View key={a.id} style={[styles.alert, a.paused && { opacity: 0.55 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rule}>{ruleText(a)}{a.finishName ? ` · ${a.finishName}` : ''}</Text>
              <Text style={[styles.status, a.triggered && !a.paused && { color: colors.success }]}>
                {a.paused ? t('En pause')
                  : a.triggered || distance === 0 ? t('Seuil atteint')
                    : distance != null ? t('Encore {pct} avant l’alerte', { pct: `${(distance * 100).toLocaleString(locale(), { maximumFractionDigits: 0 })} %` })
                      : t('En attente du prix')}
              </Text>
            </View>
            <RoundButton size={38} style={styles.small} icon={a.paused ? 'play' : 'pause'} onPress={() => setPaused(a.id, !a.paused)} label={a.paused ? t('Réactiver') : t('Mettre en pause')} />
            <RoundButton size={38} style={styles.small} icon="trash-outline" onPress={() => remove(a.id)} label={t('Supprimer')} />
          </View>
        );
      })}

      {open ? (
        <View style={styles.form}>
          <View style={styles.chips}>
            {ALERT_KINDS.map((k) => (
              <Pressable key={k} onPress={() => { setKind(k); setText(''); }} accessibilityRole="button" accessibilityState={{ selected: kind === k }} style={[styles.kind, kind === k && styles.kindActive]}>
                <Text style={[styles.kindText, kind === k && styles.kindTextActive]}>{t(KIND_LABELS[k])}</Text>
              </Pressable>
            ))}
          </View>
          <View style={styles.row}>
            <TextInput
              style={styles.input}
              value={text}
              onChangeText={setText}
              onSubmitEditing={create}
              keyboardType="decimal-pad"
              placeholder={percent ? '20' : unitPrice ? String(round(fromStoredEur(unitPrice))).replace('.', ',') : '—'}
              placeholderTextColor={colors.muted}
              autoFocus
            />
            <Text style={styles.unit}>{percent ? '%' : CURRENCY_SYMBOLS[getDisplayCurrency()]}</Text>
          </View>
          {presets.length ? (
            <View style={styles.chips}>
              {presets.map((p) => (
                <Pressable key={p.label} onPress={() => setText(p.value)} style={[styles.kind, text === p.value && styles.kindActive]}>
                  <Text style={[styles.kindText, text === p.value && styles.kindTextActive]}>{p.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
          <Text style={styles.hint}>
            {unitPrice != null ? `${t('Prix actuel : {price}', { price: formatPrice(unitPrice, 'EUR') })} · ` : ''}
            {percent
              ? t('Par rapport au prix d’aujourd’hui, puis à chaque alerte envoyée.')
              : t('Une notification te prévient dès que le seuil est franchi, même appli fermée.')}
          </Text>
          <View style={styles.row}>
            <Button kind="soft" label={t('Annuler')} onPress={() => setOpen(false)} style={[styles.half, styles.small]} />
            <Button label={t('Créer l’alerte')} onPress={create} style={styles.half} />
          </View>
        </View>
      ) : (
        <Button kind="soft" icon="add" label={mine.length ? t('Ajouter une autre alerte') : t('Créer une alerte de prix')} onPress={() => setOpen(true)} style={styles.small} />
      )}
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  box: { backgroundColor: colors.surface, borderRadius: radius, padding: 16, gap: 13 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  title: { color: colors.text, fontWeight: '700', fontSize: 17, letterSpacing: -0.3, flex: 1 },
  link: { color: colors.muted, fontWeight: '600', fontSize: 14 },
  alert: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  rule: { color: colors.text, fontWeight: '600', fontSize: 15 },
  status: { color: colors.muted, fontSize: 12.5, marginTop: 2 },
  small: { backgroundColor: colors.surfaceAlt }, // boutons posés sur le cadre gris
  form: { gap: 13 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  kind: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 19, backgroundColor: colors.surfaceAlt },
  kindActive: { backgroundColor: colors.accent },
  kindText: { color: colors.text, fontWeight: '600', fontSize: 14 },
  kindTextActive: { color: colors.onAccent },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  input: { flex: 1, backgroundColor: colors.surfaceAlt, color: colors.text, borderRadius: 14, paddingHorizontal: 14, paddingVertical: 11, textAlign: 'right', fontSize: 18, fontWeight: '600' },
  unit: { color: colors.text, fontSize: 18, fontWeight: '600', minWidth: 18 },
  hint: { color: colors.muted, fontSize: 12.5, lineHeight: 17 },
  half: { flex: 1, paddingHorizontal: 10 },
}));
