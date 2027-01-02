# DTK Enterprise

Ta carrière **Kerbal Space Program**, dirigée comme une vraie entreprise : une secrétaire IA t'accueille, suit ta vraie partie (fonds, science, flotte, contrats) et te parle.

## Installer (Windows, version d'essai)

Télécharge `Installer-DTK-Enterprise.exe` dans la [dernière version d'essai](https://github.com/DawteK/DTK_Enterprise/releases), puis double-clique dessus. Rien d'autre à installer. Windows affiche une alerte, car l'application n'a pas encore de signature payante ou du Microsoft Store : « Informations complémentaires », puis « Exécuter quand même ». [Pourquoi, comment vérifier le fichier, et ce que DTK garde et envoie](SECURITE.md). Ensuite, DTK se met à jour en un clic. Détails : [`app/README.md`](app/README.md).

## Commencer depuis le code (Windows)

1. Installe [Node.js](https://nodejs.org) et [Python](https://www.python.org/downloads/) (coche « Add Python to PATH »).
2. Télécharge le projet : bouton vert **Code → Download ZIP**, puis décompresse-le.
3. Double-clique sur **`play.bat`**. Il installe le reste et ouvre l'écran d'accueil. Les fois suivantes, **`play-silent.vbs`** suffit ; **`stop.vbs`** arrête tout.

Tout se règle ensuite sur l'écran d'accueil, sans fichier à modifier :

- **Parties** : reprends une partie, crée-en une, et choisis la sauvegarde KSP qu'elle suit. Chaque partie a son équipe, ses conversations et ses quêtes.
- **Clés** : colle ta clé Claude (conversation) et, si tu veux la voix, ta clé OpenAI. Chaque joueur utilise et paie **ses propres clés**. Elles restent sur l'ordinateur, jamais dans le dépôt : chiffrées par Windows dans l'application, en clair dans `server/.env` avec `play.bat`.
- **GitHub** (facultatif) : retrouve tes parties sur un autre ordinateur, dans un Gist non listé de ton compte. Les conversations restent sur l'ordinateur où elles ont eu lieu.
- **KSP** : trouvé tout seul (Steam, GOG, Epic) ; sinon, indique son dossier dans **Réglages**.

Mac/Linux : `./play.sh`.

### Pour l'auteur : activer la connexion GitHub par code

Crée une [application OAuth GitHub](https://github.com/settings/applications/new), coche **Enable Device Flow**, puis mets son **Client ID** (public) dans `GITHUB_CLIENT_ID` de `server/setup.js`. Sans lui, l'accueil propose de coller un jeton `gist`.

---

## Contenu du jeu

- **Trésorerie au franc près**, charges (salaires), revenus (contrats + réseau), fortune personnelle.
- **Réseau orbital** : deux anneaux de 20 satellites (équatorial puis polaire), visuel de Terre, objectif 40.
- **Décisions mensuelles** : lancer un satellite, R&D (moteur / satellite / récupération), recruter, sécurité, contrats, com', fonds perso.
- **Événements** avec l'état-major, pannes, clients, subventions…
- **Succès**, **bilan de carrière**, **bandeau de presse**, **dossier d'entreprise**, effets de victoire, sauvegarde transférable.
- **Équipe dans la pièce** : « Noémie, appelle Dimitri », « Hélène, tu peux partir », « laissez-moi seul avec Rafael » ; chacun entre et sort à l'écran.
- **Secrétariat** : notes, comptes rendus, rappels à l'heure réelle, messages portés aux collègues, journal de bord (Menu, Carnet).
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

- **Embauches / renvois reliés à la base du personnel** : un panneau **Personnel** liste l'équipe en poste, les profils recrutables et les anciens. Tu embauches, réembauches ou renvoies des personnes nommées ; l'effectif et la liste des interlocuteurs RP se mettent à jour, et si le serveur auto-hébergé tourne, `server/staff.local.json` garde ces changements (`staff.json` ne contient que les fiches de départ).
