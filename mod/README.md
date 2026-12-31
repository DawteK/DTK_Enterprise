# DTK Enterprise — mod natif KSP (v2)

Ce mod lève la seule vraie limite de DTK : avec kRPC, l'économie du jeu était en **lecture
seule**. Le mod natif, lui, **écrit** dans KSP — fonds, science, réputation — pour que les
actions confirmées par le directeur touchent vraiment la carrière.

> La secrétaire du site ne peut donc plus seulement *parler* de ton économie : via ce mod,
> une action validée peut réellement créditer tes fonds, ajouter de la science, etc.
> **Tout reste encadré** : plafonds par action, mode Carrière requis, journal, et rien ne
> s'exécute sans passage par le jeu.

---

## Ce que fait le mod (Phase 1 + 2 : lecture + écriture encadrée)

Au démarrage de KSP, le mod ouvre un petit serveur **local** `http://127.0.0.1:8900` :

| Appel | Effet dans KSP |
|-------|----------------|
| `GET /ping` | vérifie que le mod tourne |
| `GET /state` | lit l'état réel : `funds`, `science`, `reputation`, `vessels`, mode, sauvegarde |
| `GET /vessel` | lit la fusée ouverte au hangar ou en vol : pièces, masse, delta-v par étage affiché par KSP |
| `GET /parts` | lit les pièces utilisables en ce moment, d'après le jeu lui-même |
| `POST /funds` `{"delta": 25000, "reason": "..."}` | `Funding.Instance.AddFunds` (Carrière) |
| `POST /science` `{"delta": 12}` | `ResearchAndDevelopment.Instance.AddScience` |
| `POST /reputation` `{"delta": 3}` | `Reputation.Instance.AddReputation` (Carrière) |

Garde-fous intégrés : écoute **127.0.0.1 uniquement**, lecture en GET et écritures en POST,
corps de requête limité à **8 Kio**, refus des requêtes portant un en-tête `Origin`, écritures
faites sur le **thread principal Unity**, **plafonds** par action (`MAX_FUNDS`/`MAX_SCIENCE`/`MAX_REP`
dans `src/DTKEnterprise.cs`), et **journal** de chaque action (log KSP).

**Limite de sécurité :** cette API locale n'authentifie pas individuellement les processus Windows.
Le loopback et le refus de l'en-tête `Origin` réduisent l'exposition réseau et les appels depuis
un navigateur, mais un autre processus exécuté sous le même compte Windows peut encore tenter
de joindre le port local. Ne considère donc pas le port 8900 comme un canal authentifié.

Trois retouches, sans modifier de fichier du jeu : les missions DTK pas encore
débloquées sont cachées au Centre de contrôle, et avec Real Solar System « Kerbin » et « Mun » deviennent
« la Terre » et « la Lune » dans les textes (français et anglais). Une demande
DTK acceptée ne compte pas parmi les contrats actifs, limités à deux en début de carrière. Chacune laisse une ligne dans `KSP.log`.

---

## Compiler et synchroniser la DLL

La DLL doit être compilée contre les bibliothèques de **ton installation KSP**. Depuis la racine du dépôt, lance sous PowerShell :

```powershell
.\mod\build.ps1 -KspManaged "C:\Program Files (x86)\Steam\steamapps\common\Kerbal Space Program\KSP_x64_Data\Managed"
```

Le script :
- compile `mod/src/DTKEnterprise.cs` en .NET Framework 4.7.2 ;
- copie la DLL compilée dans `mod/GameData/DTKEnterprise` et `app/build/mod-ksp` ;
- vérifie que les deux DLL sont identiques et que les versions C# / `.version` concordent ;
- génère `app/build/mod-ksp/DTKEnterprise.build.json`, qui lie l'empreinte de la DLL au code source et au projet.

**Ne construis pas l'EXE après une modification C# tant que ce script n'a pas réussi.** Le packaging refuse désormais une DLL absente, périmée ou différente de celle compilée.


## Installer

Copie le dossier `mod/GameData/DTKEnterprise/` dans `<KSP>/GameData/`. Lance KSP, charge une
partie **Carrière**, puis vérifie :

```bash
python ksp-bridge/dtkmod.py
```

Tu dois voir « Mod natif détecté » + l'état réel. Dans les logs KSP, cherche
`[DTKEnterprise]`.

---

## Comment ça se branche au reste

```
Secrétaire (site)  →  propose ; une carte s'affiche, le directeur valide (bouton ou voix)
        ▼
Serveur Node (server/mod.js)  →  vérifie l'accord, puis POST /funds|/science|/reputation
        ▼
Mod natif (DTKEnterprise.dll dans KSP)  →  écrit RÉELLEMENT dans la partie
```

`play.bat` compile et copie le mod tout seul (KSP fermé, SDK .NET installé, `ksp_root` renseigné
dans `ksp-bridge/config.ini`). `ksp-bridge/dtkmod.py` reste un outil de test manuel.
Tests du serveur : `npm --prefix server test`.

Le mod **remplace à terme** le pont kRPC pour l'accès profond (il lit *et* écrit à la source).
Le serveur Node, le site et la secrétaire restent inchangés.

---

## Prochaines phases

- **Phase 3 — UI en jeu** : bouton toolbar + fenêtre résumé entreprise dans KSP.
- **Phase 4 — Distribution CKAN** : release GitHub versionnée (`DTKEnterprise.version` est
  déjà au format KSP-AVC) + soumission `netkan/DTKEnterprise.netkan` aux mainteneurs CKAN →
  installable en un clic.

Voir aussi `../MOD_PLAN.md` pour le plan d'ensemble.
