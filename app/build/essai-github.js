"use strict";
/* La page publique des versions répond-elle comme l'application l'attend ? Une version ancienne doit voir la dernière, la dernière ne rien voir.
   electron build/essai-github.js   (sans rien installer ni télécharger d'autre que la description) */
const { app } = require("electron"), os = require("os"), fs = require("fs"), path = require("path");
app.whenReady().then(async () => {
  const { NsisUpdater } = require("electron-updater"), { ElectronHttpExecutor } = require("electron-updater/out/electronHttpExecutor");
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "maj-"));
  async function voit(version) {
    const u = new NsisUpdater({ provider: "github", owner: "DawteK", repo: "DTK_Enterprise" }, { version, name: "essai", isPackaged: true, appUpdateConfigPath: "", userDataPath: tmp, baseCachePath: tmp, whenReady: () => Promise.resolve(), relaunch() {}, quit() {}, onQuit() {} });
    u.httpExecutor = new ElectronHttpExecutor(() => {}); u.setFeedURL({ provider: "github", owner: "DawteK", repo: "DTK_Enterprise" }); u.logger = null; u.autoDownload = false; u.allowPrerelease = true;
    let r = ""; u.on("error", () => {}); u.on("update-available", i => { r = i.version; });
    await u.checkForUpdates(); return r;
  }
  let code = 0;
  try {
    const derniere = await voit("0.0.1"), apres = await voit(derniere || "0.0.1");
    console.log("depuis 0.0.1 :", derniere || "rien", "| depuis " + derniere + " :", apres || "rien");
    if (!derniere || apres) code = 1; else console.log("VERSIONS PUBLIQUES LISIBLES");
  } catch (e) { console.log("ÉCHEC", e.message); code = 1; }
  app.exit(code);
});
