"use strict";
/*
 DTK Enterprise pour Windows : une fenêtre, le serveur (Node est dans Electron) et le pont KSP (Python embarqué).
 - Les données du joueur vont dans %APPDATA%\DTK Enterprise\donnees : ni une mise à jour ni une désinstallation n'y touchent.
 - La fenêtre garde l'adresse http://localhost:8787 : c'est elle qui permet de reprendre les parties du navigateur.
*/
const { app, BrowserWindow, Menu, dialog, safeStorage, session, shell, utilityProcess } = require("electron");
const { spawn } = require("child_process");
const crypto = require("crypto");
const fs = require("fs");
const net = require("net");
const path = require("path");
const ancienne = require("./ancienne");
const { vault } = require("./cles");

const ROOT = app.isPackaged ? app.getAppPath() : path.join(__dirname, "..");     // page et serveur
const RES = app.isPackaged ? process.resourcesPath : path.join(__dirname, "build", "ressources"); // Python, pont, mod
const DATA = process.env.DTK_DATA_DIR || path.join(app.getPath("userData"), "donnees");
const PORT = 8787, URL_APP = "http://localhost:" + PORT;                         // fixe : les parties sont rangées sous cette adresse
const TEST = !!process.env.DTK_TEST;                                             // essais automatiques : aucune question posée

const PONT = crypto.randomUUID();                                                // mot de passe du jour entre le pont KSP et le serveur

let win = null, maj = null, server = null, bridge = null, quitting = false, cles = null;
const logFile = n => path.join(DATA, "journaux", n + ".log");
function log(name, d) { try { fs.appendFileSync(logFile(name), d); } catch (e) {} }

function childEnv(extra) {
  const env = Object.assign({}, process.env, { DTK_APP: "1", DTK_DATA_DIR: DATA, DTK_CHOICE_FILE: path.join(DATA, "ksp_choice.json"), DTK_CONFIG_FILE: path.join(DATA, "config.ini"), DTK_ENV_FILE: path.join(DATA, ".env"), PORT: String(PORT), DTK_SERVER: "http://127.0.0.1:" + PORT, DTK_PONT: PONT }, extra);
  delete env.PYTHONHOME; delete env.PYTHONPATH; // un autre Python installé ne doit pas se mêler au nôtre
  return env;
}

function startServer(reprise, first) {
  return new Promise((ok, ko) => {
    server = utilityProcess.fork(path.join(ROOT, "server", "server.js"), [], { stdio: "pipe", serviceName: "DTK serveur", env: childEnv(Object.assign({ DTK_MOD_DIR: path.join(RES, "mod-ksp"), UV_THREADPOOL_SIZE: "12", DTK_REPRISE: reprise ? "1" : "", DTK_LANCER: first ? "1" : "", DTK_CLES: cles ? "1" : "" }, cles && cles.read())) });
    server.stdout.on("data", d => log("serveur", d)); server.stderr.on("data", d => log("serveur", d));
    server.on("message", m => { if (m === "ready") { ok(); if (maj) maj.resend(); } else if (m && m.maj && maj) maj.on(m.maj); else if (m && m.cles) saveKeys(m); });
    server.on("exit", code => {
      log("serveur", "[arrêt " + code + "]\n"); ko(new Error("le serveur s'est arrêté (" + code + ")"));
      if (!quitting && win) setTimeout(() => quitting || startServer(false).catch(() => {}), 2000);
    });
  });
}

// Une clé collée dans les Réglages : le serveur l'a essayée, c'est ici qu'elle est chiffrée.
function saveKeys(m) {
  let error = "";
  try { cles.save(m.cles); } catch (e) { error = String(e && e.message); log("serveur", "[clé non enregistrée : " + error + "]\n"); }
  try { server.postMessage({ clesFait: m.id, error }); } catch (e) {}
}

function startBridge() {
  const py = process.platform === "win32" ? path.join(RES, "python", "python.exe") : "python3";
  const dir = app.isPackaged ? path.join(RES, "ksp-bridge") : path.join(ROOT, "ksp-bridge");
  // windowsHide : aucune console, ni pour lui ni pour ce qu'il lance. stdin ouvert : il s'arrête avec nous.
  bridge = spawn(py, ["-s", "-u", "-X", "utf8", "-X", "pycache_prefix=" + path.join(DATA, "pycache"), path.join(dir, "bridge.py"), "serve", "--config", path.join(DATA, "config.ini")],
    { cwd: DATA, env: childEnv(), windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  bridge.stdin.on("error", () => {});
  bridge.stdout.on("data", d => log("pont", d)); bridge.stderr.on("data", d => log("pont", d));
  bridge.on("error", e => log("pont", "[" + e.message + "]\n"));
  bridge.on("close", c => { log("pont", "[arrêt " + c + "]\n"); if (!quitting) setTimeout(() => quitting || startBridge(), 5000); });
}
function stopAll() {
  quitting = true;
  try { bridge && bridge.kill(); } catch (e) {}
  try { server && server.kill(); } catch (e) {}
}

const portFree = () => new Promise(r => { const s = net.createServer(); s.once("error", () => r(false)); s.listen(PORT, "127.0.0.1", () => s.close(() => r(true))); });

// Pendant un essai automatique, personne ne peut fermer une boîte : le message va au journal de l'essai.
const blocked = msg => TEST ? console.error("BLOQUÉ : " + msg) : dialog.showErrorBox("DTK Enterprise", msg);

// L'ancienne version (play.bat) occupe la même adresse : on l'arrête, avec l'accord du joueur.
async function freePort() {
  if (await portFree()) return true;
  const old = await fetch(URL_APP + "/api/status", { signal: AbortSignal.timeout(4000) }).then(r => r.json()).then(j => j.server === true).catch(() => false);
  if (!old) { blocked("Un autre programme utilise déjà l'adresse dont DTK a besoin (port " + PORT + "). Ferme-le ou redémarre Windows, puis relance DTK."); return false; }
  const r = TEST ? 0 : dialog.showMessageBoxSync({ type: "question", title: "DTK Enterprise", message: "L'ancienne version de DTK tourne encore.", detail: "Il faut l'arrêter pour ouvrir l'application. Rien n'est perdu.", buttons: ["L'arrêter et continuer", "Annuler"], cancelId: 1, noLink: true });
  if (r !== 0) return false;
  await ancienne.stop();
  for (let i = 0; i < 20; i++) { if (await portFree()) return true; await new Promise(x => setTimeout(x, 250)); }
  blocked("L'ancienne version ne s'arrête pas. Redémarre Windows, puis relance DTK.");
  return false;
}

// Premier lancement : proposer de reprendre clés, conversations et réglages de l'ancien dossier.
async function firstRun() {
  const mark = path.join(DATA, "premier-lancement.json");
  if (fs.existsSync(mark)) return false;
  const found = process.env.DTK_ANCIEN ? [process.env.DTK_ANCIEN] : TEST ? [] : await ancienne.find();
  let from = "";
  if (found.length) {
    const r = TEST ? 0 : dialog.showMessageBoxSync({ type: "question", title: "DTK Enterprise", message: "Reprendre ce que tu avais déjà ?", detail: "J'ai trouvé ton ancienne version de DTK ici :\n" + found[0] + "\n\nJe copie tes clés, tes conversations et tes réglages. Ensuite, ton navigateur s'ouvre un instant pour me donner tes parties. L'ancien dossier n'est pas modifié.", buttons: ["Tout reprendre", "Commencer à neuf"], cancelId: 1, noLink: true });
    if (r === 0) { ancienne.copy(found[0], DATA); from = found[0]; }
  }
  fs.writeFileSync(mark, JSON.stringify({ le: new Date().toISOString(), repris: from }));
  return !!from;
}

// Petite fenêtre immédiate : le premier lancement cherche l'ancienne version, il ne doit pas paraître figé.
function splash() {
  const w = new BrowserWindow({ width: 420, height: 200, frame: false, resizable: false, backgroundColor: "#0d1417", title: "DTK Enterprise", icon: path.join(__dirname, "build", "icon.ico") });
  w.loadURL("data:text/html;charset=utf-8," + encodeURIComponent('<body style="margin:0;height:100vh;display:grid;place-content:center;text-align:center;background:#0d1417;color:#f3efe6;font:16px Segoe UI,sans-serif"><b style="font-size:24px">DTK Enterprise</b><p style="color:#b9cacb;margin:8px 0 0">Ouverture de ton bureau…</p>'));
  return w;
}

const isApp = u => { try { return new URL(u).origin === URL_APP; } catch (e) { return false; } };
const external = u => { try { const p = new URL(u); if (p.protocol === "https:" || p.href === URL_APP + "/reprise") shell.openExternal(p.href); } catch (e) {} };

function createWindow(wait) {
  win = new BrowserWindow({ width: 1440, height: 860, minWidth: 960, minHeight: 600, show: false, backgroundColor: "#0d1417", title: "DTK Enterprise", icon: path.join(__dirname, "build", "icon.ico"),
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, autoplayPolicy: "no-user-gesture-required", backgroundThrottling: false } });
  win.once("ready-to-show", () => { win.maximize(); win.show(); if (!wait.isDestroyed()) wait.close(); });
  win.webContents.setWindowOpenHandler(({ url }) => { external(url); return { action: "deny" }; });
  win.webContents.on("will-navigate", (e, url) => { if (!isApp(url)) { e.preventDefault(); external(url); } });
  win.webContents.on("before-input-event", (e, i) => { if (i.type === "keyDown" && i.key === "F11") win.setFullScreen(!win.isFullScreen()); });
  win.on("closed", () => { win = null; });
  win.loadURL(URL_APP);
}

async function main() {
  fs.mkdirSync(path.join(DATA, "journaux"), { recursive: true });
  for (const n of ["serveur", "pont"]) { try { fs.renameSync(logFile(n), logFile(n + "-precedent")); } catch (e) {} }
  Menu.setApplicationMenu(null);
  // Le micro est réservé à notre page ; tout le reste est refusé.
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb, d) => cb(["media", "clipboard-sanitized-write"].includes(perm) && isApp(d.requestingUrl || wc.getURL())));
  session.defaultSession.setPermissionCheckHandler((wc, perm, origin) => ["media", "clipboard-sanitized-write"].includes(perm) && isApp(origin));
  const wait = splash();
  if (!await freePort()) return app.quit();
  const reprise = await firstRun();
  if (process.platform === "win32" && safeStorage.isEncryptionAvailable()) {
    cles = vault(DATA, safeStorage);
    try { cles.migrate(); } catch (e) { log("serveur", "[clés laissées dans .env : " + (e && e.message) + "]\n"); }
  }
  await startServer(reprise, true);   // seul ce premier départ peut ouvrir KSP, pas un redémarrage du serveur
  startBridge();
  createWindow(wait);
  if (reprise && !TEST) shell.openExternal(URL_APP + "/reprise");
  // Installée depuis le Microsoft Store, l'application est mise à jour par lui seul.
  const feed = /^http:\/\/127\.0\.0\.1:\d+\/$/.test(process.env.DTK_MAJ_URL || "") ? process.env.DTK_MAJ_URL : "";   // essais automatiques : une fausse page de versions, sur cet ordinateur
  if (app.isPackaged && !process.windowsStore && (!TEST || feed)) maj = require("./maj").start({ version: app.getVersion(), feed, log: t => log("maj", t), tell: s => { try { server.postMessage({ maj: s }); } catch (e) {} } });
}

// KSP passe devant en plein écran : le micro et la conversation doivent garder leur rythme derrière lui.
app.commandLine.appendSwitch("disable-features", "CalculateNativeWinOcclusion");

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.focus(); } });
  app.on("window-all-closed", () => app.quit());
  app.on("before-quit", stopAll);
  app.whenReady().then(main).catch(e => { log("serveur", String(e && e.stack) + "\n"); dialog.showErrorBox("DTK Enterprise", "DTK n'a pas pu démarrer : " + (e && e.message) + "\n\nLe détail est dans " + path.join(DATA, "journaux")); app.quit(); });
}
