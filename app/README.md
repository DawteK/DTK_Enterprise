# DTK Enterprise pour Windows

Une fenêtre (Electron), le serveur (`../server`), le pont KSP (`../ksp-bridge`, avec Python embarqué) et le mod déjà compilé. Rien d'autre à installer pour le joueur.

- **Données du joueur** : `%APPDATA%\DTK Enterprise\donnees` (clés, conversations, journaux). Les parties sont dans le stockage de la fenêtre. Ni une mise à jour ni une désinstallation n'y touchent.
- **Clés** : `cles.js` les chiffre avec Windows (`cles.bin`). Une clé écrite à la main dans `.env` y est déplacée au démarrage.
- **Premier lancement** : `ancienne.js` cherche l'ancien dossier (play.bat) et en copie les données ; `/reprise` récupère les parties du navigateur.
- **Mod** : `server/modinstall.js` le copie dans GameData dès que KSP est fermé.
- **Lancer KSP** : `server/lancement.js`. Un clic installe ce qui manque avec CKAN, règle kRPC et ouvre le jeu. Ensuite, KSP peut s'ouvrir avec DTK ; rien n'est jamais installé sans clic.

## Construire

GitHub Actions (`Application Windows`) construit l'installateur, l'installe et joue `build/essai.js` sur un vrai Windows à chaque envoi sur la branche. À la main, sous Windows :

```
npm --prefix app ci
npm --prefix app run python
npm --prefix app run dist
```

## Le mod compilé

`build/mod-ksp/DTKEnterprise.dll` est compilé depuis `mod/src`. Après chaque changement C#, lance `..\mod\build.ps1 -KspManaged "<KSP>\KSP_x64_Data\Managed"` depuis la racine du dépôt. Le script synchronise la DLL et écrit son manifeste de compilation. `build/python.js` vérifie le hash de la DLL, les sources et les deux fichiers `.version` avant tout packaging : un EXE ne peut donc plus embarquer silencieusement une DLL périmée.

## Fichiers vérifiés

Python (`build/python.sha512`), les bibliothèques du pont (`build/python-libs.txt`) et CKAN (`CKAN_SHA256` dans `server/modinstall.js`) sont acceptés seulement si leur empreinte est celle du dépôt. Change la version et l'empreinte ensemble. Les actions GitHub sont fixées par leur commit.

## Microsoft Store

`npm --prefix app run store` (sous Windows) construit le paquet MSIX décrit par `store.yml`. GitHub Actions (`Paquet Microsoft Store`) le construit et l'essaie à chaque envoi, sans rien envoyer au Store. Les mises à jour viennent alors du Store seulement.

## Publier une version d'essai

1. Change `version` dans `package.json` et `package-lock.json` (toujours plus grande que la précédente).
2. Écris ce qui change dans `build/nouveautes.md` : c'est ce que le joueur lit dans la fenêtre de mise à jour.
3. Envoie sur la branche avec `[publier]` dans le message. Si tous les essais passent, GitHub Actions crée la version, marquée « pre-release ».

Les applications installées (0.5.0 ou plus) la proposent au lancement ou depuis le menu, et l'installent en un clic (`maj.js`). Ne crée pas d'autre étiquette (tag) dans le dépôt : l'application prend la plus récente.
