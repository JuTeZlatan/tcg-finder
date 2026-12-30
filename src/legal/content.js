// Conditions d'utilisation et politique de confidentialité, dans les 7 langues de l'appli.
// Une seule source : l'écran de l'appli (src/components/LegalDocument.jsx) et les pages publiées sur le site des données
// (scripts/make-legal-pages.mjs → <site>/legal/terms.html et privacy.html, adresse à donner à Google Play).
// {email} : adresse de contact. Toute modification : changer LEGAL_UPDATED et mettre à jour les 7 langues.
export const LEGAL_CONTACT = 'jubestapps@gmail.com';
export const LEGAL_UPDATED = '2026-12-30';
export const LEGAL_LANGS = ['fr', 'en', 'de', 'es', 'it', 'pt', 'zh'];

export const LEGAL = {
  terms: {
    fr: {
      title: 'Conditions d’utilisation',
      sections: [
        ['L’application', ['TCG Finder est une application éditée par TCG Finder (contact : {email}). Elle permet de consulter des catalogues de cartes à collectionner, de scanner ses cartes, d’en suivre le prix estimé et de gérer sa collection. En utilisant l’application, tu acceptes les présentes conditions.']],
        ['Accès et compte', ['L’application est gratuite. Le compte est facultatif : sans compte, ta collection reste uniquement sur ton téléphone. Avec un compte (Google ou e-mail), elle est sauvegardée en ligne et retrouvée sur tes autres appareils.', 'Tu es responsable de ton mot de passe et de ce qui est fait avec ton compte. Un compte utilisé de façon abusive (tentative d’accès aux données d’autrui, surcharge volontaire du service…) peut être suspendu.', 'Des options supplémentaires payantes pourront être proposées par abonnement, réservées aux comptes ; leurs conditions et leur prix seront indiqués avant toute souscription.']],
        ['Prix et informations', ['Les prix affichés sont des estimations calculées à partir de sources publiques (Cardmarket, TCGplayer, PriceCharting et autres). Ils peuvent être incomplets, inexacts ou dépassés et ne constituent ni une offre d’achat ou de vente, ni un conseil financier ou d’investissement. Vérifie toujours le prix réel avant une transaction.', 'Les informations des cartes (noms, numéros, raretés, images) viennent de catalogues publics et peuvent comporter des erreurs.']],
        ['Marques et images', ['Pokémon, Magic: The Gathering, Yu-Gi-Oh!, One Piece, Disney Lorcana, Dragon Ball, Star Wars, Riftbound, Cyberpunk, Naruto, Topps et les autres noms cités sont des marques de leurs propriétaires respectifs. TCG Finder est une application indépendante, ni affiliée ni approuvée par eux. Les images des cartes leur appartiennent et sont montrées uniquement pour identifier les cartes.']],
        ['Ton contenu', ['Les photos et notes que tu ajoutes restent à toi. Si tu as un compte, tu nous autorises seulement à les conserver pour te les rendre sur tes appareils.']],
        ['Disponibilité et responsabilité', ['L’application est fournie telle quelle et peut évoluer, être interrompue ou contenir des erreurs. Sans compte, une désinstallation ou la perte du téléphone efface ta collection. Dans les limites permises par la loi, TCG Finder ne peut être tenu responsable d’une perte liée à l’utilisation des prix ou des informations affichés.']],
        ['Fin d’utilisation', ['Tu peux arrêter d’utiliser l’application à tout moment et supprimer ton compte depuis « Profil » → « Supprimer mon compte » : tes données en ligne sont alors effacées.']],
        ['Droit applicable et contact', ['Ces conditions sont régies par le droit français, sans priver un consommateur des protections de la loi de son pays. Pour toute question : {email}.']],
      ],
    },
    en: {
      title: 'Terms of use',
      sections: [
        ['The app', ['TCG Finder is an app published by TCG Finder (contact: {email}). It lets you browse trading card catalogs, scan your cards, follow their estimated prices and manage your collection. By using the app, you accept these terms.']],
        ['Access and account', ['The app is free. An account is optional: without one, your collection stays only on your phone. With an account (Google or e-mail), it is backed up online and available on your other devices.', 'You are responsible for your password and for what is done with your account. An account used abusively (trying to access other people’s data, deliberately overloading the service…) may be suspended.', 'Paid extra features may be offered by subscription, for account holders only; their terms and price will be shown before any purchase.']],
        ['Prices and information', ['Prices shown are estimates calculated from public sources (Cardmarket, TCGplayer, PriceCharting and others). They may be incomplete, inaccurate or out of date and are neither an offer to buy or sell nor financial or investment advice. Always check the actual price before any transaction.', 'Card information (names, numbers, rarities, images) comes from public catalogs and may contain errors.']],
        ['Trademarks and images', ['Pokémon, Magic: The Gathering, Yu-Gi-Oh!, One Piece, Disney Lorcana, Dragon Ball, Star Wars, Riftbound, Cyberpunk, Naruto, Topps and the other names mentioned are trademarks of their respective owners. TCG Finder is an independent app, not affiliated with or endorsed by them. Card images belong to them and are shown only to identify the cards.']],
        ['Your content', ['Photos and notes you add remain yours. If you have an account, you only allow us to store them in order to give them back to you on your devices.']],
        ['Availability and liability', ['The app is provided as is and may change, be interrupted or contain errors. Without an account, uninstalling the app or losing your phone erases your collection. To the extent permitted by law, TCG Finder cannot be held liable for any loss resulting from the use of the prices or information shown.']],
        ['Stopping use', ['You can stop using the app at any time and delete your account from “Profile” → “Delete my account”: your online data is then erased.']],
        ['Governing law and contact', ['These terms are governed by French law, without depriving consumers of the protections of the law of their country. Any question: {email}.']],
      ],
    },
    de: {
      title: 'Nutzungsbedingungen',
      sections: [
        ['Die App', ['TCG Finder ist eine von TCG Finder herausgegebene App (Kontakt: {email}). Mit ihr kannst du Sammelkartenkataloge durchsuchen, deine Karten scannen, ihre geschätzten Preise verfolgen und deine Sammlung verwalten. Mit der Nutzung der App akzeptierst du diese Bedingungen.']],
        ['Zugang und Konto', ['Die App ist kostenlos. Ein Konto ist freiwillig: Ohne Konto bleibt deine Sammlung nur auf deinem Handy. Mit einem Konto (Google oder E-Mail) wird sie online gesichert und ist auf deinen anderen Geräten verfügbar.', 'Du bist für dein Passwort und alles, was mit deinem Konto geschieht, verantwortlich. Ein missbräuchlich genutztes Konto (Versuch, auf fremde Daten zuzugreifen, absichtliche Überlastung des Dienstes…) kann gesperrt werden.', 'Kostenpflichtige Zusatzfunktionen können per Abo angeboten werden, nur für Konten; ihre Bedingungen und ihr Preis werden vor jedem Abschluss angezeigt.']],
        ['Preise und Informationen', ['Die angezeigten Preise sind Schätzungen aus öffentlichen Quellen (Cardmarket, TCGplayer, PriceCharting und andere). Sie können unvollständig, ungenau oder veraltet sein und sind weder ein Kauf- oder Verkaufsangebot noch eine Finanz- oder Anlageberatung. Prüfe vor jedem Geschäft immer den tatsächlichen Preis.', 'Die Karteninformationen (Namen, Nummern, Seltenheiten, Bilder) stammen aus öffentlichen Katalogen und können Fehler enthalten.']],
        ['Marken und Bilder', ['Pokémon, Magic: The Gathering, Yu-Gi-Oh!, One Piece, Disney Lorcana, Dragon Ball, Star Wars, Riftbound, Cyberpunk, Naruto, Topps und die anderen genannten Namen sind Marken ihrer jeweiligen Inhaber. TCG Finder ist eine unabhängige App, weder mit ihnen verbunden noch von ihnen unterstützt. Die Kartenbilder gehören ihnen und werden nur zur Identifizierung der Karten gezeigt.']],
        ['Deine Inhalte', ['Fotos und Notizen, die du hinzufügst, gehören dir. Mit einem Konto erlaubst du uns nur, sie zu speichern, um sie dir auf deinen Geräten bereitzustellen.']],
        ['Verfügbarkeit und Haftung', ['Die App wird ohne Gewähr bereitgestellt und kann sich ändern, unterbrochen werden oder Fehler enthalten. Ohne Konto löscht eine Deinstallation oder der Verlust des Handys deine Sammlung. Soweit gesetzlich zulässig, haftet TCG Finder nicht für Verluste aus der Nutzung der angezeigten Preise oder Informationen.']],
        ['Beendigung', ['Du kannst die App jederzeit nicht mehr nutzen und dein Konto unter „Profil“ → „Mein Konto löschen“ löschen: Deine Online-Daten werden dann gelöscht.']],
        ['Anwendbares Recht und Kontakt', ['Diese Bedingungen unterliegen französischem Recht, ohne Verbrauchern den Schutz des Rechts ihres Landes zu nehmen. Fragen: {email}.']],
      ],
    },
    es: {
      title: 'Condiciones de uso',
      sections: [
        ['La aplicación', ['TCG Finder es una aplicación editada por TCG Finder (contacto: {email}). Permite consultar catálogos de cartas coleccionables, escanear tus cartas, seguir su precio estimado y gestionar tu colección. Al usar la aplicación, aceptas estas condiciones.']],
        ['Acceso y cuenta', ['La aplicación es gratuita. La cuenta es opcional: sin cuenta, tu colección se queda solo en tu teléfono. Con una cuenta (Google o correo), se guarda en línea y la recuperas en tus otros dispositivos.', 'Eres responsable de tu contraseña y de lo que se haga con tu cuenta. Una cuenta usada de forma abusiva (intento de acceder a datos ajenos, sobrecarga voluntaria del servicio…) puede ser suspendida.', 'Podrán ofrecerse opciones adicionales de pago por suscripción, reservadas a las cuentas; sus condiciones y su precio se indicarán antes de cualquier contratación.']],
        ['Precios e información', ['Los precios mostrados son estimaciones calculadas a partir de fuentes públicas (Cardmarket, TCGplayer, PriceCharting y otras). Pueden ser incompletos, inexactos o estar desactualizados y no constituyen ni una oferta de compra o venta ni un consejo financiero o de inversión. Comprueba siempre el precio real antes de una transacción.', 'La información de las cartas (nombres, números, rarezas, imágenes) procede de catálogos públicos y puede contener errores.']],
        ['Marcas e imágenes', ['Pokémon, Magic: The Gathering, Yu-Gi-Oh!, One Piece, Disney Lorcana, Dragon Ball, Star Wars, Riftbound, Cyberpunk, Naruto, Topps y los demás nombres citados son marcas de sus respectivos propietarios. TCG Finder es una aplicación independiente, no afiliada ni respaldada por ellos. Las imágenes de las cartas les pertenecen y se muestran solo para identificar las cartas.']],
        ['Tu contenido', ['Las fotos y notas que añades siguen siendo tuyas. Si tienes una cuenta, solo nos autorizas a conservarlas para devolvértelas en tus dispositivos.']],
        ['Disponibilidad y responsabilidad', ['La aplicación se ofrece tal cual y puede evolucionar, interrumpirse o contener errores. Sin cuenta, desinstalarla o perder el teléfono borra tu colección. En la medida permitida por la ley, TCG Finder no se hace responsable de pérdidas derivadas del uso de los precios o la información mostrados.']],
        ['Fin del uso', ['Puedes dejar de usar la aplicación en cualquier momento y eliminar tu cuenta desde «Perfil» → «Eliminar mi cuenta»: tus datos en línea se borran entonces.']],
        ['Ley aplicable y contacto', ['Estas condiciones se rigen por la ley francesa, sin privar a los consumidores de la protección de la ley de su país. Cualquier pregunta: {email}.']],
      ],
    },
    it: {
      title: 'Condizioni d’uso',
      sections: [
        ['L’app', ['TCG Finder è un’app pubblicata da TCG Finder (contatto: {email}). Permette di consultare cataloghi di carte collezionabili, scansionare le tue carte, seguirne il prezzo stimato e gestire la tua collezione. Usando l’app accetti queste condizioni.']],
        ['Accesso e account', ['L’app è gratuita. L’account è facoltativo: senza account la tua collezione resta solo sul telefono. Con un account (Google o e-mail) viene salvata online e ritrovata sugli altri dispositivi.', 'Sei responsabile della tua password e di ciò che viene fatto con il tuo account. Un account usato in modo abusivo (tentativi di accedere ai dati altrui, sovraccarico volontario del servizio…) può essere sospeso.', 'Potranno essere proposte opzioni aggiuntive a pagamento in abbonamento, riservate agli account; condizioni e prezzo saranno indicati prima di qualsiasi sottoscrizione.']],
        ['Prezzi e informazioni', ['I prezzi mostrati sono stime calcolate da fonti pubbliche (Cardmarket, TCGplayer, PriceCharting e altre). Possono essere incompleti, inesatti o non aggiornati e non costituiscono né un’offerta di acquisto o vendita né una consulenza finanziaria o di investimento. Verifica sempre il prezzo reale prima di una transazione.', 'Le informazioni delle carte (nomi, numeri, rarità, immagini) provengono da cataloghi pubblici e possono contenere errori.']],
        ['Marchi e immagini', ['Pokémon, Magic: The Gathering, Yu-Gi-Oh!, One Piece, Disney Lorcana, Dragon Ball, Star Wars, Riftbound, Cyberpunk, Naruto, Topps e gli altri nomi citati sono marchi dei rispettivi proprietari. TCG Finder è un’app indipendente, non affiliata né approvata da loro. Le immagini delle carte appartengono a loro e sono mostrate solo per identificare le carte.']],
        ['I tuoi contenuti', ['Le foto e le note che aggiungi restano tue. Se hai un account, ci autorizzi solo a conservarle per restituirtele sui tuoi dispositivi.']],
        ['Disponibilità e responsabilità', ['L’app è fornita così com’è e può evolvere, essere interrotta o contenere errori. Senza account, disinstallarla o perdere il telefono cancella la tua collezione. Nei limiti consentiti dalla legge, TCG Finder non è responsabile di perdite legate all’uso dei prezzi o delle informazioni mostrati.']],
        ['Fine dell’utilizzo', ['Puoi smettere di usare l’app in qualsiasi momento ed eliminare il tuo account da «Profilo» → «Elimina il mio account»: i tuoi dati online vengono allora cancellati.']],
        ['Legge applicabile e contatto', ['Queste condizioni sono regolate dalla legge francese, senza privare i consumatori delle tutele della legge del loro paese. Per qualsiasi domanda: {email}.']],
      ],
    },
    pt: {
      title: 'Condições de utilização',
      sections: [
        ['A aplicação', ['O TCG Finder é uma aplicação editada pelo TCG Finder (contacto: {email}). Permite consultar catálogos de cartas colecionáveis, digitalizar as tuas cartas, acompanhar o seu preço estimado e gerir a tua coleção. Ao usar a aplicação, aceitas estas condições.']],
        ['Acesso e conta', ['A aplicação é gratuita. A conta é opcional: sem conta, a tua coleção fica apenas no teu telemóvel. Com uma conta (Google ou e-mail), é guardada online e recuperada nos teus outros dispositivos.', 'És responsável pela tua palavra-passe e pelo que é feito com a tua conta. Uma conta usada de forma abusiva (tentativa de aceder a dados de outros, sobrecarga voluntária do serviço…) pode ser suspensa.', 'Poderão ser propostas opções adicionais pagas por subscrição, reservadas a contas; as condições e o preço serão indicados antes de qualquer subscrição.']],
        ['Preços e informações', ['Os preços apresentados são estimativas calculadas a partir de fontes públicas (Cardmarket, TCGplayer, PriceCharting e outras). Podem estar incompletos, inexatos ou desatualizados e não constituem uma oferta de compra ou venda nem um conselho financeiro ou de investimento. Verifica sempre o preço real antes de uma transação.', 'As informações das cartas (nomes, números, raridades, imagens) vêm de catálogos públicos e podem conter erros.']],
        ['Marcas e imagens', ['Pokémon, Magic: The Gathering, Yu-Gi-Oh!, One Piece, Disney Lorcana, Dragon Ball, Star Wars, Riftbound, Cyberpunk, Naruto, Topps e os outros nomes citados são marcas dos respetivos proprietários. O TCG Finder é uma aplicação independente, não afiliada nem aprovada por eles. As imagens das cartas pertencem-lhes e são mostradas apenas para identificar as cartas.']],
        ['O teu conteúdo', ['As fotos e notas que adicionas continuam a ser tuas. Se tiveres uma conta, apenas nos autorizas a guardá-las para tas devolver nos teus dispositivos.']],
        ['Disponibilidade e responsabilidade', ['A aplicação é fornecida tal como está e pode evoluir, ser interrompida ou conter erros. Sem conta, desinstalá-la ou perder o telemóvel apaga a tua coleção. Na medida permitida por lei, o TCG Finder não é responsável por perdas resultantes da utilização dos preços ou das informações apresentados.']],
        ['Fim da utilização', ['Podes deixar de usar a aplicação a qualquer momento e eliminar a tua conta em «Perfil» → «Eliminar a minha conta»: os teus dados online são então apagados.']],
        ['Lei aplicável e contacto', ['Estas condições regem-se pela lei francesa, sem privar os consumidores da proteção da lei do seu país. Qualquer questão: {email}.']],
      ],
    },
    zh: {
      title: '使用条款',
      sections: [
        ['关于本应用', ['TCG Finder 是由 TCG Finder 发布的应用（联系方式：{email}）。你可以用它浏览集换式卡牌目录、扫描卡牌、追踪估计价格并管理收藏。使用本应用即表示你接受本条款。']],
        ['使用与账户', ['本应用免费。账户为可选项：不登录时，你的收藏只保存在手机上；登录账户（Google 或电子邮件）后，收藏会在线备份，并可在其他设备上找回。', '你需对自己的密码以及账户下的所有操作负责。滥用账户（试图访问他人数据、故意使服务过载等）可能会被停用。', '今后可能以订阅方式提供付费附加功能，仅限账户用户；任何订阅前都会说明其条件和价格。']],
        ['价格与信息', ['显示的价格是根据公开来源（Cardmarket、TCGplayer、PriceCharting 等）计算的估计值，可能不完整、不准确或已过时，既不构成买卖要约，也不构成财务或投资建议。交易前请务必核实实际价格。', '卡牌信息（名称、编号、稀有度、图片）来自公开目录，可能存在错误。']],
        ['商标与图片', ['Pokémon、Magic: The Gathering、Yu-Gi-Oh!、One Piece、Disney Lorcana、Dragon Ball、Star Wars、Riftbound、Cyberpunk、Naruto、Topps 及其他提及的名称均为其各自所有者的商标。TCG Finder 是独立应用，与上述所有者无关联，亦未获其认可。卡牌图片归其所有，仅用于识别卡牌。']],
        ['你的内容', ['你添加的照片和备注仍归你所有。如果你有账户，你仅授权我们保存这些内容，以便在你的设备上提供给你。']],
        ['可用性与责任', ['本应用按现状提供，可能会变更、中断或存在错误。未登录时，卸载应用或丢失手机将清除你的收藏。在法律允许的范围内，TCG Finder 不对因使用所显示的价格或信息而造成的任何损失负责。']],
        ['停止使用', ['你可以随时停止使用本应用，并在“我的”→“删除我的账户”中删除账户，届时你的在线数据将被清除。']],
        ['适用法律与联系方式', ['本条款受法国法律管辖，但不剥夺消费者依其所在国家法律享有的保护。如有任何问题：{email}。']],
      ],
    },
  },

  privacy: {
    fr: {
      title: 'Politique de confidentialité',
      sections: [
        ['Responsable', ['TCG Finder, éditeur de l’application. Contact pour toute question ou demande sur tes données : {email}.']],
        ['Sans compte', ['Ta collection, tes réglages, tes photos et tes alertes restent uniquement sur ton téléphone. Rien n’est envoyé à TCG Finder.']],
        ['Avec un compte', ['Si tu crées un compte, nous utilisons Firebase (Google) pour l’identification et la sauvegarde : ton adresse e-mail et ton identifiant de compte (et, avec Google, le nom et la photo du compte Google tels que fournis par Google) ; ta collection (cartes, quantités, versions, prix d’achat, notes), ton pseudo, ton avatar, tes réglages, tes cartes recherchées, tes alertes de prix, les sorties suivies, l’historique de valeur de ta collection et les photos que tu ajoutes (réduites).', 'Ces données servent uniquement à sauvegarder ta collection et à la synchroniser entre tes appareils. Base légale : l’exécution du service que tu demandes en créant un compte. Chaque compte n’a accès qu’à ses propres données.']],
        ['Appareil photo et scan', ['Le scan des cartes de jeux (Pokémon, Magic…) est analysé sur ton téléphone : les photos ne sont pas envoyées.', 'Scan Hobby (cartes Topps) : la photo de la carte est envoyée, via notre relais (Cloudflare), au service de reconnaissance d’images Google Cloud Vision, et les éléments lus (nom, année, série, numéro) au service de cotes PriceCharting, pour identifier la carte et estimer son prix. Notre relais ne conserve pas les photos ; il garde 24 heures les résultats de recherche de prix, qui ne contiennent aucune donnée personnelle.', 'Prix des cartes Hobby de ta collection : une fois par jour, l’appli envoie à notre relais les numéros de catalogue de ces cartes, sans ton nom ni ton identifiant de compte. Le relais garde le prix du jour de chaque carte suivie, sans savoir à qui elle appartient.', 'Protection contre les abus : la reconnaissance d’une photo demande un compte. L’appli joint alors une preuve de connexion, et notre relais compte les photos et les recherches de prix du jour par compte (ou par adresse IP sans compte). Ces compteurs ne contiennent qu’une empreinte du compte ou de l’adresse, sont effacés au bout de deux jours et ne servent à rien d’autre.']],
        ['Catalogues et prix', ['Les catalogues et les prix sont téléchargés depuis notre site de données (GitHub Pages) et des services publics de cartes (TCGdex, Scryfall, YGOPRODeck, Cardmarket, TCGplayer…). Comme tout site web, ces services voient l’adresse IP de ton téléphone ; aucune donnée de ton compte ne leur est transmise.']],
        ['Notifications', ['Les alertes de prix sont calculées sur ton téléphone et affichées par des notifications locales : aucun identifiant de notification n’est envoyé à un serveur.']],
        ['Ce que nous ne faisons pas', ['Pas de publicité, pas de mesure d’audience, pas de traceur, pas de revente ni de partage de tes données à des fins commerciales.']],
        ['Durée de conservation', ['Les données de ton compte sont conservées tant que ton compte existe. « Profil » → « Supprimer mon compte » efface immédiatement ton compte et toutes tes données en ligne. Tu peux aussi le demander par e-mail à {email}.']],
        ['Où sont les données', ['Firebase (Google) et Cloudflare peuvent traiter les données hors de l’Union européenne, avec les garanties prévues par le RGPD (clauses contractuelles types de la Commission européenne).']],
        ['Tes droits', ['Tu peux accéder à tes données, les rectifier, les effacer, en obtenir une copie, t’opposer à leur traitement ou le limiter, en écrivant à {email}. Tu peux aussi adresser une réclamation à la CNIL (cnil.fr) ou à l’autorité de protection des données de ton pays.']],
        ['Mineurs', ['La création d’un compte par un enfant de moins de 15 ans nécessite l’accord d’un parent. L’application sans compte ne collecte aucune donnée.']],
        ['Sécurité et modifications', ['Les échanges sont chiffrés (HTTPS) et l’accès aux données de chaque compte est limité à son titulaire. Cette politique peut évoluer : la date de mise à jour figure en haut de la page.']],
      ],
    },
    en: {
      title: 'Privacy policy',
      sections: [
        ['Controller', ['TCG Finder, publisher of the app. Contact for any question or request about your data: {email}.']],
        ['Without an account', ['Your collection, settings, photos and alerts stay only on your phone. Nothing is sent to TCG Finder.']],
        ['With an account', ['If you create an account, we use Firebase (Google) for sign-in and backup: your e-mail address and account ID (and, with Google, the Google account name and photo as provided by Google); your collection (cards, quantities, versions, purchase prices, notes), nickname, avatar, settings, wishlist, price alerts, followed releases, your collection’s value history and the photos you add (reduced).', 'This data is used only to back up your collection and sync it between your devices. Legal basis: providing the service you request by creating an account. Each account can only access its own data.']],
        ['Camera and scanning', ['Scanning game cards (Pokémon, Magic…) is analysed on your phone: photos are not sent.', 'Hobby scan (Topps cards): the card photo is sent, through our relay (Cloudflare), to the Google Cloud Vision image recognition service, and the details read (name, year, series, number) to the PriceCharting price service, to identify the card and estimate its price. Our relay does not keep photos; it keeps price search results, which contain no personal data, for 24 hours.', 'Prices of the Hobby cards in your collection: once a day, the app sends our relay the catalogue numbers of these cards, without your name or account ID. The relay keeps today’s price of each tracked card, without knowing who owns it.', 'Protection against abuse: recognising a photo requires an account. The app then sends a proof of sign-in, and our relay counts the day’s photos and price searches per account (or per IP address without an account). These counters contain only a fingerprint of the account or address, are deleted after two days and are used for nothing else.']],
        ['Catalogs and prices', ['Catalogs and prices are downloaded from our data site (GitHub Pages) and public card services (TCGdex, Scryfall, YGOPRODeck, Cardmarket, TCGplayer…). Like any website, these services see your phone’s IP address; no account data is sent to them.']],
        ['Notifications', ['Price alerts are calculated on your phone and shown as local notifications: no notification ID is sent to a server.']],
        ['What we don’t do', ['No ads, no analytics, no trackers, no selling or sharing of your data for commercial purposes.']],
        ['Retention', ['Your account data is kept as long as your account exists. “Profile” → “Delete my account” immediately erases your account and all your online data. You can also request it by e-mail at {email}.']],
        ['Where data is processed', ['Firebase (Google) and Cloudflare may process data outside the European Union, with the safeguards required by the GDPR (European Commission standard contractual clauses).']],
        ['Your rights', ['You can access, correct, erase or get a copy of your data, and object to or restrict its processing, by writing to {email}. You can also lodge a complaint with the CNIL (cnil.fr) or the data protection authority of your country.']],
        ['Children', ['Children under 15 need a parent’s consent to create an account. Without an account, the app collects no data.']],
        ['Security and changes', ['Exchanges are encrypted (HTTPS) and access to each account’s data is limited to its owner. This policy may change: the update date is shown at the top of the page.']],
      ],
    },
    de: {
      title: 'Datenschutzerklärung',
      sections: [
        ['Verantwortlicher', ['TCG Finder, Herausgeber der App. Kontakt für Fragen oder Anfragen zu deinen Daten: {email}.']],
        ['Ohne Konto', ['Deine Sammlung, Einstellungen, Fotos und Alarme bleiben nur auf deinem Handy. Nichts wird an TCG Finder gesendet.']],
        ['Mit Konto', ['Wenn du ein Konto erstellst, nutzen wir Firebase (Google) für Anmeldung und Sicherung: deine E-Mail-Adresse und Konto-ID (und bei Google Name und Foto des Google-Kontos, wie von Google bereitgestellt); deine Sammlung (Karten, Mengen, Versionen, Kaufpreise, Notizen), Spitzname, Avatar, Einstellungen, Wunschliste, Preisalarme, verfolgte Releases, den Wertverlauf deiner Sammlung und die Fotos, die du hinzufügst (verkleinert).', 'Diese Daten dienen nur dazu, deine Sammlung zu sichern und zwischen deinen Geräten zu synchronisieren. Rechtsgrundlage: Erbringung des Dienstes, den du mit der Kontoerstellung anforderst. Jedes Konto hat nur Zugriff auf seine eigenen Daten.']],
        ['Kamera und Scan', ['Der Scan von Spielkarten (Pokémon, Magic…) wird auf deinem Handy ausgewertet: Fotos werden nicht gesendet.', 'Hobby-Scan (Topps-Karten): Das Kartenfoto wird über unser Relais (Cloudflare) an den Bilderkennungsdienst Google Cloud Vision gesendet und die gelesenen Angaben (Name, Jahr, Serie, Nummer) an den Preisdienst PriceCharting, um die Karte zu erkennen und ihren Preis zu schätzen. Unser Relais speichert keine Fotos; es behält Preissuchergebnisse ohne personenbezogene Daten 24 Stunden.', 'Preise der Hobby-Karten deiner Sammlung: Einmal täglich sendet die App unserem Relais die Katalognummern dieser Karten, ohne deinen Namen oder deine Konto-ID. Das Relais speichert den Tagespreis jeder verfolgten Karte, ohne zu wissen, wem sie gehört.', 'Schutz vor Missbrauch: Die Fotoerkennung erfordert ein Konto. Die App sendet dann einen Anmeldenachweis, und unser Relais zählt die Fotos und Preissuchen des Tages pro Konto (oder pro IP-Adresse ohne Konto). Diese Zähler enthalten nur einen Fingerabdruck des Kontos oder der Adresse, werden nach zwei Tagen gelöscht und dienen keinem anderen Zweck.']],
        ['Kataloge und Preise', ['Kataloge und Preise werden von unserer Datenseite (GitHub Pages) und öffentlichen Kartendiensten (TCGdex, Scryfall, YGOPRODeck, Cardmarket, TCGplayer…) geladen. Wie jede Website sehen diese Dienste die IP-Adresse deines Handys; Kontodaten werden ihnen nicht übermittelt.']],
        ['Benachrichtigungen', ['Preisalarme werden auf deinem Handy berechnet und als lokale Benachrichtigungen angezeigt: Es wird keine Benachrichtigungs-ID an einen Server gesendet.']],
        ['Was wir nicht tun', ['Keine Werbung, keine Reichweitenmessung, keine Tracker, kein Verkauf und keine Weitergabe deiner Daten zu kommerziellen Zwecken.']],
        ['Speicherdauer', ['Deine Kontodaten werden gespeichert, solange dein Konto besteht. „Profil“ → „Mein Konto löschen“ löscht sofort dein Konto und alle deine Online-Daten. Du kannst dies auch per E-Mail an {email} verlangen.']],
        ['Ort der Verarbeitung', ['Firebase (Google) und Cloudflare können Daten außerhalb der Europäischen Union verarbeiten, mit den von der DSGVO vorgesehenen Garantien (Standardvertragsklauseln der Europäischen Kommission).']],
        ['Deine Rechte', ['Du kannst auf deine Daten zugreifen, sie berichtigen, löschen, eine Kopie erhalten, der Verarbeitung widersprechen oder sie einschränken lassen, indem du an {email} schreibst. Du kannst dich auch bei der CNIL (cnil.fr) oder der Datenschutzbehörde deines Landes beschweren.']],
        ['Minderjährige', ['Kinder unter 15 Jahren brauchen für ein Konto die Zustimmung eines Elternteils. Ohne Konto erhebt die App keine Daten.']],
        ['Sicherheit und Änderungen', ['Die Übertragungen sind verschlüsselt (HTTPS) und der Zugriff auf die Daten jedes Kontos ist auf seinen Inhaber beschränkt. Diese Erklärung kann sich ändern: Das Aktualisierungsdatum steht oben auf der Seite.']],
      ],
    },
    es: {
      title: 'Política de privacidad',
      sections: [
        ['Responsable', ['TCG Finder, editor de la aplicación. Contacto para cualquier pregunta o solicitud sobre tus datos: {email}.']],
        ['Sin cuenta', ['Tu colección, tus ajustes, tus fotos y tus alertas se quedan solo en tu teléfono. No se envía nada a TCG Finder.']],
        ['Con una cuenta', ['Si creas una cuenta, usamos Firebase (Google) para la identificación y la copia de seguridad: tu dirección de correo y tu identificador de cuenta (y, con Google, el nombre y la foto de la cuenta de Google tal como los proporciona Google); tu colección (cartas, cantidades, versiones, precios de compra, notas), tu apodo, tu avatar, tus ajustes, tus cartas buscadas, tus alertas de precio, los lanzamientos seguidos, el historial de valor de tu colección y las fotos que añades (reducidas).', 'Estos datos solo sirven para guardar tu colección y sincronizarla entre tus dispositivos. Base legal: la prestación del servicio que solicitas al crear una cuenta. Cada cuenta solo tiene acceso a sus propios datos.']],
        ['Cámara y escaneo', ['El escaneo de cartas de juegos (Pokémon, Magic…) se analiza en tu teléfono: las fotos no se envían.', 'Escaneo Hobby (cartas Topps): la foto de la carta se envía, a través de nuestro relé (Cloudflare), al servicio de reconocimiento de imágenes Google Cloud Vision, y los datos leídos (nombre, año, serie, número) al servicio de precios PriceCharting, para identificar la carta y estimar su precio. Nuestro relé no conserva las fotos; guarda 24 horas los resultados de búsqueda de precios, que no contienen datos personales.', 'Precios de las cartas Hobby de tu colección: una vez al día, la app envía a nuestro relé los números de catálogo de esas cartas, sin tu nombre ni tu identificador de cuenta. El relé guarda el precio del día de cada carta seguida, sin saber a quién pertenece.', 'Protección contra abusos: el reconocimiento de una foto requiere una cuenta. La app envía entonces una prueba de inicio de sesión y nuestro relé cuenta las fotos y las búsquedas de precios del día por cuenta (o por dirección IP sin cuenta). Estos contadores solo contienen una huella de la cuenta o de la dirección, se borran a los dos días y no se usan para nada más.']],
        ['Catálogos y precios', ['Los catálogos y los precios se descargan de nuestro sitio de datos (GitHub Pages) y de servicios públicos de cartas (TCGdex, Scryfall, YGOPRODeck, Cardmarket, TCGplayer…). Como cualquier sitio web, estos servicios ven la dirección IP de tu teléfono; no se les transmite ningún dato de tu cuenta.']],
        ['Notificaciones', ['Las alertas de precio se calculan en tu teléfono y se muestran con notificaciones locales: no se envía ningún identificador de notificación a un servidor.']],
        ['Lo que no hacemos', ['Sin publicidad, sin medición de audiencia, sin rastreadores, sin venta ni cesión de tus datos con fines comerciales.']],
        ['Conservación', ['Los datos de tu cuenta se conservan mientras exista tu cuenta. «Perfil» → «Eliminar mi cuenta» borra de inmediato tu cuenta y todos tus datos en línea. También puedes solicitarlo por correo a {email}.']],
        ['Dónde se tratan los datos', ['Firebase (Google) y Cloudflare pueden tratar datos fuera de la Unión Europea, con las garantías previstas por el RGPD (cláusulas contractuales tipo de la Comisión Europea).']],
        ['Tus derechos', ['Puedes acceder a tus datos, rectificarlos, borrarlos, obtener una copia, oponerte a su tratamiento o limitarlo escribiendo a {email}. También puedes presentar una reclamación ante la CNIL (cnil.fr) o la autoridad de protección de datos de tu país.']],
        ['Menores', ['Un menor de 15 años necesita el consentimiento de un padre o madre para crear una cuenta. Sin cuenta, la aplicación no recoge ningún dato.']],
        ['Seguridad y cambios', ['Los intercambios están cifrados (HTTPS) y el acceso a los datos de cada cuenta está limitado a su titular. Esta política puede cambiar: la fecha de actualización figura al principio de la página.']],
      ],
    },
    it: {
      title: 'Informativa sulla privacy',
      sections: [
        ['Titolare', ['TCG Finder, editore dell’app. Contatto per qualsiasi domanda o richiesta sui tuoi dati: {email}.']],
        ['Senza account', ['La tua collezione, le impostazioni, le foto e gli avvisi restano solo sul tuo telefono. Nulla viene inviato a TCG Finder.']],
        ['Con un account', ['Se crei un account, usiamo Firebase (Google) per l’accesso e il salvataggio: il tuo indirizzo e-mail e l’identificativo dell’account (e, con Google, nome e foto dell’account Google come forniti da Google); la tua collezione (carte, quantità, versioni, prezzi d’acquisto, note), nickname, avatar, impostazioni, carte cercate, avvisi di prezzo, uscite seguite, lo storico del valore della collezione e le foto che aggiungi (ridotte).', 'Questi dati servono solo a salvare la tua collezione e a sincronizzarla tra i tuoi dispositivi. Base giuridica: l’erogazione del servizio che richiedi creando un account. Ogni account accede solo ai propri dati.']],
        ['Fotocamera e scansione', ['La scansione delle carte dei giochi (Pokémon, Magic…) viene analizzata sul telefono: le foto non vengono inviate.', 'Scansione Hobby (carte Topps): la foto della carta viene inviata, tramite il nostro relè (Cloudflare), al servizio di riconoscimento immagini Google Cloud Vision, e i dati letti (nome, anno, serie, numero) al servizio di quotazioni PriceCharting, per identificare la carta e stimarne il prezzo. Il nostro relè non conserva le foto; conserva per 24 ore i risultati delle ricerche di prezzo, che non contengono dati personali.', 'Prezzi delle carte Hobby della tua collezione: una volta al giorno l’app invia al nostro relè i numeri di catalogo di queste carte, senza il tuo nome né il tuo identificativo di account. Il relè conserva il prezzo del giorno di ogni carta seguita, senza sapere a chi appartiene.', 'Protezione dagli abusi: il riconoscimento di una foto richiede un account. L’app invia allora una prova di accesso e il nostro relè conta le foto e le ricerche di prezzo del giorno per account (o per indirizzo IP senza account). Questi contatori contengono solo un’impronta dell’account o dell’indirizzo, vengono cancellati dopo due giorni e non servono ad altro.']],
        ['Cataloghi e prezzi', ['Cataloghi e prezzi vengono scaricati dal nostro sito dati (GitHub Pages) e da servizi pubblici di carte (TCGdex, Scryfall, YGOPRODeck, Cardmarket, TCGplayer…). Come qualsiasi sito web, questi servizi vedono l’indirizzo IP del telefono; nessun dato dell’account viene loro trasmesso.']],
        ['Notifiche', ['Gli avvisi di prezzo sono calcolati sul telefono e mostrati con notifiche locali: nessun identificativo di notifica viene inviato a un server.']],
        ['Cosa non facciamo', ['Niente pubblicità, niente misurazione dell’audience, niente tracker, nessuna vendita o condivisione dei tuoi dati a fini commerciali.']],
        ['Conservazione', ['I dati del tuo account sono conservati finché l’account esiste. «Profilo» → «Elimina il mio account» cancella subito l’account e tutti i tuoi dati online. Puoi anche chiederlo via e-mail a {email}.']],
        ['Dove sono trattati i dati', ['Firebase (Google) e Cloudflare possono trattare i dati fuori dall’Unione europea, con le garanzie previste dal GDPR (clausole contrattuali tipo della Commissione europea).']],
        ['I tuoi diritti', ['Puoi accedere ai tuoi dati, rettificarli, cancellarli, ottenerne una copia, opporti al trattamento o limitarlo scrivendo a {email}. Puoi anche presentare reclamo alla CNIL (cnil.fr) o all’autorità di protezione dei dati del tuo paese.']],
        ['Minori', ['Un minore di 15 anni ha bisogno del consenso di un genitore per creare un account. Senza account l’app non raccoglie alcun dato.']],
        ['Sicurezza e modifiche', ['Gli scambi sono cifrati (HTTPS) e l’accesso ai dati di ogni account è limitato al suo titolare. Questa informativa può cambiare: la data di aggiornamento è indicata in cima alla pagina.']],
      ],
    },
    pt: {
      title: 'Política de privacidade',
      sections: [
        ['Responsável', ['TCG Finder, editor da aplicação. Contacto para qualquer questão ou pedido sobre os teus dados: {email}.']],
        ['Sem conta', ['A tua coleção, definições, fotos e alertas ficam apenas no teu telemóvel. Nada é enviado ao TCG Finder.']],
        ['Com uma conta', ['Se criares uma conta, usamos o Firebase (Google) para a identificação e a cópia de segurança: o teu endereço de e-mail e o identificador da conta (e, com o Google, o nome e a foto da conta Google tal como fornecidos pelo Google); a tua coleção (cartas, quantidades, versões, preços de compra, notas), alcunha, avatar, definições, cartas procuradas, alertas de preço, lançamentos seguidos, o histórico de valor da tua coleção e as fotos que adicionas (reduzidas).', 'Estes dados servem apenas para guardar a tua coleção e sincronizá-la entre os teus dispositivos. Base legal: a prestação do serviço que pedes ao criar uma conta. Cada conta só tem acesso aos seus próprios dados.']],
        ['Câmara e leitura', ['A leitura de cartas de jogos (Pokémon, Magic…) é analisada no teu telemóvel: as fotos não são enviadas.', 'Leitura Hobby (cartas Topps): a foto da carta é enviada, através do nosso relé (Cloudflare), para o serviço de reconhecimento de imagens Google Cloud Vision, e os dados lidos (nome, ano, série, número) para o serviço de cotações PriceCharting, para identificar a carta e estimar o seu preço. O nosso relé não guarda as fotos; guarda durante 24 horas os resultados das pesquisas de preços, que não contêm dados pessoais.', 'Preços das cartas Hobby da tua coleção: uma vez por dia, a app envia ao nosso relé os números de catálogo dessas cartas, sem o teu nome nem o teu identificador de conta. O relé guarda o preço do dia de cada carta seguida, sem saber a quem pertence.', 'Proteção contra abusos: o reconhecimento de uma foto exige uma conta. A app envia então uma prova de início de sessão e o nosso relé conta as fotos e as pesquisas de preços do dia por conta (ou por endereço IP sem conta). Estes contadores contêm apenas uma impressão digital da conta ou do endereço, são apagados ao fim de dois dias e não servem para mais nada.']],
        ['Catálogos e preços', ['Os catálogos e os preços são descarregados do nosso site de dados (GitHub Pages) e de serviços públicos de cartas (TCGdex, Scryfall, YGOPRODeck, Cardmarket, TCGplayer…). Como qualquer site, estes serviços veem o endereço IP do teu telemóvel; nenhum dado da tua conta lhes é transmitido.']],
        ['Notificações', ['Os alertas de preço são calculados no teu telemóvel e mostrados com notificações locais: nenhum identificador de notificação é enviado para um servidor.']],
        ['O que não fazemos', ['Sem publicidade, sem medição de audiência, sem rastreadores, sem venda nem partilha dos teus dados para fins comerciais.']],
        ['Conservação', ['Os dados da tua conta são guardados enquanto a conta existir. «Perfil» → «Eliminar a minha conta» apaga de imediato a tua conta e todos os teus dados online. Também o podes pedir por e-mail para {email}.']],
        ['Onde são tratados os dados', ['O Firebase (Google) e a Cloudflare podem tratar dados fora da União Europeia, com as garantias previstas pelo RGPD (cláusulas contratuais-tipo da Comissão Europeia).']],
        ['Os teus direitos', ['Podes aceder aos teus dados, retificá-los, apagá-los, obter uma cópia, opor-te ao seu tratamento ou limitá-lo escrevendo para {email}. Podes também apresentar uma reclamação à CNIL (cnil.fr) ou à autoridade de proteção de dados do teu país.']],
        ['Menores', ['Um menor de 15 anos precisa do consentimento de um dos pais para criar uma conta. Sem conta, a aplicação não recolhe nenhum dado.']],
        ['Segurança e alterações', ['As trocas são cifradas (HTTPS) e o acesso aos dados de cada conta está limitado ao seu titular. Esta política pode mudar: a data de atualização aparece no topo da página.']],
      ],
    },
    zh: {
      title: '隐私政策',
      sections: [
        ['数据控制者', ['TCG Finder，本应用的发布者。关于你的数据的任何问题或请求，请联系：{email}。']],
        ['不登录账户时', ['你的收藏、设置、照片和提醒只保存在你的手机上，不会向 TCG Finder 发送任何内容。']],
        ['登录账户时', ['如果你创建账户，我们使用 Firebase（Google）进行登录和备份：你的电子邮件地址和账户标识（使用 Google 登录时，还包括 Google 提供的 Google 账户名称和头像）；你的收藏（卡牌、数量、版本、购买价格、备注）、昵称、头像、设置、心愿单、价格提醒、关注的新品、收藏价值历史以及你添加的照片（已缩小）。', '这些数据仅用于备份你的收藏并在你的设备之间同步。法律依据：提供你通过创建账户所请求的服务。每个账户只能访问自己的数据。']],
        ['相机与扫描', ['游戏卡牌（宝可梦、万智牌等）的扫描在你的手机上完成分析：照片不会被发送。', 'Hobby 扫描（Topps 卡牌）：卡牌照片会通过我们的中转服务（Cloudflare）发送到 Google Cloud Vision 图像识别服务，读取到的信息（名称、年份、系列、编号）会发送到 PriceCharting 估价服务，以识别卡牌并估算价格。我们的中转服务不保存照片；价格搜索结果（不含任何个人数据）会保留 24 小时。', '收藏中 Hobby 卡牌的价格：应用每天一次将这些卡牌的目录编号发送到我们的中转服务，不包含你的姓名或账户标识。中转服务保存每张被跟踪卡牌的当日价格，但不知道它属于谁。', '防止滥用：识别照片需要账户。应用会附上登录凭证，我们的中转服务按账户（未登录时按 IP 地址）统计当天的照片数和价格搜索次数。这些计数只包含账户或地址的指纹，两天后删除，不作其他用途。']],
        ['目录与价格', ['目录和价格从我们的数据网站（GitHub Pages）以及公开的卡牌服务（TCGdex、Scryfall、YGOPRODeck、Cardmarket、TCGplayer 等）下载。与任何网站一样，这些服务能看到你手机的 IP 地址；不会向它们传送任何账户数据。']],
        ['通知', ['价格提醒在你的手机上计算，并以本地通知显示：不会向服务器发送任何通知标识。']],
        ['我们不做的事', ['没有广告、没有访问统计、没有追踪器，不会出于商业目的出售或分享你的数据。']],
        ['保存期限', ['只要你的账户存在，账户数据就会被保存。在“我的”→“删除我的账户”中可立即删除你的账户及所有在线数据。你也可以发送电子邮件至 {email} 提出请求。']],
        ['数据处理地点', ['Firebase（Google）和 Cloudflare 可能在欧盟以外处理数据，并采用《通用数据保护条例》（GDPR）规定的保障措施（欧盟委员会标准合同条款）。']],
        ['你的权利', ['你可以写信至 {email}，访问、更正、删除你的数据或获取副本，反对或限制对数据的处理。你也可以向法国国家信息与自由委员会 CNIL（cnil.fr）或你所在国家的数据保护机构投诉。']],
        ['未成年人', ['未满 15 岁的儿童创建账户需征得父母同意。不登录账户时，本应用不收集任何数据。']],
        ['安全与变更', ['数据传输经过加密（HTTPS），每个账户的数据仅限账户所有者访问。本政策可能会变更：更新日期显示在页面顶部。']],
      ],
    },
  },
};

// Document dans la langue demandée (sinon l'anglais), adresse de contact insérée.
export function legalDoc(doc, lang) {
  const d = LEGAL[doc][lang] || LEGAL[doc].en;
  const fill = (s) => s.replaceAll('{email}', LEGAL_CONTACT);
  return { title: d.title, sections: d.sections.map(([h, ps]) => [h, ps.map(fill)]) };
}
