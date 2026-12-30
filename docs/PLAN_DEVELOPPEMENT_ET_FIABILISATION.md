# DTK Enterprise — Plan de développement et de fiabilisation

Branche de travail : `refonte/interface-shell-v1`

Ce plan est la référence de travail pour les prochaines évolutions. Il préserve l'architecture existante et place le coût des services externes au même niveau que la qualité fonctionnelle.

## Principes non négociables

- Ne jamais modifier ni fusionner dans `main` sans autorisation explicite.
- KSP reste la source de vérité des données et événements du jeu.
- Aucune action KSP, dépense de fonds ou action engageante ne doit être exécutée sans validation appropriée du directeur.
- Ne jamais présenter un scénario déterministe comme une conversation réellement générée.
- Ne jamais annoncer une action comme exécutée tant que le client ou le service concerné ne l'a pas effectivement confirmée.
- Les fonctions locales (horloge, journal, simulation, mémoire, règles) ne doivent pas appeler un modèle IA par simple cadence.
- Les appels IA doivent être déclenchés par une interaction ou un événement utile, regroupés lorsque c'est pertinent et mesurés.
- Toute modification doit préserver les routes API, les IDs DOM, les données existantes et la compatibilité des sauvegardes, sauf migration explicitement prévue.

## Lot 1 — Comptabilité et observabilité des coûts

État : à réaliser.

- [ ] Inventorier tous les appels externes : Anthropic RP, OpenAI TTS/STT, ElevenLabs TTS et tout futur fournisseur.
- [ ] Enregistrer chaque tentative, réponse, erreur, fournisseur, modèle, date, endpoint et identifiant de requête lorsqu'il est disponible.
- [ ] Enregistrer les tokens d'entrée/sortie réellement retournés par les fournisseurs.
- [ ] Distinguer coût exact, coût estimé et coût inconnu ; ne jamais présenter une estimation comme une facture exacte.
- [ ] Corriger les unités et devises de configuration : prix par million de tokens, par minute ou par millier de caractères.
- [ ] Ajouter des agrégats par jour, mois, fournisseur, modèle et type d'usage.
- [ ] Exposer les données dans `/api/usage` sans casser les clients existants.
- [ ] Ne jamais journaliser les clés API, le contenu privé des conversations ou les données audio.

Critère de validation : un appel RP, un appel TTS, un appel STT, une erreur fournisseur et un second appel d'outil doivent tous apparaître correctement dans les statistiques, sans double comptage.

## Lot 2 — Budget robuste et prévention des dépassements

État : garde-fou partiel existant ; durcissement nécessaire.

- [ ] Centraliser la politique de budget dans un module dédié.
- [ ] Réserver atomiquement une enveloppe avant chaque transaction externe.
- [ ] Gérer les requêtes concurrentes afin qu'elles ne puissent pas dépasser ensemble le budget disponible.
- [ ] Réconcilier la réservation avec le coût réel ou estimé après la réponse.
- [ ] Définir le comportement des coûts inconnus et des réponses fournisseur sans données d'usage.
- [ ] Ajouter des limites journalières et mensuelles configurables.
- [ ] Ajouter des seuils d'alerte et un état de budget restant.
- [ ] Éviter qu'un appel secondaire d'outil soit lancé si son coût ne peut pas être couvert.
- [ ] Prévoir une protection spécifique contre les appels proactifs répétés.
- [ ] Conserver une réponse locale utile lorsqu'un appel est bloqué par le budget.

Critère de validation : des requêtes simultanées ne peuvent pas contourner la limite ; les appels refusés avant envoi ne sont pas facturés ; les coûts sont réconciliés après réponse.

## Lot 3 — Mémoire et contexte économique

État : mémoire persistante existante ; contexte à améliorer.

- [ ] Auditer les chemins d'écriture et de lecture de la mémoire RP.
- [ ] Préserver les derniers échanges verbatim pour la continuité immédiate.
- [ ] Ajouter des résumés persistants par personnage et par entreprise.
- [ ] Séparer faits durables, préférences, relations, engagements et événements récents.
- [ ] Mettre à jour les résumés à des moments utiles, pas à chaque message.
- [ ] N'injecter que les souvenirs pertinents pour la conversation courante.
- [ ] Prévoir une migration réversible et sans perte depuis SQLite/JSON.
- [ ] Mesurer la réduction de tokens et vérifier qu'elle ne dégrade pas la continuité.

Critère de validation : les personnages conservent les informations importantes au-delà de la fenêtre immédiate, avec un contexte transmis plus court et vérifiable.

## Lot 4 — Noémie et actions de bureau

État : prompt dédié et outils limités existants.

- [ ] Définir précisément les capacités réellement disponibles à Noémie.
- [ ] Distinguer dans les résultats : action proposée, transmise au client, exécutée, échouée.
- [ ] Ne jamais envoyer au modèle un résultat affirmant qu'une action client a réussi avant son exécution.
- [ ] Ajouter un accusé de réception client pour les actions qui doivent être confirmées.
- [ ] Ajouter progressivement des outils utiles : agenda, notes, dossiers, rappels internes et synthèses.
- [ ] Garder une confirmation explicite pour les actions sensibles ou engageantes.
- [ ] Ne pas donner à Noémie des permissions KSP ou financières implicites.
- [ ] Vérifier les erreurs côté client et les afficher au directeur.

Critère de validation : chaque action annoncée comme terminée possède un résultat d'exécution réel ; une erreur client ne peut pas être présentée comme un succès.

## Lot 5 — Vie interne et autonomie des employés

État : moteur local déterministe existant ; pas de conversations IA autonomes réelles.

- [ ] Conserver le moteur local pour le temps, les événements et les scénarios sans coût API.
- [ ] Définir des déclencheurs pertinents : événement KSP, incident, décision, échéance ou demande du directeur.
- [ ] Regrouper les sujets et participants compatibles dans une requête plutôt que d'appeler chaque employé séparément.
- [ ] Définir des quotas, priorités, délais de regroupement et règles anti-répétition.
- [ ] Éviter les appels périodiques sans événement utile.
- [ ] Donner aux personnages un contexte limité aux faits, relations et événements qui les concernent.
- [ ] Enregistrer les échanges IA réels séparément des scénarios déterministes.
- [ ] Soumettre les initiatives engageantes au directeur avant toute action externe.
- [ ] Préserver les désaccords, les opinions et les personnalités sans transformer chaque événement en dialogue artificiel.

Critère de validation : une interaction autonome est traçable, justifiée par un événement, correctement identifiée comme générée et respecte les quotas de coût.

## Lot 6 — Qualité, sécurité et non-régression

État : tests d'exécution et navigateur non confirmés.

- [ ] Ajouter des tests unitaires pour la facturation, les réservations de budget et les arrondis.
- [ ] Ajouter des tests de concurrence et de récupération après erreur.
- [ ] Tester les routes RP, usage, TTS, STT, staff, events et life.
- [ ] Vérifier les limites de taille et la validation des entrées.
- [ ] Vérifier les erreurs réseau, délais d'attente et réponses fournisseur non JSON.
- [ ] Vérifier que les clés API et données privées ne sont jamais exposées au navigateur ou aux journaux.
- [ ] Vérifier les sauvegardes et migrations SQLite/JSON.
- [ ] Tester l'interface dans un navigateur et les parcours vocaux.
- [ ] Vérifier les workflows CI et ajouter une exécution de tests automatisés.
- [ ] Documenter les commandes d'installation, lancement et test.

Critère de validation : les tests automatisés passent, les routes existantes restent compatibles et les parcours principaux sont vérifiés dans un environnement d'exécution réel.

## Avancement après la première phase d'implémentation

### Livré sur la branche
- [x] Module de réservations budgétaires persistant : `server/budget.js`.
- [x] Réservation préalable pour RP, TTS et STT.
- [x] Réconciliation des coûts RP avec les tokens retournés par Anthropic.
- [x] Estimations TTS/STT centralisées à partir des paramètres configurés.
- [x] Comptage des transactions finalisées par type dans `usage-ledger.json`.
- [x] `GET /api/usage` expose les dépenses, réservations et montants disponibles.
- [x] Test automatisé du module budget : réservation, refus d'un dépassement, règlement et libération.
- [x] Le serveur ne relance plus une requête Anthropic uniquement parce que le JSON de sa réponse reçue est illisible.
- [x] Le retour outil de Noémie distingue désormais une action transmise au client d'une action confirmée comme exécutée.
- [x] Documentation dédiée dans `docs/GESTION_BUDGET_API.md`.

### Reste à faire
- [ ] Exécuter la suite complète `npm test` depuis le dossier `server` sur une installation propre.
- [ ] Vérifier le serveur et les routes en exécution réelle, y compris les fournisseurs TTS/STT.
- [ ] Confirmer les tarifs et devises réels des fournisseurs ; les montants TTS/STT sont encore des estimations.
- [ ] Tester les scénarios de crash et de concurrence en conditions réelles.
- [ ] Ajouter un accusé de réception client structuré pour les actions de Noémie.
- [ ] Réaliser les lots mémoire, autonomie événementielle et recette complète.

## État initial vérifié

- La branche de travail est en avance de 24 commits sur `main`, sans retard au dernier audit.
- Le moteur de vie actuel est local et déterministe.
- La mémoire RP conserve jusqu'à 80 messages par personnage.
- Le budget actuel vérifie principalement le montant déjà dépensé ; les réservations atomiques ne sont pas en place.
- Le TTS et le STT utilisent des estimations de coût configurables.
- Le RP peut faire un second appel fournisseur après un appel d'outil.
- Les actions de bureau sont exécutées côté client après réception de la réponse serveur.
- Aucun test Node.js ou navigateur n'a été confirmé dans l'environnement de travail lors de cet audit.

## Ordre d'exécution

1. Lot 1 et lot 2 : fiabiliser les coûts avant d'ajouter de l'autonomie IA.
2. Lot 3 : améliorer la mémoire et réduire le contexte transmis.
3. Lot 4 : fiabiliser les actions de Noémie.
4. Lot 5 : développer l'autonomie événementielle avec quotas.
5. Lot 6 : valider chaque lot et effectuer une recette complète.

Chaque lot doit être livré en modifications petites et traçables, avec vérification des SHA avant écriture et contrôle de la branche après commit.


## V0.10.0 — audit, corrections et expérience utilisateur

### Corrigé / intégré
- [x] Fusionner l'historique du navigateur avec la mémoire serveur au lieu de remplacer cette dernière par la seule fenêtre envoyée par le client.
- [x] Limiter la mémorisation des faits aux demandes explicites « Souviens-toi… » et filtrer les marqueurs évidents de credentials.
- [x] Ajouter la suppression individuelle des souvenirs et l'effacement des souvenirs avec l'historique.
- [x] Rendre la migration JSON → SQLite incrémentale, idempotente et non destructive en cas de base déjà partiellement peuplée.
- [x] Afficher les souvenirs et les erreurs RP dans le panneau de conversation.
- [x] Transmettre la durée réellement enregistrée au serveur STT et calculer la réserve depuis cette durée, avec limite de sécurité configurable.
- [x] Ajouter l'affichage du budget API dans Finances sans le confondre avec les fonds KSP.
- [x] Signaler les résultats réels des actions d'interface de Noémie au lieu de masquer les échecs côté client.
- [x] Ignorer les fichiers de runtime contenant mémoire, événements, simulation et comptabilité.
- [x] Déclarer V0.10.0 et ajouter une CI Node 20/22, tests unitaires et vérifications syntaxiques JavaScript/Python.

### À valider avant une release considérée stable
- [x] Résultat vert des deux jobs CI Node 20 et Node 22 (tests, syntaxe JavaScript et compilation syntaxique Python validés).
- [ ] Essai manuel de l'interface sur navigateur desktop et mobile.
- [ ] Vérifier avec la configuration locale réelle la devise et les prix des fournisseurs API.
- [ ] Essai micro réel : courte phrase, enregistrement long, annulation et budget presque épuisé.
- [ ] Vérifier sur une copie de sauvegarde KSP le flux de connexion et les données de vol.
- [ ] Compiler le mod C# avec les DLL d'une installation KSP cible et effectuer un test en jeu ; ce mod garde son numéro de version indépendant.

- [x] Restreindre l'API locale aux origines de l'interface DTK et supprimer le CORS global permissif ; pont Python sans en-tête Origin préservé.
- [x] Ajouter des tests unitaires de la politique d'origine locale.

- [x] Délai RP plafonné configurable ; le timeout couvre le téléchargement du corps de réponse et toute transaction ambiguë est estimée sans relance automatique.
