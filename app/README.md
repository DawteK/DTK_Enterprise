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

## Tester une mise à jour avant publication

Chaque pull request destinée à `claude/application-windows` déclenche maintenant le workflow Windows complet, sans publier de version et sans remplacer la version publique.

Après la réussite du workflow, télécharge le fichier `DTK-Test-<SHA>.exe` depuis **GitHub → Pull requests → la PR → Checks → Application Windows → Summary → Artifacts**. Le SHA dans le nom correspond exactement au commit testé. Le fichier est conservé 30 jours.

Avant un essai sur ton ordinateur habituel, ferme DTK et KSP, puis copie le dossier complet :
`%APPDATA%\DTK Enterprise`.
Il contient les données persistantes de DTK et le stockage local de sa fenêtre. L'installation d'essai remplace les fichiers de l'application, mais réutilise ce profil ; garde cette copie pour pouvoir revenir à l'état précédent. En cas de retour arrière : réinstalle le dernier installateur validé, puis restaure le dossier sauvegardé pendant que DTK est fermé. Pour tester des actions qui modifient une carrière, utilise aussi une copie de ta sauvegarde KSP.

Après installation, démarre KSP et DTK sur la même sauvegarde, puis exécute le contrôle réel en lecture seule décrit dans [ESSAI_KSP_REEL.md](build/ESSAI_KSP_REEL.md). Ce contrôle local n'est pas remplacé par les tests synthétiques de GitHub Actions.

Une PR ne crée jamais de préversion publique. La publication reste réservée à un envoi volontaire sur la branche de travail avec `[publier]`, et uniquement après succès du workflow.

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
