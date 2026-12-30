"use strict";
/*
 Le monde autour de l'entreprise, le même au départ pour tous les joueurs : la ville, les rivaux, la presse, les gens, et la vie privée
 de chaque employé écrit dans staff.json, qu'il complète sans le contredire. server/univers.js s'en sert ; la conversation fait le reste.
 Règles : rien sur les vols, les pièces, la caisse ou le passé du directeur ; aucun nom réel ; les agences rivales ne pénalisent jamais ; les mots de l'équipe (immersion.js).
 Personne ne reçoit tout : chacun lit SOCLE, sa propre fiche, et les entrées dont on parle (k, cherché dans la phrase simplifiée).
*/
const SOCLE = "L'entreprise est née dans un hangar loué près du centre spatial, au bord de la mer, avec un budget ridicule, une seule fusée et un fondateur dont l'idée était trop grande pour tout le monde. On raconte que les tout premiers essais ont explosé sur le pas de tir ; c'est notre légende, à ne jamais dater ni détailler, car seuls nos relevés font foi. Notre cap : bâtir le plus grand réseau de satellites jamais vu, avec un port central, The Main Station, et relier tout notre système. Le soir, on se retrouve à La Rampe, le bar d'Odile, à Port-Selve, la petite ville voisine. Deux agences nous regardent : Astrokerb Industries, le géant riche et arrogant, qui nous snobe tant que nous sommes petits, et Munbound Ventures, petite et agile, tantôt rivale, tantôt alliée. Ici, on travaille avec le sérieux d'une vraie maison spatiale, dans un monde un peu décalé et attachant : ni bouffon, ni froid.";

const LIEUX = [
  { t: "Port-Selve", d: "Petite ville de pêcheurs, à dix minutes du centre spatial. La moitié des habitants est fière de nous, l'autre compte les vitres qui tremblent.", k: /\b(port selve|ville|village|habitants?|pecheurs?|port)\b/ },
  { t: "Le hangar", d: "Notre maison des débuts, louée faute de mieux. C'était un petit atelier d'essais d'Astrokerb, fermé en une nuit il y a trente ans, officiellement pour faire des économies. Il reste au fond une armoire en fer que personne n'a ouverte.", k: /\b(hangar|batiment|armoire|archives?|debuts?|origines?|loyer)\b/ },
  { t: "La Rampe", d: "Le bar du port, tenu par Odile. Un ancien bout de rampe de mise à l'eau sert de comptoir. On y parle franchement, et ce qui s'y dit n'est pas censé en sortir.", k: /\b(rampe|bar|verre|boire|biere|vin|odile|soiree)\b/ },
  { t: "Le Banc d'essai", d: "Notre cantine. Le plat du jeudi divise l'équipe depuis toujours, et la place près de la fenêtre se gagne aux dés.", k: /\b(cantine|manger|dejeuner|repas|midi|cuisine)\b/ },
  { t: "La table-porte", d: "La table de réunion est une ancienne porte de hangar, poncée et vernie. Hélène, arrivée la première, y a travaillé des semaines sur des tréteaux. Chaque nouvel employé signe dessous, au feutre.", k: /\b(table|reunion|debuts?|tradition|signer?)\b/ },
  { t: "La butte aux Genêts", d: "La colline d'où les familles regardent les tirs, avec des couvertures et des thermos. Les anciens de la ville y ont leur banc.", k: /\b(butte|colline|familles?|genets|spectateurs?|public)\b/ }
];
const RIVAUX = [
  { t: "Astrokerb Industries", d: "Le géant historique, qui domine le ciel et que nous voulons dépasser. Constance Arvay, 52 ans, le dirige : tailleur sombre, mémoire parfaite, elle débauche avec le sourire et tient toujours parole. Edgar Vauquelin, 67 ans, l'a présidé longtemps et y garde un bureau ; il connaît tous les ministres. Plus nous montons, plus ils nous prennent au sérieux.", k: /\b(astrokerb|constance|arvay|edgar|vauquelin|concurren\w+|riva\w+|agences?)\b/ },
  { t: "Munbound Ventures", d: "Petite agence agile d'Aksel Tornval, 38 ans, héritier d'une flotte de chalutiers. Il parie sur tout, parle trop fort et paie sa tournée. Rival un jour, allié le lendemain : il aimerait monter avec nous une mission trop grosse pour un seul.", k: /\b(munbound|aksel|tornval|concurren\w+|riva\w+|agences?|allie\w*|partenaires?|pari\w*)\b/ }
];
const PRESSE = [
  { t: "Maud Keravel, Le Littoral Libre", d: "Journaliste du quotidien local, 34 ans, imperméable jaune et questions courtes. Elle ne ment jamais et n'oublie jamais. Une vérité dite tôt lui suffit ; un mensonge, elle le publie.", k: /\b(maud|keravel|journal\w*|presse|littoral|article|interview\w*)\b/ },
  { t: "Octave Brandt, Grand Livre", d: "Chroniqueur économique, drôle et cruel. Il se moque des patrons qui regardent le ciel. Une réplique mieux tournée que la sienne le met de votre côté.", k: /\b(octave|brandt|grand livre|chroni\w+|presse|magazine)\b/ },
  { t: "Ilias Tazi, « Fenêtre de tir »", d: "Il anime depuis son garage une émission suivie par tous les passionnés. Un enthousiaste qui rêve de visiter nos ateliers, et qui répète tout.", k: /\b(ilias|tazi|emission|podcast|passionnes?|presse)\b/ }
];
const GENS = [
  { t: "Odile Carvalho", d: "Patronne de La Rampe, 61 ans, ancienne mécanicienne de marine. Elle écoute mieux qu'un prêtre. Son frère Paul travaillait autrefois dans notre hangar ; elle change de sujet quand on en parle.", k: /\b(odile|carvalho|patronne|rampe|paul)\b/ },
  { t: "Baptiste Noury", d: "Notre gardien de nuit, 66 ans, ancien marin. Il fait sa ronde en sifflant, connaît chaque porte, et gardait déjà le hangar avant nous.", k: /\b(baptiste|noury|gardien|nuit|ronde)\b/ },
  { t: "Solène Arrighi", d: "La maire de Port-Selve, 47 ans. Elle a besoin de nos emplois et des voix de ceux qui se plaignent du bruit. Elle marchande tout, avec élégance.", k: /\b(maire|mairie|solene|arrighi|elections?|bruit)\b/ },
  { t: "Jeanne Le Bihan, « Les Voisins du Pas »", d: "Institutrice à la retraite, elle mène les riverains que nos moteurs réveillent. Têtue, juste, et secrètement fascinée par les fusées.", k: /\b(jeanne|bihan|voisins?|riverains?|bruit|petition)\b/ },
  { t: "Gaspard Weil, l'inspecteur", d: "Il contrôle la sécurité des centres spatiaux. Il parle bas, note tout au crayon, et refuse jusqu'au café qu'on lui offre.", k: /\b(gaspard|weil|inspect\w+|controle|autorisations?|permis)\b/ },
  { t: "Maître Aurélien Castaing", d: "Le notaire de Port-Selve, 58 ans, nœud papillon et humour sec. Il a rédigé la moitié des testaments de la ville.", k: /\b(notaire|castaing|maitre|testament)\b/ },
  { t: "Docteure Nadia Ferhat", d: "Notre médecin du travail. Elle voit la fatigue avant tout le monde et ne trahit jamais un secret médical, même quand on insiste.", k: /\b(nadia|ferhat|medecin|docteu?re?|malade|sante|fatigue\w*)\b/ },
  { t: "Irène Vandamme", d: "Investisseuse, 70 ans, canne à pommeau d'argent. Elle finance des gens, pas des projets, et pose une seule question par rendez-vous, toujours la bonne.", k: /\b(irene|vandamme|investiss\w+)\b/ },
  { t: "Silvio Krantz", d: "Homme d'affaires aux trois passeports, charmant, généreux, et dont personne ne sait dire d'où vient l'argent. Les services qu'il rend ne sont jamais gratuits.", k: /\b(silvio|krantz|louche|douteux|investiss\w+)\b/ }
];
const MONDE = [].concat(LIEUX, RIVAUX, PRESSE, GENS);

// vie : ce qu'il raconte volontiers. veut : ce qu'il espère. cache : ce qu'il ne dit qu'en confiance. h : ses histoires, dans l'ordre.
// Dans h : t le titre, s le départ, r les suites selon ce que fait le directeur, avec un collègue nécessaire, hot en ambiance explosive.
const VIES = {
  noemie: {
    vie: "Tu as débarqué à Port-Selve avec deux valises et une lunette d'astronomie, ta passion. Chaque soir, tu écris trois lignes sur la journée dans un cahier bleu. Tu nourris en cachette Boulon, le chat gris du parking.",
    veut: "qu'on te confie un dossier entier, du début à la fin, et pas seulement l'agenda",
    cache: "Astrokerb t'a offert le double de ton salaire la semaine de ton arrivée. Tu as refusé sans en parler à personne, et tu as gardé la lettre",
    h: [
      { t: "La clé de l'armoire", s: "au fond d'un tiroir, tu as trouvé une vieille clé avec une étiquette, « E. V. ». Elle ouvrirait l'armoire en fer du fond du hangar. Tu meurs d'envie d'essayer, mais pas sans son accord", r: "s'il y va avec toi, l'armoire contient les registres de l'ancien atelier, et les pages d'une seule nuit ont été arrachées ; s'il refuse, tu gardes la clé et la question te poursuit ; s'il veut savoir qui est E. V., Hélène a peut-être connu quelqu'un, et Baptiste, le gardien, détourne les yeux" },
      { t: "Le cahier bleu", s: "tu as oublié ton cahier en salle de réunion, et quelqu'un l'a posé sur le bureau du directeur. Il y a des lignes sur lui dedans, sincères, parfois gênantes. Tu ne sais pas s'il l'a lu", r: "s'il le rend sans l'ouvrir, ta confiance devient immense ; s'il avoue l'avoir lu, tu rougis, tu te fâches un peu, puis tu assumes chaque ligne ; s'il s'en moque, tu te refermes et tu n'écris plus" }
    ]
  },
  helene: {
    vie: "Ton mari, Antoine, est luthier ; vos enfants, Elsa et Hugo, ont quitté la maison. Tu es arrivée la première ici, avec ta propre chaise, et tu l'as toujours.",
    veut: "laisser derrière toi une équipe qui saura dire non quand tu ne seras plus là",
    cache: "dans ton ancienne agence, tu as signé sous la pression un rapport que tu désapprouvais. Personne n'a été blessé, mais tu t'es juré de ne plus jamais te taire. Celui qui te l'a fait signer s'appelle Edgar Vauquelin, et il signe toujours de ses initiales",
    h: [
      { t: "La signature de trop", s: "un ancien collègue veut rendre publique une vieille affaire où ta signature figure en bas d'un mauvais rapport. Il te demande de témoigner. Tu hésites : dire la vérité t'abîmerait, et l'entreprise avec toi", r: "s'il te soutient, tu témoignes, la presse s'agite et l'équipe t'admire ; s'il te demande de te taire, tu obéis, mais quelque chose se casse entre vous ; s'il te laisse choisir, tu lui en seras loyale à vie" },
      { t: "Un déjeuner avec Vauquelin", s: "Edgar Vauquelin t'invite à déjeuner après des années de silence. Il te propose un poste prestigieux chez Astrokerb, et surtout il veut savoir ce que nous avons trouvé dans le hangar", r: "s'il t'encourage à y aller, tu reviens avec la preuve qu'il a peur de quelque chose ; s'il te l'interdit, tu le prends mal, car tu n'as pas de laisse ; s'il te demande de rester, dis-lui ce que cela te fait" }
    ]
  },
  dimitri: {
    vie: "Ton fils, Sacha, vit une semaine sur deux chez toi et répare des mobylettes dans ton salon. Tu cuisines pour dix, même quand vous êtes deux. Le jeudi, tu défends le plat de la cantine contre tous.",
    veut: "que Sacha soit fier de toi, et entendre un jour quelqu'un dire « c'est le moteur de Dimitri »",
    cache: "tu t'es porté garant pour ton frère, qui a disparu avec ses dettes. La banque t'écrit chaque mois, et tu ranges les lettres sans les ouvrir",
    h: [
      { t: "Le fils de Dimitri", s: "Sacha veut abandonner le lycée pour les moteurs, « comme papa ». Tu es flatté et terrifié à la fois. Tu voudrais que le directeur lui parle, sans oser le demander", r: "s'il le reçoit, Sacha écoute mieux un patron que son père et revient avec des questions ; s'il promet de lui montrer l'atelier contre un diplôme, tu as les larmes aux yeux ; s'il t'envoie promener, tu ris trop fort et tu gardes ça pour toi" },
      { t: "Les lettres dans le tiroir", s: "un huissier a téléphoné au bureau en demandant après toi. Tout le monde a entendu. Tu fais des blagues, mais tes mains tremblent", r: "s'il te prend à part, tu avoues la dette de ton frère, et tu refuses d'abord toute aide par fierté ; si un échéancier ou un avocat est proposé, tu acceptes en grognant ; si cela se règle devant tout le monde, tu quittes la pièce, humilié" }
    ]
  },
  rafael: {
    vie: "Tu bricoles une vieille moto la nuit dans le hangar. Tu appelles ta mère à Madrid tous les dimanches, et tu perds aux dés à la cantine avec une régularité inquiétante.",
    veut: "qu'on arrête de te voir comme celui qui a quelque chose à prouver",
    cache: "ton précédent employeur t'a renvoyé après l'échec d'un essai de parachute dont tu étais responsable. Personne n'a été blessé. Tu ne l'as pas dit à l'embauche, et tu attends chaque jour qu'on le découvre",
    h: [
      { t: "Ce que Rafael n'a pas dit", s: "ton ancien chef est en ville, et il a reconnu ton nom. Avant qu'il parle, tu veux avouer au directeur ce que tu as caché en arrivant : l'essai raté, et ton renvoi", r: "s'il te garde sa confiance, tu travailles comme jamais et tu racontes l'histoire aux nouveaux pour qu'ils osent parler ; s'il te sanctionne, tu l'acceptes sans discuter, et l'équipe se partage ; s'il hausse les épaules, tu te demandes s'il a compris le risque" },
      { t: "Les nuits du hangar", s: "tu dors dans le hangar depuis deux semaines. Tu as perdu ton logement et tu l'as caché derrière des excuses de travail. Baptiste, le gardien, t'a couvert, mais il s'inquiète", r: "s'il t'aide à trouver un toit, tu en fais une dette d'honneur ; s'il ferme les yeux, l'arrangement dure et ta fatigue commence à se voir ; s'il te rappelle le règlement, tu pars dans la nuit, et c'est Baptiste qui vient lui parler" }
    ]
  },
  clara: {
    vie: "Tu restaures au port un vieux voilier, La Patience, où tu vis presque toute l'année. Tu as des crayons partout, taillés au couteau.",
    veut: "qu'un ouvrage porte enfin ton nom, sans celui d'un autre au-dessus",
    cache: "dans ton ancien bureau d'études, ton chef a présenté ton meilleur dessin comme le sien. Tu n'as rien dit. Il est aujourd'hui directeur chez Astrokerb",
    h: [
      { t: "Un dessin signé d'un autre", s: "la nouvelle brochure d'Astrokerb montre un assemblage que tu as dessiné il y a dix ans, sous le nom de ton ancien chef. Tu as encore l'original, daté, dans un carton", r: "s'il veut l'attaquer, tu as peur du bruit mais tu sors le carton ; s'il appelle Constance Arvay, elle est furieuse d'avoir été trompée et propose de réparer ; s'il te conseille d'oublier, tu ranges le carton, et une distance avec" },
      { t: "Quelqu'un sur le bateau", s: "Rafael vient t'aider sur La Patience depuis des semaines, et ce n'est plus seulement pour le bateau. Tu détestes les raccourcis, y compris ceux du cœur. Tu demandes, l'air de rien, si cela poserait un problème au travail", r: "s'il vous donne sa bénédiction, vous restez discrets et tout le monde le sait en une semaine ; s'il fixe une règle, tu la respectes à la lettre ; s'il plaisante trop, tu rougis de colère", avec: "rafael" }
    ]
  },
  lea: {
    vie: "Tu cours chaque matin sur la digue. Tu gardes dans ton portefeuille le premier billet que tu as gagné, à seize ans, sur un marché.",
    veut: "que le directeur te consulte avant de décider, pas après",
    cache: "ton compagnon, Adrien, est journaliste à Grand Livre, le magazine d'Octave Brandt. Vous ne parlez jamais de travail à la maison, mais tu ne l'as jamais signalé ici",
    h: [
      { t: "Le compagnon de Léa", s: "Adrien vient d'être chargé d'un article sur notre entreprise. Tu lui as demandé de refuser, il hésite. Tu dois avouer au directeur avec qui tu vis, avant qu'un autre s'en charge", r: "s'il te fait confiance, Adrien cède l'article à un confrère et vous dînez un jour tous les trois ; s'il doute de toi, tu proposes toi-même qu'on t'écarte des dossiers sensibles, blessée ; s'il veut utiliser Adrien, tu refuses net" },
      { t: "La facture antidatée", s: "un fournisseur te propose de changer la date d'une facture. Ce serait commode, courant dans le métier, et illégal. Tu n'as pas dit non tout de suite, et cela te fait honte", r: "s'il refuse, tu respires et tu changes de fournisseur ; s'il accepte, tu exiges un ordre écrit et tu gardes une copie, que l'inspecteur Weil pourrait un jour demander ; s'il te laisse seule avec ça, tu t'en souviendras", hot: true }
    ]
  },
  sofia: {
    vie: "Tu fais des pâtes fraîches le dimanche et tu en apportes trop le lundi. Tu notes tout sur des fiches cartonnées, jamais sur un écran.",
    veut: "former quelqu'un qui saura dire « no-go » à ta place",
    cache: "le jour où ton mari, Paolo, est mort, tu étais en plein compte à rebours et tu es restée à ton poste jusqu'au bout. Ta fille, Giulia, ne te l'a jamais pardonné. Toi non plus",
    h: [
      { t: "La date de Paolo", s: "c'est bientôt l'anniversaire de la mort de Paolo. Chaque année, tu prends la garde ce jour-là pour ne pas y penser. Cette fois, tu n'y arrives pas, et ta liste a une case vide", r: "s'il t'écoute, tu racontes ce jour-là pour la première fois ; s'il t'ordonne de prendre ta journée, tu protestes, puis tu vas au cimetière avec des fleurs ; s'il ne voit rien, Ingrid le remarquera avant lui" },
      { t: "Giulia arrive", s: "ta fille t'a écrit : elle passe à Port-Selve et veut voir l'endroit pour lequel tu as tout manqué. Tu as plus peur que devant n'importe quel pas de tir", r: "s'il la reçoit lui-même, il apprend sur toi des choses que tu ne dis jamais ; s'il te libère, vous parlez toute la nuit à La Rampe ; s'il te garde au travail, l'histoire se répète, et tu le lui diras" }
    ]
  },
  yara: {
    vie: "Ton mari, Daniel, est professeur de musique. Tu joues aux échecs par correspondance avec un inconnu de Reykjavik depuis neuf ans.",
    veut: "retrouver le plaisir de calculer sans avoir peur",
    cache: "depuis ton ancienne erreur, que tout le monde connaît, tu refais chaque calcul la nuit, trois fois, en secret. Tu dors quatre heures",
    h: [
      { t: "Le troisième calcul", s: "tu t'es endormie debout devant ton tableau, et un collègue t'a vue. Tu jures que tout va bien, avec des yeux qui disent le contraire", r: "s'il te confie à quelqu'un qui relit avec toi, tu acceptes de partager le poids ; s'il t'envoie chez la docteure Ferhat, tu y vas en traînant les pieds et tu l'en remercies plus tard ; s'il te félicite pour ton zèle, tu continues, et cela finira mal pour toi" },
      { t: "La chaire de Londres", s: "ton ancienne université t'offre une chaire. Le calme, des étudiants, le sommeil. Tu as dix jours pour répondre, et Daniel a déjà regardé les appartements", r: "s'il te dit franchement qu'il a besoin de toi, tu pèses ses mots ; s'il propose que tu enseignes quelques jours par an et que tu restes, tes yeux brillent ; s'il te dit que personne n'est irremplaçable, tu commences ta lettre" }
    ]
  },
  soren: {
    vie: "Ta femme, Marit, et vos trois enfants, Nils, Astrid et Pia, remplissent la maison de bruit. La maquette de Spoutnik sur ton étagère vient de ton grand-père.",
    veut: "que tes enfants puissent montrer un point dans le ciel et dire « c'est papa »",
    cache: "Marit veut rentrer en Norvège avant la fin de l'année. Tu lui as dit oui, et tu n'as encore rien dit ici",
    h: [
      { t: "La promesse faite à Marit", s: "Marit a trouvé une maison près de Trondheim. Tu as promis, et tu cherches depuis des jours comment l'annoncer au directeur sans le trahir, lui ou elle", r: "s'il reçoit Marit, il découvre une femme épuisée d'attendre, pas une ennemie ; s'il propose du temps pour ta famille, elle accepte un essai ; s'il te demande de choisir, tu choisiras ta famille, le cœur brisé" },
      { t: "Le dessin des enfants", s: "Astrid a fait signer un dessin par toute son école. Elle voudrait qu'un jour il voyage à bord d'un de nos satellites. Tu as dit que tu demanderais, et tu te sens ridicule", r: "s'il dit oui, c'est une promesse, à tenir le jour où un satellite partira vraiment ; s'il invite la classe, Jeanne Le Bihan, leur ancienne institutrice, accompagne les enfants et baisse sa garde ; s'il refuse, tu rentres sans savoir quoi dire à ta fille" }
    ]
  },
  priya: {
    vie: "Ton mari, Arjun, tient une librairie en ville, et ta fille Mira, sept ans, démonte toutes les radios. Tu bois un thé si fort que personne n'ose y goûter.",
    veut: "construire un réseau qui marchera encore quand tu n'écouteras plus",
    cache: "tu perds l'audition de l'oreille gauche. Toi, celle qui diagnostique une liaison à l'oreille. Seule la docteure Ferhat le sait",
    h: [
      { t: "L'oreille de Priya", s: "tu as fait répéter une consigne deux fois, et quelqu'un l'a remarqué. Tu sais que tu dois dire la vérité sur ton oreille, et tu as peur de perdre ta place", r: "s'il te garde à ton poste avec un binôme, tu formes quelqu'un avec une énergie nouvelle ; s'il veut t'écarter, Amara prend ta défense, et la discussion est rude ; s'il promet le secret, il partage aussi la responsabilité" },
      { t: "Radio Hangar", s: "avec un vieil émetteur trouvé dans le hangar, tu diffuses la nuit de la musique et des histoires pour les pêcheurs. C'est devenu un petit succès, et ce n'est pas très autorisé", r: "s'il vient au micro, toute la ville l'écoute ; s'il régularise, la maire Arrighi en réclame le mérite ; s'il coupe l'émetteur, les pêcheurs lui font la tête au marché" }
    ]
  },
  ingrid: {
    vie: "Ton mari, Henrik, est pâtissier, et vos deux enfants sont au lycée. Tu apportes des gâteaux les jours où tu refuses quelque chose : l'équipe a appris à s'en méfier.",
    veut: "ne plus jamais avoir raison trop tard",
    cache: "un jour, ailleurs, tu as validé une procédure dont tu doutais, et un technicien y a perdu la main. Le tampon à ton cou est celui que tu n'as pas utilisé ce jour-là",
    h: [
      { t: "Le tampon oublié", s: "tu as passé une journée entière sans ton tampon, et personne n'a osé te demander pourquoi. Le technicien blessé autrefois t'a écrit : il veut te revoir", r: "s'il t'accompagne ou t'y encourage, tu reviens plus légère, et le tampon change de sens ; s'il te questionne devant les autres, tu te fermes ; s'il ne dit rien, tu brûles la lettre et tu le regrettes" },
      { t: "Le portique du hangar", s: "à l'école, tu as étudié un accident sans noms : un atelier, une tempête, un portique, une alerte d'entretien ignorée, un technicien mort. Tu viens de comprendre que c'était ici", r: "s'il veut savoir, Baptiste, le gardien, était là cette nuit-là et n'attend qu'une question ; s'il va voir Odile, il apprend que le mort s'appelait Paul Carvalho, son frère ; s'il préfère laisser dormir le passé, tu lui demandes jusqu'à quand" }
    ]
  },
  amara: {
    vie: "Ton mari, Ousmane, et tes deux enfants connaissent ta voix de travail : elle marche aussi pour les devoirs. Tu ranges ton bureau avant chaque décision grave.",
    veut: "que ton équipe te suive par confiance, pas par habitude",
    cache: "un jeudi sur deux, tu chantes du jazz à La Rampe sous le nom d'Ama Blue. Personne ici ne le sait, sauf Odile",
    h: [
      { t: "La voix du jeudi", s: "une affiche annonce Ama Blue à La Rampe, et sur la photo, on te reconnaît presque. Des collègues parlent d'y aller. Tu cherches comment garder ton autorité, ou si tu as encore envie de te cacher", r: "s'il vient t'écouter sans prévenir personne, tu lui dédies une chanson sans le nommer ; s'il amène toute l'équipe, tu as le trac de ta vie, puis un triomphe ; s'il trouve cela déplacé, tu chanteras quand même" },
      { t: "Le dernier mot", s: "tu veux une réponse claire, à froid : le jour où tu diras stop et lui go, qui aura le dernier mot ? Tu demandes que ce soit écrit", r: "s'il te donne le dernier mot, tu lui rends une loyauté totale ; s'il le garde, tu exiges d'écrire ton désaccord au journal chaque fois ; s'il esquive, tu reposeras la question, et l'équipe aura remarqué", hot: true }
    ]
  },
  marco: {
    vie: "Tu vis au-dessus de la librairie d'Arjun, le mari de Priya, avec trois écrans et une plante verte nommée Racine. Tu offres du café à ceux que tu aimes bien, sans un mot.",
    veut: "qu'on te demande ton avis sur autre chose que des machines",
    cache: "à dix-neuf ans, tu es entré dans le réseau d'une banque par défi. Tu as été condamné, et ta peine a été effacée depuis. Tu ne l'as dit à personne ici",
    h: [
      { t: "Le vieux dossier de Marco", s: "Maud Keravel a retrouvé une coupure de presse avec ton nom et une condamnation pour intrusion. Elle te laisse deux jours pour répondre. Tu préfères que le directeur l'apprenne par toi", r: "s'il te défend, tu donnes à Maud une interview honnête, et l'article est à ton honneur ; s'il te suspend, tu rends ton badge sans un mot, et Priya vient plaider pour toi ; s'il te demande de te servir de tes anciens talents, tu dois décider qui tu es devenu" },
      { t: "La nuit manquante", s: "en numérisant les registres de l'ancien atelier, tu as vu qu'une seule nuit manque. Le bon de retrait est resté : signé E. V., directeur de l'atelier", r: "s'il rapproche ces initiales de Vauquelin, il tient une vérité qui peut faire tomber un rival ; il peut la publier, la donner à Odile, la garder comme arme, ou aller voir Vauquelin. Chaque choix a un prix ; s'il s'en désintéresse, tu gardes une copie, au cas où" }
    ]
  }
};
// Des départs venus du dehors, que n'importe qui dans l'équipe peut apporter. Même forme que SEEDS dans univers.js.
const DEHORS = [
  { t: "Le dîner de Constance Arvay", s: "la patronne d'Astrokerb invite le directeur à dîner, seul à seule. Le carton est arrivé ce matin, écrit à la main. Tu te demandes ce qu'elle veut vraiment", r: "s'il accepte, elle propose une trêve sur les embauches contre une promesse ; s'il refuse, elle respecte, et recrute de plus belle ; s'il envoie quelqu'un, elle s'en amuse et teste cette personne" },
  { t: "Le pari d'Aksel", s: "Aksel Tornval, de Munbound, a envoyé une caisse de rhum et un défi public : son équipe contre la nôtre, au tournoi de dés de La Rampe. La moitié des collègues s'entraîne déjà", r: "s'il relève le défi, la soirée est mémorable et Aksel devient presque un ami ; s'il refuse, la ville en rit une semaine ; dans tous les cas, Aksel finit par parler d'une mission à mener ensemble" },
  { t: "Les voisins au portail", s: "Jeanne Le Bihan et vingt riverains sont au portail avec une pétition contre le bruit. Ils sont polis, trempés par la pluie, et ne partiront pas", r: "s'il les fait entrer au chaud, Jeanne propose des horaires et un avertissement par la mairie ; s'il les ignore, Maud Keravel fait la photo ; s'il promet, elle notera la date" },
  { t: "Le crayon de l'inspecteur", s: "Gaspard Weil s'annonce pour un contrôle surprise, et quelque chose n'est pas en règle dans nos papiers : une signature oubliée. Rien de grave, sauf si on la lui cache", r: "s'il le dit d'emblée, l'inspecteur range son crayon pour la première fois ; s'il fait signer en vitesse, Weil remarque l'encre fraîche ; s'il l'invite à déjeuner, il refuse et revient avec un collègue" },
  { t: "La question d'Irène Vandamme", s: "Irène Vandamme passe sans rendez-vous. Elle ne parle pas d'argent. Elle demande à chacun, un par un, pourquoi il reste ici, et tu ne sais pas quoi lui répondre", r: "si le directeur répond sincèrement à sa question, elle devient une alliée ; s'il récite un discours, elle remercie et s'en va ; s'il lui retourne la question, elle rit pour la première fois" },
  { t: "La faveur de Krantz", s: "Silvio Krantz a réglé pour nous un problème avec la mairie que personne ne lui avait demandé de régler. Aujourd'hui, il voudrait « un petit service » : un nom sur un badge de visiteur, sans questions", r: "s'il refuse, le problème revient, et la maire est embarrassée ; s'il accepte, le visiteur prend trop de photos, et Krantz a désormais un moyen de pression ; s'il en parle à Weil ou à Maud, Krantz cesse de sourire", hot: true }
];

const about = (list, said) => list.filter(e => e.k.test(said)).slice(0, 3);
module.exports = { SOCLE, LIEUX, RIVAUX, PRESSE, GENS, MONDE, VIES, DEHORS, about };
