# DTK Enterprise — feuille de route de développement

Cette feuille de route est l'ordre de travail de référence. Les phases sont traitées dans l'ordre P0 → P6. Une phase n'est déclarée terminée que lorsque son code, ses tests et ses critères d'acceptation sont vérifiés. Les fonctionnalités non validées ne sont pas annoncées comme terminées.

## P0 — Référentiel de données et persistance
**État : EN COURS**

- [x] Conserver le registre serveur de base et les données locales de carrière séparément.
- [x] Écritures atomiques du registre RH.
- [x] Valider les mutations avant de les enregistrer.
- [ ] Faire du serveur le référentiel RH unique ; supprimer la divergence entre `S.hr` dans le navigateur et `staff.local.json`.
- [ ] Ajouter une migration de schéma versionnée et testée pour les anciennes sauvegardes.
- [ ] Ajouter sauvegarde/restauration du registre de carrière et tests de corruption/récupération.

**Acceptation :** après redémarrage et changement de partie, les mêmes employés, statuts, responsables, compétences et historiques sont restitués sans divergence entre interface, IA et serveur.

## P1 — Organisation, hiérarchie et permissions
**État : EN COURS — fondation hiérarchique livrée, permissions à étendre**

- [x] Définir les identifiants, responsables `boss` et rôles organisationnels `orgRole`.
- [x] Définir Noémie comme liaison exécutive directement rattachée au directeur, sans autorité hiérarchique sur les spécialistes.
- [x] Refuser les cycles, les responsables inactifs et les rattachements incohérents.
- [x] Réaffecter atomiquement les subordonnés lors du départ confirmé d'un responsable.
- [x] Exposer `GET /api/org` et afficher l'organigramme dans l'interface RH.
- [x] Permettre la réaffectation d'un employé depuis l'organigramme.
- [x] Définir des profils de permissions et protéger les mutations RH par l'autorisation du directeur.
- [ ] Étendre l'application des permissions aux budgets, missions, sécurité, connaissances et actions des responsables.
- [ ] Ajouter les parcours complets promotion, transfert, changement de département, congé et retour.
- [ ] Synchroniser intégralement l'état RH de l'interface avec le registre serveur.

**Acceptation :** chaque employé possède un rattachement cohérent ; les droits sont appliqués côté serveur ; Noémie coordonne sans pouvoir approuver seule une décision RH ; toutes les opérations sont persistantes et testées.

## P2 — Noémie et orchestration des spécialistes
**État : À FAIRE / EXISTANT À RENFORCER**

- [ ] Faire de Noémie l'unique interlocutrice normale du directeur.
- [ ] Détecter le domaine, sélectionner le ou les spécialistes pertinents et transmettre un dossier commun.
- [ ] Gérer les consultations multi-spécialistes, les désaccords et les demandes de clarification.
- [ ] Attendre les retours, synthétiser les conclusions et identifier les contributeurs.
- [ ] Conserver les tâches, décisions, rapports et suivis après redémarrage.
- [ ] Empêcher les spécialistes de se présenter comme compétents hors de leur domaine.

**Acceptation :** une demande technique adressée à Noémie aboutit à une réponse consolidée, traçable et fondée sur les retours des bons spécialistes, sans demander au directeur de gérer les employés.

## P3 — Connaissances KSP durables et intelligence collective
**État : À FAIRE**

- [ ] Construire une base de connaissances partagée sur KSP, ses pièces, leurs fonctions, montages et limites.
- [ ] Séparer connaissances communes et expertise individuelle.
- [ ] Stocker source, version KSP/mod, date, confiance, statut de vérification et corrections.
- [ ] Permettre aux spécialistes d'apprendre, de réviser et de réutiliser les connaissances.
- [ ] Injecter les connaissances pertinentes dans les analyses sans présenter une hypothèse comme un fait.

**Acceptation :** une connaissance validée est réutilisable par les employés et les sessions ultérieures, avec provenance et niveau de confiance.

## P4 — Analyse technique des fusées et missions
**État : À FAIRE / PONT KSP EXISTANT À ÉTENDRE**

- [ ] Lire les fichiers `.craft` et les sauvegardes KSP réelles.
- [ ] Reconstruire pièces, connexions, étages, moteurs, réservoirs et charges utiles.
- [ ] Calculer masse, poussée, TWR et delta-v avec hypothèses explicites.
- [ ] Détecter incohérences, risques, limites et dépendances.
- [ ] Produire un rapport exploitable par les spécialistes et le directeur.
- [ ] Relier les résultats à une visualisation fidèle du véhicule.

**Acceptation :** les résultats sont reproductibles et comparables aux données KSP ; chaque estimation expose ses hypothèses et limites.

## P5 — Interface et expérience de direction
**État : EN COURS**

- [x] Conserver la base de l'interface de direction existante.
- [x] Ajouter un premier organigramme fonctionnel et responsive.
- [ ] Harmoniser les écrans RH, employés, départements et permissions.
- [ ] Construire les tableaux de bord, rapports, activités et vues mission.
- [ ] Relier chaque panneau à des données réelles et persistantes.
- [ ] Finaliser accessibilité, navigation clavier, responsive et états d'erreur.
- [ ] Intégrer proprement la présence et la voix de Noémie.

**Acceptation :** les vues sont cohérentes, réactives, accessibles et ne montrent aucune donnée fictive comme donnée réelle.

## P6 — Diagnostics, KSP réel et livraison
**État : EN COURS**

- [x] CI Windows avec tests serveur et syntaxe.
- [x] Compilation des ressources Python et tests du pont KSP.
- [x] Construction et installation silencieuse de l'EXE.
- [x] Tests d'acceptation sur données KSP synthétiques.
- [x] Test de réinstallation avec conservation des données.
- [x] Test de mise à jour simulée et analyse Microsoft Defender.
- [ ] Intégrer le Centre de diagnostic directement dans l'EXE.
- [ ] Tester les services, migrations, permissions, voix, microphone et mises à jour depuis ce centre.
- [ ] Ajouter les diagnostics KSP réels en lecture seule, avec consentement avant toute écriture.
- [ ] Valider sur une véritable installation KSP et une vraie sauvegarde.
- [ ] Publier uniquement après validation des critères précédents.

**Acceptation :** compilation, tests automatisés, installation EXE, mise à jour, diagnostics réels et validation KSP sont distingués et documentés.

---

## Règles de réalisation

1. Ne pas repartir de `main` si une branche de travail plus avancée contient déjà l'architecture active.
2. Ne pas remplacer un module existant avant d'avoir vérifié ses dépendances et ses tests.
3. Chaque changement métier doit avoir des tests de régression.
4. Les données de test ne doivent jamais toucher une vraie sauvegarde KSP.
5. Ne jamais déclarer une fonctionnalité prête sur la seule base d'une compilation.
6. Ne pas passer à la phase suivante en laissant une régression connue dans la phase en cours.
