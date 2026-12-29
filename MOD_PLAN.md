# DTK Enterprise — Plan du mod natif KSP (v2)

> **État : le socle existe déjà** sous `mod/` — mod C# buildable (lecture + écriture encadrée
> des fonds/science/réputation via un serveur local `127.0.0.1:8900`), `DTKEnterprise.csproj`,
> fichier de version KSP-AVC, NetKAN, et le client Python `ksp-bridge/dtkmod.py`. Voir
> `mod/README.md` pour compiler/installer. Les phases ci-dessous restent la feuille de route.


Objectif : transformer le pont actuel (web + Python + kRPC, **lecture seule** de l'économie)
en un **vrai mod KSP en C#**, distribuable **via CKAN**, avec **accès complet** au jeu
(lecture *et* écriture), tout en gardant le site web « entreprise » tel qu'il est.

> Contrainte de fabrication, à garder en tête : un mod KSP se compile contre les DLL de
> l'install KSP (Assembly-CSharp.dll, UnityEngine*.dll). On écrit le code ici, **tu le compiles
> et le testes chez toi**, et on itère. C'est le seul chemin fiable.

---

## 1. Ce que le mod débloque (vs kRPC aujourd'hui)

| Aujourd'hui (kRPC) | Avec le mod natif |
|--------------------|-------------------|
| Fonds/science/réputation **lecture seule** | **Lecture + écriture** (`Funding.Instance.AddFunds`, `ResearchAndDevelopment.Instance.AddScience`, `Reputation.Instance.AddReputation`) |
| Données de vol/vaisseaux en lecture | Idem + **événements**, **contrats**, **spawn**, hooks de jeu |
| Pas d'UI en jeu | **Bouton toolbar + fenêtre** dans KSP |
| Install : KSP + CKAN + Node + Python + config | Install mod **en un clic via CKAN** (le site reste à part) |

---

## 2. Architecture visée

```
KSP (jeu)
  └── DTKEnterprise.dll  (mod C#)
        ├── DTKAddon       cycle de vie (KSPAddon), toolbar, boucle
        ├── DTKReader      lit l'état réel (fonds, science, réputation, flotte, contrats, crew)
        ├── DTKActions     ÉCRIT dans le jeu (revenus d'entreprise -> AddFunds, etc.)
        ├── DTKLink        parle au serveur DTK en HTTP local (push état / reçoit actions)
        └── DTKContracts   contrats DTK natifs (déjà prototypés via Contract Configurator)
                 │  HTTP localhost:8787
                 ▼
     server/ (Node)  ← inchangé : garde l'état, l'IA (RP), la voix
                 │
                 ▼
         Page web « entreprise » ← inchangée
```

Le mod **remplace le pont Python** pour l'accès profond : il lit ET écrit à la source.
Le serveur Node et le site restent identiques (même API `/api/ksp`, `/api/rp`, `/api/tts`, `/api/stt`).

---

## 3. Boucle de jeu concrète que ça permet

- **Revenus d'entreprise réels** : un satellite réellement en orbite génère un revenu mensuel qui
  **crédite vraiment tes fonds KSP** (plus une estimation fictive — un vrai flux).
- **Contrats DTK natifs** qui paient en fonds/science/réputation à la réussite.
- **Décisions depuis le site** qui ont un effet réel et mesuré en jeu (encadré, pour ne pas casser
  l'équilibre : plafonds, cohérence avec la réputation, etc.).
- **UI en jeu** : un bouton « DTK » ouvre un résumé entreprise sans quitter KSP.

---

## 4. Squelette technique (fichiers à créer)

```
DTK-Mod/
├── src/
│   ├── DTKAddon.cs        [KSPAddon(Flight|SpaceCenter, once=false)]
│   ├── DTKReader.cs       Funding.Instance.Funds, ResearchAndDevelopment, Reputation, FlightGlobals
│   ├── DTKActions.cs      AddFunds/AddScience/AddReputation (avec garde-fous)
│   ├── DTKLink.cs         UnityWebRequest -> http://localhost:8787/api/ksp (+ polling actions)
│   └── DTKSettings.cs     lecture d'un .cfg (URL serveur, plafonds)
├── GameData/DTKEnterprise/
│   ├── DTKEnterprise.dll  (sortie de compilation)
│   └── DTKEnterprise.version  (pour le mod « MiniAVC » / CKAN)
├── DTK-Mod.csproj         références: Assembly-CSharp, Assembly-CSharp-firstpass, UnityEngine.*
└── netkan/DTKEnterprise.netkan   métadonnées pour la soumission CKAN
```

Build : `dotnet build` ou MSBuild/Mono, en pointant les références vers
`<KSP>/KSP_x64_Data/Managed/`. Sortie → `GameData/DTKEnterprise/DTKEnterprise.dll`.

---

## 5. Feuille de route par phases (chacune testable en jeu)

1. **Phase 1 — Parité en lecture** : le mod lit l'état et le pousse au serveur (remplace le pont
   Python). Objectif : le HUD marche exactement comme aujourd'hui, mais via le mod.
2. **Phase 2 — Écriture encadrée** : revenus d'entreprise → `AddFunds` réels, avec plafonds et
   journal. C'est la phase qui lève la limite « lecture seule ».
3. **Phase 3 — UI en jeu** : bouton toolbar + fenêtre résumé.
4. **Phase 4 — Distribution CKAN** : release GitHub versionnée + soumission NetKAN aux
   mainteneurs CKAN → installable en un clic par tout le monde.

À chaque phase : tu compiles, tu testes en jeu, on corrige, on valide, on passe à la suite.

---

## 6. Ce qu'il te faudra côté machine (à préparer)

- Le **.NET SDK** (ou Mono/MSBuild) pour compiler.
- Le chemin de `<KSP>/KSP_x64_Data/Managed/` (les DLL de référence).
- De quoi tester : une partie KSP de test, et quelques minutes par itération.

Quand tu es prêt et reposé, on attaque la **Phase 1** : j'écris les premiers fichiers C# + le
`.csproj`, tu compiles, et on fait tourner la première brique.
