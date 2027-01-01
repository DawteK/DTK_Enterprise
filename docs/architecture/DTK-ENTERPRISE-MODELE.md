# DTK Enterprise — modèle d'organisation et de données

> Référence de conception issue des décisions prises pendant la définition du projet.
> Ce document décrit les règles validées ; il ne prétend pas que toutes les fonctions sont déjà implémentées.

## 1. Positionnement de l'entreprise

DTK Enterprise est une simulation de gestion d'entreprise spatiale adossée à une carrière réelle de Kerbal Space Program. KSP et les mods détectés sont les sources de vérité pour l'état du jeu. DTK organise ces données, les interprète et accompagne les décisions du joueur. DTK ne doit pas modifier les bâtiments, les règles de carrière ou les mécaniques de KSP sans autorisation explicite.

## 2. Organisation hiérarchique

- **Direction générale** : le joueur, autorité de décision finale.
- **Noémie** : bras droit rattachée directement à la Direction générale, au même étage visuel que les directions. Elle assure la coordination transversale, la synthèse, la communication de direction et les ressources humaines. Elle n'est pas la supérieure technique des directeurs.
- **Direction scientifique** : objectifs et programmes scientifiques, expériences, instruments, analyse des résultats et études des corps célestes.
- **Direction ingénierie** : analyse des véhicules réellement utilisés ou soumis à analyse, équipements, composants, performances, diagnostic et conseil technique. La génération automatique de fichiers .craft n'est pas une priorité de la première version.
- **Direction pilotage et navigation** : trajectoires, orbites, manœuvres, plans de vol, suivi de la situation réelle et collaboration avec MechJeb lorsqu'il est installé. DTK planifie et supervise ; MechJeb exécute les automatismes que le joueur active.
- **Direction des opérations spatiales** : coordination de chaque projet de bout en bout. Elle vérifie la cohérence des étapes et la coopération des directions ; elle ne commande pas les autres directeurs et ne remplace pas leur expertise.

Les quatre directeurs sont au même niveau. Les échanges techniques entre directions peuvent être directs. Le directeur des opérations sollicite Noémie lorsqu'un sujet dépasse le périmètre d'une mission ou nécessite une coordination générale ou un arbitrage.

## 3. Kerbals et personnel IA

Les agents IA et les Kerbals sont deux populations distinctes.

- Les agents IA ont des dossiers professionnels DTK et une expertise métier propre.
- Les Kerbals proviennent exclusivement de la sauvegarde KSP active. Ils sont rattachés au département correspondant à leur spécialité native (Scientist, Engineer, Pilot). Les rôles non classables ne sont pas inventés : ils sont signalés comme non classés ou pris en charge opérationnellement selon les données disponibles.
- La progression des Kerbals respecte les mécaniques natives de KSP. DTK n'invente pas de niveaux ou d'expérience.
- La gestion des Kerbals par les directeurs consiste à lire leurs compétences et historique réels, puis proposer des affectations pertinentes. Un spécialiste ne modifie pas artificiellement les caractéristiques KSP.

## 4. Carrière active et profils indépendants

- La carrière active est détectée depuis KSP ; le joueur ne doit pas sélectionner une sauvegarde DTK différente de celle chargée dans le jeu.
- Chaque sauvegarde KSP possède un profil DTK indépendant, associé à un identifiant stable de sauvegarde et non à son seul nom affiché.
- Quand aucune carrière n'est chargée, DTK affiche un état d'attente et ne présente pas les données d'une ancienne carrière comme actives.
- Au changement ou à la fermeture de carrière, la session active est clôturée et les données en attente sont enregistrées. Le profil historique n'est jamais supprimé par la simple fermeture du jeu.

## 5. Source centrale et distribution

- Le mod KSP est un connecteur : il détecte la carrière, collecte les données et événements réellement accessibles et transmet les données de vol.
- L'application Windows DTK est le centre principal de données, de mémoire, de dossiers, de rapports et de coordination des agents.
- Le mod peut conserver un cache technique temporaire pour la reprise après coupure, mais pas une seconde mémoire métier indépendante.
- Un service central normalise, valide, date et distribue les données pertinentes aux agents.
- Les agents ne doivent pas chacun reconstituer leur propre état de carrière à partir de sources concurrentes.

## 6. Traçabilité obligatoire

Toute donnée utilisée dans une analyse ou un rapport doit, lorsque l'information est disponible, conserver :
- un identifiant unique ;
- la carrière concernée ;
- la source (KSP, mod identifié, calcul, rapport, décision humaine) ;
- la version du jeu, du mod ou du schéma concerné ;
- les dates de collecte et de vérification ;
- le statut (confirmé, calculé, estimé, hypothétique, inconnu ou obsolète) ;
- les hypothèses et limites ;
- l'auteur ou le composant à l'origine ;
- les liens vers le projet, véhicule, mission et rapport concernés ;
- l'historique des corrections.

Une hypothèse ne devient pas un fait par répétition. Une correction crée une nouvelle version et conserve l'ancienne.

## 7. Dossiers professionnels

Noémie et chacun des quatre agents IA disposent d'un dossier selon un format commun : identité et responsabilités, connaissances, données de travail, analyses, projets, rapports, collaborations, historique et provenance.

Le contenu métier varie selon le département. Les rapports partagés sont référencés par identifiant ; ils ne sont pas recopiés sans provenance dans chaque dossier.

Les connaissances générales de KSP peuvent être partagées entre carrières. Les données, décisions, résultats, projets et historiques propres à une sauvegarde restent isolés dans son profil.

## 8. Raisonnement et propositions

Avant de recommander une mission ou un projet, les agents doivent évaluer l'état réel de la carrière : mode de jeu, technologies débloquées, pièces disponibles, niveau des bâtiments, contrats, fonds, science, réputation, équipages, véhicules et mods effectivement détectés.

Une mission théoriquement possible n'est pas nécessairement accessible ou raisonnable dans la carrière actuelle. Les recommandations doivent distinguer :
- faisable maintenant ;
- faisable après prérequis identifiés ;
- disproportionné avec les moyens actuels ;
- impossible ou non vérifiable avec les données disponibles.

Les contrats et objectifs natifs de KSP font partie de la boucle de progression : conditions précises, lieu, altitude, vitesse, situation, récompenses et pénalités doivent être considérés lorsque les données sont exposées.

## 9. Interface

- La vue principale est un tableau de bord d'entreprise, pas une scène de bureau décorative ni une simple fenêtre de chat.
- Les espaces principaux sont : Tableau de bord, Missions, Véhicules, Personnel, Données & réseau, Finances et Rapports.
- La coque conserve une navigation persistante, une barre de contexte KSP, un espace de travail central et un panneau latéral pour Noémie et l'activité.
- Les dispositions peuvent être redimensionnées, masquées et enregistrées localement. La personnalisation de l'affichage ne change pas les données ni les responsabilités métier.
- Les tâches et décisions métier sont demandées en langage naturel à Noémie ou au spécialiste concerné ; les contrôles d'interface servent à naviguer et organiser l'espace.
- Palette industrielle sobre : graphite, gris acier, accent ambre désaturé, bleu technique discret. Pas de néons omniprésents, de cartes décoratives ni de fausses valeurs.

## 10. Règle de validation

Une fonctionnalité n'est annoncée comme opérationnelle qu'après vérification du code, tests adaptés et, pour les interactions KSP, validation sur une installation réelle avec les versions et mods concernés. Les tests synthétiques ne remplacent pas l'essai en vraie carrière.
