# DTK Enterprise — V0.10.0

DTK Enterprise est un assistant IA local et une couche de direction / jeu de rôle d'entreprise spatiale pour **Kerbal Space Program 1**.

**Principe central : KSP reste la source de vérité.** Les fonds, la science, la réputation, les contrats, les vaisseaux et les événements du jeu viennent de la sauvegarde KSP ou du pont connecté. DTK ajoute l'interface de direction, les employés, les échanges RP, l'historique et la narration. Il ne doit pas inventer de données de jeu.

> Cette version est publiée sur la branche `refonte/interface-shell-v1`. Elle n'est pas encore fusionnée dans `main`.

## Démarrer V0.10.0

Prérequis : Node.js 18+ (Node.js 22+ recommandé pour utiliser SQLite intégré), Python 3.9+ pour le pont KSP.

```bash
git clone https://github.com/DawteK/DTK_Enterprise.git
cd DTK_Enterprise
git fetch origin
git switch --track origin/refonte/interface-shell-v1
```

Sous Windows, double-clique sur `play.bat`. Le script installe les dépendances manquantes, prépare les fichiers de configuration, démarre le serveur local et le pont Python KSP, puis ouvre le navigateur sur `http://localhost:8787`.

Pour démarrer uniquement le serveur web, utilise `setup.bat` sous Windows ou `./setup.sh` sous macOS/Linux. Pour arrêter les processus, ferme les fenêtres lancées par le script ou utilise `stop.vbs` si tu as démarré avec `play-silent.vbs`.

### Configuration des services IA

Le fichier `server/.env.example` est copié vers `server/.env` au premier démarrage. Renseigne uniquement les fournisseurs que tu utilises :

- `ANTHROPIC_API_KEY` : conversations RP des employés.
- `OPENAI_API_KEY` : transcription du micro (Whisper) et, si choisi, synthèse vocale.
- `ELEVENLABS_API_KEY` : synthèse vocale ElevenLabs si ce fournisseur est sélectionné.
- `TTS_PROVIDER` : `none`, `openai` ou `elevenlabs`.

Les clés restent dans `server/.env`, exclu de Git. Chaque transaction externe peut être facturée par son fournisseur ; chaque joueur utilise et paie ses propres clés. L'API locale refuse les requêtes de navigateur provenant d'une autre origine ; l'interface doit être ouverte depuis l'adresse locale fournie par DTK. Le pont Python et les clients natifs restent autorisés. Les appels RP ont un délai maximal configurable et ne sont pas renvoyés automatiquement après une erreur réseau ambiguë.

## Ce que contient l'application

### Bureau de direction

Le HUD propose les vues Bureau, Mission, Fusées, Réseau, Finances et Équipage. Les cartes opérationnelles KSP sont alimentées par les données réelles reçues du pont. L'onglet Finances distingue maintenant les ressources du jeu du budget des services IA.

### Employés et RP

Les employés ont des fiches individuelles dans `server/staff.json`. Les conversations sont générées à la demande via l'API Anthropic. Noémie dispose de règles de secrétaire personnelle et d'outils limités pour agir sur certains panneaux de l'interface ; les actions sont exécutées côté navigateur et leur résultat est signalé séparément.

Le moteur de vie interne tourne localement et ne consomme pas d'appel IA périodique. Ses entrées sont affichées comme **scénarios simulés** et ses réunions / initiatives comme des suggestions. Elles ne sont pas présentées comme de vraies conversations ou réunions générées par les employés.

### Mémoire

La mémoire est conservée par entreprise et par personnage :
- historique conversationnel serveur, jusqu'à 160 messages par personnage ;
- faits durables enregistrés uniquement lorsque le directeur formule une demande explicite, par exemple « Souviens-toi que… » ;
- affichage et suppression des souvenirs depuis la conversation de l'employé ;
- bouton « Oublier » pour effacer l'historique et les souvenirs de ce personnage.

Le serveur utilise SQLite intégré si disponible (Node.js 22+) et conserve un repli JSON. Les migrations importent les anciennes données sans écraser les entrées déjà présentes. Les souvenirs ne déclenchent pas d'appel IA supplémentaire : ils sont extraits localement à partir des demandes explicites.

### Intégration KSP

Le dossier `ksp-bridge/` contient le pont Python. Il lit notamment la sauvegarde, les plans de fusée et les données de vol kRPC, puis pousse l'état vers le serveur DTK. Voir [ksp-bridge/README.md](ksp-bridge/README.md) pour l'installation et les limites des données estimées.

Le dossier `mod/` contient le mod natif C# indépendant. Il dispose de son propre numéro de version KSP-AVC ; la version de l'application web/serveur ne modifie pas automatiquement la version du mod.

## Budget et comptabilisation API

Le budget mensuel est contrôlé par `MONTHLY_BUDGET` (défaut : 50 unités tarifaires). Les prix Anthropic `PRICE_IN` et `PRICE_OUT` sont configurés par million de tokens. `TTS_PRICE_PER_1K_CHARS` et `STT_PRICE_PER_MIN` règlent les estimations de voix et transcription. `BILLING_CURRENCY` est une étiquette d'affichage facultative : elle ne convertit pas les prix et doit correspondre à la devise réelle de tes tarifs.

Avant un appel RP, TTS ou STT, le serveur réserve une enveloppe pour bloquer les dépassements prévisibles et les sur-engagements concurrents dans le processus local. Les coûts RP sont ensuite recalculés avec les tokens retournés par Anthropic. Les coûts TTS restent estimés selon le texte ; le coût STT est estimé à partir de la durée mesurée par le navigateur (avec un repli approximatif pour les anciens clients).

L'onglet **Finances → Budget API** affiche dépenses, réservations, disponible, progression du plafond et transactions par service. Ces montants sont distincts des fonds KSP. L'API `GET /api/usage` expose ces données. Les tarifs configurés doivent être vérifiés auprès des fournisseurs ; les estimations ne constituent pas une facture fournisseur.

Documentation détaillée : [docs/GESTION_BUDGET_API.md](docs/GESTION_BUDGET_API.md).

## Développement et tests

Depuis le dossier `server/` :

```bash
npm ci
npm test
```

La suite vérifie les réservations budgétaires, l'estimation de durée STT, la fusion de l'historique, les souvenirs explicites, l'oubli, le repli JSON, les migrations SQLite et la syntaxe des scripts JavaScript du serveur et du navigateur.

La CI GitHub exécute ces vérifications sur Node.js 20 et 22 et contrôle aussi la syntaxe Python du pont. Les tests ne contactent pas Anthropic, OpenAI ou ElevenLabs et ne consomment donc pas de crédit API.

## Fichiers de données locales

Les fichiers de sauvegarde, historique RP, souvenirs, journal d'événements, simulation de vie et comptabilité sont créés localement dans `server/`. Ils sont ignorés par Git et ne doivent pas être commités. Ne partage jamais ton fichier `.env`.

## Licence

Le dépôt est sous **PolyForm Noncommercial License 1.0.0** (voir [LICENSE.md](LICENSE.md)). Toute utilisation commerciale nécessite une autorisation de l'auteur.
