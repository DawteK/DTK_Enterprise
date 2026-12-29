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
   KSP, ouvre la fenêtre kRPC et clique **Start server** (port 50000 par défaut).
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

## Mode carrière DTK : banque de quêtes (quests.json)

En plus des contrats de ta carrière RP-1 (qu'on **ne remplace pas** : son équilibrage
reste intact), DTK ajoute sa propre **banque de quêtes** scénarisées — `quests.json`,
55 quêtes rangées en 8 directions (conquête de l'orbite, le réseau de 40 satellites,
clients privés, contrats d'État, science, vol habité, réputation de l'entreprise,
observation). Chaque quête a une fiche complète : contexte RP, qui la donne,
l'objectif concret à réaliser dans KSP, ses prérequis, ses récompenses et les
conséquences d'un échec sur l'entreprise.

Rien n'est inventé en direct : l'IA **pioche** dans cette banque les 2-3 quêtes les
plus logiques selon ta progression (quêtes déjà accomplies → palier courant) et
l'état de ta partie, en variant les directions. Tu acceptes le contrat et tu le
réalises pour de vrai dans KSP.

Chaque quête est **rattachée à un jalon de la carrière de base** (RP-1 / KSP :
premiers pas, orbite, satellites et rentrée, réseaux, vol habité, au-delà de
Kerbin). Les quêtes DTK s'alignent ainsi sur la progression principale du jeu, pour
que tout reste cohérent — elles racontent l'histoire DTK par-dessus les jalons que
tu franchis de toute façon.

```
python bridge.py quests              # voir les quêtes proposées maintenant
python bridge.py quests --accept sub1  # tu prends la mission
python bridge.py quests --done sub1    # tu l'as réussie -> débloque la suite
```

En mode `serve`, ces propositions partent aussi au jeu DTK : la secrétaire et
l'ingénieur peuvent te les présenter en RP, à la voix.

**À venir (prochaine étape) :** exporter une quête acceptée en contrat natif via le
mod **Contract Configurator**, pour qu'elle apparaisse directement dans les contrats
de KSP. C'est une couche en plus, à écrire et tester avec ton install.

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

Avec le mod **kRPC.MechJeb** (copie `KRPC.MechJeb.dll` dans `GameData/kRPC`),
l'ingénieur peut piloter le vol pour toi : ascension guidée, exécution des manœuvres,
atterrissage. Règle de sécurité : **l'ingénieur propose, tu valides, puis ça s'exécute,
et il te rend compte** — rien ne touche ta fusée sans ton feu vert.

```
python bridge.py fly --propose "ascent 200 0"   # proposition : mise en orbite à 200 km, inclinaison 0° (rien n'est lancé)
python bridge.py fly --confirm                   # TON feu vert -> MechJeb exécute, puis compte-rendu
python bridge.py fly --cancel                    # annuler la proposition
python bridge.py fly --status                    # état du vol + proposition en attente
```

Actions : `ascent <km> <inclinaison>`, `exec_node` (manœuvres planifiées), `land`, `abort`.
À la proposition, l'ingénieur l'annonce en RP (« en attente de validation ») ; après ton
feu vert, il confirme et demande la prochaine étape. Sans kRPC.MechJeb, la commande le dit
et ne lance rien.

### Piloter en RP (à la voix)

Plus besoin des commandes : parle à ton **ingénieur** (ou à l'équipe de vol — Rafael,
Sofia, Yara, Dimitri) dans une scène RP. Si tu dis « préparez la mise en orbite à 180 km »,
il **propose** la manœuvre (outil `propose_flight`) et attend ; il ne lance rien. Quand tu
donnes ton feu vert (« go », « validez », « lancez »), il **confirme** (`confirm_flight`),
le pont exécute MechJeb pour de vrai, puis l'ingénieur te fait son **compte-rendu** et
propose la suite. C'est le centre de contrôle : l'équipe fait le travail, te rend compte,
et attend ta validation aux moments clés. (Nécessite le serveur + le mod kRPC.MechJeb ;
le mode `serve` du pont doit tourner pour exécuter les manœuvres validées.)

## Installer les mods KSP automatiquement (via CKAN)

Pas besoin d'installer les mods à la main : `setup_ksp.py` passe par **CKAN** (le
gestionnaire de mods de KSP, qui gère versions et dépendances).

1. Dans `config.ini`, renseigne `[ksp] ksp_root` (le dossier d'install KSP, celui qui
   contient `GameData/`). Si tu as déjà CKAN, tu peux donner `ckan_path`.
2. Lance :
   ```
   python setup_ksp.py            # installe kRPC + MechJeb2 via CKAN, puis kRPC.MechJeb
   python setup_ksp.py --check    # vérifie seulement ce qui est déjà en place
   ```

Le script installe **kRPC** et **MechJeb2** depuis CKAN. Pour **kRPC.MechJeb** (pas
toujours dans CKAN), il tente CKAN puis, en repli, télécharge la dernière release
GitHub et copie `KRPC.MechJeb.dll` dans `GameData/kRPC`. Si CKAN n'est pas installé, le
script te donne le lien officiel et fait quand même le repli GitHub. Ensuite : lance KSP,
« Start server » dans la fenêtre kRPC, puis `python bridge.py serve`.

## Contrats KSP natifs (Contract Configurator)

Les 55 quêtes DTK peuvent apparaître comme de **vrais contrats dans KSP**, via le mod
**Contract Configurator**. Le générateur crée un fichier de config prêt à l'emploi :

```
python contracts.py                 # écrit ksp-bridge/DTKContracts/DTKEnterprise.cfg
python contracts.py "<...>/GameData" # écrit directement dans ton GameData
```

Puis copie le dossier `DTKContracts/` dans le `GameData` de KSP (le mod Contract
Configurator doit être installé). Les contrats DTK forment un **groupe séparé** : ils
s'ajoutent à ceux de RP-1 sans les remplacer. Chaque contrat reprend le titre, la
description RP, les récompenses (fonds/réputation/science) et **chaîne les prérequis**
(un contrat ne s'ouvre qu'une fois les précédents validés).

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

C'est **KSP qui décide**. En mode `serve`, le pont lit l'état réel des contrats dans ta
sauvegarde : dès qu'un contrat DTK passe **« Completed »**, la quête correspondante est
**validée côté entreprise** (et débloque automatiquement la suite dans l'arbre des
quêtes) ; s'il passe **« Failed »**, l'échec est enregistré. À chaque fois, l'équipe réagit
en RP (félicitations et étape suivante, ou revers encaissé). Aucune progression inventée :
tout vient de ce qui se passe vraiment dans le jeu. (Nécessite les contrats natifs
installés — voir la section Contract Configurator.)

## Installer tous les mods d'un coup (le « pack »)

Deux façons, au choix :

- **Automatique (recommandé)** : lance `play.sh` / `play.bat`. Si `ksp_root` est
  renseigné dans `ksp-bridge/config.ini`, il installe via CKAN le pack complet
  (kRPC, MechJeb2, kRPC.MechJeb, Contract Configurator) **et** copie les 55 contrats
  DTK dans `GameData/DTKContracts/`. Déjà en place → il saute l'étape (rapide).
- **En un fichier** : ouvre CKAN → *File ▸ Install from .ckan…* et choisis
  `ksp-bridge/DTK-Enterprise.ckan`. Ce métapaquet tire tous les mods utiles, et rien
  d'autre. Les contrats DTK se copient ensuite avec `python setup_ksp.py` (ou le lanceur).

Pour réinstaller de force : `python setup_ksp.py --force`.
