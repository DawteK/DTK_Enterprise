# Pont KSP 1 ↔ DTK Enterprise

Relie ta partie **Kerbal Space Program 1** à l'IA de DTK : les personnages
(secrétaire, ingénieur en chef…) connaissent **en direct** ta vraie fusée et ton
programme spatial, pour un RP cohérent — y compris à la voix via le jeu web.

Le pont lit, le plus complet possible, et ne reparse que ce qui a changé (cache par
date de modification, donc précis **et** réactif en quelques secondes) :

- **`persistent.sfs`** — fonds, science, réputation, et tous les vaisseaux avec leur situation ;
- **le `.craft` en cours** — la fusée que tu conçois : vraies pièces (noms lisibles), masse et TWR estimés, étages ;
- **la flotte** — tous les plans `.craft` du VAB et du SPH ;
- **le vol en direct** via le mod **kRPC** (altitude, vitesse, apoapside/périapside, situation…).

Sans kRPC, le pont marche quand même avec les fichiers. Tout tourne **chez toi**,
avec **ta** clé API ; rien ne transite par le dépôt.

## Installation

1. **Python 3.9+**. Dans ce dossier :
   ```
   pip install -r requirements.txt       # installe le client kRPC (optionnel mais recommandé)
   ```
2. **Mod kRPC** (pour le vol en direct) : installe-le dans KSP (`GameData/kRPC`), lance
   KSP et charge ta partie. kRPC 0.9 démarre tout seul (port 50000) ; avant, clique **Start server**.
3. Copie `config.example.ini` en `config.ini` et renseigne :
   - `ships_dir` = le dossier `Ships` de ta sauvegarde (contient `VAB/` et `SPH/`) ;
   - `gamedata` = le dossier `GameData` (pour l'index des pièces) ;
   - `[api] anthropic_api_key` = ta clé (pour le mode `play` console ; dans le jeu web, c'est le serveur DTK qui l'utilise) ;
   - `[server] url` = l'adresse de ton serveur DTK local (`http://localhost:8787`).

## Construire l'index des pièces (une fois, et après ajout de mods)

Relie les noms internes des pièces (`liquidEngineLV909`) à leurs vrais titres,
masses et poussées — stock **et** mods type RO/RP-1 :

```
python bridge.py index --gamedata "C:\...\Kerbal Space Program\GameData"
```

L'index lit d'abord `GameData/ModuleManager.ConfigCache` : les pièces telles que KSP les charge, mods compris.
`simulateur.py` s'en sert pour calculer masse, delta-v, poussée et altitude. La traînée vient de `PartDatabase.cfg` et
`Physics.cfg`, que KSP écrit dans son dossier. Non calculés : tuyaux de carburant, réacteurs, vol penché.

## Utilisation

- **Voir l'état courant une fois :**
  ```
  python bridge.py once
  ```
- **Jouer (le mode principal) :** pousse l'état KSP en direct vers le jeu web DTK,
  pour que les persos commentent ta vraie fusée. Lance d'abord le serveur DTK
  (`server/`), puis :
  ```
  python bridge.py serve
  ```
  Ouvre le jeu, va dans une scène RP : la secrétaire/l'ingénieur savent ce que tu
  construis et ce qui se passe en vol. Avec la voix activée, ça se joue à l'oral.
- **Compagnon RP en console (sans le jeu web) :**
  ```
  python bridge.py play
  ```

## Comment ça se branche au jeu

`serve` envoie un résumé à `POST /api/ksp` du serveur DTK. Le serveur l'injecte
dans le prompt des scènes RP (`/api/rp`) tant qu'il est frais (< 15 min). Les
personnages intègrent ces données naturellement, sans les réciter.

## Remarques

- kRPC couvre **KSP 1** (versions 1.8.x à 1.12.x). Pour le vol en direct, le serveur
  kRPC doit tourner dans le jeu.
- Masse et TWR du `.craft` sont des **estimations** (somme des masses de pièces de
  l'index + carburant) : l'ordre de grandeur est bon, pas le chiffre exact du jeu.
- L'API Claude ne renvoie que du texte ; la voix passe par le serveur DTK (voir le
  README principal, section voix).

## Les contrats : la carrière d'abord, DTK à côté

Les contrats de KSP sont la carrière. `live.py` les lit dans le jeu par kRPC, `quests.py` les range
(acceptés, puis proposés, la carrière avant DTK) et dit ce qui vient de réussir ou d'échouer.

`quests.json` contient les missions DTK : des demandes d'investisseurs et de clients, facultatives.
Une seule est proposée d'abord (`invest1`) : tant que le joueur ne la réussit pas, aucune autre n'arrive.
Ensuite, chaque demande attend les vols, les pièces et le pas de tir qui la rendent faisable.

- `client` : qui demande. `record` : l'altitude (km) déjà atteinte. `crewed` : un Kerbal déjà ramené en vie.
- Pièces (antenne, électricité) et niveau du pas de tir : déduits de `check` par `contracts.py`.

- `after` : ce qu'il faut avoir accompli avant (`launch`, `space`, `orbit`, `dock`, `moon`). `requires` : les missions DTK à réussir avant.
- `check` : l'objectif vérifié dans KSP. `{base|RSS}` donne la variante d'un texte pour Real Solar System.
- `retired` : double emploi avec un contrat du jeu. Elle n'est plus proposée, mais son type reste pour qui l'a acceptée.
- Un identifiant de mission ne se renomme et ne se retire jamais.

Après une modification, `python ksp-bridge/contracts.py` régénère `DTKContracts/DTKEnterprise.cfg`.

## Les Kerbals deviennent tes employés

Le pont lit aussi le **roster d'astronautes** de ta sauvegarde (nom, métier, état). En
mode `serve`, chaque Kerbal est enregistré comme employé de DTK dans la base du
personnel : pilote, ingénieur ou scientifique selon son métier. S'il est en mission,
c'est indiqué ; **s'il meurt en vol, sa fiche passe « disparu en mission »** et le RP
le sait (deuil dans l'entreprise, moral, réactions des collègues). Dans le jeu, une
section « Astronautes (depuis KSP) » du panneau Personnel les affiche. Note : pour
renommer un Kerbal, il faut éditer la sauvegarde jeu fermé.

## Lien avec la carte & directeur de vol

Via kRPC, le pont lit toute la **carte** : chaque vaisseau, autour de quel astre et dans quelle situation (une ligne « Carte : N engins — X autour de Kerbin, 1 autour de Mun… »). En mode `serve`, il détecte les **moments clés** d'un relevé à l'autre — décollage, mise en orbite, changement de sphère d'influence, atterrissage, perte d'un engin — et les signale en priorité au RP (préfixe « DIRECTEUR DE VOL »), pour que l'équipe réagisse en direct à ce qui se passe sur la carte.

## Piloter MechJeb (l'ingénieur fait le vol — tu valides)

MechJeb est d'abord **réglé** pour la fusée et la planète ouvertes : orbite, inclinaison possible depuis le pas de tir,
virage, pression de l'air, accélération, étages automatiques, puis atterrissage ou manœuvres (`reglages.py`). Chaque réglage est
relu dans MechJeb ; si un seul ne prend pas, les anciens sont remis et rien ne part. Une orbite hors de portée est refusée, chiffres à l'appui.
Pas réglés par DTK : l'ordre des étages, la poussée des propulseurs à poudre, le mode PVG, Real Fuels, l'amarrage, les avions, la création de manœuvres.

Avec **MechJeb2** et **kRPC 0.8 ou plus** (qui contient déjà le lien entre les deux),
l'ingénieur peut piloter le vol pour toi : ascension guidée, exécution des manœuvres,
atterrissage. Règle de sécurité : **l'ingénieur propose, tu valides, puis ça s'exécute,
et il te rend compte** — rien ne touche ta fusée sans ton feu vert.

```
python bridge.py fly --propose "regler ascension" # proposition : les bons réglages seulement (aussi : manoeuvres, atterrissage)
python bridge.py fly --propose "ascent 200"      # proposition : régler puis décoller vers 200 km (rien n'est lancé)
python bridge.py fly --confirm                   # TON feu vert -> MechJeb exécute, puis compte-rendu
python bridge.py fly --cancel                    # annuler la proposition
python bridge.py fly --status                    # état du vol + proposition en attente
```

Actions : `regler <pour>`, `ascent <km> <inclinaison>`, `exec_node` (manœuvres planifiées), `land`, `abort`.
À la proposition, l'ingénieur l'annonce en RP (« en attente de validation ») ; après ton
feu vert, il confirme et demande la prochaine étape. Sans MechJeb, la commande le dit
et ne lance rien.

### Piloter en RP (à la voix)

Plus besoin des commandes : parle à ta **secrétaire** ou à l'équipe de vol (Rafael,
Sofia, Yara, Dimitri) dans une scène RP. Si tu dis « préparez la mise en orbite à 180 km »,
il **propose** la manœuvre (outil `propose_flight`) et attend ; il ne lance rien. Quand tu
donnes ton feu vert (« go », « validez », « lancez »), il **confirme** (`confirm_flight`),
le pont exécute MechJeb pour de vrai, puis l'ingénieur te fait son **compte-rendu** et
propose la suite. C'est le centre de contrôle : l'équipe fait le travail, te rend compte,
et attend ta validation aux moments clés. (Nécessite le serveur, kRPC et MechJeb2 ;
le mode `serve` du pont doit tourner pour exécuter les manœuvres validées.)

## Installer les mods KSP automatiquement (via CKAN)

Pas besoin d'installer les mods à la main : `setup_ksp.py` passe par **CKAN** (le
gestionnaire de mods de KSP, qui gère versions et dépendances).

1. Dans `config.ini`, renseigne `[ksp] ksp_root` (le dossier d'install KSP, celui qui
   contient `GameData/`). Si tu as déjà CKAN, tu peux donner `ckan_path`.
2. Lance :
   ```
   python setup_ksp.py            # installe kRPC, MechJeb2 et Contract Configurator via CKAN
   python setup_ksp.py --check    # vérifie seulement ce qui est déjà en place
   ```

N'installe pas l'ancien mod **kRPC-MechJeb** : il occupe un fichier de kRPC 0.9 et empêche sa mise
à jour. Si CKAN n'est pas installé, le script te donne le lien officiel. Ensuite : lance KSP, charge ta
partie, puis `python bridge.py serve`.

## Contrats KSP natifs (Contract Configurator)

Les missions DTK deviennent de **vrais contrats dans KSP**, via le mod **Contract
Configurator**. Le générateur crée un fichier de config prêt à l'emploi :

```
python contracts.py                 # écrit ksp-bridge/DTKContracts/DTKEnterprise.cfg
python contracts.py "<...>/GameData" # écrit directement dans ton GameData
```

Puis copie le dossier `DTKContracts/` dans le `GameData` de KSP (le mod Contract
Configurator doit être installé). Ils forment un **groupe séparé**, marqué facultatif, de trois
missions au plus à la fois ; les contrats du jeu ne sont pas touchés.

Chaque objectif est vérifié par KSP à partir du champ `check` de la quête (altitude,
inclinaison, équipage, antenne, données scientifiques, retour au sol, nombre de
satellites...), jamais deviné depuis le texte. Dans `quests.json`, `[a, b]` et `{a|b}`
donnent la valeur du jeu de base puis celle de **Real Solar System** : la même mission vise
Kerbin et 70 km d'atmosphère, ou la Terre et 140 km. Le fichier produit contient les deux ;
ModuleManager applique la version RSS toute seule. Après une modification, relance
`python contracts.py` et les tests (`python -m unittest discover -s ksp-bridge/tests`).

Un contrat **déjà accepté** garde les conditions qu'il avait ce jour-là. Ne renomme et ne
retire jamais un `id` de quête : KSP ferait échouer le contrat en cours. Un fichier
`DTKContracts/DTKEnterprise.cfg` déjà généré est fourni dans le dépôt.

## Le lien KSP → entreprise (rien au hasard)

C'est **KSP qui décide**. En mode `serve`, dès qu'un contrat accepté, d'origine ou DTK, réussit
ou échoue dans le jeu, le pont le signale et l'équipe réagit. La fin des missions DTK se lit aussi dans la
sauvegarde ; celle des contrats d'origine demande la liaison directe (kRPC).

## Installer tous les mods d'un coup (le « pack »)

Deux façons, au choix :

- **Automatique (recommandé)** : lance `play.sh` / `play.bat`. Si `ksp_root` est
  renseigné dans `ksp-bridge/config.ini`, il installe via CKAN le pack complet
  (kRPC, MechJeb2, Contract Configurator) **et** copie les contrats
  DTK dans `GameData/DTKContracts/`. Déjà en place → il saute l'étape (rapide).
- **En un fichier** : ouvre CKAN → *File ▸ Install from .ckan…* et choisis
  `ksp-bridge/DTK-Enterprise.ckan`. Ce métapaquet tire tous les mods utiles, et rien
  d'autre. Les contrats DTK se copient ensuite avec `python setup_ksp.py` (ou le lanceur).

Pour réinstaller de force : `python setup_ksp.py --force`.
