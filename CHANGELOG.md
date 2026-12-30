# Journal des modifications — DTK Enterprise

## V0.10.0 — 30 décembre 2026

### Interface et expérience utilisateur
- Affichage de la version V0.10.0 dans l'application.
- Onglet Finances : séparation visuelle entre ressources réelles KSP et coûts des services IA.
- Panneau Budget API : dépensé, réservé, disponible, progression du plafond et volume de transactions par service.
- Panneau Souvenirs par employé : lecture, suppression individuelle et effacement explicite.
- Les erreurs RP et les résultats réels des actions de l'interface sont désormais affichés au directeur.

### Mémoire RP
- Fusion de la fenêtre de conversation du navigateur avec l'historique durable du serveur.
- Historique conservé jusqu'à 160 messages par entreprise et personnage.
- Extraction locale de souvenirs uniquement après une demande explicite « Souviens-toi… ».
- Filtrage des demandes de mémorisation contenant des mots-clés évidents de credentials.
- Migration JSON vers SQLite incrémentale : les entrées existantes ne sont pas remplacées et les fichiers sources sont archivés après import complet.
- Repli JSON testé lorsque `node:sqlite` est indisponible.

### Budget et voix
- Réservation avant les appels RP, TTS et STT.
- Durée du micro mesurée par le navigateur et utilisée pour estimer le coût STT ; limite par défaut de 10 minutes, configurable jusqu'à 30.
- Refus des enregistrements qui dépassent la limite configurée.
- Les appels RP payants ne sont plus relancés automatiquement après une erreur réseau ambiguë, afin d'éviter une double facturation.
- Délai RP plafonné configurable, couvrant aussi la lecture du corps de réponse.
- En cas de réponse illisible ou de rupture de connexion, une estimation est conservée par prudence.
- Délai d'attente RP configurable (`API_TIMEOUT_MS`, défaut 60 s) ; aucun renvoi automatique n'est effectué après une erreur réseau ambiguë.

### Sécurité et qualité
- API locale : les requêtes de navigateur cross-origin sont refusées ; le pont natif sans Origin reste utilisable.
- Tests unitaires de l'allowlist d'origine locale.
- Fichiers de runtime (mémoire, événements, vie interne et comptabilité) ajoutés à `.gitignore`.
- CI GitHub sur Node.js 20 et 22 : installation propre, tests Node, vérification syntaxique de tous les scripts JavaScript du navigateur/serveur et compilation syntaxique du pont Python.

### Limites connues à la publication
- Les prix TTS/STT restent des estimations configurables et doivent être ajustés à la grille tarifaire réelle de chaque compte fournisseur.
- Les tests automatisés ne remplacent pas une recette manuelle dans un navigateur avec les clés API du joueur et une sauvegarde KSP réelle.
- Le mod C# KSP conserve sa version indépendante ; il n'a pas été recompilé pour cette version de l'application.

