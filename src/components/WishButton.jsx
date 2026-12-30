// Fiche d'une carte : liste de souhaits (« Mes cartes recherchées »), par le cœur en haut de la fiche ou par ce bouton.
import { useWishlist, wishKey } from '../lib/wishlist';
import { t } from '../lib/i18n';
import { Button, Group, Row } from './ui';

// `on` : dans la liste ; `toggle` : ajoute ou retire. `card` : null tant qu'elle n'est pas chargée.
export function useWish({ tcgId, lang, setId, card, unitPrice }) {
  const { wishlist, add, remove } = useWishlist();
  const key = wishKey(tcgId, lang, card?.id);
  const on = Boolean(card && wishlist[key]);
  const toggle = () => {
    if (!card) return;
    if (on) remove(key);
    else add({ tcg: tcgId, lang, cardId: card.id, setId: setId ?? null, name: card.name, image: card.image ?? null, number: card.number ?? null, price: unitPrice ?? null, priceAt: unitPrice != null ? Date.now() : null });
  };
  return { on, toggle };
}

export default function WishButton({ on, toggle }) {
  if (!on) return <Button kind="soft" icon="heart-outline" label={t('Ajouter à mes recherches')} onPress={toggle} />;
  return <Group><Row icon="heart" label={t('Dans mes recherches')} selected={false}><Button kind="soft" label={t('Retirer')} onPress={toggle} style={{ minHeight: 40, paddingHorizontal: 0 }} /></Row></Group>;
}
