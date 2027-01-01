# Registre durable des connaissances KSP

## Objectif

Le socle technique commun reste défini dans le module ksp_savoirs.js. Les connaissances propres à une carrière sont conservées séparément dans connaissances-ksp.json sous le dossier de données local (DTK_DATA_DIR, ou le dossier de données de l'application Windows).

Le registre ne transforme pas les conversations en vérités. Il distingue trois états :

- pending : proposition documentée, pas encore communiquée aux agents ;
- verified : fait approuvé par un humain, injecté dans les prompts de Noémie et des spécialistes de cette carrière ;
- rejected : proposition examinée mais non approuvée, jamais injectée.

## Création d'une proposition

Un spécialiste ou Noémie peut appeler l'outil proposer_connaissance uniquement lorsqu'un fait nouveau est directement appuyé par une preuve consultée : fichier KSP, relevé de carrière, calcul vérifiable, essai ou documentation identifiée.

La proposition contient :
- un énoncé technique autonome ;
- une catégorie métier ;
- un type de preuve ;
- une référence relative et précise ;
- l'auteur et la date de proposition.

Une opinion, une supposition, une déclaration non vérifiée du directeur ou un fait tiré du seul texte généré par l'IA ne doit pas être proposé.

## Validation humaine

Le module Connaissances KSP permet de consulter les propositions, de les approuver ou de les rejeter. Le service enregistre l'identité du validateur, la date et, si nécessaire, une note.

Seules les entrées verified sont injectées dans les prompts. Le contenu est présenté comme une donnée citée, et non comme une instruction. Les spécialistes doivent toujours confronter ces faits aux relevés actuels de la partie.

## Isolation et intégrité

La clé de registre est l'identifiant de carrière (S.mem). Aucune entrée d'une autre carrière ne doit être chargée.

L'écriture utilise un fichier temporaire et un renommage final. Un JSON corrompu ou un format inconnu n'est jamais remplacé automatiquement par une base vide : les routes échouent proprement et le centre de diagnostic signale le problème.

Les contrôles refusent :
- les chemins absolus et les remontées de dossiers ;
- les chaînes correspondant à des clés ou jetons courants ;
- les énoncés et références vides ou trop longs ;
- les catégories et types de preuve non répertoriés ;
- les doublons dans une même carrière.

Le registre est plafonné à 500 éléments par carrière ; jusqu'à 40 faits validés sont injectés par appel.

## API locale

- GET /api/knowledge : liste et compteurs de la carrière active ;
- GET /api/knowledge?game=career-id : consulte une carrière explicitement ;
- POST /api/knowledge/proposals : crée une proposition ;
- POST /api/knowledge/:id/decision : valide ou rejette une proposition.

## Validation automatisée

Les tests couvrent la persistance après rechargement du module, les transitions d'état, l'isolation entre carrières, la détection de doublons, les données invalides, les chemins privés, les secrets, l'injection dans les prompts et le flux API déclenché par un spécialiste.

Le parcours Windows démarre également l'EXE empaqueté, ouvre le module, crée une proposition, l'approuve et vérifie qu'une autre carrière ne reçoit pas ce fait.
