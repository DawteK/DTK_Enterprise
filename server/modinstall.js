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

const FILES = [["mod/DTKEnterprise.dll", "DTKEnterprise/DTKEnterprise.dll"], ["mod/DTKEnterprise.version", "DTKEnterprise/DTKEnterprise.version"], ["contrats/DTKEnterprise.cfg", "DTKContracts/DTKEnterprise.cfg"]];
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
const missing = root => process.env.DTK_APP && root ? NEED.filter(d => !fs.existsSync(path.join(root, "GameData", d))) : [];
// Une version précise, dont l'empreinte est connue : un fichier différent n'est jamais lancé. À relever ensemble.
const CKAN_URL = "https://github.com/KSP-CKAN/CKAN/releases/download/v1.36.4/ckan.exe";
const CKAN_SHA256 = "7748082cdfcf2dbb5f502261b18afc85003193894c60427d04b0ac7a8dfef7de";
const genuine = buf => !!buf && crypto.createHash("sha256").update(buf).digest("hex") === CKAN_SHA256;
let job = { busy: false, error: "", done: false };
const run = (cmd, args, log) => new Promise(r => execFile(cmd, args, { windowsHide: true, timeout: 20 * 60 * 1000, maxBuffer: 32 << 20 }, (e, out, err) => { fs.appendFileSync(log, "> " + args.join(" ") + "\n" + out + err + "\n"); r(e); }));
async function installMods(root, running = kspRunning) {
  const want = missing(root);
  if (job.busy || !want.length) return;
  if (await running() !== false) { job = { busy: false, done: false, error: "Ferme KSP, puis réessaie." }; return; }
  job = { busy: true, error: "", done: false };
  try {
    const exe = path.join(DATA, "ckan.exe"), log = path.join(DATA, "ckan.log");
    if (!genuine(read(exe))) {
      const r = await fetch(CKAN_URL, { signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error("CKAN n'a pas pu être téléchargé (" + r.status + ").");
      const buf = Buffer.from(await r.arrayBuffer());
      if (!genuine(buf)) throw new Error("le fichier CKAN reçu n'est pas celui attendu, il n'a pas été lancé.");
      fs.writeFileSync(exe + ".tmp", buf); fs.renameSync(exe + ".tmp", exe);
    }
    await run(exe, ["update", "--headless", "--gamedir", root], log);
    await run(exe, ["install", "--headless", "--no-recommends", "--gamedir", root].concat(want), log);
    const left = missing(root);
    job = left.length ? { busy: false, done: false, error: "CKAN n'a pas pu installer " + left.join(", ") + ". Le détail est dans " + log } : { busy: false, error: "", done: true };
  } catch (e) { job = { busy: false, done: false, error: "Installation impossible : " + e.message }; }
}

function start(getRoot) {
  const src = process.env.DTK_APP && process.env.DTK_MOD_DIR;
  if (!src) return;
  let busy = false;
  const tick = async () => {
    if (busy) return; busy = true;
    try { const r = await sync(getRoot(), src); if (r === "copié") console.log("Mod DTK installé dans KSP"); msg = r === "copié" ? "" : r; } catch (e) {}
    busy = false;
  };
  setInterval(tick, 5000).unref();
}
module.exports = { genuine, sync, start, missing, installMods, job: () => job, message: () => msg };
