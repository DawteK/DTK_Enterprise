# Sécurité et confidentialité

DTK Enterprise est un projet personnel, gratuit, au code public. Cette page dit ce que l'application fait sur ton ordinateur, ce qu'elle envoie, et comment vérifier le fichier que tu installes.

## Pourquoi Windows affiche une alerte

Windows se méfie d'un programme sans signature reconnue et peu téléchargé. DTK n'a pas encore cette signature. L'alerte dit que Windows ne connaît pas l'auteur, pas qu'il a trouvé un virus.

- **« Windows a protégé votre ordinateur »** (SmartScreen) : « Informations complémentaires », puis « Exécuter quand même ».
- **Contrôle intelligent des applications** (Windows 11) : il bloque sans proposer d'exception. Ne le désactive pas juste pour DTK : attends une version signée.
- **Un nom de virus s'affiche** : n'installe pas et signale-le (voir plus bas).

## Vérifier l'installateur

Télécharge DTK seulement depuis la [page des versions](https://github.com/DawteK/DTK_Enterprise/releases). À partir de la version 0.5.3 :

- L'empreinte SHA-256 est écrite sous chaque version. Dans PowerShell, `Get-FileHash .\Installer-DTK-Enterprise.exe` doit donner la même.
- GitHub signe une preuve que le fichier a été construit depuis ce code. Avec [GitHub CLI](https://cli.github.com) : `gh attestation verify Installer-DTK-Enterprise.exe --repo DawteK/DTK_Enterprise`.
- Chaque version est installée, essayée et analysée par Microsoft Defender sur un Windows neuf avant d'être publiée. Le [journal](https://github.com/DawteK/DTK_Enterprise/actions) est public.

## Ce qui part sur internet

Il n'y a ni publicité, ni mesure d'audience, ni serveur DTK. Avec tes propres clés et comptes :

| Vers | Quoi | Quand |
|---|---|---|
| Anthropic (Claude) | Tes messages, le nom de ton directeur et de ton entreprise, l'état de ta partie KSP | Quand un personnage répond, y compris quand il prend la parole de lui-même |
| OpenAI | Le son de ton micro et les textes à lire | Si tu as ajouté une clé OpenAI |
| ElevenLabs | Les textes à lire | Seulement si tu l'as choisi dans le fichier de réglages |
| GitHub | Une demande de nouvelle version ; tes parties, dans un Gist non listé | Au lancement et toutes les six heures ; les parties seulement si tu connectes GitHub |
| GitHub, dépôt privé de l'auteur | Le rapport de dépannage : versions, état de KSP, du mod et du micro, dernières erreurs. Ni clé, ni conversation, ni nom de partie | Seulement si tu l'as activé dans Menu, « Rapport ». Réservé pour l'instant à l'auteur |
| CKAN et les sites des mods | Le téléchargement des mods KSP manquants | Quand tu cliques sur « Installer et lancer » |

Un Gist non listé n'apparaît nulle part, mais toute personne qui a son adresse peut le lire.

## Ce qui reste sur ton ordinateur

- Tout est dans `%APPDATA%\DTK Enterprise`. Tes clés y sont chiffrées par Windows et ne se lisent que depuis ta session.
- Avec l'ancienne version (`play.bat`), les clés restent en clair dans `server/.env`. Ce fichier n'est pas effacé quand l'application le reprend : supprime-le quand tu n'utilises plus `play.bat`.
- DTK écrit dans le dossier de KSP seulement son mod et ses contrats, plus les mods que tu demandes. Un changement dans ta partie (fonds, science, réputation, pilotage) attend toujours ton accord.
- Le serveur de DTK n'écoute que ton ordinateur. Il est injoignable depuis ton réseau ou internet.
- La désinstallation garde tes parties et tes clés. Pour tout effacer, supprime ensuite le dossier `%APPDATA%\DTK Enterprise`.

Limite à connaître : un logiciel malveillant déjà installé dans ta session Windows peut lire ce que tu peux lire. Aucune application ordinaire n'en protège.

## Signaler un problème

Ouvre une [discussion sur GitHub](https://github.com/DawteK/DTK_Enterprise/issues) sans y mettre de clé ni de détail dangereux, et demande à l'auteur un contact privé. Si une clé a été vue par quelqu'un, supprime-la tout de suite chez [Anthropic](https://console.anthropic.com/settings/keys) ou [OpenAI](https://platform.openai.com/api-keys).
