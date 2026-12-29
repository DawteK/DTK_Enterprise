"use strict";
// Dossier des données du joueur (clés, parties, conversations). Avec play.bat : ce dossier-ci.
// L'application Windows en donne un autre, qu'une mise à jour ou une désinstallation ne touche pas.
module.exports = { DATA: process.env.DTK_DATA_DIR || __dirname };
