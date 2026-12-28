// Briques visuelles de la collection : chiffres clés, barres, graphique, bouton d'ajout rapide, bloc de la fiche.
import { useCallback, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getTcg, dataLang } from '../api';
import { useCollection, itemKey, ownedQty } from '../lib/collection';
import { CURRENCY_SYMBOLS, averagePrice, formatPrice, fromStoredEur, getDisplayCurrency, getUsdToEur, toStoredEur } from '../lib/prices';
import { baseFinish, defaultFinish, finishLabel, finishesOf, isThinPrice, ownedVersions, storedFinish } from '../lib/finishes';
import { copiesOfVersion } from '../lib/masterSet';
import { useAsync } from '../lib/useAsync';
import { colors, radius } from '../lib/theme';
import { useSettings } from '../lib/settings';
import { locale, t } from '../lib/i18n';
import { LANG_NAMES } from '../lib/cardLang';
import { ValueCurve } from './PriceHistory';

// Badge de langue posé sur l'image d'une carte de la collection (chaque langue est un exemplaire distinct).
export function LangBadge({ lang }) {
  if (!lang) return null;
  return <Text style={styles.langOnImage}>{String(lang).toUpperCase()}</Text>;
}

// `onPress` : tuile touchable (ex. carte la plus chère → sa fiche).
export function StatTile({ label, value, sub, accent, onPress }) {
  const content = (
    <>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, accent && { color: accent }]} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {sub ? <Text style={styles.statSub}>{sub}</Text> : null}
    </>
  );
  return onPress
    ? <Pressable style={({ pressed }) => [styles.stat, pressed && { opacity: 0.7 }]} onPress={onPress}>{content}</Pressable>
    : <View style={styles.stat}>{content}</View>;
}

export function ProgressBar({ value, color = colors.accent, height = 6 }) {
  return (
    <View style={[styles.track, { height }]}>
      <View style={[styles.fill, { width: `${Math.round(Math.min(1, Math.max(0, value)) * 100)}%`, backgroundColor: color, height }]} />
    </View>
  );
}

// Évolution de la valeur totale (un point par jour, sur un an) : même courbe que le prix d'une carte, à parcourir au
// doigt, avec les variations sur 7 j, 30 j, 90 j, 1 an et depuis le début.
export function ValueChart({ history }) {
  useSettings(); // réaffiche les prix quand la devise (ou le taux du jour) change
  if (history.length < 2) {
    return <Text style={styles.chartEmpty}>{t('L’évolution de la valeur s’affichera ici au fil des jours.')}</Text>;
  }
  return (
    <View style={{ gap: 10 }}>
      <Text style={styles.chartTitle}>{t('Évolution')}</Text>
      <ValueCurve values={history} />
    </View>
  );
}

// Fenêtre « Quelle version ? » à l'ajout d'une carte qui existe en plusieurs versions (normale, foil, reverse,
// 1re édition…) : une ligne par version avec son prix moyen, la valeur en collection en dépend.
function FinishChooser({ request, onClose }) {
  useSettings(); // réaffiche les prix quand la devise (ou le taux du jour) change
  const fx = useAsync(() => getUsdToEur(), []);
  if (!request) return null;
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.sheetWrap}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheet}>
        <Text style={styles.sheetTitle}>{t('Quelle version as-tu ?')}</Text>
        <Text style={styles.sheetSub} numberOfLines={2}>{request.title} · {t('le prix dépend de la version')}</Text>
        {finishesOf(request.prices).map((f) => {
          const stored = storedFinish(request.prices, f);
          const avg = fx.data ? averagePrice(request.prices, fx.data, { finish: stored }) : null;
          return (
            <Pressable
              key={f}
              style={({ pressed }) => [styles.sheetRow, pressed && { opacity: 0.7 }]}
              onPress={() => {
                onClose();
                request.onPick(stored, avg ? Math.round(avg.value * 100) / 100 : null, stored ? finishLabel(request.prices, f) : null);
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={styles.sheetRowText}>{finishLabel(request.prices, f)}</Text>
                {isThinPrice(request.prices, f) ? <Text style={styles.sheetRowNote}>{t('Peu de ventes : prix indicatif')}</Text> : null}
              </View>
              <Text style={styles.sheetRowPrice}>{avg ? formatPrice(avg.value, 'EUR') : '—'}</Text>
            </Pressable>
          );
        })}
        <Pressable style={styles.sheetCancel} onPress={onClose}>
          <Text style={styles.sheetCancelText}>{t('Annuler')}</Text>
        </Pressable>
        </View>
      </View>
    </Modal>
  );
}

// `ask(titre, prix, onPick)` : demande la version si la carte en a plusieurs, sinon ajoute directement
// (onPick(null, null)). `chooser` est la fenêtre à afficher dans l'écran.
export function useFinishChoice() {
  const [request, setRequest] = useState(null);
  const ask = useCallback((title, prices, onPick) => {
    if (finishesOf(prices).length < 2) onPick(null, null);
    else setRequest({ title, prices, onPick });
  }, []);
  const chooser = <FinishChooser request={request} onClose={() => setRequest(null)} />;
  return { ask, chooser };
}

// Bouton « + » sur une vignette de carte (recherche, extension) avec la quantité déjà possédée.
// La fiche est chargée pour connaître ses versions : s'il y en a plusieurs, on demande laquelle.
// `version` ({ finish, label }) : vignette d'une version précise (master set), ajoutée directement.
export function QuickAdd({ tcgId, lang, setId, card, version = null }) {
  const { items, add } = useCollection();
  const { ask, chooser } = useFinishChoice();
  const [busy, setBusy] = useState(false);
  const qty = version
    ? copiesOfVersion(card, items.filter((i) => i.tcg === tcgId && i.cardId === card.id && i.lang === lang)).reduce((n, i) => n + i.qty, 0)
    : ownedQty(items, tcgId, card.id, lang);
  const ownSetId = setId ?? card.setId ?? null;
  const onPress = async () => {
    const addWith = (finish, price, label) => add(tcgId, lang, ownSetId, { ...card, finish, finishName: label, price: price ?? card.price }, 1);
    if (version) return addWith(version.finish ?? null, null, version.finish ? version.label : null);
    const tcg = getTcg(tcgId);
    setBusy(true);
    const full = await (tcg.getCard.fresh || tcg.getCard)(card.id, ownSetId, dataLang(tcg, lang)).catch(() => null); // prix à jour
    setBusy(false);
    if (full) ask(card.name, full.prices, addWith);
    else addWith(null, null);
  };
  return (
    <>
      <Pressable
        hitSlop={8}
        disabled={busy}
        onPress={onPress}
        style={({ pressed }) => [styles.quick, qty > 0 && styles.quickOwned, pressed && { transform: [{ scale: 0.9 }] }]}
        accessibilityLabel={t('Ajouter {0} à ma collection', { 0: card.name })}
      >
        {busy ? <ActivityIndicator size="small" color="#1A1A1A" />
          : qty > 0 ? <Text style={styles.quickText}>{t('×')}{qty}</Text> : <Ionicons name="add" size={18} color="#1A1A1A" />}
      </Pressable>
      {chooser}
    </>
  );
}

// Choix de la version d'une carte (normale, foil, reverse…) quand il en existe plusieurs.
// `prices` : lignes de prix de la carte ; `ownedFinishes` : versions déjà en collection (marquées d'un point).
// `extra` ([{ finish, label }]) : versions possédées que plus aucun site ne vend aujourd'hui, toujours proposées.
export function FinishPicker({ prices, value, onChange, ownedFinishes = [], extra = [] }) {
  const sold = finishesOf(prices);
  if (sold.length < 2 && !extra.length) return null;
  const main = sold.length ? defaultFinish(sold) : baseFinish(prices) || 'normal';
  const finishes = [...(sold.length ? sold : [main]), ...extra.map((e) => e.finish)];
  const current = value || main;
  return (
    <View style={styles.finishBox}>
      <Text style={styles.editorLabel}>{t('Version')}</Text>
      <View style={styles.finishRow}>
        {finishes.map((f) => (
          <Pressable key={f} onPress={() => onChange(f)} style={[styles.finishChip, current === f && styles.finishChipActive]}>
            <Text style={[styles.finishText, current === f && styles.finishTextActive]}>
              {extra.find((e) => e.finish === f)?.label || finishLabel(prices, f)}{ownedFinishes.includes(f) ? ' •' : ''}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}

// Fenêtre de choix de la langue de l'exemplaire (badge de langue du bloc « Ma collection »).
function LangChooser({ langs, value, onPick, onClose }) {
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.sheetWrap}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View style={styles.sheet}>
          <Text style={styles.sheetTitle}>{t('Langue de ta carte')}</Text>
          {langs.map((l) => (
            <Pressable
              key={l}
              style={({ pressed }) => [styles.sheetRow, l === value && styles.sheetRowActive, pressed && { opacity: 0.7 }]}
              onPress={() => { onClose(); onPick(l); }}
            >
              <Text style={styles.sheetRowText}>{t(LANG_NAMES[l] || l)}</Text>
              <Text style={styles.sheetRowPrice}>{l.toUpperCase()}</Text>
            </Pressable>
          ))}
          <Pressable style={styles.sheetCancel} onPress={onClose}>
            <Text style={styles.sheetCancelText}>{t('Annuler')}</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  );
}

// Cadre « Ma collection » d'une fiche (badges : version et langue de l'exemplaire).
export function CollectionBox({ badges = null, children }) {
  return (
    <View style={styles.editor}>
      <View style={styles.editorHead}>
        <Ionicons name="albums" size={18} color={colors.accent} />
        <Text style={styles.editorTitle}>{t('Ma collection')}</Text>
        {badges}
      </View>
      {children}
    </View>
  );
}

// Exemplaires possédés : quantité, valeur, prix d'achat, plus-value et date d'ajout (cartes des jeux et cartes Hobby).
// `unit` : prix actuel à l'unité (€) ; `missing` : version que plus aucun site ne vend ; `onRemove` : dernier exemplaire
// retiré (demande de confirmation), sinon retiré tout de suite.
export function OwnedCopies({ item, unit, missing = false, onRemove }) {
  const { setQty, setPurchase } = useCollection();
  // Prix d'achat enregistré en euros, saisi et affiché dans la devise choisie.
  const fmtPurchase = (v) => (v != null ? String(fromStoredEur(v)).replace('.', ',') : '');
  const [purchase, setPurchaseText] = useState(fmtPurchase(item.purchase));
  // Prix d'achat modifié ailleurs (autre écran) : on resynchronise le champ.
  const [syncedPurchase, setSyncedPurchase] = useState(item.purchase);
  if (item.purchase !== syncedPurchase) {
    setSyncedPurchase(item.purchase);
    setPurchaseText(fmtPurchase(item.purchase));
  }
  const savePurchase = () => {
    const v = parseFloat(purchase.replace(',', '.'));
    setPurchase(item.key, Number.isFinite(v) && v >= 0 ? toStoredEur(v) : null);
  };
  return (
    <>
      <View style={styles.qtyRow}>
        <Text style={styles.editorLabel}>{t('Quantité')}</Text>
        <View style={styles.stepper}>
          <Pressable style={styles.stepBtn} onPress={() => (item.qty === 1 && onRemove ? onRemove() : setQty(item.key, item.qty - 1))} hitSlop={6}>
            <Ionicons name={item.qty === 1 ? 'trash-outline' : 'remove'} size={18} color={colors.text} />
          </Pressable>
          <Text style={styles.qty}>{item.qty}</Text>
          <Pressable style={styles.stepBtn} onPress={() => setQty(item.key, item.qty + 1)} hitSlop={6}>
            <Ionicons name="add" size={18} color={colors.text} />
          </Pressable>
        </View>
      </View>
      <View style={styles.qtyRow}>
        <Text style={styles.editorLabel}>{t('Valeur de mes exemplaires')}</Text>
        <Text style={styles.editorValue}>{unit != null ? formatPrice(unit * item.qty, 'EUR') : '—'}</Text>
      </View>
      <View style={styles.qtyRow}>
        <Text style={styles.editorLabel}>{t('Prix d’achat (par carte)')}</Text>
        <View style={styles.purchaseBox}>
          <TextInput
            style={styles.purchaseInput}
            value={purchase}
            onChangeText={setPurchaseText}
            onEndEditing={savePurchase}
            onSubmitEditing={savePurchase}
            keyboardType="decimal-pad"
            placeholder="—"
            placeholderTextColor={colors.muted}
          />
          <Text style={styles.editorLabel}>{CURRENCY_SYMBOLS[getDisplayCurrency()]}</Text>
        </View>
      </View>
      {missing ? <Text style={styles.editorHint}>{t('Aucun site ne vend cette version aujourd’hui : dernier prix connu.')}</Text> : null}
      {item.purchase != null && unit != null ? (
        <Text style={[styles.gain, { color: unit >= item.purchase ? colors.success : colors.danger }]}>
          {unit >= item.purchase ? t('Plus-value') : t('Moins-value')} : {formatPrice((unit - item.purchase) * item.qty, 'EUR')}
        </Text>
      ) : null}
      <Text style={styles.editorHint}>{t('Ajoutée le {date}', { date: new Date(item.addedAt).toLocaleDateString(locale()) })}</Text>
    </>
  );
}

// Bloc « Ma collection » de la fiche d'une carte (`finish` : version choisie, null = version de référence).
// À l'ajout, la version est demandée ; `onFinishChosen` reporte le choix sur la fiche.
// `langs` / `onLangChange` : le badge de langue se touche pour choisir la langue de l'exemplaire.
export function CollectionEditor({ tcgId, lang, setId, card, unitPrice, finish = null, onFinishChosen, langs = [], onLangChange }) {
  const [pickLang, setPickLang] = useState(false);
  useSettings(); // réaffiche les prix quand la devise (ou le taux du jour) change
  const { items, add } = useCollection();
  const { ask, chooser } = useFinishChoice();
  // Exemplaire de la version affichée, même enregistré quand les sites la nommaient autrement (voir currentFinish).
  const copies = ownedVersions(card.prices, items.filter((i) => i.tcg === tcgId && i.lang === lang && i.cardId === card.id && !i.grading))
    .filter((r) => (r.finish ?? null) === (finish ?? null));
  const { item, missing } =
    copies.find((r) => r.item.key === itemKey(tcgId, lang, setId ?? card.setId ?? null, card.id, finish)) ||
    copies.find((r) => !setId || !r.item.setId || r.item.setId === setId) || copies[0] || {};
  // Version plus cotée aujourd'hui : dernier prix connu de l'exemplaire.
  const unit = unitPrice ?? (missing ? item.price : null);
  const otherLangs = items.filter((i) => i.tcg === tcgId && i.cardId === card.id && i.lang !== lang);

  const summary = { id: card.id, name: card.name, number: card.number, image: card.image, setName: card.setName, price: unitPrice, finish };

  const badges = (
      <>
        {finish ? <Text style={styles.langBadge} numberOfLines={1}>{(missing && item.finishName) || finishLabel(card.prices, finish)}</Text> : null}
        {onLangChange && langs.length > 1 ? (
          <Pressable
            hitSlop={8}
            onPress={() => setPickLang(true)}
            style={({ pressed }) => [styles.langButton, pressed && { opacity: 0.7 }]}
            accessibilityLabel={t('Changer la langue')}
          >
            <Text style={styles.langButtonText}>{lang.toUpperCase()}</Text>
            <Ionicons name="chevron-down" size={14} color={colors.accent} />
          </Pressable>
        ) : (
          <Text style={styles.langBadge}>{lang.toUpperCase()}</Text>
        )}
      </>
  );
  return (
    <CollectionBox badges={badges}>
      {chooser}
      {pickLang ? <LangChooser langs={langs} value={lang} onPick={onLangChange} onClose={() => setPickLang(false)} /> : null}
      {!item ? (
        <Pressable
          style={styles.addButton}
          onPress={() => ask(card.name, card.prices || [], (chosen, price, label) => {
            add(tcgId, lang, setId ?? card.setId ?? null, { ...summary, finish: chosen, finishName: label, price: price ?? unitPrice }, 1);
            onFinishChosen?.(chosen);
          })}
        >
          <Ionicons name="add-circle" size={20} color="#1A1A1A" />
          <Text style={styles.addButtonText}>{t('Ajouter à ma collection')}</Text>
        </Pressable>
      ) : (
        <OwnedCopies key={item.key} item={item} unit={unit} missing={missing} />
      )}
      {otherLangs.length ? (
        <Text style={styles.editorHint}>
          {t('Tu as aussi : {list}.', { list: otherLangs.map((i) => `${i.qty} × ${i.lang.toUpperCase()}`).join(', ') })}
        </Text>
      ) : null}
    </CollectionBox>
  );
}

const styles = StyleSheet.create({
  stat: { flex: 1, minWidth: 100, backgroundColor: colors.surface, borderRadius: radius, padding: 12, gap: 2 },
  statLabel: { color: colors.muted, fontSize: 12 },
  statValue: { color: colors.text, fontSize: 20, fontWeight: '800' },
  statSub: { color: colors.muted, fontSize: 11 },
  track: { backgroundColor: colors.border, borderRadius: 999, overflow: 'hidden', width: '100%' },
  fill: { borderRadius: 999 },
  chartEmpty: { color: colors.muted, fontSize: 13 },
  chartTitle: { color: colors.text, fontWeight: '700', fontSize: 15 },
  quick: {
    position: 'absolute', top: 6, right: 6, minWidth: 28, height: 28, borderRadius: 14, paddingHorizontal: 6,
    backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 3, elevation: 3,
  },
  quickOwned: { backgroundColor: colors.success },
  quickText: { color: '#0B2A1C', fontWeight: '800', fontSize: 13 },
  editor: { backgroundColor: colors.surface, borderRadius: radius, padding: 14, gap: 10, borderWidth: 1, borderColor: colors.border },
  editorHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  editorTitle: { color: colors.text, fontWeight: '700', fontSize: 16, flex: 1 },
  langBadge: { color: colors.muted, borderColor: colors.border, borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, fontSize: 12, fontWeight: '700' },
  langButton: { flexDirection: 'row', alignItems: 'center', gap: 2, borderColor: colors.accent, borderWidth: 1, borderRadius: 6, paddingHorizontal: 6, paddingVertical: 2 },
  langButtonText: { color: colors.accent, fontSize: 13, fontWeight: '800' },
  sheetRowActive: { borderColor: colors.accent },
  addButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.accent, borderRadius: radius, paddingVertical: 12 },
  addButtonText: { color: '#1A1A1A', fontWeight: '800', fontSize: 15 },
  qtyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  editorLabel: { color: colors.muted },
  sheetWrap: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.6)' },
  sheet: {
    backgroundColor: colors.surfaceAlt, borderTopLeftRadius: 20, borderTopRightRadius: 20,
    padding: 20, paddingBottom: 36, gap: 10,
  },
  sheetTitle: { color: colors.text, fontSize: 20, fontWeight: '800' },
  sheetSub: { color: colors.muted, fontSize: 13, marginBottom: 4 },
  sheetRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    backgroundColor: colors.surface, borderRadius: radius, paddingVertical: 16, paddingHorizontal: 16,
    borderWidth: 1, borderColor: colors.border,
  },
  sheetRowText: { color: colors.text, fontSize: 16, fontWeight: '700' },
  sheetRowNote: { color: colors.muted, fontSize: 12, marginTop: 2 },
  sheetRowPrice: { color: colors.accent, fontSize: 16, fontWeight: '800' },
  sheetCancel: { alignItems: 'center', paddingVertical: 12 },
  sheetCancelText: { color: colors.muted, fontWeight: '700' },
  finishBox: { gap: 8 },
  langOnImage: {
    position: 'absolute', top: 5, left: 5, backgroundColor: 'rgba(0,0,0,0.7)', color: '#fff', fontSize: 10, fontWeight: '800',
    borderRadius: 6, paddingHorizontal: 5, paddingVertical: 1, overflow: 'hidden',
  },
  finishRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  finishChip: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  finishChipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
  finishText: { color: colors.text, fontWeight: '600', fontSize: 14 },
  finishTextActive: { color: '#1A1A1A' },
  editorValue: { color: colors.accent, fontWeight: '800', fontSize: 16 },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.surfaceAlt, borderRadius: 999, padding: 3 },
  stepBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  qty: { color: colors.text, fontWeight: '800', fontSize: 16, minWidth: 30, textAlign: 'center' },
  purchaseBox: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  purchaseInput: {
    color: colors.text, backgroundColor: colors.surfaceAlt, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 6,
    minWidth: 80, textAlign: 'right', fontSize: 15,
  },
  gain: { fontWeight: '700' },
  editorHint: { color: colors.muted, fontSize: 12 },
});
