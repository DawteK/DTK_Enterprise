# DTK Enterprise pour Windows

Une fenêtre (Electron), le serveur (`../server`), le pont KSP (`../ksp-bridge`, avec Python embarqué) et le mod déjà compilé. Rien d'autre à installer pour le joueur.

- **Données du joueur** : `%APPDATA%\DTK Enterprise\donnees` (clés, conversations, journaux). Les parties sont dans le stockage de la fenêtre. Ni une mise à jour ni une désinstallation n'y touchent.
- **Premier lancement** : `ancienne.js` cherche l'ancien dossier (play.bat) et en copie les données ; `/reprise` récupère les parties du navigateur.
- **Mod** : `server/modinstall.js` le copie dans GameData dès que KSP est fermé.

## Construire

GitHub Actions (`Application Windows`) construit l'installateur, l'installe et joue `build/essai.js` sur un vrai Windows à chaque envoi sur la branche. À la main, sous Windows :

```
npm --prefix app ci
npm --prefix app run python
npm --prefix app run dist
```

## Le mod compilé

`build/mod-ksp/DTKEnterprise.dll` est compilé depuis `mod/src`. Après un changement du mod, recompile-le (voir `mod/README.md`) et remplace la DLL et le `.version` ici, sinon l'application installe l'ancien.

## Publier une version

Change `version` dans `package.json`, puis joins à une version GitHub les trois fichiers de `dist` : l'installateur, son `.blockmap` et `latest.yml`. Les applications déjà installées se mettent à jour seules à la fermeture.
