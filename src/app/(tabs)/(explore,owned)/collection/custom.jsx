// Ajout / modification d'une carte Topps (sport, Marvel, Star Wars…, ex-« Autres ») : pas de catalogue, la fiche est pré-remplie
// d'après le texte lu par le scan (src/lib/topps.js) puis complétée ou corrigée à la main.
import { useEffect, useRef, useState } from 'react';
import { router, Stack, useLocalSearchParams, useNavigation, usePreventRemove } from 'expo-router';
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, View } from 'react-native';
import { Text, TextInput } from '../../../../components/Text';
import { Button } from '../../../../components/ui';
import KeyboardSpace from '../../../../components/KeyboardSpace';
import { Loading } from '../../../../components/Status';
import { Image } from '../../../../components/RemoteImage';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { Directory, File, Paths } from 'expo-file-system';
import { useCollection } from '../../../../lib/collection';
import { radius, themedStyles, useColors } from '../../../../lib/theme';
import { convert, CURRENCY_SYMBOLS, formatPrice, fromStoredEur, getDisplayCurrency, toStoredEur } from '../../../../lib/prices';
import { locale, plural, t } from '../../../../lib/i18n';
import { parseToppsWeb, SPORTS } from '../../../../lib/topps';
import { catalogFields, halfWidth, printRun, versionHints } from '../../../../lib/pcMatch';
import { rememberedVersion, rememberVersion } from '../../../../lib/printRuns';
import { livePc, PC_GRADES, pcUrl } from '../../../../lib/pcRefresh';
import { matchParallels, parallelsWithRun, printRunSet, runsOfVersion } from '../../../../lib/printRunTable';
import { identifyCard, numKeyOf } from '../../../../lib/pcSearch';
import { lensEnabled, lookupPrice, lookupWeb, priceEnabled as priceService } from '../../../../lib/webLens';
import { canUse } from '../../../../lib/premium';
import { readCard } from '../../../../lib/scanImage';

// Cote PriceCharting : réservée aux cartes Topps (et plus tard aux abonnés).
const priceEnabled = priceService && canUse('pricecharting');

// Prix saisis dans la devise choisie, enregistrés en euros.
const toNumber = (s) => {
  const v = parseFloat(String(s ?? '').replace(',', '.'));
  return Number.isFinite(v) && v >= 0 ? toStoredEur(v) : null;
};
const toText = (v) => (v == null ? '' : String(fromStoredEur(v)).replace('.', ','));

// La photo est copiée dans l'espace de l'appli (le cache peut être vidé par le système).
async function keepPhoto(uri, suffix = '') {
  if (!uri || uri.includes('/cards/')) return uri;
  const dir = new Directory(Paths.document, 'cards');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  const dest = new File(dir, `card-${Date.now()}${suffix}.jpg`);
  await new File(uri).copy(dest, { overwrite: true });
  return dest.uri;
}

// Chaque scan ouvre une fiche neuve : si une fiche d'un scan précédent est restée ouverte (non validée), elle est
// remplacée par celle des nouvelles photos (clé du scan → fiche entièrement recréée).
const numberOf = (p) => catalogFields(p).number || '';

export default function CustomCardScreen() {
  const { scan, key } = useLocalSearchParams();
  const { loaded } = useCollection();
  // Appli ouverte directement sur une fiche : attendre la collection, sinon le formulaire serait vide.
  if (key && !loaded) return <Loading text={t('Chargement de la carte…')} />;
  return <CustomCardForm key={scan || 'fiche'} />;
}

function CustomCardForm() {
  const styles = useStyles();
  const colors = useColors();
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
    back: c.back ?? (params.backPhoto || null),
    pc: livePc(existing),
  });
  // Clavier chinois ou japonais : chiffres et signes en pleine largeur (« 3／25 », « FS－9 », « ２０２６ ») ramenés aux
  // caractères ordinaires dans les champs lus par l'appli (tirage, numéro, année, série, parallèle, prix).
  const set = (k) => (v) => {
    if (HALF_WIDTH.has(k)) v = halfWidth(v);
    setForm((f) => ({ ...f, [k]: v }));
    // Champ vérifié modifié à la main : la vérification est à refaire.
    if (CHECKED[k]) setCheck(null);
  };

  // Scan Topps (séparé du scanner des jeux) : photo de la carte, texte lu dessus et, si le relais « à la Google Lens »
  // est configuré (réservé à Topps, payant à l'usage), recherche de la photo sur le web. Les champs encore vides sont
  // remplis (ce qui est déjà saisi est gardé). « Reconnaître la carte » refait la recherche sur la photo choisie.
  const [unread, setUnread] = useState(false); // nom illisible sur la photo
  const [lens, setLens] = useState(null); // null | 'busy' | 'done' | 'none' | photo refusée : 'account' | 'confirm' | 'day' | 'pause'
  // Au plus vite : le texte déjà lu par le scanner n'est pas relu ; la recherche au catalogue part tout de suite
  // avec ce texte, en même temps que la recherche de la photo sur le web ; elle n'est refaite que si le web apporte
  // un nom ou un numéro qui change la recherche et que la carte n'a pas été identifiée.
  // Après les 2 photos du scanner : écran d'analyse (barre en %) jusqu'à la fiche complète.
  const [progress, setProgress] = useState(null); // null | { pct, label }
  // Catégorie choisie : elle seule est affichée ; un toucher dessus montre les autres.
  const [allSports, setAllSports] = useState(false);
  const step = (pct, label) => setProgress((p) => (p ? { pct: Math.max(p.pct, pct), label: label || p.label } : p));
  const recognize = async (photo = { uri: form.image }, fromScan = false) => {
    if (!photo?.uri) return;
    if (fromScan) setProgress({ pct: 5, label: t('Lecture du recto et du dos…') });
    try {
      await recognizeSteps(photo, fromScan);
    } finally {
      setProgress(null);
    }
  };
  const recognizeSteps = async (photo, fromScan) => {
    setLens('busy');
    webTitles.current = [];
    const webAsk = lensEnabled ? lookupWeb(photo.uri) : Promise.resolve(null);
    const text = fromScan && params.text ? params.text : await readCard(photo, null, null).catch(() => '');
    const ocrText = [params.text || '', text].join('\n');
    const fill = (f, found) => {
      const next = { ...f };
      for (const k of ['name', 'sport', 'team', 'series', 'year', 'number', 'parallel', 'serial']) if (!String(f[k] ?? '').trim() && found[k]) next[k] = found[k];
      for (const k of ['rookie', 'auto', 'relic']) next[k] = f[k] || found[k];
      return next;
    };
    const read = parseToppsWeb(null, ocrText, params.back || '');
    const first = fill(form, read);
    const ocrNames = read.names || [];
    step(15, t('Recherche de la photo sur le web…'));
    const early = priceEnabled && (first.name?.trim() || ocrNames.length || numKeyOf(first.number)) && !form.pc ? searchPrice(first, ocrNames, read.nameSure) : null;
    const answer = await webAsk;
    const web = answer?.refused ? null : answer;
    webTitles.current = web ? [...web.bestGuess, ...web.titles] : [];
    const found = parseToppsWeb(web, ocrText, params.back || '');
    const any = ['name', 'series', 'year', 'number', 'team', 'parallel'].some((k) => found[k] && found[k] !== 'Topps');
    // Seuls les champs encore vides sont remplis : la carte du catalogue, si elle est déjà trouvée, fait foi.
    setForm((f) => ({ ...fill(f, found), image: f.image, pc: f.pc }));
    setLens(answer?.refused || (any ? 'done' : 'none'));
    step(40, t('Vérification au catalogue des cotes…'));
    const next = fill(first, found);
    if (!priceEnabled || !(next.name?.trim() || numKeyOf(next.number)) || form.pc) return;
    let ranking = early ? await early : null;
    const changed = next.name !== first.name || next.number !== first.number;
    if (!early || (!ranking?.card && changed)) ranking = await searchPrice(next, found.names || [], found.nameSure);
    // Carte déjà identifiée avant la réponse du web, version pas encore choisie : les pages trouvées qui citent le
    // même tirage (« Orange /25 ») désignent peut-être la version.
    else if (ranking?.card && !ranking.auto && !formRef.current.pc) showVersions(ranking.card, { parallel: formRef.current.parallel || next.parallel, serial: formRef.current.serial || next.serial }, null);
    // Nom lu sur une seule face et inconnu du catalogue (« e noman ») : texte mal lu, jamais laissé sur la fiche comme
    // s'il était juste — les cartes de ce numéro sont proposées, sinon le nom est à écrire.
    if (ranking && !ranking.named && !found.nameSure && !form.name.trim() && !params.name) {
      const wrong = new Set([first.name, next.name, ...(found.names || [])]);
      setForm((f) => (wrong.has(f.name) ? { ...f, name: '' } : f));
      setUnread(true);
    }
  };
  // Cote PriceCharting (option payante, par le relais) : les cartes trouvées pour la fiche sont proposées, chacune à
  // part (parallèles, numérotées, recrues… jamais confondues) ; la carte choisie est gardée avec ses cotes, et une
  // cote touchée devient le prix estimé (converti de dollars dans la devise affichée).
  // Recherches de la plus précise à la plus large (arrêt dès qu'une carte concorde sans ambiguïté), résultats
  // réunis puis classés d'après la fiche (src/lib/pcMatch.js).
  // pcState : null | 'busy' | 'none' | 'error' | { card: versions de la carte identifiée | null, ranked: autres }
  const [pcState, setPcState] = useState(null);
  // Titres des pages trouvées sur le web pour la photo (scan) et fiche à jour, lus après les attentes.
  const webTitles = useRef([]);
  const formRef = useRef(form);
  useEffect(() => { formRef.current = form; }, [form]);
  const pickFields = (x) => ({ parallel: x.parallel, serial: x.serial });
  // Versions de la carte identifiée : choisie d'office si le parallèle lu ou le tirage (avec les pages du web) la
  // désigne sans ambiguïté (src/lib/pcMatch.js, versionHints) ; sinon proposées, les plus probables d'abord.
  // base : état de la liste à garder (null : seulement réordonner la liste affichée, si elle l'est encore).
  // Carte numérotée : la liste des parallèles de sa série (src/lib/printRunTable.js) ne garde que les versions tirées
  // à ce nombre (02/25 → les /25) ; une seule → choisie d'office ; plusieurs → seules elles sont montrées d'abord.
  const showVersions = async (versions, f, base) => {
    const found = printRun(f.serial) ? await printRunSet({ set: versions[0].set, sport: f.sport }, versions.map((p) => p.name.match(/\[(.*?)\]/)?.[1] || '').filter(Boolean)).catch(() => null) : null;
    const nameOf = (p) => p.name.match(/\[(.*?)\]/)?.[1] || '';
    // Parallèles tirés à ce nombre que le catalogue des cotes n'a pas : proposés aussi (sans cote).
    const { others, boxOf } = found ? matchParallels(found, printRun(f.serial), numberOf(versions[0]), versions.map(nameOf)) : { others: [], boxOf: () => '' };
    const hint = versionHints(versions, {
      others: others.length,
      ...pickFields(f),
      titles: webTitles.current,
      remembered: rememberedVersion(versions[0].set, f.serial),
      runsOf: found ? (name) => runsOfVersion(found, name) : null,
    });
    if (hint.pick) {
      await choosePc(hint.pick, true);
      return;
    }
    const likely = hint.likely && hint.likely.length < versions.length ? hint.likely.length : 0;
    const extra = { likely, runSource: likely ? found.u : null, allVersions: false, others: likely ? others : [], boxes: likely ? Object.fromEntries(versions.map((p) => [p.id, boxOf(nameOf(p))])) : {} };
    if (base) setPcState({ ...base, card: hint.ordered, ...extra });
    else setPcState((st) => (st?.card && !st.all ? { ...st, card: hint.ordered, ...extra } : st));
  };
  // Parallèle d'après le tirage, même sans catalogue des cotes (cartes absentes des catalogues) : parallèles de la
  // série tirés à ce nombre ; un seul → inscrit d'office, plusieurs → proposés. Le parallèle inscrit d'office suit la
  // fiche (tirage encore en cours de saisie, « 02/2 » puis « 02/25 ») ; effacé ou changé à la main, il est laissé.
  const [runHint, setRunHint] = useState(null); // null | { run, names, source }
  const autoParallel = useRef('');
  useEffect(() => {
    const run = printRun(form.serial);
    const query = form.pc?.set ? { set: form.pc.set, sport: form.sport } : { series: form.series, year: form.year, sport: form.sport };
    let alive = true;
    const timer = setTimeout(async () => {
      const found = run && (query.set || (query.series?.trim() && query.year)) ? await printRunSet(query).catch(() => null) : null;
      if (!alive) return;
      const names = found ? parallelsWithRun(found, run, form.number) : [];
      setRunHint(names.length ? { run, names, source: found.u } : null);
      const cur = formRef.current;
      const mine = !!cur.parallel && cur.parallel === autoParallel.current;
      if (cur.pc) return;
      if (names.length === 1 && (!cur.parallel?.trim() || mine)) {
        autoParallel.current = names[0];
        setForm((x) => ({ ...x, parallel: names[0] }));
      } else if (mine) {
        autoParallel.current = '';
        setForm((x) => ({ ...x, parallel: '' }));
      }
    }, 500);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [form.serial, form.series, form.year, form.sport, form.number, form.pc?.set]);
  const hostOf = (u) => String(u || '').replace(/^https?:\/\/(www\.)?/, '').split('/')[0];
  // Appels réduits sans rien perdre : le site qui correspond à la catégorie d'abord (sport → SportsCardsPro,
  // Star Wars, Marvel, Disney, Garbage Pail Kids → PriceCharting) ; l'autre seulement si la carte n'y est pas
  // identifiée (catégorie absente ou erronée). Une recherche en échec → aucun choix sur des résultats incomplets.
  // Vérification de la fiche : la carte (nom, série, année, numéro) existe-t-elle au catalogue ?
  // check : null | 'busy' | { ok: true, label } | { ok: false, why: champs en désaccord } | 'none'
  const [check, setCheck] = useState(null);
  const warned = (key) => check?.ok === false && check.why.includes(key);
  // names : autres noms possibles lus sur la carte (scan) — chacun est vérifié au catalogue avec l'année, la
  // catégorie et le numéro ; le premier qui concorde est gardé (une ligne mal lue n'est jamais retenue).
  // Au plus vite : recherches une à une, de la plus précise à la plus large, arrêt dès que la carte est identifiée.
  const searchPrice = async (f0 = form, names = [], nameSure = false) => {
    setPcState('busy');
    setCheck('busy');
    let f = f0;
    let ranking = null;
    try {
      // (src/lib/pcSearch.js) Le texte lu au scan sert à reconnaître le nom écrit sur la carte.
      ({ f, ranking } = await identifyCard({
        form: f0,
        names,
        text: [params.text || '', params.back || ''].join('\n'),
        nameSure,
        lookup: (q, sites) => {
          step(0);
          return lookupPrice(q, null, sites);
        },
        // Chaque recherche faite rapproche de la fin (sans jamais atteindre 100 avant la fiche complète).
        onAsk: () => setProgress((p) => (p ? { ...p, pct: Math.min(95, p.pct + (95 - p.pct) * 0.3) } : p)),
      }));
      // Nom gardé (vérifié au catalogue) : il remplace celui de la fiche.
      if (f.name !== f0.name) setForm((x) => ({ ...x, name: f.name }));
    } catch {
      setPcState('error');
      setCheck(null);
      return null;
    }
    if (!ranking.ranked.length) {
      setPcState('none');
      setCheck('none');
      return ranking;
    }
    if (ranking.card) {
      // Carte identifiée : la fiche est vérifiée, et série, année, numéro, catégorie alignés sur le catalogue.
      fillFromCatalog(ranking.card[0]);
      const head = ranking.card[0];
      setCheck({ ok: true, label: `${head.name.replace(/\s*\[.*?\]/g, '')} · ${head.set}` });
    } else if (ranking.choices.length >= 1) {
      // Plusieurs cartes concordent : la fiche est juste, il reste à désigner la bonne carte dans la courte liste.
      setCheck({ ok: false, choose: true, why: [] });
    } else if (!ranking.closestWhy.includes('nom') && (ranking.closestWhy.includes('année') || ranking.closestWhy.includes('série'))) {
      // Le joueur est au catalogue, mais aucune de ses cartes de cette année / série : carte trop récente ou non
      // référencée. La fiche lue sur la carte est gardée telle quelle (rien n'est marqué faux).
      setCheck({ ok: false, missing: true, why: [] });
    } else {
      setCheck({ ok: false, why: numKeyOf(f.number) ? ranking.closestWhy : [...new Set([...ranking.closestWhy, 'numéro'])] });
    }
    if (ranking.auto) {
      await choosePc(ranking.auto, true);
      return ranking;
    }
    const list = { card: ranking.card, choices: ranking.choices.length ? ranking.choices : null, ranked: ranking.ranked.slice(0, 25), all: false };
    if (ranking.card) await showVersions(ranking.card, f, list);
    else setPcState(list);
    return ranking;
  };
  // Fiche complétée par la carte du catalogue (identifiée ou choisie) : elle fait foi pour la série, l'année et le
  // numéro ; la catégorie n'est remplie que si elle est vide. Le nom et ce qui n'est pas au catalogue sont gardés.
  const fillFromCatalog = (p) => {
    const c = catalogFields(p);
    setForm((f) => ({
      ...f,
      name: c.name || f.name,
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
  // Cote touchée : elle devient le prix, suivi ensuite chaque jour ; prix tapé à la main : il n'est plus jamais modifié.
  const chooseGrade = (grade) => {
    applyPcPrice(form.pc.prices[grade]);
    setForm((f) => ({ ...f, pc: { ...f.pc, grade } }));
  };
  const typePrice = (v) => {
    set('price')(v);
    setForm((f) => (f.pc?.grade ? { ...f, pc: { ...f.pc, grade: null } } : f));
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
    // « Actualiser » garde le grade suivi (ou le prix saisi à la main) ; carte choisie : cote sans grade.
    const grade = refresh ? form.pc?.grade ?? null : 'ungraded';
    set('pc')({ id: full.id, name: full.name || p.name, set: full.set || p.set, prices: full.prices, at: full.at || stamp(), auto, grade });
    // Version choisie à la main pour une carte numérotée : rangée en tête la prochaine fois (même série, même tirage).
    if (!auto) rememberVersion(full.set || p.set, formRef.current.serial, (full.name || p.name).match(/\[(.*?)\]/)?.[1] || '');
    fillFromCatalog({ ...full, name: full.name || p.name, set: full.set || p.set });
    // Carte choisie dans la liste : c'est elle qui fait foi, la fiche est alignée dessus.
    setCheck({ ok: true, label: `${(full.name || p.name).replace(/\s*\[.*?\]/g, '')} · ${full.set || p.set}` });
    // Version choisie → champ « Parallèle » de la fiche (vide pour la base).
    set('parallel')(full.name.match(/\[(.*?)\]/)?.[1] || '');
    setPcState(null);
    if (grade && full.prices[grade] != null) applyPcPrice(full.prices[grade]);
  };

  // Scan Topps : c'est l'onglet « Hobby » du scanner (même caméra que les jeux) ; la fiche s'ouvre ensuite.
  const navigation = useNavigation();
  const [leaving, setLeaving] = useState(false);
  const fromScan = params.from === 'scan';
  // Ouverte depuis le scanner : le retour (Android, flèche) ramène au scanner, prêt pour la carte suivante.
  const allowLeave = usePreventRemove(fromScan && !leaving, () => leave(true));
  // Quitter la fiche : elle est retirée de sa pile (« Ma collection » ou « Accueil »), puis on passe au scanner si
  // demandé — en revenant sur l'onglet, plus de fiche restée ouverte. La protection du retour est levée d'abord,
  // dans le même geste : sinon le retrait serait encore bloqué (et annulé sans bruit).
  function leave(toScan) {
    setLeaving(true);
    allowLeave();
    const stack = navigation.getState?.();
    if (stack?.key && stack.routes?.length > 1) navigation.dispatch({ type: 'POP', payload: { count: 1 }, target: stack.key });
    if (toScan) router.navigate({ pathname: '/scan', params: { mode: 'topps', at: String(Date.now()) } });
  }
  const scanCard = () => leave(true);
  // Ouverte par le scanner (onglet Topps) avec la photo prise : reconnaissance lancée tout de suite.
  const autoRecognize = useRef(params.recognize === '1' && !!params.photo && !existing);
  useEffect(() => {
    if (!autoRecognize.current) return;
    autoRecognize.current = false;
    recognize({ uri: params.photo }, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Face montrée dans le cadre, et remplacée par la photo prise ou choisie.
  const [side, setSide] = useState('image'); // 'image' (recto) | 'back' (verso)
  const pickPhoto = async (camera) => {
    if (camera) {
      const perm = await ImagePicker.requestCameraPermissionsAsync();
      if (!perm.granted) return;
    }
    const res = camera
      ? await ImagePicker.launchCameraAsync({ quality: 0.8, allowsEditing: true, aspect: [63, 88] })
      : await ImagePicker.launchImageLibraryAsync({ mediaTypes: 'images', quality: 0.8, allowsEditing: true, aspect: [63, 88] });
    if (!res.canceled) set(side)(res.assets[0].uri);
  };

  const saving = useRef(false); // (deux touchers rapprochés n'ajoutent pas la carte deux fois)
  const save = async () => {
    if (saving.current) return;
    if (!form.name.trim()) {
      Alert.alert(t('Nom manquant'), t('Indique au moins le nom du joueur ou du personnage.'));
      return;
    }
    saving.current = true;
    const image = await keepPhoto(form.image).catch(() => form.image);
    const back = await keepPhoto(form.back, '-back').catch(() => form.back);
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
      back,
    }, existing?.key);
    if (fromScan) leave(true); else router.back();
  };

  const del = () =>
    Alert.alert(t('Retirer cette carte ?'), t('Elle sera supprimée de ta collection.'), [
      { text: t('Annuler'), style: 'cancel' },
      { text: t('Retirer'), style: 'destructive', onPress: () => { remove(existing.key); if (fromScan) leave(true); else router.back(); } },
    ]);

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: existing ? t('Modifier la fiche') : t('Ajouter une carte Topps') }} />
      <KeyboardSpace>
      <ScrollView contentContainerStyle={styles.page} keyboardShouldPersistTaps="handled">
        {!existing ? (
          <Pressable style={styles.save} onPress={scanCard} disabled={lens === 'busy'}>
            {lens === 'busy' ? <ActivityIndicator size="small" color={colors.onAccent} /> : <Ionicons name="scan" size={20} color={colors.onAccent} />}
            <Text style={styles.saveText}>{lens === 'busy' ? t('Reconnaissance de la carte…') : t('Scanner la carte Topps')}</Text>
          </Pressable>
        ) : null}
        <View style={styles.photoRow}>
          <View style={{ gap: 6 }}>
            <View style={styles.photo}>
              {form[side] ? <Image source={form[side]} style={{ width: '100%', height: '100%' }} contentFit="cover" /> : <Ionicons name="image-outline" size={40} color={colors.muted} />}
            </View>
            <View style={styles.sides}>
              {[['image', t('Recto')], ['back', t('Verso')]].map(([k, label]) => (
                <Pressable key={k} style={[styles.side, side === k && styles.chipOn]} onPress={() => setSide(k)} accessibilityRole="button" accessibilityState={{ selected: side === k }}>
                  <Text style={[styles.sideText, side === k && styles.chipTextOn]} numberOfLines={1} adjustsFontSizeToFit>{label}</Text>
                </Pressable>
              ))}
            </View>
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
        {REFUSED[lens] ? (
          <View style={styles.checkBox}>
            <View style={styles.checkRow}>
              <Ionicons name="information-circle" size={20} color={colors.text} />
              <Text style={styles.checkText}>{`${REFUSED[lens]()} ${t('La fiche est remplie avec le texte lu sur la carte : vérifie chaque champ.')}`}</Text>
            </View>
            {lens === 'account' || lens === 'confirm' ? (
              <Pressable style={[styles.pcBtn, { alignSelf: 'flex-start' }]} onPress={() => router.navigate('/menu')} accessibilityRole="button">
                <Ionicons name="person" size={16} color={colors.accent} />
                <Text style={styles.photoBtnText}>{lens === 'account' ? t('Se connecter') : t('Profil')}</Text>
              </Pressable>
            ) : null}
          </View>
        ) : null}

        {priceEnabled && check ? (
          <View style={[styles.checkBox, check.ok && { backgroundColor: colors.successSoft }, check !== 'busy' && !check.ok && { backgroundColor: colors.dangerSoft }]}>
            {check === 'busy' ? (
              <View style={styles.checkRow}>
                <ActivityIndicator size="small" color={colors.accent} />
                <Text style={styles.checkText}>{t('Vérification de la fiche au catalogue…')}</Text>
              </View>
            ) : check.ok ? (
              <View style={styles.checkRow}>
                <Ionicons name="checkmark-circle" size={20} color={colors.success} />
                <Text style={styles.checkText}>{t('Carte vérifiée : elle existe bien au catalogue ({0}).', { 0: check.label })}</Text>
              </View>
            ) : (
              <>
                <View style={styles.checkRow}>
                  <Ionicons name="alert-circle" size={20} color={colors.danger} />
                  <Text style={styles.checkText}>
                    {check === 'none'
                      ? t('Aucune carte de ce nom au catalogue : vérifie le nom.')
                      : check.missing
                        ? t('Carte absente du catalogue des cotes (trop récente ou non référencée) : la fiche reste telle que lue sur la carte, sans cote automatique. Vérifie les champs avant d’ajouter.')
                      : check.choose
                        ? t('Plusieurs cartes existent avec ces informations : touche la tienne dans la liste de la cote, plus bas.')
                        : t('Cette carte n’existe pas telle quelle au catalogue : corrige les champs en rouge, puis vérifie à nouveau.')}
                  </Text>
                </View>
                <Pressable style={[styles.pcBtn, { alignSelf: 'flex-start' }]} onPress={() => searchPrice()} disabled={!form.name.trim()}>
                  <Ionicons name="refresh" size={16} color={colors.accent} />
                  <Text style={styles.photoBtnText}>{t('Vérifier la fiche')}</Text>
                </Pressable>
              </>
            )}
          </View>
        ) : null}

        <Field label={t('Nom (joueur, personnage) *')} value={form.name} onChangeText={set('name')} warn={warned('nom')} />

        <View style={{ gap: 6 }}>
          <Text style={styles.label}>{t('Catégorie')}</Text>
          <View style={styles.chips}>
            {(form.sport && !allSports ? [form.sport] : SPORTS).map((sp) => (
              <Pressable
                key={sp}
                style={[styles.chip, form.sport === sp && styles.chipOn]}
                onPress={() => {
                  if (form.sport === sp && !allSports) return setAllSports(true);
                  set('sport')(sp);
                  setAllSports(false);
                }}>
                <Text style={[styles.chipText, form.sport === sp && styles.chipTextOn]}>{t(sp)}{form.sport === sp && !allSports ? '  ▾' : ''}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        <Field label={t('Équipe / univers')} value={form.team} onChangeText={set('team')} />

        <Field label={t('Série')} value={form.series} onChangeText={set('series')} warn={warned('série')} placeholder={t('ex. Topps Chrome, Match Attax, Star Wars Chrome')} />

        <View style={styles.row2}>
          <Field label={t('Année / saison')} value={form.year} onChangeText={set('year')} style={{ flex: 1 }} warn={warned('année')} />
          <Field label={t('Numéro')} value={form.number} onChangeText={set('number')} style={{ flex: 1 }} warn={warned('numéro')} />
        </View>

        <View style={styles.row2}>
          <Field label={t('Parallèle')} value={form.parallel} onChangeText={set('parallel')} placeholder={t('ex. Refractor, Gold')} style={{ flex: 1 }} />
          <Field label={t('Numérotée')} value={form.serial} onChangeText={set('serial')} placeholder="12/99" style={{ flex: 1 }} />
        </View>
        {runHint && !form.pc && !(pcState?.card && !pcState.all) ? (
          <View style={styles.runHint}>
            {runHint.names.length === 1 && form.parallel === runHint.names[0] ? (
              <Text style={styles.hint}>{t('Parallèle déduit du tirage /{0} de cette série.', { 0: runHint.run })}</Text>
            ) : (
              <>
                <Text style={styles.hint}>{t('Tirés à {0} exemplaires dans cette série — touche le tien :', { 0: runHint.run })}</Text>
                <View style={styles.chips}>
                  {runHint.names.map((n) => (
                    <Pressable key={n} style={[styles.chip, form.parallel === n && styles.chipOn]} onPress={() => set('parallel')(form.parallel === n ? '' : n)}>
                      <Text style={[styles.chipText, form.parallel === n && styles.chipTextOn]}>{n}</Text>
                    </Pressable>
                  ))}
                </View>
              </>
            )}
            <Pressable onPress={() => Linking.openURL(runHint.source)} hitSlop={6}>
              <Text style={styles.runSource}>{t('Liste des parallèles : {0}', { 0: hostOf(runHint.source) })}</Text>
            </Pressable>
          </View>
        ) : null}

        <View style={styles.chips}>
          {[['rookie', t('Recrue (RC)')], ['auto', t('Autographe')], ['relic', t('Patch / relique')]].map(([k, label]) => (
            <Pressable key={k} style={[styles.chip, form[k] && styles.chipOn]} onPress={() => set(k)(!form[k])}>
              <Ionicons name={form[k] ? 'checkbox' : 'square-outline'} size={16} color={form[k] ? colors.onAccent : colors.muted} />
              <Text style={[styles.chipText, form[k] && styles.chipTextOn]}>{label}</Text>
            </Pressable>
          ))}
        </View>

        <View style={styles.row2}>
          <Field label={t('Prix estimé ({0}, à l\'unité)', { 0: CURRENCY_SYMBOLS[getDisplayCurrency()] })} value={form.price} onChangeText={typePrice} keyboardType="decimal-pad" placeholder="—" style={{ flex: 1 }} />
          <Field label={t('Prix d\'achat ({0})', { 0: CURRENCY_SYMBOLS[getDisplayCurrency()] })} value={form.purchase} onChangeText={set('purchase')} keyboardType="decimal-pad" placeholder="—" style={{ flex: 1 }} />
        </View>

        {priceEnabled ? (
          <View style={styles.pcBox}>
            <View style={styles.pcHead}>
              <Text style={styles.pcTitle}>{t('Cote PriceCharting')}</Text>
              <Pressable style={styles.pcBtn} onPress={() => (form.pc ? choosePc(form.pc, form.pc.auto, true) : searchPrice())} disabled={pcState === 'busy' || !(form.name.trim() || numKeyOf(form.number))}>
                {pcState === 'busy' ? <ActivityIndicator size="small" color={colors.accent} /> : <Ionicons name="trending-up" size={16} color={colors.accent} />}
                <Text style={styles.photoBtnText}>{form.pc ? t('Actualiser') : t('Chercher la cote')}</Text>
              </Pressable>
            </View>
            {pcState === 'busy' ? <Text style={styles.hint}>{t('Recherche de la carte dans le catalogue des cotes : série, année, numéro puis versions…')}</Text> : null}
            {unread && !form.name.trim() ? <Text style={styles.hint}>{t('Nom illisible sur la photo : choisis ta carte ci-dessous, ou écris son nom.')}</Text> : !form.name.trim() && !numKeyOf(form.number) ? <Text style={styles.hint}>{t('Renseigne au moins le nom de la carte pour chercher sa cote.')}</Text> : null}
            {pcState === 'none' ? <Text style={styles.hint}>{t('Aucune carte trouvée sur PriceCharting : vérifie l’année, la série et le numéro.')}</Text> : null}
            {pcState === 'error' ? <Text style={styles.hint}>{t('Cote indisponible pour le moment (réseau ou service).')}</Text> : null}
            {pcState?.ranked ? (
              <>
                {pcState.choices && !pcState.card && !pcState.all ? (
                  <>
                    <Text style={styles.hint}>{t('Plusieurs cartes correspondent : laquelle est la tienne ?')}</Text>
                    {pcState.choices.map((versions) => (
                      <Pressable
                        key={versions[0].id}
                        style={styles.pcItem}
                        onPress={() => {
                          // Carte désignée : fiche alignée dessus, puis ses versions proposées.
                          fillFromCatalog(versions[0]);
                          setCheck({ ok: true, label: `${versions[0].name.replace(/\s*\[.*?\]/g, '')} · ${versions[0].set}` });
                          if (versions.length === 1) choosePc(versions[0]);
                          else showVersions(versions, form, pcState);
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.pcName}>{versions[0].name.replace(/\s*\[.*?\]/g, '')}</Text>
                          <Text style={styles.hint}>{versions[0].set} · {t('{0} versions', { 0: versions.length })}</Text>
                        </View>
                        <Ionicons name="chevron-forward" size={16} color={colors.muted} />
                      </Pressable>
                    ))}
                    <Pressable onPress={() => setPcState({ ...pcState, all: true })}>
                      <Text style={styles.readHint}>{t('Ce n’est pas cette carte : voir tous les résultats')}</Text>
                    </Pressable>
                  </>
                ) : pcState.card && !pcState.all ? (
                  <>
                    <Text style={styles.readHint}>{t('Carte trouvée : {0}', { 0: `${pcState.card[0].name.replace(/\s*\[.*?\]\s*/g, ' ')} · ${pcState.card[0].set}` })}</Text>
                    <Text style={styles.hint}>
                      {pcState.likely
                        ? t('Numérotée /{0} : dans cette série, seules ces versions sont tirées à {0} exemplaires. Touche la tienne (couleur, finition).', { 0: printRun(form.serial) })
                        : printRun(form.serial)
                          ? t('Ta carte est numérotée /{0} : touche sa couleur et sa finition (les plus probables d’abord).', { 0: printRun(form.serial) })
                          : t('Quelle version as-tu ? (bordure, reflet, numérotation au dos…)')}
                    </Text>
                    {/* Dernière étape : la numérotation (à laisser vide si la carte n'est pas numérotée) et la version. */}
                    <Field label={t('Numérotée')} value={form.serial} onChangeText={set('serial')} placeholder={t('ex. 12/99 — vide si non numérotée')} />
                    {(pcState.likely && !pcState.allVersions ? pcState.card.slice(0, pcState.likely) : pcState.card).map((p) => (
                      <Pressable key={p.id} style={styles.pcItem} onPress={() => choosePc(p)}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.pcName}>{p.name.match(/\[(.*?)\]/)?.[1] || t('Base (sans parallèle)')}</Text>
                          {p.set !== pcState.card[0].set ? <Text style={styles.hint}>{p.set}</Text> : null}
                          {pcState.boxes?.[p.id] ? <Text style={styles.hint}>{t('Boîtes {0} uniquement', { 0: pcState.boxes[p.id] })}</Text> : null}
                        </View>
                        {p.prices.ungraded != null ? <Text style={styles.pcValue}>{formatPrice(p.prices.ungraded, 'USD')}</Text> : <Ionicons name="chevron-forward" size={16} color={colors.muted} />}
                      </Pressable>
                    ))}
                    {(pcState.others || []).map((o) => (
                      <Pressable
                        key={o.name}
                        style={styles.pcItem}
                        onPress={() => {
                          rememberVersion(pcState.card[0].set, form.serial, o.name);
                          set('parallel')(o.name);
                          setPcState(null);
                        }}
                      >
                        <View style={{ flex: 1 }}>
                          <Text style={styles.pcName}>{o.name}</Text>
                          {o.box ? <Text style={styles.hint}>{t('Boîtes {0} uniquement', { 0: o.box })}</Text> : null}
                        </View>
                        <Text style={styles.hint}>{t('Pas encore cotée')}</Text>
                      </Pressable>
                    ))}
                    {pcState.likely && !pcState.allVersions ? (
                      <Pressable onPress={() => setPcState({ ...pcState, allVersions: true })}>
                        <Text style={styles.readHint}>{plural(pcState.card.length - pcState.likely, 'Voir l’autre version', 'Voir les {n} autres versions')}</Text>
                      </Pressable>
                    ) : null}
                    {pcState.runSource ? (
                      <Pressable onPress={() => Linking.openURL(pcState.runSource)} hitSlop={6}>
                        <Text style={styles.runSource}>{t('Liste des parallèles : {0}', { 0: hostOf(pcState.runSource) })}</Text>
                      </Pressable>
                    ) : null}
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
                {PC_GRADES
                  .filter(([k]) => form.pc.prices?.[k] != null)
                  .map(([k, label]) => (
                    <Pressable key={k} style={styles.pcRow} onPress={() => chooseGrade(k)} accessibilityState={{ selected: form.pc.grade === k }}>
                      <Text style={[styles.pcGrade, form.pc.grade === k && { color: colors.text, fontWeight: '700' }]}>{t(label)}{form.pc.grade === k ? ' ✓' : ''}</Text>
                      <Text style={styles.pcValue}>{formatPrice(form.pc.prices[k], 'USD')}</Text>
                    </Pressable>
                  ))}
                <Text style={styles.hint}>{t('Touche une cote pour en faire le prix estimé.')}</Text>
                <Text style={styles.hint}>{form.pc.grade ? t('Ce prix suit la cote ✓ et se met à jour tout seul une fois par jour.') : t('Prix saisi à la main : il n’est jamais modifié automatiquement.')}</Text>
                {/* Mention demandée par PriceCharting : source et lien vers la page de la carte (cartes de sport : site
                    jumeau SportsCardsPro, identifiants « s:… »). */}
                <Pressable style={styles.pcCredit} onPress={() => Linking.openURL(pcUrl(form.pc.id))}>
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

        <Button icon="checkmark" label={existing ? t('Enregistrer') : t('Ajouter à ma collection')} onPress={save} />
        {existing ? <Button kind="danger" label={t('Retirer de ma collection')} onPress={del} /> : null}
      </ScrollView>
      </KeyboardSpace>
      {progress ? (
        <View style={styles.progressPage}>
          <ActivityIndicator size="large" color={colors.accent} />
          <Text style={styles.progressTitle}>{t('Analyse de la carte')}</Text>
          <View style={styles.progressBar}>
            <View style={[styles.progressFill, { width: `${Math.round(progress.pct)}%` }]} />
          </View>
          <Text style={styles.progressPct}>{Math.round(progress.pct)} %</Text>
          <Text style={styles.progressLabel}>{progress.label}</Text>
        </View>
      ) : null}
    </View>
  );
}

// Photo pas cherchée sur le web : pourquoi (voir lookupWeb, src/lib/webLens.js).
const REFUSED = {
  account: () => t('Connecte-toi pour que la photo soit reconnue (compte gratuit).'),
  confirm: () => t('Confirme ton adresse e-mail pour que la photo soit reconnue : ouvre le lien reçu par e-mail.'),
  day: () => t('Tu as atteint la limite de photos reconnues pour aujourd’hui : elle repart à zéro demain.'),
  pause: () => t('La reconnaissance des photos est en pause pour le moment.'),
};

// Champs vérifiés au catalogue (libellés renvoyés par pcMatch → champ de la fiche).
const HALF_WIDTH = new Set(['serial', 'number', 'year', 'series', 'parallel', 'price', 'purchase']);
const CHECKED = { name: 'nom', series: 'série', year: 'année', number: 'numéro' };
// Heure de la cote (hors rendu).
const stamp = () => Date.now();

function Field({ label, style, multiline, warn, ...props }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={[{ gap: 6 }, style]}>
      <Text style={[styles.label, warn && { color: colors.danger }]}>{label}</Text>
      <TextInput
        {...props}
        multiline={multiline}
        style={[styles.input, multiline && { minHeight: 70, textAlignVertical: 'top' }, warn && { borderColor: colors.danger }]}
        placeholderTextColor={colors.muted}
      />
    </View>
  );
}

const useStyles = themedStyles((colors) => ({
  runHint: { gap: 8, marginTop: -4 },
  runSource: { color: colors.muted, fontSize: 12.5, textDecorationLine: 'underline' },
  page: { padding: 16, paddingTop: 4, gap: 16, paddingBottom: 32 },
  photoRow: { flexDirection: 'row', gap: 16, alignItems: 'center' },
  photo: { width: 122, aspectRatio: 63 / 88, borderRadius: 9, backgroundColor: colors.surface, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  sides: { flexDirection: 'row', padding: 3, borderRadius: 18, backgroundColor: colors.surfaceAlt, width: 122 },
  side: { flex: 1, minHeight: 30, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4, borderRadius: 15 },
  sideText: { color: colors.muted, fontWeight: '600', fontSize: 12.5 },
  photoBtn: { flexDirection: 'row', alignItems: 'center', gap: 9, minHeight: 46, backgroundColor: colors.surface, borderRadius: 23, paddingHorizontal: 16, paddingVertical: 6 },
  photoBtnText: { flexShrink: 1, color: colors.text, fontWeight: '600', fontSize: 14 },
  hint: { color: colors.muted, fontSize: 12.5, lineHeight: 18 },
  label: { color: colors.muted, fontSize: 13.5 },
  input: { backgroundColor: colors.surface, borderColor: 'transparent', borderWidth: 1.5, borderRadius: 16, color: colors.text, paddingHorizontal: 15, paddingVertical: 11, fontSize: 15.5, fontWeight: '500' },
  row2: { flexDirection: 'row', gap: 10 },
  readHint: { color: colors.text, fontSize: 13.5, lineHeight: 19, fontWeight: '600' },
  progressPage: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 14 },
  progressTitle: { color: colors.text, fontSize: 21, fontWeight: '700', letterSpacing: -0.5 },
  progressBar: { width: '100%', height: 6, borderRadius: 3, backgroundColor: colors.surfaceAlt, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: colors.accent, borderRadius: 3 },
  progressPct: { color: colors.text, fontSize: 40, lineHeight: 46, fontWeight: '700', letterSpacing: -1.6 },
  progressLabel: { color: colors.muted, fontSize: 14, textAlign: 'center' },
  checkBox: { borderRadius: radius, padding: 14, gap: 12, backgroundColor: colors.surface },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  checkText: { color: colors.text, fontSize: 13.5, lineHeight: 19, flex: 1 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 38, paddingHorizontal: 14, borderRadius: 19, backgroundColor: colors.surface },
  chipOn: { backgroundColor: colors.accent },
  chipText: { color: colors.text, fontWeight: '600', fontSize: 14 },
  chipTextOn: { color: colors.onAccent },
  pcBox: { backgroundColor: colors.surface, borderRadius: radius, padding: 16, gap: 10 },
  pcHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10 },
  pcTitle: { flexShrink: 1, color: colors.text, fontWeight: '700', fontSize: 17, letterSpacing: -0.3 },
  pcBtn: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 38, paddingHorizontal: 14, borderRadius: 19, backgroundColor: colors.surfaceAlt },
  pcItem: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 11, borderTopWidth: 1, borderTopColor: colors.border },
  pcName: { color: colors.text, fontWeight: '600', fontSize: 14.5 },
  pcRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingVertical: 10, borderTopWidth: 1, borderTopColor: colors.border },
  pcGrade: { flexShrink: 1, color: colors.muted, fontSize: 14 },
  pcCredit: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start' },
  pcCreditText: { color: colors.text, fontWeight: '600', fontSize: 13.5, textDecorationLine: 'underline' },
  pcValue: { color: colors.text, fontWeight: '700', fontSize: 14.5 },
  qtyRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  stepBtn: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  qty: { color: colors.text, fontWeight: '700', fontSize: 17, minWidth: 36, textAlign: 'center' },
  save: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9, minHeight: 52, backgroundColor: colors.accent, borderRadius: 26, paddingHorizontal: 18 },
  saveText: { color: colors.onAccent, fontWeight: '700', fontSize: 15.5 },
}));
