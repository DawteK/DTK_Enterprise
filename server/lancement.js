"use strict";
/*
 Application Windows : un seul bouton pour jouer. Il installe ce qui manque dans KSP, puis lance le jeu.
 Le joueur peut demander que KSP s'ouvre avec DTK. Dans ce cas on lance, mais on n'installe jamais rien sans clic.
*/
const fs = require("fs");
const path = require("path");
const { spawn } = require("child_process");
const { DATA } = require("./paths");
const { kspRunning } = require("./moddiag");
const mods = require("./modinstall");

const FILE = path.join(DATA, "lancement.json");
const EXE = process.platform === "win32" ? "KSP_x64.exe" : "KSP.x86_64";
const pause = ms => new Promise(r => setTimeout(r, ms));
let auto = null, phase = "", error = "";   // auto : null tant que le joueur n'a pas choisi
try { auto = JSON.parse(fs.readFileSync(FILE, "utf8")).auto === true; } catch (e) {}
function setAuto(v) { auto = v === true; try { fs.writeFileSync(FILE, JSON.stringify({ auto })); } catch (e) {} }

// La page demande l'état toutes les 4 s : inutile d'interroger Windows plus souvent.
let seen = { at: 0, on: null };
async function running(fresh) {
  if (fresh || Date.now() - seen.at > 3000) seen = { at: Date.now(), on: await kspRunning() };
  return seen.on;
}

// Le jeu directement, comme CKAN : Steam ouvrirait d'abord son lanceur, avec un clic de plus.
function open(root) {
  return new Promise((ok, ko) => {
    const p = spawn(path.join(root, EXE), [], { cwd: root, detached: true, stdio: "ignore", env: mods.cleanEnv() });
    p.once("error", ko); p.once("spawn", () => { p.unref(); ok(); });
  });
}

async function launch(root) {
  if (phase) return;
  phase = "check"; error = "";
  try {
    if (!root || !fs.existsSync(path.join(root, EXE))) throw new Error("Je ne trouve pas " + EXE + " dans le dossier de KSP. Vérifie ce dossier dans les Réglages.");
    if (await running(true)) return;
    if (mods.needs(root).length) {
      phase = "install";
      await mods.installMods(root);
      if (mods.job().error) throw new Error(mods.job().error);
    }
    const r = await mods.sync(root, process.env.DTK_MOD_DIR);   // le mod DTK du jour, avant que KSP ne le verrouille
    if (r && r !== "copié") throw new Error(r);
    phase = "start";
    await open(root).catch(e => { throw new Error("Windows n'a pas pu lancer KSP (" + (e.code || e.message) + ")."); });
    for (let i = 0; i < 30; i++) { await pause(1000); if (await running(true)) return; }
    throw new Error("KSP s'est refermé aussitôt. Essaie de le lancer depuis Steam pour voir son message.");
  } catch (e) { error = e.message; }
  finally { phase = ""; }
}

// À l'ouverture de DTK : on attend de connaître le dossier de KSP, puis on lance si tout est déjà prêt.
async function start(getRoot, tries = 90) {
  if (!process.env.DTK_APP || !process.env.DTK_LANCER || !auto) return;
  for (let i = 0; i < tries; i++) {
    const root = getRoot();
    if (root) { if (!mods.needs(root).length) await launch(root); return; }
    await pause(2000);
  }
}

async function status(root) {
  if (!process.env.DTK_APP) return null;
  return { running: await running() === true, phase, error, auto, needs: mods.needs(root), ckan: !!root && fs.existsSync(path.join(root, "CKAN", "registry.json")) };
}
module.exports = { launch, start, status, setAuto };
