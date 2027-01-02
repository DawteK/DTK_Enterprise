"use strict";
/* L'ancienne version lancée par play.bat : la trouver, l'arrêter, reprendre ses données (copie, jamais de déplacement). */
const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");

// Sur un ordinateur chargé, PowerShell peut mettre longtemps à répondre : couper trop tôt laisserait l'ancienne version ouverte.
const ps = cmd => new Promise(r => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd], { windowsHide: true, timeout: 45000 }, (e, out) => r(String(out || ""))));
// Seulement les processus DTK, et seulement après l'accord du joueur. Un pont oublié ne gêne pas : le serveur refuse ses envois.
async function stop() {
  if (process.platform !== "win32") return;
  await ps("Get-CimInstance Win32_Process | Where-Object { ($_.Name -eq 'node.exe' -and $_.CommandLine -match 'server\\.js') -or ($_.Name -match '^pythonw?\\.exe$|^py\\.exe$' -and $_.CommandLine -match 'bridge\\.py\"? serve' -and $_.CommandLine -notmatch 'pycache_prefix') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }");
}

const isOld = d => fs.existsSync(path.join(d, "server", "server.js")) && fs.existsSync(path.join(d, "ksp-bridge", "bridge.py"));
const SERVER = [".env", "dtk.db", "dtk.db-journal", "dtk.db-wal", "rpmem.json", "saves.json", "usage.json", "history.json", "carnet.json", "registre.json", "dossiers.json", "plans.json", "entreprise.json", "univers.json", "vols.json", "staff.local.json", "ksp_choice.json"];
const mtime = f => { try { return fs.statSync(f).mtimeMs; } catch (e) { return 0; } };
// Dernière utilisation : les copies jamais lancées n'ont aucun de ces fichiers.
const used = d => Math.max(...SERVER.map(f => mtime(path.join(d, "server", f))));

const SKIP = /^(windows|program files.*|programdata|\$.*|system volume information|recovery|perflogs|appdata|node_modules|steamapps|steam|\.git|\.cache|\.vscode)$/i;
// Parcours en largeur, borné : dossiers de l'utilisateur puis disques, six secondes au plus.
async function find(roots, limit = 6000) {
  if (!roots) {
    const home = require("os").homedir();
    roots = [path.join(home, "Desktop"), path.join(home, "Documents"), path.join(home, "Downloads"), home];
    for (const l of "CDEFGHIJKLMNOPQRSTUVWXYZ") if (fs.existsSync(l + ":\\")) roots.push(l + ":\\");
  }
  let end = Date.now() + limit; const seen = new Set(), out = [], queue = roots.map(r => [path.resolve(r), 0]);
  while (queue.length && Date.now() < end) {
    const [d, depth] = queue.shift();
    if (seen.has(d)) continue; seen.add(d);
    if (isOld(d)) { out.push(d); end = Math.min(end, Date.now() + 2000); }   // trouvé : encore un instant pour ses copies
    if (depth > 6) continue;
    let ents = []; try { ents = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) {}
    // Un dossier au nom de DTK passe devant : le temps limité doit servir à lui, sous-dossiers compris.
    for (const e of ents) if (e.isDirectory() && !SKIP.test(e.name)) queue[/dtk/i.test(e.name) || isOld(d) ? "unshift" : "push"]([path.join(d, e.name), depth + 1]);
  }
  return [...new Set(out)].filter(d => used(d) > 0).sort((a, b) => used(b) - used(a));
}

function copy(from, to) {
  fs.mkdirSync(to, { recursive: true });
  const done = [];
  const cp = (a, b) => { if (fs.existsSync(a) && !fs.existsSync(b)) { fs.copyFileSync(a, b); done.push(path.basename(b)); } };
  for (const f of SERVER) cp(path.join(from, "server", f), path.join(to, f));
  const kb = path.join(from, "ksp-bridge");
  for (const f of fs.readdirSync(kb)) if (f === "config.ini") cp(path.join(kb, f), path.join(to, f));
  return done;
}
module.exports = { find, copy, stop };
