// Page web « Supprimer son compte » (exigée par Google Play en plus du bouton de l'appli, pour ceux qui ne l'ont plus) :
// publiée par scripts/make-legal-pages.mjs → <site>/legal/delete-account.html, dans les 7 langues. Pas montrée dans l'appli.
// {email} : adresse de contact. {profile}, {delete}, {confirm} : noms exacts des boutons de l'appli (src/translations/).
// `mail` : texte du bouton qui prépare l'e-mail ; `subject` : objet de cet e-mail.
export const DELETE_ACCOUNT = {
  fr: {
    title: 'Supprimer ton compte',
    mail: 'Demander la suppression par e-mail',
    subject: 'Supprimer mon compte TCG Finder',
    intro: 'Tu peux faire supprimer ton compte TCG Finder et toutes ses données, avec ou sans l’application.',
    sections: [
      ['Tu n’as plus l’application', ['Écris à {email} depuis l’adresse e-mail de ton compte (celle du compte Google si tu te connectes avec Google), avec pour objet « Supprimer mon compte TCG Finder ». Pas besoin de réinstaller l’application.', 'Ton compte et ses données sont supprimés sous 30 jours au plus, et tu reçois un e-mail de confirmation.']],
      ['Depuis l’application (immédiat)', ['1. Ouvre l’onglet « {profile} » en étant connecté.', '2. Touche « {delete} », tout en bas, puis confirme.', '3. Si l’application te le demande, saisis ton mot de passe et touche « {confirm} », ou choisis ton compte Google.']],
      ['Ce qui est supprimé', ['Ton adresse e-mail et ton identifiant de compte, ta collection (cartes, quantités, prix d’achat, notes), tes photos, ton pseudo et ton avatar, tes réglages, tes cartes recherchées, tes alertes, les sorties suivies et l’historique de valeur de ta collection.', 'C’est définitif : rien ne peut être récupéré ensuite.']],
      ['Ce qui est conservé', ['Aucune donnée liée à ton compte. Seuls les compteurs contre les abus (une empreinte, sans nom ni adresse) s’effacent d’eux-mêmes au bout de deux jours.', 'Après une demande par e-mail, la copie de ta collection encore présente sur ton téléphone disparaît quand tu désinstalles l’application.']],
    ],
  },
  en: {
    title: 'Delete your account',
    mail: 'Request deletion by e-mail',
    subject: 'Delete my TCG Finder account',
    intro: 'You can have your TCG Finder account and all its data deleted, with or without the app.',
    sections: [
      ['You no longer have the app', ['Write to {email} from your account’s e-mail address (your Google account’s address if you sign in with Google), with the subject “Delete my TCG Finder account”. There is no need to reinstall the app.', 'Your account and its data are deleted within 30 days at most, and you receive a confirmation e-mail.']],
      ['From the app (immediate)', ['1. Open the “{profile}” tab while signed in.', '2. Tap “{delete}” at the very bottom, then confirm.', '3. If the app asks, enter your password and tap “{confirm}”, or choose your Google account.']],
      ['What is deleted', ['Your e-mail address and account ID, your collection (cards, quantities, purchase prices, notes), your photos, your nickname and avatar, your settings, your wishlist, your price alerts, followed releases and your collection’s value history.', 'This is permanent: nothing can be recovered afterwards.']],
      ['What is kept', ['No data linked to your account. Only the counters used against abuse (a fingerprint, with no name or address) remain, and they erase themselves after two days.', 'After a request by e-mail, the copy of your collection still on your phone goes away when you uninstall the app.']],
    ],
  },
  de: {
    title: 'Dein Konto löschen',
    mail: 'Löschung per E-Mail anfordern',
    subject: 'Mein TCG-Finder-Konto löschen',
    intro: 'Du kannst dein TCG-Finder-Konto und alle zugehörigen Daten löschen lassen, mit oder ohne die App.',
    sections: [
      ['Du hast die App nicht mehr', ['Schreibe von der E-Mail-Adresse deines Kontos (bei Anmeldung mit Google: der Adresse deines Google-Kontos) an {email}, mit dem Betreff „Mein TCG-Finder-Konto löschen“. Du musst die App nicht neu installieren.', 'Dein Konto und seine Daten werden innerhalb von höchstens 30 Tagen gelöscht, und du erhältst eine Bestätigung per E-Mail.']],
      ['In der App (sofort)', ['1. Öffne den Tab „{profile}“, während du angemeldet bist.', '2. Tippe ganz unten auf „{delete}“ und bestätige.', '3. Falls die App danach fragt: Gib dein Passwort ein und tippe auf „{confirm}“, oder wähle dein Google-Konto aus.']],
      ['Was gelöscht wird', ['Deine E-Mail-Adresse und Konto-ID, deine Sammlung (Karten, Mengen, Kaufpreise, Notizen), deine Fotos, dein Spitzname und Avatar, deine Einstellungen, deine Wunschliste, deine Preisalarme, verfolgte Releases und der Wertverlauf deiner Sammlung.', 'Das ist endgültig: Danach kann nichts wiederhergestellt werden.']],
      ['Was aufbewahrt wird', ['Keine Daten, die mit deinem Konto verknüpft sind. Nur die Zähler gegen Missbrauch (ein Fingerabdruck ohne Namen und Adresse) bleiben und löschen sich nach zwei Tagen von selbst.', 'Nach einer Anfrage per E-Mail verschwindet die Kopie deiner Sammlung auf deinem Handy, sobald du die App deinstallierst.']],
    ],
  },
  es: {
    title: 'Eliminar tu cuenta',
    mail: 'Solicitar la eliminación por correo',
    subject: 'Eliminar mi cuenta de TCG Finder',
    intro: 'Puedes hacer eliminar tu cuenta de TCG Finder y todos sus datos, con o sin la aplicación.',
    sections: [
      ['Ya no tienes la aplicación', ['Escribe a {email} desde la dirección de correo de tu cuenta (la de tu cuenta de Google si inicias sesión con Google), con el asunto «Eliminar mi cuenta de TCG Finder». No hace falta reinstalar la aplicación.', 'Tu cuenta y sus datos se eliminan en un plazo máximo de 30 días, y recibes un correo de confirmación.']],
      ['Desde la aplicación (inmediato)', ['1. Abre la pestaña «{profile}» con la sesión iniciada.', '2. Toca «{delete}», abajo del todo, y confirma.', '3. Si la aplicación te lo pide, escribe tu contraseña y toca «{confirm}», o elige tu cuenta de Google.']],
      ['Qué se elimina', ['Tu dirección de correo y tu identificador de cuenta, tu colección (cartas, cantidades, precios de compra, notas), tus fotos, tu apodo y tu avatar, tus ajustes, tus cartas buscadas, tus alertas, los lanzamientos seguidos y el historial de valor de tu colección.', 'Es definitivo: después no se puede recuperar nada.']],
      ['Qué se conserva', ['Ningún dato vinculado a tu cuenta. Solo quedan los contadores contra los abusos (una huella, sin nombre ni dirección), que se borran solos a los dos días.', 'Tras una solicitud por correo, la copia de tu colección que quede en tu teléfono desaparece al desinstalar la aplicación.']],
    ],
  },
  it: {
    title: 'Eliminare il tuo account',
    mail: 'Richiedi l’eliminazione via e-mail',
    subject: 'Eliminare il mio account TCG Finder',
    intro: 'Puoi far eliminare il tuo account TCG Finder e tutti i suoi dati, con o senza l’app.',
    sections: [
      ['Non hai più l’app', ['Scrivi a {email} dall’indirizzo e-mail del tuo account (quello dell’account Google se accedi con Google), con oggetto «Eliminare il mio account TCG Finder». Non serve reinstallare l’app.', 'Il tuo account e i suoi dati vengono eliminati entro 30 giorni al massimo e ricevi un’e-mail di conferma.']],
      ['Dall’app (immediato)', ['1. Apri la scheda «{profile}» dopo aver effettuato l’accesso.', '2. Tocca «{delete}», in fondo alla pagina, e conferma.', '3. Se l’app lo chiede, inserisci la password e tocca «{confirm}», oppure scegli il tuo account Google.']],
      ['Che cosa viene eliminato', ['Il tuo indirizzo e-mail e l’identificativo dell’account, la tua collezione (carte, quantità, prezzi d’acquisto, note), le tue foto, il nickname e l’avatar, le impostazioni, le carte cercate, gli avvisi di prezzo, le uscite seguite e lo storico del valore della collezione.', 'È definitivo: in seguito non si può recuperare nulla.']],
      ['Che cosa viene conservato', ['Nessun dato legato al tuo account. Restano solo i contatori contro gli abusi (un’impronta, senza nome né indirizzo), che si cancellano da soli dopo due giorni.', 'Dopo una richiesta via e-mail, la copia della collezione rimasta sul telefono scompare quando disinstalli l’app.']],
    ],
  },
  pt: {
    title: 'Eliminar a tua conta',
    mail: 'Pedir a eliminação por e-mail',
    subject: 'Eliminar a minha conta TCG Finder',
    intro: 'Podes pedir a eliminação da tua conta TCG Finder e de todos os seus dados, com ou sem a aplicação.',
    sections: [
      ['Já não tens a aplicação', ['Escreve para {email} a partir do endereço de e-mail da tua conta (o da conta Google, se inicias sessão com o Google), com o assunto «Eliminar a minha conta TCG Finder». Não é preciso reinstalar a aplicação.', 'A tua conta e os seus dados são eliminados no prazo máximo de 30 dias e recebes um e-mail de confirmação.']],
      ['Na aplicação (imediato)', ['1. Abre o separador «{profile}» com a sessão iniciada.', '2. Toca em «{delete}», mesmo ao fundo, e confirma.', '3. Se a aplicação o pedir, escreve a tua palavra-passe e toca em «{confirm}», ou escolhe a tua conta Google.']],
      ['O que é eliminado', ['O teu endereço de e-mail e o identificador da conta, a tua coleção (cartas, quantidades, preços de compra, notas), as tuas fotos, a alcunha e o avatar, as definições, as cartas procuradas, os alertas de preço, os lançamentos seguidos e o histórico de valor da tua coleção.', 'É definitivo: depois não é possível recuperar nada.']],
      ['O que é conservado', ['Nenhum dado ligado à tua conta. Ficam apenas os contadores contra abusos (uma impressão digital, sem nome nem endereço), que se apagam sozinhos ao fim de dois dias.', 'Depois de um pedido por e-mail, a cópia da tua coleção que ainda esteja no telemóvel desaparece quando desinstalas a aplicação.']],
    ],
  },
  zh: {
    title: '删除你的账户',
    mail: '通过电子邮件申请删除',
    subject: '删除我的 TCG Finder 账户',
    intro: '无论是否还安装着应用，你都可以要求删除你的 TCG Finder 账户及其所有数据。',
    sections: [
      ['你已不再使用应用', ['请用你账户的电子邮箱（使用 Google 登录时，为该 Google 账户的邮箱）写信至 {email}，主题为“删除我的 TCG Finder 账户”。无需重新安装应用。', '你的账户及其数据最迟会在 30 天内删除，你会收到一封确认邮件。']],
      ['在应用内删除（立即生效）', ['1. 登录后打开“{profile}”标签页。', '2. 点按页面最下方的“{delete}”，然后确认。', '3. 如果应用提示，请输入密码并点按“{confirm}”，或选择你的 Google 账户。']],
      ['会删除的内容', ['你的电子邮件地址和账户标识、你的收藏（卡牌、数量、购买价格、备注）、你的照片、昵称和头像、设置、心愿单、价格提醒、关注的新品以及收藏价值历史。', '删除后无法恢复。']],
      ['会保留的内容', ['不保留任何与你账户相关的数据。仅有防滥用计数（一个指纹值，不含姓名或地址）会在两天后自动清除。', '通过电子邮件申请后，手机上仍存有的收藏副本会在你卸载应用时消失。']],
    ],
  },
};
