# Validation sur le vrai KSP

## Pourquoi deux niveaux de tests ?

Le workflow GitHub Actions tourne sur une machine Windows jetable (`windows-latest`). Cette machine ne possède ni ton installation Steam/GOG de KSP, ni tes mods personnels, ni tes sauvegardes privées. Les tests du workflow utilisent donc volontairement un KSP synthétique pour vérifier les régressions, l'installation, la migration et le mécanisme de mise à jour.

**Ils ne remplacent pas le test d'acceptation sur le vrai jeu.** Celui-ci se lance sur ton PC, là où se trouvent ton KSP et tes données.

## Test réel, en lecture seule

Le script `essai-ksp-reel.ps1` vérifie l'installation DTK ouverte contre le processus `KSP_x64.exe` réellement lancé et la sauvegarde réellement sélectionnée dans DTK.

Il contrôle notamment :

- le chemin du processus KSP par rapport au dossier de jeu configuré dans DTK ;
- la présence de la sauvegarde réelle et la lecture de son `persistent.sfs` ;
- la remontée des données du pont Python ;
- la télémétrie en direct fournie par kRPC ;
- la réponse du mod DTK natif et la correspondance de sa version ;
- l'égalité SHA-256 entre la DLL livrée avec DTK et celle présente dans le vrai `GameData` ;
- la correspondance entre la sauvegarde suivie par DTK et celle ouverte dans le jeu.

Le script ne lance pas KSP, n'installe aucun mod, n'appelle aucune API d'écriture et ne modifie ni sauvegarde ni configuration. Il n'envoie aucune donnée de jeu à GitHub.

## Procédure

1. Lance DTK Enterprise 0.10.0.
2. Lance ton installation habituelle de Kerbal Space Program.
3. Charge la sauvegarde que tu veux tester.
4. Vérifie que DTK suit exactement cette même sauvegarde.
5. Depuis le dépôt local, exécute PowerShell :

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File ".\app\build\essai-ksp-reel.ps1" -KspRoot "C:\Program Files (x86)\Steam\steamapps\common\Kerbal Space Program"
```

Le nom de sauvegarde est repris automatiquement depuis la sélection actuelle de DTK : il n'est donc pas nécessaire de passer `-SaveName`. Pour imposer un nom explicitement, ajoute `-SaveName "DTK_Enterprise"` en le remplaçant par le nom exact du dossier sous `KSP\saves`. Le paramètre `-KspRoot` peut aussi être omis si le chemin est déjà renseigné dans DTK. Pour un chemin de données DTK personnalisé, ajoute `-DataDirectory "CHEMIN\VERS\donnees"`.

Le test exige que le mod DTK et kRPC soient réellement chargés dans KSP. Si le mod DTK vient d'être mis à jour, ferme KSP, laisse DTK synchroniser la DLL, puis relance le jeu et la sauvegarde avant de lancer le script.

## Interprétation

- **VALIDATION REELLE REUSSIE** : DTK lit la vraie sauvegarde, le pont communique avec le jeu et le mod natif répond avec la bonne DLL.
- **kRPC indisponible** : la télémétrie réelle ne peut pas être certifiée ; vérifie que le mod kRPC est installé et activé dans cette installation KSP.
- **Mod DTK non prêt / SHA-256 différent** : ferme KSP, ouvre DTK pour synchroniser le mod, puis relance KSP.
- **Sauvegarde différente** : sélectionne dans DTK la même sauvegarde que celle chargée dans le jeu.

Le test ne doit être déclaré réussi que si ce script passe sur ton installation réelle. Le succès du workflow GitHub Actions seul ne prouve pas le fonctionnement sur ton ordinateur.
