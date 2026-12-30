// Panne expliquée simplement, dans la langue de l'appli (jamais le message technique du téléphone ou du serveur :
// « java.net.UnknownHostException… », « HTTP 503 », « Network request failed »…).
import { t } from './i18n';

const OFFLINE = /network|fetch failed|failed to fetch|unknownhost|unable to resolve|offline|timed? ?out|abort|connection|socket|ssl|econn|json parse|unexpected (token|character|end)/i;

export function errorText(e) {
  const message = e?.message || (typeof e === 'string' ? e : '');
  const status = e?.status || Number(message.match(/^HTTP (\d{3})/)?.[1]) || 0;
  if (status === 429 || status >= 500) return t('Le site qui fournit ces données ne répond pas pour le moment : réessaie dans quelques minutes.');
  if (status >= 400) return t('Ces données n’existent pas (ou plus) sur le site qui les fournit.');
  // (« unavailable » : Firebase sans réseau ; JSON illisible : page de connexion d'un Wi-Fi public à la place des données)
  if (String(e?.code || '').includes('unavailable') || e?.name === 'AbortError' || e?.name === 'SyntaxError' || OFFLINE.test(message)) {
    return t('Pas de connexion internet, ou réseau trop lent.');
  }
  if (message === 'Carte introuvable') return t('Ces données n’existent pas (ou plus) sur le site qui les fournit.');
  return message ? t(message) : t('Erreur inconnue.');
}
