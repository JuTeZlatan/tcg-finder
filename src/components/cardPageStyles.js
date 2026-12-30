// Contenu de la fiche d'une carte, commun aux jeux ([tcg]/card/[cardId].jsx) et aux cartes Hobby (HobbyCard.jsx).
import { radius, themedStyles } from '../lib/theme';

export const useCardPage = themedStyles((colors) => ({
  warning: { flexDirection: 'row', gap: 10, backgroundColor: colors.dangerSoft, borderRadius: radius, padding: 14 },
  warningText: { flex: 1, color: colors.text, fontSize: 13.5, lineHeight: 19 },
  section: { color: colors.text, fontSize: 19, fontWeight: '700', letterSpacing: -0.4, marginTop: 4, marginBottom: -6 },
  block: { backgroundColor: colors.surface, borderRadius: radius, paddingHorizontal: 16, paddingVertical: 14, gap: 4 },
  blockTitle: { color: colors.text, fontWeight: '700', fontSize: 16, letterSpacing: -0.3 },
  blockNote: { color: colors.muted, fontSize: 12.5, fontWeight: '500', letterSpacing: 0 },
  priceRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 12, paddingVertical: 5 },
  line: { borderTopWidth: 1, borderTopColor: colors.border, paddingVertical: 10 },
  priceLabel: { color: colors.muted, flex: 1, fontSize: 14 },
  priceValue: { color: colors.text, fontWeight: '700', fontSize: 14.5 },
  versionImage: { width: 38, height: 53, borderRadius: 4 },
  versionLabel: { color: colors.text, flex: 1, fontSize: 14 },
  muted: { color: colors.muted, fontSize: 12.5, lineHeight: 18 },
  detailKey: { color: colors.muted, width: 124, fontSize: 14 },
  detailValue: { color: colors.text, flex: 1, fontSize: 14, fontWeight: '500' },
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 7, minHeight: 42, paddingHorizontal: 15, borderRadius: 21, backgroundColor: colors.surface },
  linkText: { color: colors.text, fontWeight: '600', fontSize: 14 },
}));
