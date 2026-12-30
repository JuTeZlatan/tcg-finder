import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { router, useIsFocused, useLocalSearchParams, useNavigation } from 'expo-router';
import { ActivityIndicator, Alert, Animated, BackHandler, PanResponder, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '../../components/Text';
import AppHeader, { LightStatusBar } from '../../components/AppHeader';
import { Button, Chip, RoundButton } from '../../components/ui';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { activateKeepAwakeAsync, deactivateKeepAwake } from 'expo-keep-awake';
import { Image } from '../../components/RemoteImage';
import CardImage from '../../components/CardImage';
import { Ionicons } from '@expo/vector-icons';
import { getTcg, dataLang } from '../../api';
import { IMAGE_MIN, addLanguageScores, agreed, applyLanguage, choicesOf, confirmLanguage, fromImage, identify, nameRead, SURE, TWO_CHOICES, withVisual } from '../../lib/scan';
import { prepareVisualIndex, visualCandidates, withImages } from '../../lib/visualIndex';
import { available as LIVE, CardScannerView } from '../../../modules/card-vision';
import { cropToFrame, discard, readCard, readCardQuick } from '../../lib/scanImage';
import { detectCodes, nameCandidates, pickLanguage } from '../../lib/scanDetect';
import { useCardLang, CARD_LANGS } from '../../lib/cardLang';
import { useCollection, ownedQty } from '../../lib/collection';
import { useAsync } from '../../lib/useAsync';
import { averagePrice, formatPrice, getUsdToEur } from '../../lib/prices';
import { DarkTheme, ThemeScope, radius, themedStyles, useColors, useThemeMode } from '../../lib/theme';
import { GAME_ICONS } from '../../lib/gameIcons';
import { useFinishChoice } from '../../components/collection';
import { useSettings } from '../../lib/settings';
import { readStore, writeStore } from '../../lib/fileStore';
import { finishLabel, finishesOf, storedFinish } from '../../lib/finishes';
import { errorText } from '../../lib/errors';
import { plural, t } from '../../lib/i18n';
import { scanFeedback } from '../../lib/scanFeedback';
import { canUse } from '../../lib/premium';

// Fiabilité (voir lib/scan.js) : ≥ 95 % → carte validée ; 90-95 % → deux choix proposés ; en dessous → on continue
// à lire (chaque image qui relit le même code renforce la fiabilité).
// Rafale automatique : lecture en continu, mais une carte n'est ajoutée que si son code imprimé est lu dans le cadre
// (jamais sur un simple décor). La carte n'est pas ajoutée deux fois tant qu'elle reste dans le cadre : il faut la
// retirer (cadre vide deux fois) puis la représenter pour compter un 2e exemplaire.
// Mode une carte : jusqu'à SINGLE_TRIES photos, arrêt dès que le résultat est sûr.
const SINGLE_TRIES = 10;
// Entre 90 et 95 % : deux choix proposés tout de suite si deux versions sont à égalité (relire n'y changera rien),
// sinon après quelques images (la fiabilité a pu monter à 95 % entre-temps).
const settle = (conf, tie, agree) => conf >= SURE || (conf >= TWO_CHOICES && (tie || agree >= 3));
const AUTO_PAUSE = 250; // entre deux photos (sans caméra analysée en direct)
const FRAME_TIMEOUT = 15000; // sans image passé ce délai (caméra bloquée) : null
// Une carte porte toujours du texte (nom, effet…) : sans code ni texte, le cadre est vide.
const hasCard = (cardText, hasCode) => hasCode || String(cardText || '').replace(/[^A-Za-zÀ-ÿ0-9\u3040-\u30ff\u4e00-\u9fff]/g, '').length >= 30;
// Code(s) lu(s) : sert à reconnaître la même carte d'une image à l'autre.
const codeOf = (result) => result.detections?.map((d) => d.code).join(' ') || result.candidates?.[0]?.id || null;
// Fiabilité d'un résultat ; si ce n'est pas sûr (ou deux versions à égalité), la carte filmée est comparée aux
// images officielles des candidates.
// Reconnaissance par l'image seule (index de toutes les cartes, `visual`) : retenue quand le texte n'a rien donné
// de sûr ; si les deux désignent la même carte, la fiabilité est renforcée.
async function evaluate(first, fp, text, agree, visual) {
  const quick = first.candidates.length ? agreed(first, agree) : 0;
  let best = { result: first, confidence: quick };
  if (fp && first.candidates.length && !(quick >= SURE && !first.tie)) {
    const result = await withVisual(first, fp, text);
    best = { result, confidence: agreed(result, agree) };
  }
  if (visual?.length && best.confidence < SURE) {
    const byImage = fromImage(visual, text);
    const seen = byImage.candidates[0];
    const list = best.result.candidates || [];
    const at = seen ? list.findIndex((c) => c.tcgId === seen.tcgId && c.id === seen.id) : -1;
    if (at >= 0) {
      // L'illustration désigne une des cartes qui portent le code lu (« 224/182 » : Ariane ou Tutankafer-ex) : elle
      // départage, et passe en tête.
      // Même illustration pour plusieurs de ces cartes (rune R03a de Vendetta et d'Unleashed, rééditions) : l'image ne
      // départage pas, toutes passent en tête et l'égalité reste (choix proposé, jamais de validation seule).
      const same = byImage.tie ? byImage.candidates.filter((c) => Math.abs(c.visual - seen.visual) < 1e-6) : [seen];
      // Version de même nom sans photo (pas encore publiée) : l'image ne peut pas l'écarter, elle reste au choix.
      const base = (n) => String(n || '').toLowerCase();
      const unseen = list.filter((c, i) => i !== at && !c.image && base(c.name) === base(list[at].name));
      const front = list.filter((c, i) => i === at || unseen.includes(c) || same.some((s) => s.tcgId === c.tcgId && s.id === c.id));
      const candidates = [...front, ...list.filter((c) => !front.includes(c))];
      const tie = front.length > 1;
      const confidence = Math.min(0.995, Math.max(best.confidence, byImage.confidence) + 0.03);
      best = { result: { ...best.result, candidates, tie }, confidence: tie ? Math.min(confidence, 0.94) : confidence };
    } else if (!first.detections?.length && byImage.confidence > best.confidence) {
      // Aucun code lu (recherche par le nom au mieux) : la carte reconnue par l'image, retenue seulement si son nom
      // est aussi lu (voir la rafale).
      // Un code lu n'est jamais remplacé par une carte qui ne le porte pas (ex. Balbuto de Pierre 083 pour 224/182) :
      // les lectures de ce code ne sont pas des preuves pour elle.
      await withImages(byImage.candidates);
      best = { result: byImage, confidence: byImage.confidence };
    }
  }
  return best;
}
const EMPTY_FRAMES = 2;
const KEEP_AWAKE = 'scan-rafale';
const NAME_AFTER = 2; // rafale : carte vue sans code exploitable pendant 2 images → recherche par nom + illustration…
const NAME_EVERY = 2; // … puis une image sur deux
// Carte déjà ajoutée toujours dans le cadre : même code, ou même nom (code relu un peu différemment, autre version
// trouvée d'une image à l'autre). Pour un 2e exemplaire, la carte est retirée du cadre puis représentée.
const sameCard = (present, code, name) =>
  present.code === code || present.name.toLowerCase() === String(name).toLowerCase();
// Après un ajout, une autre carte n'est acceptée qu'après ce délai (la carte ajoutée est souvent encore relue).
const AFTER_ADD = 1500;
// Rafale : carte devant la caméra depuis ce délai sans être validée → ses 3 possibilités les plus probables sont
// proposées à l'écran (un toucher l'ajoute, avec le choix de la version).
const SUGGEST_AFTER = 4000;
const SUGGEST_MAX = 3;
const SUGGEST_MIN = 0.7; // possibilité proposée seulement au-delà de 70 %
// Pourcentage de chaque possibilité : la fiabilité du résultat pour la première, au prorata du score pour les autres.
// Aucune au-delà de SUGGEST_MIN : null (rien n'est proposé, la lecture continue).
const suggestionsOf = ({ result, confidence }) => {
  const list = result.candidates || [];
  const top = list[0]?.score || 1;
  // (carte trouvée par son nom seul : sa fiabilité de validation reste basse, plusieurs versions du même nom ; la
  // ressemblance de chaque carte, nom, code et image compris, compte alors, jamais au-delà de 94 %)
  const shown = list.slice(0, SUGGEST_MAX)
    .map((c, i) => ({ c, pct: Math.max(i ? Math.min(confidence, confidence * Math.max(0, c.score) / top) : confidence, Math.min(0.94, c.score || 0)) }))
    .filter((x) => x.pct >= SUGGEST_MIN);
  return shown.length ? shown : null;
};
// Possibilités inchangées (mêmes cartes, mêmes pourcentages affichés) : l'affichage actuel est gardé, sans redessiner
// l'écran à chaque image.
const keepSame = (prev, next) => {
  const key = (l) => (l || []).map((x) => `${x.c.tcgId}:${x.c.id}:${Math.round(x.pct * 100)}`).join('|');
  return prev && next && key(prev) === key(next) ? prev : next;
};

// Fiche d'une carte reconnue : dans la langue de ses données, à défaut en anglais (carte absente de cette langue,
// ex. après un changement de langue).
const loadCard = (tcg, c) => tcg.getCard(c.id, c.setId, c.dataLang ?? c.lang).catch(() => tcg.getCard(c.id, c.setId, 'en'));
// Langues possibles d'un exemplaire : celles du jeu (toutes pour un jeu affiché en anglais faute de données).
const langsOf = (tcg) => (tcg.englishFallback ? CARD_LANGS : tcg.languages);
const withLang = (c, lang) => ({ ...c, lang, dataLang: dataLang(getTcg(c.tcgId), lang) });
// Textes lus sur les images d'une même carte, gardés pour confirmer sa langue (les plus longs, sans doublons).
const addText = (texts, text) => [...new Set([...(texts || []), text])].sort((a, b) => b.length - a.length).slice(0, 6);
// Langue confirmée appliquée à une liste de cartes trouvées (copie ; jeux à code de langue imprimé inchangés).
const relang = (list, lang) => applyLanguage(list.map((x) => ({ ...x })), lang);

// Langue de l'exemplaire scanné : seulement la langue détectée ; les autres n'apparaissent qu'en la touchant
// (correction exceptionnelle).
function LangPicker({ c, onPick }) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);
  const langs = langsOf(getTcg(c.tcgId));
  if (!open || langs.length < 2) {
    return (
      <Pressable onPress={() => setOpen(langs.length > 1)} hitSlop={6} style={[styles.langChip, styles.langChipActive, { alignSelf: 'flex-start' }]} accessibilityLabel={t('Langue de la carte')}>
        <Text style={[styles.langChipText, styles.langChipTextActive]}>{c.lang.toUpperCase()}</Text>
      </Pressable>
    );
  }
  return (
    <View style={styles.langRow}>
      {langs.map((l) => (
        <Pressable key={l} onPress={() => { setOpen(false); if (l !== c.lang) onPick(l); }} hitSlop={4} style={[styles.langChip, l === c.lang && styles.langChipActive]}>
          <Text style={[styles.langChipText, l === c.lang && styles.langChipTextActive]}>{l.toUpperCase()}</Text>
        </Pressable>
      ))}
    </View>
  );
}

// Valeur (en euros) d'une carte reconnue, pour le son et la vibration du scan.
async function cardValue(c, source) {
  const tcg = getTcg(c.tcgId);
  const [full, fx] = await Promise.all([loadCard(tcg, c), getUsdToEur()]);
  return averagePrice(full.prices, fx, { source })?.value ?? null;
}

// Appareil photo toujours sombre ; résultats et liste de la rafale dans le thème de l'appli.
export default function ScanScreen() {
  const mode = useThemeMode();
  return <DarkTheme><Scanner appMode={mode} /></DarkTheme>;
}

function Scanner({ appMode }) {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const colors = useColors();
  const { settings } = useSettings(); // réaffiche aussi les prix quand la devise (ou le taux du jour) change
  // Son / vibration d'une carte reconnue (réglages lus au moment du scan, sans relancer la boucle de lecture).
  const feedbackSettings = useRef(settings);
  useEffect(() => { feedbackSettings.current = settings; }, [settings]);
  const feedback = useCallback((card) => {
    const { scanSound, scanVibrate, priceSource } = feedbackSettings.current;
    if (scanSound === false && scanVibrate === false) return;
    cardValue(card, priceSource)
      .catch(() => null)
      .then((value) => scanFeedback(value, { sound: scanSound !== false, vibrate: scanVibrate !== false }));
  }, []);
  const [permission, requestPermission] = useCameraPermissions();
  const focused = useIsFocused();
  const camera = useRef(null);
  const [ready, setReady] = useState(LIVE); // caméra en direct : prête d'office
  const [torch, setTorch] = useState(false);
  const [state, setState] = useState({ step: 'camera' }); // camera | analyzing | result | batch
  const { cardLang } = useCardLang();
  // Reconnaissance par l'image seule : index des jeux de la collection préparés en arrière-plan (téléchargés une fois).
  const { items: owned } = useCollection();
  const ownedGames = [...new Set(owned.map((i) => i.tcg))].sort().join(',');
  const [imageSearch, setImageSearch] = useState(false);
  useEffect(() => {
    if (!focused) return;
    prepareVisualIndex(new Set(ownedGames ? ownedGames.split(',') : []), cardLang).then((n) => setImageSearch(n > 0)).catch(() => {});
  }, [focused, ownedGames, cardLang]);
  const langRef = useRef(cardLang);
  useEffect(() => { langRef.current = cardLang; }, [cardLang]);
  // Scan en rafale : chaque carte lue rejoint une liste, vérifiée puis ajoutée d'un coup.
  // Topps : même caméra, même déclencheur ; la photo de la carte ouvre ensuite sa fiche Topps, remplie d'après la
  // recherche de la photo sur le web (scan à part des jeux, réservé plus tard aux abonnés : src/lib/premium.js).
  const [mode, setMode] = useState('single'); // single | batch | topps
  const MODES = canUse('toppsScan') ? ['single', 'batch', 'topps'] : ['single', 'batch'];
  // Ouvert sur le mode Topps (« Scanner une carte Topps » de la collection).
  const { mode: modeParam, at: modeAt } = useLocalSearchParams();
  const [seenModeAt, setSeenModeAt] = useState(null);
  if (modeAt !== seenModeAt) {
    setSeenModeAt(modeAt);
    if (modeParam === 'topps' && canUse('toppsScan')) setMode('topps');
  }
  // Glisser le doigt sur l'écran de scan : vers la gauche → onglet suivant, vers la droite → précédent (comme les
  // onglets en haut). Seulement un geste nettement horizontal : les touchers des boutons ne sont pas gênés.
  const idle = state.step === 'camera'; // pas pendant une lecture
  const swipe = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponder: (_, g) => idle && Math.abs(g.dx) > 24 && Math.abs(g.dx) > 2 * Math.abs(g.dy),
    onPanResponderRelease: (_, g) => {
      if (Math.abs(g.dx) < 60) return;
      setMode((m) => {
        const i = MODES.indexOf(m) + (g.dx < 0 ? 1 : -1);
        return MODES[Math.max(0, Math.min(MODES.length - 1, i))];
      });
    },
  }), [idle]); // eslint-disable-line react-hooks/exhaustive-deps
  const [batch, setBatch] = useState([]);
  // Modification d'une carte de la rafale (version choisie sous le bandeau ou dans la liste).
  const patchRow = useCallback((key, p) => setBatch((b) => b.map((r) => (r.key === key ? { ...r, ...p } : r))), []);

  // Position de l'aperçu et du cadre à l'écran : la photo est recadrée sur la carte avant la lecture.
  const layout = useRef({ view: null, frame: null });
  const onViewLayout = useCallback((e) => { layout.current.view = e.nativeEvent.layout; }, []);
  const onFrameLayout = useCallback((e) => { layout.current.frame = e.nativeEvent.layout; }, []);
  // Caméra analysée en direct (Android) : chaque image analysée arrive par onFrame ; nextFrame() attend la suivante.
  const scanner = useRef(null);
  const waiters = useRef([]);
  const onFrame = useCallback((e) => {
    const { codeText, cardText, fingerprint, script, box, visual: matches } = e.nativeEvent;
    const text = [codeText, cardText].filter(Boolean).join('\n');
    // Image lue avec le lecteur japonais / chinois sur une carte latine : texte inutilisable (charabia), seule
    // image ignorée (les autres images, lues avec le lecteur latin, suffisent).
    const cjk = (text.match(/[぀-ヿ一-鿿\uac00-\ud7af]/g) || []).length;
    if ((script === 'ja' || script === 'zh' || script === 'ko') && cjk < text.replace(/\s/g, '').length * 0.15) return;
    // Code reconnu, ou au moins un numéro/total (« 030/298 », « 300*/298 » : Riftbound dont l'extension n'est pas lue).
    const hasCode = detectCodes(text).length > 0 || /\d{3}\*?\s?\/\s?\d{3}/.test(text);
    const found = box?.length === 4;
    // Cartes trouvées par l'image (index) ; une image nettement reconnue suffit à dire qu'une carte est là.
    const visual = visualCandidates(matches, langRef.current);
    const seenByImage = visual.length > 0 && visual[0].visual >= IMAGE_MIN;
    const readable = hasCard(cardText, hasCode); // code ou vrai texte de carte lu (pas un simple rectangle du décor)
    const frame = { text, hasCode, readable, card: found || readable || seenByImage, fp: found ? fingerprint : null, visual };
    const list = waiters.current;
    waiters.current = [];
    list.forEach((resolve) => resolve(frame));
  }, []);
  // Image suivante : { text, hasCode, card, fp }. Sans caméra en direct : photo (sans empreinte visuelle).
  const nextFrame = async (full) => {
    if (LIVE) {
      return new Promise((resolve) => {
        waiters.current.push(resolve);
        setTimeout(() => resolve(null), FRAME_TIMEOUT);
      });
    }
    const photo = await camera.current.takePictureAsync({ quality: full ? 0.9 : 0.6, shutterSound: false });
    if (full) {
      const text = await readCard(photo, layout.current.view, layout.current.frame);
      return { text, hasCode: detectCodes(text).length > 0, card: true, fp: null, photo: photo.uri };
    }
    const r = await readCardQuick(photo, layout.current.view, layout.current.frame);
    discard(photo.uri);
    return { ...r, fp: null };
  };

  // Mode Topps : photo de la carte (recadrée sur elle avec la caméra en direct), texte lu dessus, puis sa fiche Topps
  // s'ouvre et se remplit (recherche de la photo sur le web, cote). Aucune lecture des jeux de cartes ici.
  const [toppsMiss, setToppsMiss] = useState(false);
  // Scan Topps en deux photos : le recto (joueur, parallèle, numérotation), puis le dos (numéro, ©année, série,
  // équipe, statistiques qui disent le sport). Recto gardé ici le temps de photographier le dos.
  const [toppsFront, setToppsFront] = useState(null); // null | { uri, text }
  const scanTopps = async () => {
    if (!ready || (!LIVE && !camera.current)) return;
    setToppsMiss(false);
    setState({ step: 'analyzing' });
    let uri = null;
    let text = '';
    const front = toppsFront;
    try {
      // Image entière affichée (en pleine définition), puis recadrée sur le cadre de visée : une carte Topps porte
      // peu de texte, elle n'est pas repérée par son texte comme les cartes des jeux.
      let photo = null;
      if (LIVE) {
        await nextFrame(true); // image prise après le toucher du bouton
        photo = await scanner.current?.captureView?.().catch(() => null);
      } else {
        photo = await camera.current.takePictureAsync({ quality: 0.92, shutterSound: false });
      }
      if (photo?.uri) {
        const { view, frame } = layout.current;
        text = await readCard(photo, view, frame).catch(() => '');
        uri = await cropToFrame(photo, view, frame).catch(() => photo.uri);
        if (uri !== photo.uri) discard(photo.uri);
      }
    } catch {
      uri = null;
    }
    setState({ step: 'camera' });
    if (!uri) {
      setToppsMiss(true);
      return;
    }
    if (!front) {
      setToppsFront({ uri, text });
      return;
    }
    openTopps(front, { uri, text });
  };
  // Fiche ouverte avec le recto (photo de la fiche, cherchée sur le web), le dos et le texte des deux faces.
  const openTopps = (front, back = null) => {
    setToppsFront(null);
    router.push({ pathname: '/(tabs)/(owned)/collection/custom', params: { photo: front.uri, text: front.text, back: back?.text || '', backPhoto: back?.uri || '', recognize: '1', from: 'scan', scan: String(Date.now()) } });
  };

  // Mode une carte : au toucher du déclencheur, photos successives jusqu'à un résultat sûr, puis résultat détaillé.
  const scan = async () => {
    if (!ready || (!LIVE && !camera.current)) return;
    setState({ step: 'analyzing' });
    try {
      let best = null;
      let last = { code: null, agree: 0 };
      let richest = null; // image au texte le plus long : recherche par nom si aucun code n'est lu
      let votes = null; // indices de langue cumulés sur toutes les images
      let texts = null; // textes lus (confirmation de la langue)
      for (let i = 0; i < SINGLE_TRIES; i++) {
        const frame = await nextFrame(true);
        if (!frame) break; // caméra muette : on garde ce qui a déjà été lu
        const { text, fp, photo, visual } = frame;
        if (!richest || text.length > richest.text.length) richest = frame;
        votes = addLanguageScores(votes, text);
        texts = addText(texts, text);
        // Codes seulement à chaque image (rapide, sans réseau pour la plupart des jeux) ; le nom en dernier recours.
        // Comme en rafale, le nom lu sur les autres images compte (image où seul le numéro est lisible : « 19/109 »
        // n'est pas Bekipan si « Tyranocif obscur » a été lu juste avant).
        const context = texts.filter((x) => x !== text).join('\n');
        const first = await identify(text, cardLang, { codesOnly: LIVE, votes, context });
        const code = codeOf(first);
        last = { code, agree: code && code === last.code ? last.agree + 1 : 1 };
        const { result, confidence } = await evaluate(first, fp, context ? `${text}\n${context}` : text, last.agree, visual);
        if (!best || confidence >= best.confidence) {
          if (best?.photo && best.photo !== photo) discard(best.photo);
          best = { photo, text, ...result, confidence };
        } else if (photo) discard(photo);
        if (settle(confidence, result.tie, last.agree)) break;
        if (!LIVE && i >= 2 && !best.candidates.length) break; // rien de reconnaissable après 3 photos : inutile d'insister
      }
      if (!best) best = { candidates: [], detections: [], confidence: 0 };
      // Aucun code lu sur aucune image : recherche par le nom (et comparaison d'images) sur l'image la plus lisible.
      if (LIVE && !best.candidates.length && richest?.text) {
        const first = await identify(richest.text, cardLang, { votes });
        const { result, confidence } = await evaluate(first, richest.fp, richest.text, 1);
        best = { text: richest.text, ...result, confidence };
      }
      // Photo de la carte (ajout à la main dans « Autres ») : dernière image analysée.
      if (LIVE && !best.photo) best.photo = (await scanner.current?.capture?.().catch(() => null)) || undefined;
      // Langue décidée sur l'ensemble des images (le meilleur résultat peut venir d'une image où elle était illisible).
      applyLanguage(best.candidates, pickLanguage(votes));
      // … puis confirmée par le nom et le texte de la carte reconnue dans chaque langue.
      if (best.candidates[0]) {
        const lang = await confirmLanguage(best.candidates[0], (texts || []).join(' '), votes).catch(() => null);
        if (lang) best.candidates = relang(best.candidates, lang);
      }
      setState({ step: 'result', ...best, selected: 0 });
      if (best.candidates[0]) feedback(best.candidates[0]);
    } catch (e) {
      setState({ step: 'result', error: errorText(e), candidates: [], detections: [] });
    }
  };

  // Rafale : boucle de lecture tant que l'écran est affiché.
  // present : carte déjà ajoutée et toujours dans le cadre ({ code, name }) ;
  // pending : code en cours de lecture, pas encore assez sûr ({ code, agree : images d'accord }).
  const memory = useRef({ pending: null, present: null, empty: 0, frames: 0, nextName: null, misses: 0, richest: null });
  const [look, setLook] = useState('none'); // none | card | added : retour visuel sur le cadre
  // Possibilités proposées après SUGGEST_AFTER sans validation ([{ c, pct }]) : un toucher ajoute la carte.
  const [suggest, setSuggest] = useState(null);
  // Liste vidée (cartes supprimées du récapitulatif) : on repart de zéro, la carte encore devant la caméra sera relue.
  useEffect(() => {
    if (batch.length) return;
    Object.assign(memory.current, { pending: null, present: null, frames: 0, nextName: null, misses: 0, richest: null, counts: null, since: null, best: null });
    setLook('none'); // eslint-disable-line react-hooks/set-state-in-effect -- état d'affichage dérivé de la liste
    setSuggest(null);
  }, [batch.length]);
  // Carte ajoutée en plusieurs versions (normale, foil, reverse…) : la lecture s'arrête le temps de choisir la version.
  const [asking, setAsking] = useState(null); // clé de la ligne dont on demande la version
  const askRow = asking ? batch.find((r) => r.key === asking) : null;
  const closeSheet = useCallback(() => setAsking(null), []);
  // Rafale ajoutée à la collection : écran « X cartes ajoutées » (le téléphone peut de nouveau se mettre en veille).
  const [batchSaved, setBatchSaved] = useState(0);
  // Liste gardée sur le téléphone jusqu'à son ajout à la collection : une appli fermée (appel, batterie, mémoire) ne
  // fait pas perdre les cartes déjà scannées ; la liste revient à la prochaine ouverture du scanner.
  const batchRead = useRef(false);
  useEffect(() => {
    readStore('batch').then((r) => {
      batchRead.current = true;
      if (r.status !== 'ok' || !Array.isArray(r.data) || !r.data.length) return;
      setBatch((b) => (b.length ? b : r.data));
      setMode((m) => (m === 'topps' ? m : 'batch'));
    });
  }, []);
  useEffect(() => {
    if (!batchRead.current) return;
    writeStore('batch', batchSaved ? [] : batch.map((r) => ({ ...r, candidates: r.candidates.slice(0, Math.max(12, r.selected + 1)) })));
  }, [batch, batchSaved]);
  const finishBatch = useCallback(() => {
    setBatch([]);
    setBatchSaved(0);
    setState({ step: 'camera' });
  }, []);
  // Carte ajoutée par erreur (mauvaise carte malgré la certitude) : retirée tout de suite, sans ouvrir la liste. Tant
  // qu'elle reste devant la caméra, cette carte-là n'est pas rajoutée ; la lecture continue pour trouver la bonne.
  const removeScanned = useCallback((row) => {
    const c = row.candidates[row.selected];
    const m = memory.current;
    m.rejected = new Set([...(m.rejected || []), `${c.tcgId}:${c.id}`]);
    Object.assign(m, { present: null, pending: null, frames: 0, nextName: null, misses: 0, richest: null, votes: null, texts: null, counts: null, since: null, best: null });
    setAsking(null);
    setSuggest(null);
    setBatch((b) => b.filter((x) => x.key !== row.key));
    setLook('card');
  }, []);
  // Carte ajoutée à la rafale (validée par la lecture, ou touchée parmi les possibilités proposées) : la version est
  // demandée si la carte en a plusieurs, la langue confirmée par le texte lu.
  const addScanned = useCallback((candidates, confidence, code, twoChoices) => {
    const m = memory.current;
    const list = applyLanguage(candidates, pickLanguage(m.votes));
    const cardTexts = (m.texts || []).join(' ');
    const cardVotes = m.votes;
    Object.assign(m, { present: { code, name: list[0].name, at: Date.now() }, pending: null, frames: 0, nextName: null, misses: 0, richest: null, votes: null, texts: null, counts: null, since: null, best: null });
    setSuggest(null);
    const row = { key: `${Date.now()}`, candidates: twoChoices ? choicesOf(list, confidence) : list, selected: 0, finish: null, finishName: null, price: null, confidence, twoChoices };
    setBatch((rows) => [...rows, row]);
    setAsking(row.key); // fenêtre du choix de la version (fermée seule si la carte n'en a qu'une)
    // Langue confirmée par le texte de la carte reconnue : la ligne est corrigée si besoin (sauf choix manuel).
    confirmLanguage(list[0], cardTexts, cardVotes).then((lang) => {
      if (!lang || lang === list[0].lang) return;
      setBatch((rows) => rows.map((r) => (r.key === row.key && r.candidates[r.selected]?.lang === list[0].lang
        ? { ...r, candidates: relang(r.candidates, lang), price: null, name: null, image: null }
        : r)));
    }).catch(() => {});
    feedback(list[0]);
    setLook('added');
  }, [feedback]);
  // Possibilité touchée : ajoutée en tête, les autres restent proposées dans la liste.
  const pickSuggestion = useCallback((c) => {
    const m = memory.current;
    const all = (m.best?.result.candidates || []).filter((x) => x.tcgId !== c.tcgId || x.id !== c.id || x.lang !== c.lang);
    addScanned([c, ...all], suggest?.find((x) => x.c === c)?.pct ?? 0, m.best?.code || `${c.tcgId}:${c.id}`, false);
  }, [addScanned, suggest]);
  const running = mode === 'batch' && focused && ready && state.step === 'camera' && !askRow;
  // Rafale : l'écran reste allumé tant que l'écran de scan est affiché (ni mise en veille ni verrouillage automatique,
  // comme pendant une vidéo), choix de version et liste compris ; rétabli dès qu'on quitte la rafale ou l'onglet.
  useEffect(() => {
    if (mode !== 'batch' || !focused || batchSaved) return undefined;
    activateKeepAwakeAsync(KEEP_AWAKE).catch(() => {});
    return () => {
      deactivateKeepAwake(KEEP_AWAKE).catch(() => {});
    };
  }, [mode, focused, batchSaved]);
  useEffect(() => {
    if (!running) return undefined;
    let stop = false;
    (async () => {
      while (!stop) {
        try {
          const frame = await nextFrame(false);
          if (stop) break;
          if (!frame) continue;
          const { text, hasCode, card, fp, visual } = frame;
          const readable = frame.readable ?? card;
          const m = memory.current;
          if (!card) {
            // cadre vide : après deux images, la même carte pourra être ajoutée à nouveau
            m.empty += 1;
            m.pending = null;
            if (m.empty >= EMPTY_FRAMES) Object.assign(m, { present: null, frames: 0, nextName: null, misses: 0, richest: null, votes: null, texts: null, counts: null, rejected: null, since: null, best: null });
            if (m.empty >= EMPTY_FRAMES) setSuggest(null);
            if (m.empty >= EMPTY_FRAMES) setLook('none'); // une seule image vide ne change pas le cadre (pas de clignotement)
          } else if (!hasCode && !readable) {
            // Ni code ni texte de carte lu (meuble, mur, carte trop loin) : aucune recherche, rien n'est ajouté. Une
            // ressemblance d'image seule (couleurs) ne prouve jamais qu'une carte est là.
            m.empty = 0;
            m.pending = null;
            setLook(m.present ? 'added' : 'none');
          } else {
            m.empty = 0;
            m.frames += 1; // images de cette carte (pas encore ajoutée)
            m.votes = addLanguageScores(m.votes, text); // indices de langue de cette carte
            m.texts = addText(m.texts, text);
            // Image la plus lisible (de préférence avec la carte repérée : son empreinte sert à comparer les illustrations).
            if (!m.richest || (fp && !m.richest.fp) || (!!fp === !!m.richest.fp && text.length > m.richest.text.length)) m.richest = { text, fp };
            // Textes des autres images de cette carte : le nom lu sur l'une confirme le code lu sur une autre.
            const context = (m.texts || []).join('\n');
            let first = hasCode ? await identify(text, cardLang, { codesOnly: true, votes: m.votes, context }) : { candidates: [] };
            let seen = { text, fp };
            // Aucun code exploitable : recherche par le nom puis comparaison des illustrations, sur l'image la plus
            // lisible, une image sur deux, pour une carte pas encore ajoutée.
            // Carte ajoutée plus reconnue depuis AFTER_ADD (code ni nom relus) : sans doute déjà remplacée par la suivante,
            // lue comme la première carte de la rafale (recherche par le nom, validation à 95 %) ; si c'est encore elle,
            // elle est reconnue comme déjà ajoutée et jamais rajoutée.
            const gone = !m.present || Date.now() - (m.present.seen ?? m.present.at) > AFTER_ADD;
            // Recherche sans résultat (texte du décor, autres cartes sur la table) : la suivante attend deux fois plus
            // d'images, jusqu'à une sur 16 (la recherche parcourt des catalogues entiers : relancée sans cesse, elle
            // ralentissait tout l'écran).
            if (LIVE && gone && !first.candidates.length && m.frames >= (m.nextName ?? NAME_AFTER)) {
              seen = m.richest;
              first = await identify(seen.text, cardLang, { votes: m.votes, context });
              m.misses = first.candidates.length ? 0 : (m.misses || 0) + 1;
              m.nextName = m.frames + Math.min(16, NAME_EVERY * 2 ** m.misses);
            }
            const code = codeOf(first);
            // Lectures de ce code sur cette carte, même non consécutives (une image floue ou un reflet de carte brillante
            // entre deux bonnes lectures ne remet plus le compte à zéro) ; compté seulement s'il est lu plus souvent que
            // tout autre code (un code mal lu une fois de temps en temps ne s'accumule pas jusqu'à un ajout).
            if (code && m.present?.code !== code) m.counts = { ...m.counts, [code]: (m.counts?.[code] || 0) + 1 }; // (carte déjà ajoutée : pas comptée)
            const reads = code ? m.counts?.[code] || 0 : 0;
            const agree = reads && Object.entries(m.counts).every(([k, n]) => k === code || n < reads) ? reads : 1;
            // Carte déjà ajoutée toujours dans le cadre : inutile de comparer les images.
            const still = m.present && first.candidates[0] && sameCard(m.present, code, first.candidates[0].name);
            const { result, confidence } = still ? { result: first, confidence: 0 } : await evaluate(first, seen.fp, [seen.text, context].join('\n'), agree, visual);
            const { candidates = [] } = result;
            const best = candidates[0];
            // Carte reconnue par l'image seule (aucun code lu) : identifiée par la carte trouvée.
            const cardCode = code || (best ? `${best.tcgId}:${best.id}` : null);
            const agreeCard = code ? agree : (cardCode && m.pending?.code === cardCode ? m.pending.agree + 1 : 1); // images d'accord
            if (stop) break;
            if (!best) {
              setLook(m.present ? 'added' : 'card'); // carte vue, code pas encore lisible
              // Nouvelle carte sans résultat sur cette image : le délai part quand même, et les possibilités déjà
              // trouvées sur ses autres images sont proposées une fois le délai passé.
              if (gone && !m.since) m.since = Date.now();
              if (m.best && m.since && Date.now() - m.since >= SUGGEST_AFTER) setSuggest((prev) => keepSame(prev, suggestionsOf(m.best)));
            } else if (m.rejected?.has(`${best.tcgId}:${best.id}`)) {
              setLook('card'); // carte retirée par l'utilisateur, toujours devant la caméra : jamais rajoutée
            } else if (m.present && sameCard(m.present, cardCode, best.name)) {
              setLook('added'); // même carte toujours dans le cadre (ou son code relu un peu différemment)
              m.since = null; // (le délai des possibilités ne compte pas tant que la carte ajoutée est là)
              m.present.seen = Date.now();
            } else {
              // Carte trouvée par l'image seule (aucun code lu) : retenue seulement si son nom est aussi lu sur la
              // carte filmée (les couleurs seules désignent souvent une mauvaise carte).
              const named = !!code || best.why !== 'image' || nameRead(best.name, [text, ...(m.texts || [])].join(' ')) >= 0.5;
              // Ajout seulement à 95 % de certitude (jamais « à vérifier ») ; seule exception : deux versions de la
              // même carte (même nom, illustration alternative) qu'aucune lecture ne départage, ajoutées avec le choix.
              // Une carte vient d'être ajoutée et le cadre n'a pas été vidé : une autre n'est ajoutée que si son code
              // est relu à l'identique sur 3 images de suite, et pas dans la seconde et demie qui suit l'ajout (la
              // carte ajoutée, encore devant la caméra, donne parfois un autre code ou une autre carte).
              const sure = named && (confidence >= SURE || (result.tie && confidence >= TWO_CHOICES))
                && (gone || (!!code && agreeCard >= 3 && Date.now() - m.present.at > AFTER_ADD));
              if (sure) {
                addScanned(result.candidates, confidence, cardCode, confidence < SURE && result.candidates.length > 1);
              } else {
                // Début de la lecture de cette nouvelle carte, pas encore validée (pas la carte ajoutée juste avant,
                // encore devant la caméra) : le délai SUGGEST_AFTER part d'ici.
                if (!m.since) m.since = Date.now();
                // (une carte trouvée par l'image seule, nom non lu, n'interrompt pas les images d'accord en cours)
                if (named) m.pending = { code: cardCode, agree: agreeCard };
                // Meilleur résultat de cette carte (hors cartes retirées) ; passé SUGGEST_AFTER sans validation, ses
                // possibilités sont proposées à l'écran (la lecture continue : une validation les remplace).
                if (named && (!m.best || confidence >= m.best.confidence)) {
                  const kept = candidates.filter((c) => !m.rejected?.has(`${c.tcgId}:${c.id}`));
                  if (kept.length) m.best = { result: { ...result, candidates: kept }, confidence, code: cardCode };
                }
                if (m.best && m.since && Date.now() - m.since >= SUGGEST_AFTER) setSuggest((prev) => keepSame(prev, suggestionsOf(m.best)));
                setLook('card'); // pas encore assez sûr : on continue à lire
              }
            }
          }
        } catch {
          // image illisible : on continue
        }
        if (!LIVE) await new Promise((r) => setTimeout(r, AUTO_PAUSE));
      }
    })();
    return () => {
      stop = true;
    };
  }, [running, cardLang, addScanned]);

  // Bouton « Scanner » du bas touché depuis la liste de la rafale : retour direct au scan en cours (même liste, la
  // lecture reprend) ; depuis l'écran « cartes ajoutées » : nouvelle rafale.
  const navigation = useNavigation();
  useEffect(() => navigation.addListener('tabPress', () => {
    if (state.step !== 'batch') return;
    if (batchSaved) finishBatch();
    else setState({ step: 'camera' });
  }), [navigation, state.step, batchSaved, finishBatch]);

  // Retour Android depuis le résultat ou la liste de la rafale : on revient à l'appareil photo.
  useEffect(() => {
    if (!focused || state.step === 'camera' || state.step === 'analyzing') return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      setState({ step: 'camera' });
      return true;
    });
    return () => sub.remove();
  }, [focused, state.step]);

  if (!permission) return <View style={styles.page} />;
  if (!permission.granted) {
    return (
      <View style={styles.center}>
        <LightStatusBar />
        <View style={styles.bigIcon}><Ionicons name="camera-outline" size={36} color={colors.text} /></View>
        <Text style={styles.title}>{t('Scanner une carte')}</Text>
        <Text style={styles.muted}>
          {t('L’appareil photo sert à reconnaître tes cartes. Les photos des cartes de jeux restent sur ton téléphone ; celles du scan Hobby sont envoyées à un service de reconnaissance d’images, le temps de trouver la carte.')}
        </Text>
        <Button label={t('Autoriser l’appareil photo')} onPress={requestPermission} style={{ marginTop: 8 }} />
      </View>
    );
  }

  if (state.step === 'result') return <ThemeScope mode={appMode}><Result state={state} setState={setState} onRetry={() => setState({ step: 'camera' })} /></ThemeScope>;
  if (state.step === 'batch') {
    return <ThemeScope mode={appMode}><BatchReview batch={batch} setBatch={setBatch} onBack={() => setState({ step: 'camera' })} onDone={finishBatch} done={batchSaved} setDone={setBatchSaved} /></ThemeScope>;
  }

  const batchMode = mode === 'batch';
  // Bandeau du bas : carte la plus récente encore dans la liste (version choisie), rien si la liste est vide.
  const lastRow = batch[batch.length - 1];
  // Rafale : cadre vert dès qu'une carte est ajoutée, blanc quand une carte est vue mais pas encore lue.
  const cornerTint = batchMode ? { borderColor: look === 'added' ? colors.success : look === 'card' ? colors.text : colors.accent } : null;
  return (
    <View style={styles.page} onLayout={onViewLayout} {...swipe.panHandlers}>
      <LightStatusBar />
      {focused && LIVE ? (
        <CardScannerView
          ref={scanner}
          style={StyleSheet.absoluteFill}
          active
          torch={torch}
          // Analyse en continu (la carte est entourée dès qu'elle est vue) ; lue au toucher du bouton ou en rafale.
          analyzing={state.step === 'camera' || state.step === 'analyzing'}
          // Cartes japonaises / chinoises lues aussi avec le réglage en français (une image sur quatre).
          scripts={['ja', 'zh', 'ko'].includes(cardLang) ? [cardLang, 'latin'] : ['latin', 'latin', 'latin', 'ja']}
          onFrame={onFrame}
          imageSearch={imageSearch}
        />
      ) : focused ? (
        <CameraView
          ref={camera}
          style={StyleSheet.absoluteFill}
          facing="back"
          enableTorch={torch}
          // Pas d'éclair noir à chaque photo : la rafale en prend plusieurs par seconde, l'écran clignotait.
          animateShutter={false}
          onCameraReady={() => setReady(true)}
        />
      ) : null}
      <View style={[styles.overlay, { paddingTop: insets.top + 12 }]} pointerEvents="box-none">
        <View style={styles.modeRow}>
          {MODES.map((k) => (
            <Pressable key={k} style={[styles.modeChip, mode === k && styles.modeChipActive]} onPress={() => { setMode(k); setToppsMiss(false); setToppsFront(null); }}>
              <Text style={[styles.modeText, mode === k && styles.modeTextActive]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{{ single: t('Une carte'), batch: t('En rafale'), topps: t('Hobby') }[k]}</Text>
            </Pressable>
          ))}
        </View>
        <Text style={styles.hint}>
          {batchMode ? t('Cartes une par une, code en bas bien net.') : mode === 'topps' ? (toppsFront ? t('2/2 · Retourne la carte : le dos dans le cadre, puis le bouton.') : t('1/2 · Recto de la carte Topps dans le cadre, bien éclairé et sans reflet, puis le bouton.')) : t('Carte bien éclairée, code en bas net, puis le bouton.')}
        </Text>
        {/* Rafale : flash à droite, sous les modes (pas de rangée de boutons en bas). */}
        {batchMode ? <RoundButton glass icon={torch ? 'flash' : 'flash-off'} onPress={() => setTorch((tg) => !tg)} label={t('Flash')} style={styles.torchTop} /> : null}
        {/* Cadre de visée seulement sans caméra en direct (la photo est recadrée dessus) ; avec la caméra en direct, la
            carte est repérée seule et l'espace libre laisse la place au bandeau et aux boutons, même sur petit écran. */}
        {LIVE && mode !== 'topps' ? <View style={{ flex: 1 }} /> : (
          <View style={styles.frame} pointerEvents="none" onLayout={onFrameLayout}>
            <View style={[styles.corner, cornerTint, { top: 0, left: 0, borderTopWidth: 4, borderLeftWidth: 4 }]} />
            <View style={[styles.corner, cornerTint, { top: 0, right: 0, borderTopWidth: 4, borderRightWidth: 4 }]} />
            <View style={[styles.corner, cornerTint, { bottom: 0, left: 0, borderBottomWidth: 4, borderLeftWidth: 4 }]} />
            <View style={[styles.corner, cornerTint, { bottom: 0, right: 0, borderBottomWidth: 4, borderRightWidth: 4 }]} />
          </View>
        )}
        <View style={{ width: '100%', gap: 10 }}>
          {batchMode && askRow ? <VersionSheet row={askRow} onChange={patchRow} onClose={closeSheet} onRemove={removeScanned} /> : null}
          {batchMode && suggest && !askRow ? <Suggestions list={suggest} onPick={pickSuggestion} onClose={() => { memory.current.since = Date.now(); setSuggest(null); }} /> : null}
          {batchMode && lastRow && !askRow && !suggest ? (
            <LastScanned row={lastRow} count={batch.length} onPress={() => setState({ step: 'batch' })} onChange={patchRow} onRemove={removeScanned} />
          ) : null}
          {/* Rafale : ni déclencheur ni bouton de liste (la lecture est continue ; la liste s'ouvre en touchant la
              dernière carte scannée), l'état de la lecture descend tout en bas. */}
          {batchMode ? null : (
            <View style={styles.controls}>
              <RoundButton glass size={54} icon={torch ? 'flash' : 'flash-off'} onPress={() => setTorch((tg) => !tg)} label={t('Flash')} />
              <Pressable style={[styles.shutter, (!ready || state.step === 'analyzing') && { opacity: 0.5 }]} onPress={mode === 'topps' ? scanTopps : scan} disabled={!ready || state.step === 'analyzing'}>
                {state.step === 'analyzing' ? <ActivityIndicator color={colors.onAccent} /> : <Ionicons name="scan" size={32} color={colors.onAccent} />}
              </Pressable>
              {mode === 'topps' && toppsFront ? (
                // Dos illisible ou sans intérêt : fiche ouverte avec le recto seul.
                <Pressable style={styles.sideBtn} onPress={() => openTopps(toppsFront)} disabled={state.step === 'analyzing'}>
                  <Text style={styles.skipText}>{t('Passer')}</Text>
                </Pressable>
              ) : (
                /* espace vide pour centrer le déclencheur */
                <View style={[styles.sideBtn, { backgroundColor: 'transparent' }]} />
              )}
            </View>
          )}
          {state.step === 'analyzing' ? <Text style={styles.analyzing}>{t('Lecture de la carte…')}</Text> : null}
          {mode === 'topps' && toppsMiss && state.step !== 'analyzing' ? <Text style={[styles.hint, { alignSelf: 'center' }]}>{t('Photo impossible pour le moment : réessaie dans un instant.')}</Text> : null}
          {batchMode ? (
            <Text style={[styles.hint, { alignSelf: 'center' }]}>
              {look === 'added' ? t('Carte ajoutée ✓ — présente la suivante') : look === 'card' ? t('Carte détectée, lecture du code…') : t('En attente d’une carte dans le cadre…')}
            </Text>
          ) : null}
        </View>
      </View>
    </View>
  );
}

// Carte scannée déjà dans la collection (même carte, même langue) : nombre d'exemplaires possédés.
function OwnedBadge({ c }) {
  const styles = useStyles();
  const colors = useColors();
  const { items } = useCollection();
  const owned = ownedQty(items, c.tcgId, c.id, c.lang);
  if (!owned) return null;
  return (
    <View style={styles.ownedRow}>
      <Ionicons name="albums" size={13} color={colors.success} />
      <Text style={styles.ownedText} numberOfLines={1}>{t('Déjà dans ta collection (×{n})', { n: owned })}</Text>
    </View>
  );
}

// Rafale : bande en bas de l'écran avec la dernière carte ajoutée (image, nom, prix, langue).
// Carte à plusieurs versions (normale, reverse, holo…) : choix directement sous le bandeau, sans ouvrir la liste.
// Versions (normale, foil, reverse…) d'une carte de la rafale, avec le prix de chacune ; pick(f) l'enregistre sur la ligne.
function useRowVersions(row, onChange) {
  const card = { ...row.candidates[row.selected], twoChoices: row.twoChoices };
  const tcg = getTcg(card.tcgId);
  const { priceSource } = useSettings().settings;
  const info = useAsync(async () => {
    const [full, fx] = await Promise.all([loadCard(tcg, card), getUsdToEur()]);
    return { prices: full.prices, fx };
  }, [card.tcgId, card.id, card.setId, card.lang]);
  const prices = info.data?.prices;
  const priceOf = (finish) => (info.data ? averagePrice(prices, info.data.fx, { finish, source: priceSource }) : null);
  const finishes = prices ? finishesOf(prices) : [];
  const pick = (f) => {
    const stored = storedFinish(prices, f);
    const p = priceOf(stored);
    onChange(row.key, { finish: stored, finishName: stored ? finishLabel(prices, f) : null, price: p ? Math.round(p.value * 100) / 100 : null });
  };
  return { card, info, prices, priceOf, finishes, pick };
}

// Rafale : carte ajoutée qui existe en plusieurs versions → fenêtre montant du bas, la lecture attend le choix.
// Une seule version (ou prix introuvables) : fermée d'elle-même, la lecture reprend aussitôt.
const SHEET_WAIT = 6000; // prix toujours en chargement après ce délai : on n'attend plus (version modifiable dans la liste)
function VersionSheet({ row, onChange, onClose, onRemove }) {
  const styles = useStyles();
  const { card, info, prices, priceOf, finishes, pick } = useRowVersions(row, onChange);
  const many = finishes.length > 1;
  const done = !info.loading && !many;
  useEffect(() => {
    if (done) onClose();
  }, [done, onClose]);
  useEffect(() => {
    const timer = setTimeout(() => { if (!many) onClose(); }, SHEET_WAIT);
    return () => clearTimeout(timer);
  }, [many, onClose]);
  const [rise] = useState(() => new Animated.Value(0));
  const [lift] = useState(() => rise.interpolate({ inputRange: [0, 1], outputRange: [120, 0] }));
  useEffect(() => {
    if (many) Animated.timing(rise, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [many, rise]);
  if (!many) return null;
  const choose = (f) => {
    pick(f);
    onClose();
  };
  return (
    <Animated.View style={[styles.sheet, { opacity: rise, transform: [{ translateY: lift }] }]}>
      <View style={styles.sheetHead}>
        {card.image ? <Image source={card.image} style={styles.stripImg} contentFit="cover" /> : <View style={styles.stripImg} />}
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={styles.sheetTitle}>{t('Quelle version ?')}</Text>
          <Text style={styles.stripName} numberOfLines={1}>{card.name}</Text>
          <Text style={styles.stripMeta} numberOfLines={1}>{getTcg(card.tcgId)?.name} · {card.number}</Text>
        </View>
        <RemoveCross onPress={() => onRemove(row)} />
      </View>
      {finishes.map((f) => {
        const p = priceOf(storedFinish(prices, f));
        return (
          <Pressable key={f} onPress={() => choose(f)} style={({ pressed }) => [styles.sheetBtn, pressed && { opacity: 0.7 }]}>
            <Text style={styles.sheetBtnText} numberOfLines={1}>{finishLabel(prices, f)}</Text>
            <Text style={styles.stripPrice}>{p ? formatPrice(p.value, 'EUR') : '—'}</Text>
          </Pressable>
        );
      })}
    </Animated.View>
  );
}

function LastScanned({ row, count, onPress, onChange, onRemove }) {
  const styles = useStyles();
  const { card, info, prices, priceOf, finishes, pick } = useRowVersions(row, onChange);
  const avg = priceOf(row.finish ?? null);
  return (
    <View style={{ gap: 6 }}>
      <LastStrip card={card} count={count} onPress={onPress} onRemove={() => onRemove(row)} price={info.loading ? '…' : avg ? formatPrice(avg.value, 'EUR') : '—'} />
      {finishes.length > 1 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.finishRow}>
          {finishes.map((f) => {
            const active = (row.finish ?? null) === storedFinish(prices, f);
            return (
              <Pressable key={f} onPress={() => pick(f)} hitSlop={4} style={[styles.finishChip, active && styles.finishChipActive]}>
                <Text style={[styles.finishChipText, active && styles.finishChipTextActive]} numberOfLines={1}>{finishLabel(prices, f)}</Text>
              </Pressable>
            );
          })}
        </ScrollView>
      ) : null}
    </View>
  );
}

// Rafale : carte lue depuis quelques secondes sans être validée → ses possibilités les plus probables, avec leur
// pourcentage ; un toucher ajoute la carte (puis la version est demandée si elle en a plusieurs).
function Suggestions({ list, onPick, onClose }) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.suggest}>
      <View style={styles.suggestHead}>
        <Text style={styles.sheetTitle}>{t('C’est laquelle ?')}</Text>
        <Pressable onPress={onClose} hitSlop={10} accessibilityLabel={t('Fermer')}>
          <Ionicons name="close" size={24} color={colors.text} />
        </Pressable>
      </View>
      {list.map(({ c, pct }) => (
        <Pressable key={`${c.tcgId}:${c.id}:${c.lang}`} onPress={() => onPick(c)} style={({ pressed }) => [styles.suggestRow, pressed && { opacity: 0.7 }]}>
          {c.image ? <Image source={c.image} style={styles.stripImg} contentFit="cover" /> : <View style={styles.stripImg} />}
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.stripName} numberOfLines={1}>{c.name}</Text>
            <Text style={styles.stripMeta} numberOfLines={1}>{[getTcg(c.tcgId)?.name, c.setName || c.setId, c.number].filter(Boolean).join(' · ')}</Text>
          </View>
          <Text style={styles.suggestPct}>{Math.round(pct * 100)} %</Text>
        </Pressable>
      ))}
    </View>
  );
}

// Petite croix en haut à droite : carte retirée de la rafale (mauvaise carte, erreur de lecture).
function RemoveCross({ onPress }) {
  const styles = useStyles();
  return (
    <Pressable onPress={onPress} hitSlop={10} accessibilityLabel={t('Retirer')} style={styles.removeCross}>
      <Ionicons name="close" size={16} color="#fff" />
    </Pressable>
  );
}

function LastStrip({ card, count, onPress, onRemove, price }) {
  const styles = useStyles();
  const tcg = getTcg(card.tcgId);
  return (
    <Pressable style={styles.strip} onPress={onPress}>
      {card.image ? <Image source={card.image} style={styles.stripImg} contentFit="cover" /> : <View style={styles.stripImg} />}
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.stripName} numberOfLines={1}>✓ {card.name}</Text>
        <Text style={styles.stripMeta} numberOfLines={1}>{tcg?.name} · {card.number}</Text>
        <OwnedBadge c={card} />
      </View>
      <View style={{ alignItems: 'flex-end', gap: 4 }}>
        <Text style={styles.stripPrice}>{price}</Text>
        <Text style={styles.stripLang}>{card.lang.toUpperCase()}</Text>
        {card.twoChoices ? <Text style={styles.stripCheck}>{t('À vérifier')}</Text> : null}
      </View>
      <Text style={styles.stripCount}>{count}</Text>
      <RemoveCross onPress={onRemove} />
    </Pressable>
  );
}

// En-tête des résultats : retour à l'appareil photo ; bouton toujours visible en haut (celui du bas demande de défiler).
function ResultHeader({ title, onBack, label }) {
  const colors = useColors();
  return (
    <AppHeader title={title} onBack={onBack} right={label ? <Chip label={label} onPress={onBack}><Ionicons name="scan" size={16} color={colors.text} /></Chip> : null} />
  );
}

function Result({ state, setState, onRetry }) {
  const styles = useStyles();
  const colors = useColors();
  const { candidates: all = [], selected = 0 } = state;
  // 90-95 % : les deux possibilités les plus probables (toutes les versions à égalité si plus nombreuses).
  const twoChoices = state.confidence != null && state.confidence < SURE && state.confidence >= TWO_CHOICES && all.length > 1;
  const candidates = twoChoices ? choicesOf(all, state.confidence) : all;
  const best = candidates[selected];
  if (!best) {
    return (
      <>
      <ResultHeader title="" onBack={onRetry} label={t('Nouveau scan')} />
      <ScrollView contentContainerStyle={styles.resultPage}>
        <View style={[styles.bigIcon, { alignSelf: 'center' }]}><Ionicons name="help" size={36} color={colors.text} /></View>
        <Text style={styles.title}>{t('Carte non reconnue')}</Text>
        <Text style={styles.muted}>
          {state.error
            ? t('Erreur : {0}', { 0: state.error })
            : t('Aucun code de carte lisible. Rapproche-toi, évite les reflets (sleeve brillante) et vérifie que le bas de la carte est net.')}
        </Text>
        {state.text ? (
          <View style={styles.box}>
            <Text style={styles.boxTitle}>{t('Texte lu')}</Text>
            <Text style={[styles.muted, { textAlign: 'left' }]} numberOfLines={8}>{state.text}</Text>
          </View>
        ) : null}
        <Button icon="scan" label={t('Réessayer')} onPress={onRetry} />
        <Button kind="soft" icon="search" label={t('Chercher à la main')} onPress={() => router.navigate('/(tabs)/(explore)')} />
        {/* Carte hors catalogue : fiche Hobby remplie à la main, avec la photo et le nom lus. */}
        <Button
          kind="soft" icon="create-outline" label={t('L’ajouter à la main (carte Hobby)')}
          onPress={() => router.push({
            pathname: '/(tabs)/(owned)/collection/custom',
            params: { photo: state.photo ?? '', name: nameCandidates((state.text || '').split('\n'))[0] ?? '' },
          })}
        />
      </ScrollView>
      </>
    );
  }
  return (
    <>
    <ResultHeader title="" onBack={onRetry} label={t('Nouveau scan')} />
    <ScrollView contentContainerStyle={styles.resultPage}>
      {state.confidence != null && state.confidence < TWO_CHOICES ? (
        <Text style={styles.nameOnly}>{t('⚠ Carte pas reconnue avec certitude : vérifie-la, ou rescanne-la plus près, bien éclairée et sans reflet.')}</Text>
      ) : null}
      <ScannedCard key={`${best.tcgId}|${best.id}|${best.lang}`} c={best} />
      <LangPicker c={best} onPick={(l) => setState({ ...state, candidates: all.map((x) => (x === best ? withLang(x, l) : x)) })} />
      {candidates.length > 1 ? (
        <>
          <Text style={styles.section}>{twoChoices ? (candidates.length > 2 ? t('{n} cartes possibles : touche la bonne', { n: candidates.length }) : t('Deux cartes possibles : touche la bonne')) : t('Pas la bonne version ? ({n} possibilités)', { n: candidates.length })}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 10 }}>
            {candidates.map((c, i) => (
              <Pressable key={`${c.tcgId}|${c.id}|${c.lang}`} onPress={() => setState({ ...state, selected: i })} style={[styles.alt, i === selected && styles.altActive]}>
                <AltThumb c={c} />
                <Text style={styles.altName} numberOfLines={1}>{c.name}</Text>
                <Text style={styles.altMeta} numberOfLines={1}>{[c.number, getTcg(c.tcgId)?.name].filter(Boolean).join(' · ')}</Text>
              </Pressable>
            ))}
          </ScrollView>
        </>
      ) : null}
      <Button kind="soft" icon="scan" label={t('Scanner une autre carte')} onPress={onRetry} />
    </ScrollView>
    </>
  );
}

// Miniature d'une autre possibilité : image de la candidate, sinon (candidate trouvée par l'index des illustrations
// ou au-delà des premières, sans image) celle de sa fiche, chargée comme sur l'écran principal.
function AltThumb({ c }) {
  const styles = useStyles();
  const info = useAsync(async () => (c.image ? c.image : (await loadCard(getTcg(c.tcgId), c)).image), [c.tcgId, c.setId, c.id, c.lang, c.image]);
  const source = c.image || info.data;
  return source
    ? <CardImage source={source} recyclingKey={source} style={styles.altImg} contentFit="cover" />
    : <View style={styles.altImg} />;
}

// Carte reconnue : image, prix moyen et ajout direct à la collection.
function ScannedCard({ c }) {
  const styles = useStyles();
  const colors = useColors();
  const tcg = getTcg(c.tcgId);
  const { items, add } = useCollection();
  const info = useAsync(async () => {
    const [card, fx] = await Promise.all([loadCard(tcg, c), getUsdToEur()]);
    return { card, fx };
  }, [c.tcgId, c.id, c.setId, c.lang]);
  // Version de l'exemplaire scanné (foil, reverse…) : demandée à l'ajout, le prix en dépend.
  const [finish, setFinish] = useState(null);
  const { ask, chooser } = useFinishChoice();
  const chosen = info.data ? storedFinish(info.data.card.prices, finish) : null;
  const { priceSource } = useSettings().settings;
  const avg = info.data ? averagePrice(info.data.card.prices, info.data.fx, { finish: chosen, source: priceSource }) : null;
  const owned = ownedQty(items, c.tcgId, c.id, c.lang);
  const card = info.data?.card;
  const image = card?.image || c.image;

  return (
    <View style={{ gap: 12 }}>
      <View style={styles.badgeRow}>
        <View style={styles.badge}>
          {GAME_ICONS[c.tcgId] ? <Image source={GAME_ICONS[c.tcgId]} cachePolicy="memory" style={styles.badgeIcon} contentFit="contain" /> : null}
          <Text style={styles.badgeText}>{tcg.name}</Text>
        </View>
        <Text style={styles.badgeOutline}>{c.lang.toUpperCase()}</Text>
        <Text style={styles.why} numberOfLines={1}>{c.why === 'image' ? t('Reconnue par son illustration') : c.why.startsWith('nom') ? t('Reconnue par son nom') : t('Code lu : {0}', { 0: c.why })}</Text>
      </View>
      {c.why.startsWith('nom') ? (
        <Text style={styles.nameOnly}>
          {t('⚠ Code de la carte illisible : reconnue par son nom. Vérifie la version (édition, version alternative) dans les choix plus bas, le prix peut beaucoup varier.')}
        </Text>
      ) : null}
      {c.dataLang && c.dataLang !== c.lang ? (
        <Text style={styles.mutedCenter}>
          {t('Pas encore de données dans la langue de cette carte : nom et image de la version anglaise.')}
        </Text>
      ) : null}
      {image ? <Image source={image} style={styles.cardImg} contentFit="contain" transition={150} /> : null}
      <Text style={styles.cardName}>{card?.name || c.name}</Text>
      <Text style={styles.mutedCenter}>{[c.setName || card?.setName || c.setId, c.number].filter(Boolean).join(' · ')}</Text>
      {chooser}
      <View style={styles.priceBox}>
        {info.loading ? <ActivityIndicator color={colors.accent} /> : (
          <>
            <Text style={styles.priceLabel}>{t('Prix moyen')}{chosen ? ` · ${finishLabel(card.prices, chosen)}` : ''}</Text>
            <Text style={styles.priceValue}>{avg ? formatPrice(avg.value, 'EUR') : '—'}</Text>
            {avg ? <Text style={styles.mutedCenter}>{t('Moyenne de {sources}', { sources: avg.sources.join(' + ') })}</Text> : null}
          </>
        )}
      </View>
      <Button
        icon="add" label={owned ? t('Ajouter un exemplaire (j\'en ai {0})', { 0: owned }) : t('Ajouter à ma collection')}
        onPress={() => ask(card?.name || c.name, card?.prices || [], (picked, price, label) => {
          setFinish(picked);
          add(c.tcgId, c.lang, c.setId, { id: c.id, name: card?.name || c.name, number: c.number, image, setName: c.setName || card?.setName, price: price ?? avg?.value ?? null, finish: picked, finishName: label }, 1);
        })}
      />
      <Button
        kind="soft" label={t('Voir la fiche complète')}
        onPress={() => router.push({ pathname: '/(tabs)/(explore)/[tcg]/card/[cardId]', params: { tcg: c.tcgId, cardId: c.id, setId: c.setId ?? '', lang: c.lang } })}
      />
    </View>
  );
}

// Rafale : vérification des cartes scannées (bonne carte, version) puis ajout de toutes d'un coup.
// `done` : nombre de cartes ajoutées (écran de fin), gardé par l'écran de scan (veille du téléphone de nouveau permise).
function BatchReview({ batch, setBatch, onBack, onDone, done, setDone }) {
  const styles = useStyles();
  const colors = useColors();
  const { add } = useCollection();
  const patch = useCallback((key, p) => setBatch((b) => b.map((r) => (r.key === key ? { ...r, ...p } : r))), [setBatch]);
  const addAll = () => {
    for (const r of batch) {
      const c = r.candidates[r.selected];
      add(c.tcgId, c.lang, c.setId, { id: c.id, name: r.name || c.name, number: c.number, image: r.image || c.image, setName: c.setName, price: r.price, finish: r.finish, finishName: r.finishName }, 1);
    }
    setDone(batch.length);
  };
  if (done) {
    return (
      <View style={styles.center}>
        <Ionicons name="checkmark-circle" size={64} color={colors.success} />
        <Text style={styles.title}>{plural(done, '{n} carte ajoutée à ta collection', '{n} cartes ajoutées à ta collection')}</Text>
        <Button icon="scan" label={t('Nouvelle rafale')} onPress={onDone} style={styles.wide} />
        <Button kind="soft" label={t('Voir ma collection')} onPress={() => router.navigate('/(tabs)/(owned)/collection')} style={styles.wide} />
      </View>
    );
  }
  return (
    <>
    <ResultHeader title={plural(batch.length, '{n} carte scannée', '{n} cartes scannées')} onBack={onBack} />
    <ScrollView contentContainerStyle={styles.resultPage}>
      <Button kind="soft" icon="scan" label={t('Continuer à scanner')} onPress={onBack} />
      {batch.length ? <BatchTotal batch={batch} /> : null}
      {!batch.length ? <Text style={styles.muted}>{t('Scanne des cartes : elles s’ajoutent ici, tu les vérifies puis tu les ajoutes toutes d’un coup.')}</Text> : null}
      {batch.map((r) => <BatchRow key={r.key} row={r} onChange={patch} onRemove={() => setBatch((b) => b.filter((x) => x.key !== r.key))} />)}
      {batch.length ? (
        <Button icon="add" label={plural(batch.length, 'Ajouter {n} carte à ma collection', 'Ajouter les {n} cartes à ma collection')} onPress={addAll} />
      ) : null}
      {batch.length ? (
        // Liste entière vidée (avec confirmation) : rien n'est ajouté à la collection.
        <Button
          kind="danger" label={t('Tout supprimer')}
          onPress={() => Alert.alert(t('Tout supprimer ?'), t('Les cartes scannées seront retirées de la liste, sans être ajoutées à ta collection.'), [
            { text: t('Annuler'), style: 'cancel' },
            { text: t('Tout supprimer'), style: 'destructive', onPress: () => setBatch([]) },
          ])}
        />
      ) : null}
    </ScrollView>
    </>
  );
}

// Valeur des cartes scannées : total, puis sous-total par jeu (une rafale peut mélanger plusieurs jeux).
// Les prix sont ceux retenus pour chaque ligne (version choisie) ; une carte sans prix est signalée à part.
function BatchTotal({ batch }) {
  const styles = useStyles();
  const games = new Map();
  let total = 0;
  let missing = 0;
  for (const r of batch) {
    const c = r.candidates[r.selected];
    const g = games.get(c.tcgId) || { count: 0, value: 0 };
    g.count += 1;
    if (r.price != null) {
      g.value += r.price;
      total += r.price;
    } else missing += 1;
    games.set(c.tcgId, g);
  }
  return (
    <View style={styles.totalBox}>
      <Text style={styles.priceLabel}>{t('Valeur des cartes scannées')}</Text>
      <Text style={styles.priceValue}>{formatPrice(total, 'EUR')}</Text>
      {games.size > 1
        ? [...games].map(([id, g]) => (
          <View key={id} style={styles.totalRow}>
            <Text style={styles.totalGame} numberOfLines={1}>{getTcg(id)?.name} · {g.count}</Text>
            <Text style={styles.totalGameValue}>{formatPrice(g.value, 'EUR')}</Text>
          </View>
        ))
        : null}
      {missing ? <Text style={styles.mutedCenter}>{plural(missing, '{n} carte sans prix (non comptée)', '{n} cartes sans prix (non comptées)')}</Text> : null}
    </View>
  );
}

function BatchRow({ row, onChange, onRemove }) {
  const styles = useStyles();
  const colors = useColors();
  const c = row.candidates[row.selected];
  const tcg = getTcg(c.tcgId);
  const info = useAsync(async () => {
    const [card, fx] = await Promise.all([loadCard(tcg, c), getUsdToEur()]);
    return { card, fx };
  }, [c.tcgId, c.id, c.setId, c.lang]);
  const { priceSource } = useSettings().settings;
  const { ask, chooser } = useFinishChoice();
  const card = info.data?.card;
  const avg = card ? averagePrice(card.prices, info.data.fx, { finish: row.finish, source: priceSource }) : null;
  // Prix, nom et image de la carte choisie, gardés pour l'ajout final.
  const price = avg?.value ?? null;
  const needsSync = !!card && (row.price !== price || row.name !== card.name);
  useEffect(() => {
    if (needsSync) onChange(row.key, { price, name: card.name, image: card.image || c.image });
  }, [needsSync, price, card, c.image, onChange, row.key]);
  const chooseVersion = () => card && ask(card.name, card.prices || [], (picked, p, label) => onChange(row.key, { finish: picked, finishName: label, price: p ?? price }));
  const setLang = (l) => onChange(row.key, { candidates: row.candidates.map((x, i) => (i === row.selected ? withLang(x, l) : x)), price: null, name: null, image: null });
  const other = (step) => onChange(row.key, { selected: (row.selected + step + row.candidates.length) % row.candidates.length, finish: null, finishName: null, price: null, name: null, image: null });
  return (
    <View style={styles.batchRow}>
      {chooser}
      {card?.image || c.image ? <Image source={card?.image || c.image} style={styles.batchImg} contentFit="cover" /> : <View style={styles.batchImg} />}
      <View style={{ flex: 1, gap: 3 }}>
        <Text style={styles.batchName} numberOfLines={2}>{card?.name || c.name}</Text>
        <Text style={styles.altMeta} numberOfLines={1}>{tcg?.name} · {c.number}</Text>
        <OwnedBadge c={c} />
        <LangPicker c={c} onPick={setLang} />
        {/* Choix de version seulement quand la carte en a plusieurs (normale, foil, reverse…). */}
        {card && finishesOf(card.prices).length > 1 ? (
          <Pressable onPress={chooseVersion} hitSlop={6}>
            <Text style={styles.batchLink}>{row.finishName || finishLabel(card.prices, storedFinish(card.prices, null)) || t('Version')} ▾</Text>
          </Pressable>
        ) : null}
        {row.twoChoices ? <Text style={[styles.altMeta, { color: colors.accent }]}>{t('À vérifier : deux cartes possibles')}</Text> : null}
        {row.candidates.length > 1 ? (
          <View style={styles.badgeRow}>
            <Pressable onPress={() => other(-1)} hitSlop={6}><Ionicons name="chevron-back" size={18} color={colors.accent} /></Pressable>
            <Text style={styles.altMeta}>{t('Possibilité {i}/{n}', { i: row.selected + 1, n: row.candidates.length })}</Text>
            <Pressable onPress={() => other(1)} hitSlop={6}><Ionicons name="chevron-forward" size={18} color={colors.accent} /></Pressable>
          </View>
        ) : null}
      </View>
      <View style={{ alignItems: 'flex-end', gap: 8 }}>
        <Text style={styles.batchPrice}>{info.loading ? '…' : price != null ? formatPrice(price, 'EUR') : '—'}</Text>
        <Pressable onPress={onRemove} hitSlop={8} accessibilityLabel={t('Retirer')}>
          <Ionicons name="close-circle" size={22} color={colors.muted} />
        </Pressable>
      </View>
    </View>
  );
}

const FRAME_W = 260;
const GLASS = 'rgba(20,20,26,0.55)'; // sur l'image de l'appareil photo
const useStyles = themedStyles((colors) => ({
  page: { flex: 1, backgroundColor: '#000' },
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'space-between', paddingBottom: 20, gap: 10 },
  hint: { color: '#fff', textAlign: 'center', backgroundColor: GLASS, paddingHorizontal: 15, paddingVertical: 9, borderRadius: 18, overflow: 'hidden', fontSize: 13.5, lineHeight: 18, fontWeight: '500', marginHorizontal: 16 },
  frame: { width: FRAME_W, height: FRAME_W * (88 / 63) },
  skipText: { color: '#fff', fontWeight: '600', fontSize: 13 },
  corner: { position: 'absolute', width: 40, height: 40, borderColor: '#fff', borderRadius: 10 },
  controls: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', paddingHorizontal: 44 },
  sideBtn: { minWidth: 54, height: 54, borderRadius: 27, paddingHorizontal: 8, backgroundColor: GLASS, alignItems: 'center', justifyContent: 'center' },
  shutter: { width: 78, height: 78, borderRadius: 39, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', borderWidth: 5, borderColor: 'rgba(255,255,255,0.35)', backgroundClip: 'padding-box' },
  analyzing: { color: '#fff', alignSelf: 'center', fontWeight: '600' },
  modeRow: { flexDirection: 'row', alignSelf: 'stretch', marginHorizontal: 16, backgroundColor: GLASS, borderRadius: 24, padding: 4 },
  modeChip: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 6, borderRadius: 20 },
  modeChipActive: { backgroundColor: '#fff' },
  modeText: { color: '#fff', fontWeight: '600', fontSize: 14.5 },
  modeTextActive: { color: '#0B0B0D' },
  torchTop: { alignSelf: 'flex-end', marginRight: 16, backgroundColor: GLASS },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 14, padding: 32, backgroundColor: colors.bg },
  bigIcon: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surface },
  wide: { alignSelf: 'stretch' },
  title: { color: colors.text, fontSize: 23, fontWeight: '700', letterSpacing: -0.6, textAlign: 'center' },
  muted: { color: colors.muted, lineHeight: 21, textAlign: 'center' },
  mutedCenter: { color: colors.muted, textAlign: 'center', fontSize: 13, lineHeight: 18 },
  resultPage: { padding: 16, paddingTop: 4, paddingBottom: 28, gap: 14, backgroundColor: colors.bg, flexGrow: 1 },
  box: { backgroundColor: colors.surface, borderRadius: radius, padding: 16, gap: 6 },
  boxTitle: { color: colors.text, fontWeight: '700' },
  section: { color: colors.text, fontWeight: '700', fontSize: 17, letterSpacing: -0.3 },
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, borderRadius: 16, paddingHorizontal: 12, backgroundColor: colors.surface },
  badgeIcon: { width: 17, height: 17, borderRadius: 4 },
  badgeText: { color: colors.text, fontWeight: '600', fontSize: 13 },
  badgeOutline: { color: colors.text, fontWeight: '700', fontSize: 12.5, height: 32, lineHeight: 32, borderRadius: 16, paddingHorizontal: 12, backgroundColor: colors.surface, overflow: 'hidden' },
  why: { color: colors.muted, fontSize: 12.5, flex: 1 },
  nameOnly: { color: colors.text, fontSize: 13.5, lineHeight: 19, backgroundColor: colors.dangerSoft, borderRadius: radius, overflow: 'hidden', padding: 14 },
  cardImg: { width: '64%', aspectRatio: 63 / 88, alignSelf: 'center', borderRadius: 11 },
  cardName: { color: colors.text, fontSize: 24, fontWeight: '700', letterSpacing: -0.7, textAlign: 'center' },
  priceBox: { backgroundColor: colors.surface, borderRadius: radius, padding: 16, alignItems: 'center', gap: 2, minHeight: 70, justifyContent: 'center' },
  priceLabel: { color: colors.muted, fontSize: 13, textAlign: 'center' },
  priceValue: { color: colors.text, fontSize: 32, lineHeight: 38, fontWeight: '700', letterSpacing: -1.2 },
  alt: { width: 100, gap: 3, padding: 4, borderRadius: 12, borderWidth: 2, borderColor: 'transparent' },
  altActive: { borderColor: colors.accent },
  altImg: { width: '100%', aspectRatio: 63 / 88, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  altName: { color: colors.text, fontSize: 12, fontWeight: '600' },
  altMeta: { color: colors.muted, fontSize: 11.5 },
  langRow: { flexDirection: 'row', gap: 6, flexWrap: 'wrap', alignSelf: 'flex-start' },
  langChip: { minHeight: 32, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 16, backgroundColor: colors.surfaceAlt },
  langChipActive: { backgroundColor: colors.accent },
  langChipText: { color: colors.text, fontWeight: '600', fontSize: 12.5 },
  langChipTextActive: { color: colors.onAccent },
  totalBox: { backgroundColor: colors.surface, borderRadius: radius, padding: 16, alignItems: 'center', gap: 4 },
  totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignSelf: 'stretch', gap: 10 },
  totalGame: { color: colors.muted, flex: 1 },
  totalGameValue: { color: colors.text, fontWeight: '600' },
  batchRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.surface, borderRadius: radius, padding: 12 },
  batchImg: { width: 60, aspectRatio: 63 / 88, borderRadius: 6, backgroundColor: colors.surfaceAlt },
  batchName: { color: colors.text, fontWeight: '600', fontSize: 15 },
  batchLink: { color: colors.text, fontWeight: '600', fontSize: 13.5 },
  batchPrice: { color: colors.text, fontWeight: '700', fontSize: 15 },
  // rafale : panneaux posés sur l'image de l'appareil photo
  strip: { flexDirection: 'row', alignItems: 'center', gap: 11, marginHorizontal: 12, backgroundColor: 'rgba(20,20,26,0.86)', borderRadius: radius, padding: 10 },
  stripImg: { width: 44, aspectRatio: 63 / 88, borderRadius: 5, backgroundColor: colors.surfaceAlt },
  stripName: { color: '#fff', fontWeight: '600', fontSize: 14.5 },
  stripMeta: { color: 'rgba(255,255,255,0.7)', fontSize: 12.5 },
  stripPrice: { color: '#fff', fontWeight: '700', fontSize: 15 },
  stripLang: { color: 'rgba(255,255,255,0.7)', fontSize: 12, fontWeight: '600' },
  stripCheck: { color: colors.danger, fontWeight: '700', fontSize: 12 },
  stripCount: { color: '#0B0B0D', backgroundColor: '#fff', fontWeight: '700', minWidth: 30, textAlign: 'center', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 5, overflow: 'hidden' },
  sheet: { marginHorizontal: 12, backgroundColor: 'rgba(20,20,26,0.92)', borderRadius: 24, padding: 14, gap: 9 },
  sheetHead: { flexDirection: 'row', alignItems: 'center', gap: 11 },
  sheetTitle: { color: '#fff', fontWeight: '700', fontSize: 17, letterSpacing: -0.3 },
  sheetBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10, minHeight: 50, borderRadius: 25, paddingHorizontal: 18, backgroundColor: 'rgba(255,255,255,0.14)' },
  sheetBtnText: { color: '#fff', fontWeight: '600', fontSize: 15, flex: 1 },
  finishRow: { gap: 8, paddingHorizontal: 12 },
  finishChip: { minHeight: 38, justifyContent: 'center', paddingHorizontal: 15, borderRadius: 19, backgroundColor: 'rgba(20,20,26,0.86)' },
  finishChipActive: { backgroundColor: '#fff' },
  finishChipText: { color: '#fff', fontWeight: '600', fontSize: 13.5 },
  finishChipTextActive: { color: '#0B0B0D' },
  suggest: { marginHorizontal: 12, backgroundColor: 'rgba(20,20,26,0.92)', borderRadius: 24, padding: 14, gap: 8 },
  suggestHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  suggestRow: { flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 4 },
  suggestPct: { color: '#fff', fontWeight: '700', fontSize: 15 },
  removeCross: { position: 'absolute', top: -9, right: -9, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.heart },
  ownedRow: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  ownedText: { color: colors.success, fontSize: 12, fontWeight: '600', flexShrink: 1 },
}));
