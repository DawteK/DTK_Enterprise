# DTK Enterprise — Simulateur de direction

Jeu de gestion au tour par tour : dirigez **DTK Enterprise**, une startup spatiale privée (univers de jeu de rôle entièrement fictif), et bâtissez un réseau mondial de satellites.

## Jouer

Ouvrez `index.html` dans un navigateur. Aucune dépendance, tout tient en un seul fichier. La partie se sauvegarde automatiquement dans le navigateur.

## Principe

On joue **mois par mois**, 2 décisions par mois, jusqu'à compléter le réseau (deux anneaux de 20 satellites) ou faire faillite.

### Indicateurs
- **Trésorerie** au franc près, charges mensuelles (salaires), revenus (contrats + réseau), fortune personnelle
- Satellites en orbite · réputation · moral · sécurité · R&D moteur · R&D satellite · menace Kane

### Décisions
- Lancer un satellite (réussite selon techno / sécurité / moral)
- R&D : moteur, satellite, ou récupération d'étage
- Recruter · renforcer la sécurité · signer un contrat · campagne de com'
- Injecter des fonds personnels
- OPA sur Kane Dynamics (neutralise le rival Victor Kane)

### Objectif — réseau orbital
Cible totale : **40 satellites** (2 anneaux de 20 : équatorial puis polaire) pour couvrir toute la Terre. La partie démarre avec **4 satellites** déjà en orbite (état canon après le premier tir). Chaque satellite au-delà des 4 initiaux génère un revenu mensuel.

## Univers

Monde fictif : après la chute de l'ancienne agence spatiale, DTK Enterprise reprend tout de zéro. Dossier d'entreprise, personnel, finances et chronologie maintenus à part.

## Technique

HTML / CSS / JS pur, un seul fichier, sauvegarde automatique (localStorage), chiffres au franc près.
