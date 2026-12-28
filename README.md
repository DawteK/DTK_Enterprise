# DTK Enterprise — Simulateur de direction

Jeu de gestion au tour par tour : dirigez **DTK Enterprise**, une startup spatiale privée (univers de jeu de rôle entièrement fictif), bâtissez un réseau mondial de satellites, et vivez des scènes RP avec votre équipe.

Deux façons de jouer :
- **En ligne (vitrine, gratuit)** — via GitHub Pages, sauvegarde dans le navigateur. Les scènes RP IA sont inactives.
- **En auto-hébergé (complet)** — vous lancez un petit serveur chez vous : sauvegarde sur votre disque + scènes RP avec vos employés, propulsées par **votre propre clé API Claude**.

---

## 1. Jouer en ligne (sans rien installer)

Ouvrez la page GitHub Pages du dépôt. La partie se sauvegarde automatiquement dans votre navigateur. Pour la transférer sur un autre appareil : bouton **Sauvegarde → Copier le code**, puis **Restaurer** le code ailleurs.

## 2. Jouer en complet (serveur local)

Prérequis : [Node.js 18+](https://nodejs.org).

```bash
git clone https://github.com/DawteK/DTK_Enterprise
cd DTK_Enterprise
./setup.sh        # Windows : setup.bat
```

Une seule commande installe les dépendances, crée le fichier de config et lance le serveur. Ouvrez ensuite **http://localhost:8787**.

### Activer les scènes RP (IA)

1. Récupérez une clé API sur <https://console.anthropic.com>.
2. Ouvrez `server/.env` et collez-la dans `ANTHROPIC_API_KEY=`.
3. Relancez `./setup.sh`. Le bouton **Scènes RP** du jeu devient fonctionnel.

> **Chaque joueur utilise SA PROPRE clé API, et la paie lui-même.** Votre clé reste dans `server/.env`, qui n'est jamais commité (voir `.gitignore`). Ne mettez jamais de clé dans le dépôt : il est public.

---

## Contenu du jeu

- **Trésorerie au franc près**, charges (salaires), revenus (contrats + réseau), fortune personnelle.
- **Réseau orbital** : deux anneaux de 20 satellites (équatorial puis polaire), visuel de Terre, objectif 40.
- **Décisions mensuelles** : lancer un satellite, R&D (moteur / satellite / récupération), recruter, sécurité, contrats, com', fonds perso, OPA sur Kane Dynamics.
- **Événements** avec l'état-major, menace Kane, pannes, clients, subventions…
- **Succès**, **bilan de carrière**, **bandeau de presse**, **dossier d'entreprise**, effets de victoire, sauvegarde transférable.
- **Scènes RP** (serveur) : dialoguez avec chaque employé, qui reste en personnage ; préfixe `HRP:` pour une remarque hors-jeu.

## Base de données du personnel

`server/staff.json` est la base permanente des employés : fiche complète pour chacun (âge, date d'embauche, ancienneté, école, diplôme, compétences, famille, passé professionnel, personnalité, statut actif/viré). Les personnages RP s'appuient sur leur fiche pour rester cohérents.

- Lire le personnel : `GET /api/staff`
- Modifier / embaucher / virer : `POST /api/staff/:id` (corps JSON partiel)

## Budget

L'API Claude est facturée à l'usage (pas d'offre illimitée). Le serveur applique un **plafond mensuel** (`MONTHLY_BUDGET`, défaut 50) : au-delà, les scènes RP se coupent jusqu'au mois suivant. Choisissez un **modèle éco** (`MODEL`) et ajustez les prix (`PRICE_IN`, `PRICE_OUT`) selon le tarif en vigueur. Suivi : `GET /api/usage`.

## Architecture

```
index.html          le jeu (un seul fichier, autonome)
server/
  server.js         sauvegarde + personnel + proxy RP (API Claude) + sert le jeu
  staff.json        base de données du personnel
  .env.example      config (copier en .env, clé API locale)
setup.sh / setup.bat  installation + lancement en une commande
```

## Feuille de route

- Scènes RP **vocales** (voix par personnage) via le serveur local.
- Mémoire longue des personnages, embauches/renvois en jeu reliés à la base.
- Version avancée (payante) distincte de cette vitrine gratuite.

## Licence

Code sous **PolyForm Noncommercial License 1.0.0** (voir `LICENSE.md`) : libre pour jouer, modifier et partager **sans but commercial**. Toute **utilisation commerciale** (vente, produit/service payant) nécessite une autorisation de l'auteur — contactez **Esteban (DawteK)**. Ceci n'est pas un avis juridique.

## Voix de la secrétaire (synthèse vocale)

Les personnages répondent par **texte** via l'API Claude ; la **voix** est ajoutée par un service tiers de synthèse vocale, car l'API Claude ne produit pas d'audio. Comme pour le RP, **chaque joueur utilise sa propre clé** — elle reste dans `server/.env`, jamais dans le dépôt.

1. Dans `server/.env`, choisis `TTS_PROVIDER=openai` (bon rapport qualité/prix) ou `TTS_PROVIDER=elevenlabs` (voix très réalistes, plus cher).
2. Renseigne la clé correspondante (`OPENAI_API_KEY` ou `ELEVENLABS_API_KEY`) et, si tu veux, la voix de la secrétaire (`VOICE_SECRETARY_OPENAI`, ex. `coral`, ou `VOICE_SECRETARY_11` pour un ID ElevenLabs).
3. Lance le serveur, ouvre le jeu, puis active **« Voix »** dans la barre d'outils.

Chaque personnage a **sa propre voix** (attribuée automatiquement, **max 2 voix par sexe** : féminines coral/shimmer, masculines onyx/ash), avec un ton adapté. Tu peux surcharger un perso via `VOICE_<ID>_OPENAI` dans `server/.env`. La secrétaire parle dès l'accueil et dans les scènes RP ; les autres parlent dans leurs scènes. Le coût est estimé et compté dans `MONTHLY_BUDGET`. Sans serveur (GitHub Pages) ou sans clé TTS, le jeu reste **silencieux, sans erreur**.

## Parler au micro (RP vocal)

Dans une scène RP, si tu ouvres le jeu dans **Chrome**, un bouton **« Parler »** apparaît : clique, parle en français, et ta phrase part automatiquement au personnage, qui répond — à voix haute si la voix est activée. La reconnaissance se fait **dans le navigateur** (gratuite, aucune clé ni coût en plus).

Le bouton **« Mains libres »** enchaîne tout seul : après chaque réponse (une fois la voix finie de parler, pour ne pas s'entendre elle-même), le micro se réarme et t'écoute à nouveau. Pratique pour jouer sans toucher au clavier. Hors Chrome, la saisie clavier reste disponible.

## Sauvegarde liée à ton compte GitHub (en ligne, gratuite, sans serveur)

Sur le site (GitHub Pages) comme en local, tu peux relier ta sauvegarde à **ton compte GitHub** — gratuitement et sans serveur. Dans **Sauvegarde → Compte GitHub** :

1. Crée un **jeton personnel** avec le seul scope `gist` (lien fourni dans le jeu).
2. Colle-le une fois : il reste **dans ton navigateur uniquement**, jamais dans le dépôt.
3. Ta partie est alors écrite dans un **Gist privé** sur ton compte, et se **synchronise automatiquement** à chaque changement. Reconnecte-toi avec le même jeton sur un autre appareil pour la retrouver (« Charger depuis GitHub »).

C'est le moyen le plus simple d'avoir une sauvegarde cloud sans faire tourner quoi que ce soit. Le serveur local reste utile pour l'IA (persos, voix) et une sauvegarde sur ton propre disque.

## Lien avec Kerbal Space Program (dossier `ksp-bridge/`)

Un pont optionnel relie ta partie **KSP 1** à l'IA de DTK : les personnages
connaissent en direct la fusée que tu construis, ta flotte et ton programme (fonds,
science, réputation), pour un RP cohérent — à la voix aussi. Il lit le fichier de
sauvegarde, les plans `.craft` et, via le mod **kRPC**, le vol en temps réel, puis
pousse le tout au serveur DTK. Voir `ksp-bridge/README.md`.

## Cohérence & mémoire (mises à jour récentes)

- **Démarrage petit et cohérent** : une nouvelle partie commence avec une petite équipe et une caisse à remplir (plus de valeurs figées de l'histoire). Tu fondes vraiment ton entreprise.
- **RP à ton nom** : les scènes RP utilisent le nom du directeur, de l'entreprise et de la secrétaire que tu as choisis au premier jour (plus de « Esteban » / « DTK » en dur).
- **Mémoire des personnages** : chaque personnage se souvient de vos échanges d'une session à l'autre. Côté serveur auto-hébergé, c'est stocké via **SQLite intégré à Node** (Node 22+, rien à installer ; repli automatique en JSON sinon), ce qui permet aussi de reprendre une conversation sur un autre appareil. Hors serveur (GitHub Pages), la mémoire reste dans ton navigateur. Un bouton « Oublier la conversation » efface une discussion.

- **Embauches / renvois reliés à la base du personnel** : un panneau **Personnel** liste l'équipe en poste, les profils recrutables et les anciens. Tu embauches, réembauches ou renvoies des personnes nommées ; l'effectif et la liste des interlocuteurs RP se mettent à jour, et si le serveur auto-hébergé tourne, la base `staff.json` est modifiée en conséquence.

## Lancer en un clic

Le plus simple : **`play.sh`** (Mac/Linux) ou **double-clic sur `play.bat`** (Windows). Il installe ce qu'il faut, démarre le serveur **et** le pont KSP, et ouvre le jeu dans ton navigateur — plus besoin de lancer trois choses à la main. (`setup.sh`/`setup.bat` restent dispo pour ne lancer que le serveur.)
