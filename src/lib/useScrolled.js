// Page dont le haut est une illustration : `scrolled` devient vrai quand elle est passée sous l'heure du téléphone
// (les icônes, blanches sur l'illustration, reprennent alors la couleur du thème).
import { useCallback, useState } from 'react';

export function useScrolled(limit) {
  const [scrolled, setScrolled] = useState(false);
  const onScroll = useCallback((e) => setScrolled(e.nativeEvent.contentOffset.y > limit), [limit]);
  return { scrolled, onScroll };
}
