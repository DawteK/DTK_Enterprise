# DTK Enterprise — Simulateur de direction

Jeu de gestion au tour par tour : dirigez **DTK Enterprise**, une startup spatiale privée (fictive), et bâtissez un réseau mondial de satellites.

Univers de jeu de rôle entièrement fictif.

## Jouer

Ouvrez `index.html` dans un navigateur. Aucune dépendance, tout est en un seul fichier.

## Principe

Vous jouez **mois par mois**, 2 décisions par mois, jusqu'à compléter le réseau (deux anneaux de 20 satellites) ou faire faillite.

### Indicateurs
- **Trésorerie** (au franc près), charges mensuelles, fortune personnelle
- Satellites en orbite · réputation · moral · sécurité · R&D moteur · R&D satellite · menace Kane

### Décisions
- Lancer un satellite (réussite selon techno/sécurité/moral)
- R&D : moteur, satellite, ou récupération d'étage
- Recruter · renforcer la sécurité · signer un contrat · campagne de com'
- Injecter des fonds personnels
- OPA sur Kane Dynamics (neutralise le rival)

### Objectif
Compléter l'**anneau équatorial** (20 satellites) puis l'**anneau polaire** (20) — 40 au total — pour couvrir toute la Terre.

## Réseau orbital — cohérence

La cible totale est **40 satellites** (2 × 20). La partie démarre avec **4 satellites** déjà en orbite (état canon après le premier tir de Bounty Prime). La progression et le visuel d'orbite se calent sur ces besoins totaux.

## Technique

HTML/CSS/JS pur, un seul fichier, sauvegarde automatique dans le navigateur (localStorage).
