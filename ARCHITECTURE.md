# DTK Enterprise — Architecture & modèle de données

Ce document explique **comment le projet est construit**, **d'où vient chaque information**
(réel KSP, calculé, ou RP), et **comment l'installer et y jouer**. Objectif : que le projet
soit concret, cohérent, et accessible à n'importe qui depuis GitHub.

---

## 1. Deux mondes reliés, jamais confondus

- **KSP (le jeu spatial)** : Kerbal Space Program + ses mods. Il tourne seul et produit des
  fichiers (ta sauvegarde `persistent.sfs`) et un flux temps réel (kRPC). C'est la **réalité**.
- **DTK Enterprise (l'appli web)** : une couche de gestion/RP posée **par-dessus**, qui **lit**
  KSP et l'affiche comme ton entreprise spatiale. Elle ne peut pas casser KSP.

Le site **lit** KSP. Il ne modifie ton économie qu'avec ton accord, via le mod natif (voir §4).

---

## 2. Les trois origines de données (badges du HUD)

Chaque chiffre du HUD porte une étiquette qui dit d'où il vient. Rien n'est ambigu.

| Badge | Sens | Exemples |
|-------|------|----------|
| **KSP** (vert) | **Réel**, lu depuis ta partie, **lecture seule** | Trésorerie (fonds √), science, réputation, vaisseaux, en orbite, satellites, employés (Kerbals) |
| **calc** (bleu) | **Calculé** à partir du réel, avec une règle transparente | Revenus réseau (fonction des satellites réels en orbite) |
| **RP** (ambre) | **Couche entreprise/jeu**, ne vient pas de KSP | Moral équipe, sécurité, fortune personnelle, trame narrative |

Règle d'or : **si une donnée existe dans KSP, on affiche la vraie.** Sinon, c'est du RP, et
c'est badgé comme tel. Pas de chiffre inventé présenté comme réel.

---

## 3. Flux de données

```
KSP ──persistent.sfs──┐
     └──kRPC (direct)──┤
                       ▼
          ksp-bridge/ (Python)   lit la sauvegarde + le temps réel, suit les contrats
                       │          (auto-détecte ta partie active depuis ksp_root)
                       ▼
          server/ (Node)         garde l'état (/api/ksp), parle à l'IA (RP), TTS
                       │
                       ▼
          Page web (index.html + js/)   HUD : panneau « KSP en direct » + entreprise
```

- **Lecture** : `ksp-bridge/save.py` (fonds, science, réputation, vaisseaux, crew, contrats),
  `live.py` (vol en direct via kRPC, tous les vaisseaux, carte), `craft.py` (fusée en cours).
- **Le calcul des fusées** se fait à la demande : l'IA appelle `simuler_fusee` (`server/simulation.js`), le serveur
  interroge le pont sur un port local tiré au démarrage, `etude.py` reconnaît les pièces et `simulateur.py` calcule
  masse, delta-v, poussée et altitude. L'IA explique, elle ne calcule jamais.
- **Le pont pousse l'état à chaque tour** (~6 s) vers `server/ /api/ksp`, pour que le HUD reste
  « en direct » même quand rien ne bouge.
- **Le serveur préserve la dernière flotte connue** quand une notification arrive à vide.
- **Le front** (`js/ksp.js`) interroge `/api/ksp` toutes les 4 s, affiche la flotte réelle et
  étiquette l'origine de chaque donnée. Hors-ligne, la simulation interne prend le relais.

---

## 4. Ce qui est lecture seule vs pilotable

- **Économie (fonds/science/réputation)** → **modifiable avec ton accord**, si le mod natif
  (`mod/`) est installé. La secrétaire propose, une carte montre le total avant et après, et rien
  ne s'applique sans « Valider » ou un oui à la voix. Le serveur vérifie lui-même cet accord,
  plafonne le montant et n'applique une proposition qu'une seule fois (`server/mod.js`).
  Sans le mod, ces données restent en lecture seule.
- **Pilotage (lancer, étager, manœuvrer)** → **pilotable** depuis le site via kRPC (+ MechJeb,
  optionnel). C'est la seule chose que le site peut faire *dans* le jeu, et toujours avec ta
  validation (l'ingénieur propose, tu confirmes).
- **Micro (voix → texte)** → **universel** : le navigateur enregistre l'audio, le serveur le
  transcrit via OpenAI Whisper. Marche dans Firefox, Chrome et Safari (la reconnaissance vocale
  intégrée aux navigateurs, elle, n'existe que dans Chrome ; on ne dépend donc pas d'elle).

---

## 5. Les contrats

La carrière du jeu est la seule progression. DTK montre les contrats que le Centre de contrôle propose
ou suit en ce moment, avec leurs étapes, lus en direct par kRPC (`ksp-bridge/live.py`). Il n'annonce
jamais la suite. KSP fermé, il garde la dernière liste vue.

Les missions DTK sont **à côté et facultatives**, comme des demandes d'investisseurs et de clients : des contrats Contract Configurator
(`ksp-bridge/contracts.py` → `GameData/DTKContracts/DTKEnterprise.cfg`), trois au plus à la fois,
proposés selon ses vols, ses pièces et son pas de tir, sans avance ni pénalité. Aucun contrat d'origine n'est modifié.

Le mod (`mod/`) cache au Centre de contrôle les missions DTK pas encore débloquées, et remplace
« Kerbin » et « Mun » par « la Terre » et « la Lune » dans les textes du jeu avec Real Solar System.

---

## 6. Installer & jouer (pour n'importe qui)

**Prérequis** : KSP (1.8–1.12), [CKAN](https://github.com/KSP-CKAN/CKAN/releases),
[Node.js](https://nodejs.org) 18+, [Python](https://python.org) 3.

1. **Récupérer le projet** : `git clone https://github.com/DawteK/DTK_Enterprise.git`
2. **Mods KSP** (via CKAN) : **kRPC**, **MechJeb 2**, **Contract Configurator**.
   *Ne pas installer KRPC MechJeb* (ancien mod, en conflit avec kRPC 0.9, qui le contient déjà). Ou ouvrir `ksp-bridge/DTK-Enterprise.ckan` dans CKAN.
3. **Clé API** : copier `server/.env.example` en `server/.env`, y coller sa propre clé
   Anthropic (chaque joueur la sienne). Optionnel : le HUD marche sans.
4. **Dossier KSP** : dans `ksp-bridge/config.ini`, renseigner `ksp_root` (le dossier qui
   contient `GameData`). Le pont détecte seul la partie active.
5. **Lancer** : `play.bat` (Windows) / `play.sh` — installe/vérifie les mods, copie les
   contrats DTK, démarre serveur + pont, ouvre le jeu sur http://localhost:8787.
6. **Dans KSP** : charger sa partie. kRPC démarre tout seul.

Le serveur n'écoute que la machine locale (127.0.0.1) : rien n'est exposé sur le réseau.

---

## 7. Idées pour rendre l'expérience satisfaisante (roadmap)

- **Revenus d'entreprise calculés** du réel : chaque satellite réel en orbite rapporte, chaque
  contrat réussi paie — une vraie P&L mensuelle dérivée de KSP (badge `calc`).
- **Objectifs clairs** : une « prochaine étape » lisible (le premier vol, la première orbite…)
  pour ne jamais se sentir perdu.
- **Carte orbitale fidèle** : le dessin du réseau reflète les vrais vaisseaux en orbite.
- **Mode « démo »** jouable sans KSP (simulation interne), pour découvrir avant d'installer.
- **Un seul paquet** à terme : KSP + le pack de mods + le site, installable d'un geste.
