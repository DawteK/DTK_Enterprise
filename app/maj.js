"use strict";
/*
 Mise à jour depuis les versions d'essai publiées sur GitHub (dépôt public).
 L'application recherche automatiquement au lancement puis toutes les six heures. Si une version est publiée, elle la télécharge automatiquement, vérifie son empreinte SHA-512, puis l'installe à la fermeture de l'application.
 L'installateur est vérifié (empreinte SHA-512) avant d'être lancé. Les données du joueur sont ailleurs : elles restent.
*/
const SOON = 6 * 60 * 60 * 1000;
const lines = n => (Array.isArray(n) ? n.map(x => x.note).join("\n") : String(n || "")).replace(/<[^>]+>/g, "\n").split("\n").map(s => s.replace(/^\s*[-*#]+\s*/, "").trim()).filter(Boolean).slice(0, 12);

function start({ version, feed, log, tell }) {
  let s = { version, etat: "repos", nouvelle: "", notes: [], pct: 0, erreur: "" };
  const set = p => { s = Object.assign({}, s, p); tell(s); };
  tell(s);
  const { autoUpdater: u } = require("electron-updater");
  u.logger = null; u.autoDownload = true; u.autoInstallOnAppQuit = true; u.allowPrerelease = true; u.allowDowngrade = false;
  if (feed) u.setFeedURL({ provider: "generic", url: feed });
  u.on("update-available", i => set({ etat: "dispo", nouvelle: i.version, notes: lines(i.releaseNotes), erreur: "" }));
  u.on("update-not-available", () => set({ etat: "a-jour", nouvelle: "", notes: [], erreur: "" }));
  u.on("download-progress", p => set({ etat: "telecharge", pct: Math.round(p.percent) }));
  u.on("update-downloaded", () => { set({ etat: "prete", pct: 100, erreur: "" }); });
  const failed = e => { log(new Date().toISOString() + " " + String((e && e.stack) || e).slice(0, 1500) + "\n"); if (["dispo", "telecharge"].includes(s.etat)) set({ etat: "erreur", erreur: "Le téléchargement ou la vérification de la mise à jour a échoué. La version actuelle reste intacte ; tu peux réessayer." }); };
  u.on("error", failed);
  const busy = () => ["cherche", "dispo", "telecharge", "prete", "installe"].includes(s.etat);
  // quiet : recherche automatique, un échec (pas d'internet, rien de publié) ne dérange personne.
  async function check(quiet) {
    if (busy()) return;
    const before = s; if (!quiet) set({ etat: "cherche", erreur: "" });
    try { await u.checkForUpdates(); }
    catch (e) {
      if (quiet) return set(before);
      const none = /ERR_UPDATER_(NO_PUBLISHED|CHANNEL_FILE)/.test((e && e.code) || "") || /No published versions/i.test(String(e && e.message));
      set(none ? { etat: "a-jour" } : { etat: "erreur", erreur: "Impossible de chercher une mise à jour. Vérifie ta connexion internet, puis réessaie." });
    }
  }
  async function install() {
    if (s.etat === "prete") {
      set({ etat: "installe" });
      setTimeout(() => u.quitAndInstall(true, true), 300);
      return;
    }
    if (s.etat !== "erreur" || !s.nouvelle) return;
    set({ etat: "telecharge", pct: 0, erreur: "" });
    try { await u.downloadUpdate(); }
    catch (e) { set({ etat: "erreur", erreur: "Le téléchargement ou la vérification n'a pas abouti. La version actuelle reste intacte ; tu peux réessayer." }); }
  }
  check(true);
  setInterval(() => { if (s.etat !== "dispo") check(true); }, SOON).unref();
  return { on: a => a === "chercher" ? check(false) : a === "installer" ? install() : null, resend: () => tell(s) };
}
module.exports = { start, lines };
