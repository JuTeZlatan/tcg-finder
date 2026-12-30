// Les deux faces d'une carte et sa finition, pour la scène 3D (fiche : CardStage.jsx, plein écran : CardViewer3D.jsx).
import { useCallback, useMemo, useState } from 'react';
import { backOf } from './cardBacks';
import { blankBack, cardRatio, useCardImage } from './cardImages';
import { EFFECTS, finishEffect } from './cardFinish';
import { finishLabel } from './finishes';

// Recto et verso ; repli : image de la carte si le recto officiel manque, dos du jeu si la seconde face manque.
// `turned` : verso imprimé dans l'autre sens que le recto (Leaders de Star Wars), la carte pivote pour le montrer droit.
export function useCardFaces({ image, tcgId, card, lang, setDate }) {
  const sides = useMemo(() => backOf(tcgId, card, { lang, setDate }), [tcgId, card, lang, setDate]);
  const [failed, setFailed] = useState({}); // adresses illisibles
  const fail = useCallback((source) => setFailed((f) => ({ ...f, [source]: true })), []);
  const frontSource = sides.front && !failed[sides.front] ? sides.front : image;
  const backSource = [sides.source, sides.fallback].find((s) => s && !failed[s]) || null;
  const front = useCardImage(frontSource, () => fail(frontSource));
  const backImage = useCardImage(backSource, () => fail(backSource));
  const back = backSource ? backImage : blankBack();
  const ratio = cardRatio(front);
  const turned = Boolean(back) && back.height() > back.width() !== ratio > 1;
  return { frontSource, backSource, front, back, ratio, turned, failed: Boolean(failed[image]) };
}

// Zone et motif brillants de la version montrée.
export const foilOf = ({ tcgId, prices, rarity, treatment, finish }) => EFFECTS[finishEffect(tcgId, finish, finish ? finishLabel(prices, finish) : '', rarity, treatment)] || EFFECTS.none;
