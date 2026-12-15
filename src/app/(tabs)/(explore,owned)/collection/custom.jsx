// Ajout / modification d'une carte Topps (sport, Marvel, Star Wars…, ex-« Autres ») : pas de catalogue, la fiche est pré-remplie
// d'après le texte lu par le scan (src/lib/topps.js) puis complétée ou corrigée à la main.
import { useEffect, useRef, useState } from 'react';
import { router, Stack, useLocalSearchParams, useNavigation, usePreventRemove } from 'expo-router';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { useCollection } from '../../../../lib/collection';
import { colors, radius } from '../../../../lib/theme';
import { convert, CURRENCY_SYMBOLS, formatPrice, fromStoredEur, getDisplayCurrency, toStoredEur } from '../../../../lib/prices';
import { locale, t } from '../../../../lib/i18n';
import { parseToppsWeb, SPORTS } from '../../../../lib/topps';
import { catalogFields, pcQueries, rankProducts } from '../../../../lib/pcMatch';
import { lensEnabled, lookupPrice, lookupWeb, priceEnabled as priceService } from '../../../../lib/webLens';
import { canUse } from '../../../../lib/premium';
import { readCard } from '../../../../lib/scanImage';

// Cote PriceCharting : réservée aux cartes Topps (et plus tard aux abonnés).
const priceEnabled = priceService && canUse('pricecharting');
// Catégories rangées sur PriceCharting ; les autres (sports) sur SportsCardsPro.
const NON_SPORT = ['Marvel', 'Star Wars', 'Disney', 'Garbage Pail Kids'];

// Prix saisis dans la devise choisie, enregistrés en euros.
const toNumber = (s) => {
  const v = parseFloat(String(s ?? '').replace(',', '.'));
  return Number.isFinite(v) && v >= 0 ? toStoredEur(v) : null;
};
const toText = (v) => (v == null ? '' : String(fromStoredEur(v)).replace('.', ','));

// Recherches eBay (annonces, ventes réussies) et Vinted pour estimer le prix.
const marketSearches = (text) => {
  const q = encodeURIComponent(text);
  return [
    { label: t('Ventes réussies eBay'), url: `https://www.ebay.fr/sch/i.html?_nkw=${q}&LH_Sold=1&LH_Complete=1` },
    { label: t('Annonces eBay'), url: `https://www.ebay.fr/sch/i.html?_nkw=${q}` },
    { label: t('Annonces Vinted'), url: `https://www.vinted.fr/catalog?search_text=${q}` },
  ];
};

// La photo est copiée dans l'espace de l'appli (le cache peut être vidé par le système).
async function keepPhoto(uri) {
  if (!uri || uri.includes('/cards/')) return uri;
  const dir = new Directory(Paths.document, 'cards');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const dest = new File(dir, `card-${Date.now()}.jpg`);
  await new File(uri).copy(dest, { overwrite: true });
  return dest.uri;
}

export default function CustomCardScreen() {
  const params = useLocalSearchParams();
  const { items, saveCustom, remove } = useCollection();
  const existing = params.key ? items.find((i) => i.key === params.key) : null;
  const c = existing?.custom || {};
  // Carte scannée : champs lus sur la carte et, si le relais « à la Google Lens » est configuré, trouvés en cherchant
  // sa photo sur le web (à vérifier).
  const [read] = useState(() => {
    if (existing || (!params.text && !params.web)) return null;
    let web = null;
    try {
      web = params.web ? JSON.parse(params.web) : null;
    } catch {
      web = null;
    }
    return parseToppsWeb(web, params.text || '', params.back || '');
  });
  const [form, setForm] = useState({
    name: existing?.name ?? (read?.name || params.name || ''),
    category: c.category ?? null,
    sport: c.sport ?? read?.sport ?? '',
    team: c.team ?? read?.team ?? '',
    series: c.series ?? read?.series ?? '',
    year: c.year ?? read?.year ?? '',
    number: existing?.number ?? read?.number ?? '',
    parallel: c.parallel ?? read?.parallel ?? '',
    serial: c.serial ?? read?.serial ?? '',
    rookie: c.rookie ?? read?.rookie ?? false,
    auto: c.auto ?? read?.auto ?? false,
    relic: c.relic ?? read?.relic ?? false,
    qty: existing?.qty ?? 1,
    price: toText(existing?.price),
    purchase: toText(existing?.purchase),
    notes: c.notes ?? '',
    image: existing?.image ?? params.photo ?? null,
    pc: c.pc ?? null,
  });
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));

  // Scan Topps (séparé du scanner des jeux) : photo de la carte, texte lu dessus et, si le relais « à la Google Lens »
  // est configuré (réservé à Topps, payant à l'usage), recherche de la photo sur le web. Les champs encore vides sont
  // remplis (ce qui est déjà saisi est gardé). « Reconnaître la carte » refait la recherche sur la photo choisie.
  const [lens, setLens] = useState(null); // null | 'busy' | 'done' | 'none'
  const recognize = async (photo = { uri: form.image }) => {
    if (!photo?.uri) return;
    setLens('busy');
    const text = await readCard(photo, null, null).catch(() => '');
    const web = lensEnabled ? await lookupWeb(photo.uri) : null;
    const found = parseToppsWeb(web, [params.text || '', text].join('\n'), params.back || '');
    const any = ['name', 'series', 'year', 'number', 'team', 'parallel'].some((k) => found[k] && found[k] !== 'Topps');
    if (!any) {
      setLens('none');
      return;
    }
    const next = { ...form };
    for (const k of ['name', 'sport', 'team', 'series', 'year', 'number', 'parallel', 'serial']) if (!String(form[k] ?? '').trim() && found[k]) next[k] = found[k];
    for (const k of ['rookie', 'auto', 'relic']) next[k] = form[k] || found[k];
    setForm((f) => ({ ...next, image: f.image, pc: f.pc }));
    setLens('done');
    // Fiche remplie : sa cote est cherchée tout de suite (carte choisie d'office si elle concorde sans ambiguïté).
    if (priceEnabled && next.name?.trim() && !form.pc) await searchPrice(next);
  };
  // Cote PriceCharting (option payante, par le relais) : les cartes trouvées pour la fiche sont proposées, chacune à
  // part (parallèles, numérotées, recrues… jamais confondues) ; la carte choisie est gardée avec ses cotes, et une
  // cote touchée devient le prix estimé (converti de dollars dans la devise affichée).
  // Recherches de la plus précise à la plus large (arrêt dès qu'une carte concorde sans ambiguïté), résultats
  // réunis puis classés d'après la fiche (src/lib/pcMatch.js).
  // pcState : null | 'busy' | 'none' | 'error' | { card: versions de la carte identifiée | null, ranked: autres }
  const [pcState, setPcState] = useState(null);
  // Appels réduits sans rien perdre : le site qui correspond à la catégorie d'abord (sport → SportsCardsPro,
  // Star Wars, Marvel, Disney, Garbage Pail Kids → PriceCharting) ; l'autre seulement si la carte n'y est pas
  // identifiée (catégorie absente ou erronée). Une recherche en échec → aucun choix sur des résultats incomplets.
  const searchPrice = async (f = form) => {
    setPcState('busy');
    const seen = new Map();
    const order = NON_SPORT.includes(f.sport) ? [['p'], ['s']] : SPORTS.includes(f.sport) && f.sport !== 'Autre' ? [['s'], ['p']] : [['s', 'p']];
    let ranking = null;
    for (const sites of order) {
      for (const q of pcQueries(f)) {
        const res = await lookupPrice(q, null, sites);
        if (res.error) {
          setPcState('error');
          return;
        }
        for (const p of res.products || []) seen.set(p.id, p);
      }
      ranking = rankProducts([...seen.values()], f);
      if (ranking.card) break;
    }
    if (ranking.auto) {
      await choosePc(ranking.auto, true);
      return;
    }
    if (!ranking.ranked.length) {
      setPcState('none');
      return;
    }
    // Carte identifiée (reste à choisir sa version) : série, année, numéro et catégorie complétés d'après elle.
    if (ranking.card) fillFromCatalog(ranking.card[0]);
    setPcState({ card: ranking.card, ranked: ranking.ranked.slice(0, 25), all: false });
  };
  // Fiche complétée par la carte du catalogue (identifiée ou choisie) : elle fait foi pour la série, l'année et le
  // numéro ; la catégorie n'est remplie que si elle est vide. Le nom et ce qui n'est pas au catalogue sont gardés.
  const fillFromCatalog = (p) => {
    const c = catalogFields(p);
    setForm((f) => ({
      ...f,
      series: c.series || f.series,
      year: c.year && !String(f.year).startsWith(c.year) ? c.year : f.year,
      number: c.number || f.number,
      sport: f.sport || c.sport,
    }));
  };
  const applyPcPrice = (usd) => {
    const v = convert(usd, 'USD', getDisplayCurrency());
    if (v != null) set('price')(String(Math.round(v * 100) / 100));
  };
  // Carte choisie : ses cotes viennent de la recherche (mêmes cotes du jour, aucun appel de plus) ; « Actualiser »
  // (refresh) les redemande. auto : choisie d'office par la recherche (signalé sur la fiche, « Ce n'est pas ma carte »).
  const choosePc = async (p, auto = false, refresh = false) => {
    let full = !refresh && p.prices && Object.values(p.prices).some((v) => v != null) ? p : null;
    if (!full) {
      setPcState('busy');
      full = (await lookupPrice(null, p.id)).products?.[0];
    }
    if (!full) {
      setPcState('error');
      return;
    }
    set('pc')({ id: full.id, name: full.name || p.name, set: full.set || p.set, prices: full.prices, at: Date.now(), auto });
    fillFromCatalog({ ...full, name: full.name || p.name, set: full.set || p.set });
    // Version choisie → champ « Parallèle » de la fiche (vide pour la base).
    set('parallel')(full.name.match(/\[(.*?)\]/)?.[1] || '');
    setPcState(null);
    if (full.prices.ungraded != null) applyPcPrice(full.prices.ungraded);
  };

  // Scan Topps : c'est l'onglet « Topps » du scanner (même caméra que les jeux) ; la fiche s'ouvre ensuite.
  // On passe d'abord au scanner, puis cette fiche vide est refermée en arrière-plan (rien ne reste ouvert dessous).
  const navigation = useNavigation();
  const [leaving, setLeaving] = useState(false);
  const toScanner = (action) => {
    setLeaving(true);
    router.navigate({ pathname: '/scan', params: { mode: 'topps', at: String(Date.now()) } });
    setTimeout(() => (action ? navigation.dispatch(action) : navigation.goBack()), 50);
  };
  const scanCard = () => toScanner();
  // Ouverte par le scanner (onglet Topps) avec la photo prise : reconnaissance lancée tout de suite.
  const autoRecognize = useRef(params.recognize === '1' && !!params.photo && !existing);
  useEffect(() => {
    if (!autoRecognize.current) return;
    autoRecognize.current = false;
    recognize({ uri: params.photo });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Ouverte depuis le scanner : en la quittant (retour, enregistrement, retrait), on revient au scanner, prêt
  // pour la carte suivante ; la fiche est d'abord retirée de « Ma collection » (rien ne reste ouvert dessous).
  usePreventRemove(params.from === 'scan' && !leaving, ({ data }) => toScanner(data.action));

  const pickPhoto = async (camera) => {
    if (camera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return;
    }
    const res = camera
      ? await ImagePicker.launchCameraAsync({ quality: 0.8, allowsEditing: true, aspect: [63, 88] })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 0.8, allowsEditing: true, aspect: [63, 88] });
    if (!res.canceled) set('image')(res.assets[0].uri);
  };

  const save = async () => {
    if (!form.name.trim()) {
      Alert.alert(t('Nom manquant'), t('Indique au moins le nom du joueur ou du personnage.'));
      return;
    }
    const image = await keepPhoto(form.image).catch(() => form.image);
    saveCustom({
      name: form.name.trim(),
      category: form.category,
      sport: form.sport,
      team: form.team.trim(),
      series: form.series.trim(),
      year: form.year.trim(),
      number: form.number.trim(),
      parallel: form.parallel.trim(),
      serial: form.serial.trim(),
      rookie: form.rookie,
      auto: form.auto,
      relic: form.relic,
      qty: form.qty,
      price: toNumber(form.price),
      purchase: toNumber(form.purchase),
      notes: form.notes.trim(),
      pc: form.pc,
      image,
    }, existing?.key);
    router.back();
  };

  const del = () =>
    Alert.alert(t('Retirer cette carte ?'), t('Elle sera supprimée de ta collection.'), [
      { text: t('Annuler'), style: 'cancel' },
      { text: t('Retirer'), style: 'destructive', onPress: () => { remove(existing.key); router.back(); } },
    ]);

  return (
    <>
      <Stack.Screen options={{ title: existing ? t('Carte Topps') : t('Ajouter une carte Topps') }} />
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {!existing ? (
          <Pressable style={styles.save} onPress={scanCard} disabled={lens === 'busy'}>
            {lens === 'busy' ? <ActivityIndicator size="small" color="#1A1A1A" /> : <Ionicons name="scan" size={20} color="#1A1A1A" />}
            <Text style={styles.saveText}>{lens === 'busy' ? t('Reconnaissance de la carte…') : t('Scanner la carte Topps')}</Text>
          </Pressable>
        ) : null}
        <View style={styles.photoRow}>
          <View style={styles.photo}>
            {form.image ? <Image source={form.image} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : <Ionicons name="image-outline" size={40} color={colors.muted} />}
          </View>
          <View style={{ flex: 1, gap: 8 }}>
            <Pressable style={styles.photoBtn} onPress={() => pickPhoto(true)}>
              <Ionicons name="camera" size={18} color={colors.accent} />
              <Text style={styles.photoBtnText}>{t('Prendre en photo')}</Text>
            </Pressable>
            <Pressable style={styles.photoBtn} onPress={() => pickPhoto(false)}>
              <Ionicons name="images" size={18} color={colors.accent} />
              <Text style={styles.photoBtnText}>{t('Choisir une photo')}</Text>
            </Pressable>
            <Text style={styles.hint}>{t('La photo sert d’image à la carte dans ta collection.')}</Text>
            {lensEnabled && form.image ? (
              <Pressable style={styles.photoBtn} onPress={() => recognize()} disabled={lens === 'busy'}>
                {lens === 'busy' ? <ActivityIndicator size="small" color={colors.accent} /> : <Ionicons name="sparkles" size={18} color={colors.accent} />}
                <Text style={styles.photoBtnText}>{t('Reconnaître la carte')}</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {read ? <Text style={styles.readHint}>{t('Fiche pré-remplie d’après la carte scannée : vérifie chaque champ.')}</Text> : null}
        {lens === 'busy' ? <Text style={styles.readHint}>{t('Recherche de la carte : texte du recto et du dos, puis photo cherchée sur le web…')}</Text> : null}
        {lens === 'done' ? <Text style={styles.readHint}>{t('Fiche complétée d’après la recherche de la photo sur le web : vérifie chaque champ.')}</Text> : null}
        {lens === 'none' ? <Text style={styles.hint}>{t('Carte introuvable sur le web (ou pas de réseau) : complète la fiche à la main.')}</Text> : null}

        <Field label={t('Nom (joueur, personnage) *')} value={form.name} onChangeText={set('name')} />

        <View style={{ gap: 6 }}>
          <Text style={styles.label}>{t('Catégorie')}</Text>
          <View style={styles.chips}>
            {SPORTS.map((sp) => (
              <Pressable key={sp} style={[styles.chip, form.sport === sp && styles.chipOn]} onPress={() => set('sport')(form.sport === sp ? '' : sp)}>
                <Text style={[styles.chipText, form.sport === sp && styles.chipTextOn]}>{t(sp)}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <Field label={t('Équipe / univers')} value={form.team} onChangeText={set('team')} />

        <Field label={t('Série')} value={form.series} onChangeText={set('series')} placeholder={t('ex. Topps Chrome, Match Attax, Star Wars Chrome')} />

        <View style={styles.row2}>
          <Field label={t('Année / saison')} value={form.year} onChangeText={set('year')} style={{ flex: 1 }} />
          <Field label={t('Numéro')} value={form.number} onChangeText={set('number')} style={{ flex: 1 }} />
        </View>

        <View style={styles.row2}>
          <Field label={t('Parallèle')} value={form.parallel} onChangeText={set('parallel')} placeholder={t('ex. Refractor, Gold')} style={{ flex: 1 }} />
          <Field label={t('Numérotée')} value={form.serial} onChangeText={set('serial')} placeholder="12/99" style={{ flex: 1 }} />
        </View>

        <View style={styles.chips}>
          {[['rookie', t('Recrue (RC)')], ['auto', t('Autographe')], ['relic', t('Patch / relique')]].map(([k, label]) => (
            <Pressable key={k} style={[styles.chip, form[k] && styles.chipOn]} onPress={() => set(k)(!form[k])}>
              <Ionicons name={form[k] ? 'checkbox' : 'square-outline'} size={16} color={form[k] ? '#1A1A1A' : colors.muted} />
              <Text style={[styles.chipText, form[k] && styles.chipTextOn]}>{label}</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.row2}>
          <Field label={t('Prix estimé ({0}, à l\'unité)', { 0: CURRENCY_SYMBOLS[getDisplayCurrency()] })} value={form.price} onChangeText={set('price')} keyboardType="decimal-pad" placeholder="—" style={{ flex: 1 }} />
          <Field label={t('Prix d\'achat ({0})', { 0: CURRENCY_SYMBOLS[getDisplayCurrency()] })} value={form.purchase} onChangeText={set('purchase')} keyboardType="decimal-pad" placeholder="—" style={{ flex: 1 }} />
        </View>

        {priceEnabled ? (
          <View style={styles.pcBox}>
            <View style={styles.pcHead}>
              <Text style={styles.pcTitle}>{t('Cote PriceCharting')}</Text>
              <Pressable style={styles.pcBtn} onPress={() => (form.pc ? choosePc(form.pc, form.pc.auto, true) : searchPrice())} disabled={pcState === 'busy' || !form.name.trim()}>
                {pcState === 'busy' ? <ActivityIndicator size="small" color={colors.accent} /> : <Ionicons name="trending-up" size={16} color={colors.accent} />}
                <Text style={styles.photoBtnText}>{form.pc ? t('Actualiser') : t('Chercher la cote')}</Text>
              </Pressable>
            </View>
            {pcState === 'busy' ? <Text style={styles.hint}>{t('Recherche de la carte dans le catalogue des cotes : série, année, numéro puis versions…')}</Text> : null}
            {!form.name.trim() ? <Text style={styles.hint}>{t('Renseigne au moins le nom de la carte pour chercher sa cote.')}</Text> : null}
            {pcState === 'none' ? <Text style={styles.hint}>{t('Aucune carte trouvée sur PriceCharting : vérifie l’année, la série et le numéro.')}</Text> : null}
            {pcState === 'error' ? <Text style={styles.hint}>{t('Cote indisponible pour le moment (réseau ou service).')}</Text> : null}
            {pcState?.ranked ? (
              <>
                {pcState.card && !pcState.all ? (
                  <>
                    <Text style={styles.readHint}>{t('Carte trouvée : {0}', { 0: `${pcState.card[0].name.replace(/\s*\[.*?\]\s*/g, ' ')} · ${pcState.card[0].set}` })}</Text>
                    <Text style={styles.hint}>{t('Quelle version as-tu ? (bordure, reflet, numérotation au dos…)')}</Text>
                    {pcState.card.map((p) => (
                      <Pressable key={p.id} style={styles.pcItem} onPress={() => choosePc(p)}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.pcName}>{p.name.match(/\[(.*?)\]/)?.[1] || t('Base (sans parallèle)')}</Text>
                          {p.set !== pcState.card[0].set ? <Text style={styles.hint}>{p.set}</Text> : null}
                        </View>
                        {p.prices.ungraded != null ? <Text style={styles.pcValue}>{formatPrice(p.prices.ungraded, 'USD')}</Text> : <Ionicons name="chevron-forward" size={16} color={colors.muted} />}
                      </Pressable>
                    ))}
                    <Pressable onPress={() => setPcState({ ...pcState, all: true })}>
                      <Text style={styles.readHint}>{t('Ce n’est pas cette carte : voir tous les résultats')}</Text>
                    </Pressable>
                  </>
                ) : (
                  <>
                    <Text style={styles.hint}>{t('Choisis ta carte exacte (parallèle, numérotation…), la plus probable en premier :')}</Text>
                    {pcState.ranked.map((p) => (
                      <Pressable key={p.id} style={styles.pcItem} onPress={() => choosePc(p)}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.pcName}>{p.name}</Text>
                          <Text style={styles.hint}>{p.set}</Text>
                        </View>
                        {p.prices.ungraded != null ? <Text style={styles.pcValue}>{formatPrice(p.prices.ungraded, 'USD')}</Text> : <Ionicons name="chevron-forward" size={16} color={colors.muted} />}
                      </Pressable>
                    ))}
                  </>
                )}
              </>
            ) : null}
            {form.pc && !pcState?.ranked ? (
              <>
                <Text style={styles.pcName}>{form.pc.name}</Text>
                {form.pc.auto ? <Text style={styles.readHint}>{t('Carte trouvée d’après la fiche : vérifie qu’il s’agit bien de la tienne.')}</Text> : null}
                <Text style={styles.hint}>{form.pc.set} · {t('cote du {0}', { 0: new Date(form.pc.at).toLocaleDateString(locale()) })}</Text>
                {[['ungraded', t('Sans grade')], ['grade7', t('Grade 7')], ['grade8', t('Grade 8')], ['grade9', t('Grade 9')], ['grade95', t('Grade 9.5')], ['psa10', 'PSA 10'], ['bgs10', 'BGS 10'], ['cgc10', 'CGC 10'], ['sgc10', 'SGC 10']]
                  .filter(([k]) => form.pc.prices?.[k] != null)
                  .map(([k, label]) => (
                    <Pressable key={k} style={styles.pcRow} onPress={() => applyPcPrice(form.pc.prices[k])}>
                      <Text style={styles.chipText}>{label}</Text>
                      <Text style={styles.pcValue}>{formatPrice(form.pc.prices[k], 'USD')}</Text>
                    </Pressable>
                  ))}
                <Text style={styles.hint}>{t('Touche une cote pour en faire le prix estimé.')}</Text>
                {/* Mention demandée par PriceCharting : source et lien vers la page de la carte (cartes de sport : site
                    jumeau SportsCardsPro, identifiants « s:… »). */}
                <Pressable style={styles.pcCredit} onPress={() => Linking.openURL(String(form.pc.id).startsWith('s:') ? `https://www.sportscardspro.com/game/${String(form.pc.id).slice(2)}` : `https://www.pricecharting.com/game/${form.pc.id}`)}>
                  <Ionicons name="open-outline" size={14} color={colors.accent} />
                  <Text style={styles.pcCreditText}>{String(form.pc.id).startsWith('s:') ? t('Cotes : SportsCardsPro (PriceCharting)') : t('Cotes : PriceCharting')}</Text>
                </Pressable>
                <Pressable onPress={() => searchPrice()} disabled={pcState === 'busy'}>
                  <Text style={styles.readHint}>{t('Ce n’est pas ma carte : chercher à nouveau')}</Text>
                </Pressable>
              </>
            ) : null}
          </View>
        ) : null}

        <View style={styles.qtyRow}>
          <Text style={styles.label}>{t('Quantité')}</Text>
          <View style={styles.stepper}>
            <Pressable style={styles.stepBtn} onPress={() => set('qty')(Math.max(1, form.qty - 1))}><Ionicons name="remove" size={18} color={colors.text} /></Pressable>
            <Text style={styles.qty}>{form.qty}</Text>
            <Pressable style={styles.stepBtn} onPress={() => set('qty')(form.qty + 1)}><Ionicons name="add" size={18} color={colors.text} /></Pressable>
          </View>
        </View>

        <Field label={t('Notes')} value={form.notes} onChangeText={set('notes')} multiline />

        <Text style={styles.hint}>
          {t('Carte Topps, rangée par série : les informations et le prix sont ceux que tu saisis (ou la cote PriceCharting choisie). Le bouton « Ventes réussies eBay » de la fiche peut aussi t’aider à estimer le prix.')}
        </Text>

        <Pressable style={styles.save} onPress={save}>
          <Ionicons name="checkmark" size={20} color="#1A1A1A" />
          <Text style={styles.saveText}>{existing ? t('Enregistrer') : t('Ajouter à ma collection')}</Text>
        </Pressable>
        {existing ? (
          <>
            {marketSearches([form.year, form.series, form.name, form.parallel, form.serial && `/${form.serial.split('/')[1]}`, form.number && `#${form.number}`].filter(Boolean).join(' ')).map((m) => (
              <Pressable key={m.label} style={styles.secondary} onPress={() => Linking.openURL(m.url)}>
                <Text style={styles.secondaryText}>{m.label} ↗</Text>
              </Pressable>
            ))}
            <Pressable style={styles.delete} onPress={del}>
              <Text style={styles.deleteText}>{t('Retirer de ma collection')}</Text>
            </Pressable>
          </>
        ) : null}
      </ScrollView>
    </>
  );
}

function Field({ label, style, multiline, ...props }) {
  return (
    <View style={[{ gap: 6 }, style]}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        {...props}
        multiline={multiline}
        style={[styles.input, multiline && { minHeight: 70, textAlignVertical: 'top' }]}
        placeholderTextColor={colors.muted}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  page: { padding: 16, gap: 14 },
  photoRow: { flexDirection: 'row', gap: 14, alignItems: 'center' },
  photo: { width: 110, aspectRatio: 63 / 88, borderRadius: 10, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  photoBtn: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: colors.surface, borderRadius: radius, padding: 12 },
  photoBtnText: { color: colors.text, fontWeight: '600' },
  hint: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  label: { color: colors.muted, fontSize: 13 },
  input: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: radius, color: colors.text, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15 },
  row2: { flexDirection: 'row', gap: 10 },
  readHint: { color: colors.accent, fontSize: 13, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.border },
  chipOn: { backgroundColor: colors.accent, borderColor: colors.accent },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 13 },
  chipTextOn: { color: '#1A1A1A' },
  pcBox: { backgroundColor: colors.surface, borderRadius: radius, padding: 12, gap: 8 },
  pcHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  pcTitle: { color: colors.text, fontWeight: '800', fontSize: 15 },
  pcBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.border },
  pcItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border },
  pcName: { color: colors.text, fontWeight: '700' },
  pcRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.border },
  pcCredit: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  pcCreditText: { color: colors.accent, fontWeight: '700', fontSize: 13, textDecorationLine: 'underline' },
  pcValue: { color: colors.accent, fontWeight: '800' },
  qtyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.surfaceAlt, borderRadius: 999, padding: 3 },
  stepBtn: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg },
  qty: { color: colors.text, fontWeight: '800', fontSize: 16, minWidth: 30, textAlign: 'center' },
  save: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: colors.accent, borderRadius: radius, paddingVertical: 14 },
  saveText: { color: '#1A1A1A', fontWeight: '800', fontSize: 15 },
  secondary: { alignItems: 'center', borderRadius: radius, paddingVertical: 12, borderWidth: 1, borderColor: colors.border },
  secondaryText: { color: colors.text, fontWeight: '700' },
  delete: { alignItems: 'center', paddingVertical: 10 },
  deleteText: { color: colors.danger, fontWeight: '700' },
});
