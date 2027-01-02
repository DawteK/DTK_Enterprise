"use strict";
/*
 Application Windows : le mod DTK, déjà compilé, se pose tout seul dans GameData.
 KSP ne lit les mods qu'à son démarrage et verrouille leurs fichiers : on n'écrit donc que s'il est
 fermé, et on dit au joueur quoi faire sinon. Avec play.bat, c'est setup_ksp.py qui s'en charge.
*/
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { kspRunning } = require("./moddiag");
const { DATA } = require("./paths");

const FILES = [["mod/DTKEnterprise.dll", "DTKEnterprise/DTKEnterprise.dll"], ["mod/DTKEnterprise.version", "DTKEnterprise/DTKEnterprise.version"], ...["DTKEnterprise.cfg", "DTK.png", "DTK_scaled.png", "fr-fr.cfg"].map(f => ["contrats/" + f, "DTKContracts/" + f])];
const read = f => { try { return fs.readFileSync(f); } catch (e) { return null; } };
let msg = "";

// Rend "" (à jour), "copié", ou la raison de l'attente.
async function sync(root, src, running = kspRunning) {
  if (!root || !src || !fs.existsSync(path.join(root, "GameData"))) return "";
  const todo = FILES.map(([a, b]) => [read(path.join(src, a)), path.join(root, "GameData", b)]).filter(([a, b]) => { const c = a && read(b); return a && !(c && c.equals(a)); });
  if (!todo.length) return "";
  if (await running() !== false) return "Le mod DTK attend la fermeture de KSP. Ferme KSP : il s'installe tout seul, puis relance le jeu.";
  try {
    for (const [buf, to] of todo) {
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.writeFileSync(to + ".tmp", buf); fs.renameSync(to + ".tmp", to);   // jamais de DLL à moitié écrite
    }
    return "copié";
  } catch (e) { return "Impossible d'installer le mod dans KSP (" + (e.code || e.message) + "). Vérifie que ton antivirus n'interdit pas l'accès à son dossier."; }
}

// ---- Mods des autres (kRPC, MechJeb2, Contract Configurator), par CKAN, sur clic du joueur ----
const NEED = ["kRPC", "MechJeb2", "ContractConfigurator"];
const KRPC_MIN = 9;   // 0.9 : la bibliothèque du pont (app/build/python-libs.txt) ne parle qu'à cette génération du mod
const gd = (root, ...p) => path.join(root, "GameData", ...p);
const json = f => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch (e) { return null; } };
const missing = root => process.env.DTK_APP && root ? NEED.filter(d => !fs.existsSync(gd(root, d))) : [];
function krpcVersion(root) {
  const v = (json(gd(root, "kRPC", "kRPC.version")) || {}).VERSION;
  return v && Number.isInteger(v.MINOR) ? [v.MAJOR, v.MINOR, v.PATCH || 0] : null;
}
const krpcOld = root => { const v = krpcVersion(root); return !!v && v[0] === 0 && v[1] < KRPC_MIN; };
// Sans fichier de réglages, kRPC 0.9 démarre son serveur tout seul. Un fichier plus ancien peut dire le contraire.
const offLine = /^([ \t]*(?:autoStartServers|autoAcceptConnections)[ \t]*=[ \t]*)false\b/gim;
const settingsFile = root => gd(root, "kRPC", "PluginData", "settings.cfg");
const krpcOff = root => { const t = read(settingsFile(root)); return !!t && t.toString("utf8").search(offLine) >= 0; };
function krpcOn(root) {
  const f = settingsFile(root), t = read(f);
  if (!t || !krpcOff(root)) return;
  fs.writeFileSync(f + ".tmp", t.toString("utf8").replace(offLine, "$1True")); fs.renameSync(f + ".tmp", f);
}
// Ce qu'il reste à faire dans KSP avant de jouer : le joueur le lit et l'accepte avant toute modification.
function needs(root) {
  if (!process.env.DTK_APP || !root) return [];
  const old = krpcOld(root);
  return missing(root).map(id => ({ id, todo: "install" })).concat(old ? { id: "kRPC", todo: "update" } : [], !old && krpcOff(root) ? { id: "kRPC", todo: "settings" } : []);
}
// Une version précise, dont l'empreinte est connue : un fichier différent n'est jamais lancé. À relever ensemble.
const CKAN_URL = "https://github.com/KSP-CKAN/CKAN/releases/download/v1.36.4/ckan.exe";
const CKAN_SHA256 = "7748082cdfcf2dbb5f502261b18afc85003193894c60427d04b0ac7a8dfef7de";
const genuine = buf => !!buf && crypto.createHash("sha256").update(buf).digest("hex") === CKAN_SHA256;
let job = { busy: false, error: "", done: false };
// KSP et CKAN sont lancés sans les clés du joueur : les mods n'ont pas à pouvoir les lire.
const cleanEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(DTK_|ANTHROPIC|OPENAI|ELEVENLABS|TTS_|GITHUB_|ELECTRON_|PORT$|MODEL$)|_KEY$/i.test(k)));
const run = (cmd, args, log) => new Promise(r => execFile(cmd, args, { windowsHide: true, timeout: 20 * 60 * 1000, maxBuffer: 32 << 20, env: cleanEnv() }, (e, out, err) => { fs.appendFileSync(log, "> " + args.join(" ") + "\n" + out + err + "\n"); r(e); }));
async function getCkan() {
  const exe = path.join(DATA, "ckan.exe");
  if (genuine(read(exe))) return exe;
  const r = await fetch(CKAN_URL, { signal: AbortSignal.timeout(180000) });
  if (!r.ok) throw new Error("CKAN n'a pas pu être téléchargé (" + r.status + ").");
  const buf = Buffer.from(await r.arrayBuffer());
  if (!genuine(buf)) throw new Error("le fichier CKAN reçu n'est pas celui attendu, il n'a pas été lancé.");
  fs.writeFileSync(exe + ".tmp", buf); fs.renameSync(exe + ".tmp", exe);
  return exe;
}
// CKAN ouvert chez le joueur tient ce fichier, avec son numéro de processus dedans.
function ckanOpen(root) {
  const f = path.join(root, "CKAN", "registry.locked");
  if (!fs.existsSync(f)) return false;
  const t = read(f); if (!t) return true;
  try { process.kill(+t.toString() || -1, 0); return true; } catch (e) { return e.code === "EPERM"; }
}
const owned = (root, id) => !!((json(path.join(root, "CKAN", "registry.json")) || {}).installed_modules || {})[id];
/* Un kRPC trop ancien. CKAN refuse d'écraser ce qu'il n'a pas posé, et l'ancien complément KRPC.MechJeb
   occupe un fichier que kRPC fournit maintenant lui-même. Rien n'est effacé : on met de côté, et on remet si ça échoue. */
async function updateKrpc(root, ckan) {
  const moved = [], hold = path.join(root, "DTK - anciens mods", String(Date.now()));
  const aside = (...p) => { const from = gd(root, ...p), to = path.join(hold, ...p); if (!fs.existsSync(from)) return; fs.mkdirSync(path.dirname(to), { recursive: true }); fs.renameSync(from, to); moved.push([from, to]); };
  const addon = owned(root, "kRPC-MechJeb");
  if (addon) await ckan("remove", "kRPC-MechJeb");
  if (owned(root, "kRPC")) { aside("kRPC", "KRPC.MechJeb.dll"); await ckan("upgrade", "kRPC"); }
  else { aside("kRPC"); await ckan("install", "--no-recommends", "kRPC"); }
  if (fs.existsSync(gd(root, "kRPC")) && !krpcOld(root)) return;
  for (const [from, to] of moved) if (!fs.existsSync(from)) fs.renameSync(to, from);
  if (addon) await ckan("install", "--no-recommends", "kRPC-MechJeb");
}
async function installMods(root, running = kspRunning, exec = run, fetchCkan = getCkan) {
  if (job.busy || !needs(root).length) return;
  job = { busy: true, error: "", done: false };
  const stop = error => { job = { busy: false, done: false, error }; };
  try {
    if (await running() !== false) return stop("Ferme KSP, puis réessaie.");
    const want = missing(root), log = path.join(DATA, "ckan.log");
    if (want.length || krpcOld(root)) {
      if (ckanOpen(root)) return stop("CKAN est ouvert. Ferme-le, puis réessaie.");
      const exe = await fetchCkan(), ckan = (verb, ...a) => exec(exe, [verb, "--headless", "--gamedir", root].concat(a), log);
      await ckan("update");
      if (krpcOld(root)) await updateKrpc(root, ckan);
      if (want.length) await ckan("install", "--no-recommends", ...want);
    }
    krpcOn(root);
    const left = missing(root);
    if (left.length) return stop("CKAN n'a pas pu installer " + left.join(", ") + ". Le détail est dans " + log);
    if (krpcOld(root)) return stop("kRPC n'a pas pu être mis à jour. Sa nouvelle version demande KSP 1.12.5. Le détail est dans " + log);
    job = { busy: false, error: "", done: true };
  } catch (e) { stop("Installation impossible : " + e.message); }
}

function start(getRoot) {
  const src = process.env.DTK_APP && process.env.DTK_MOD_DIR;
  if (!src) return;
  let busy = false;
  const tick = async () => {
    if (busy) return; busy = true;
    try {
      const r = await sync(getRoot(), src);
      if (r === "copié") { msg = "Le mod DTK a été mis à jour sur disque. Lance ou relance KSP pour le charger."; console.log(msg); }
      else if (r) msg = r;
    } catch (e) { msg = "Synchronisation du mod DTK impossible : " + (e.code || e.message); }
    busy = false;
  };
  tick();
  setInterval(tick, 5000).unref();
}
module.exports = { genuine, sync, start, missing, needs, krpcVersion, krpcOff, cleanEnv, installMods, job: () => job, message: () => msg, clearMessage: () => { msg = ""; } };
