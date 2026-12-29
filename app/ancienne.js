"use strict";
/* L'ancienne version lancée par play.bat : la trouver, l'arrêter, reprendre ses données (copie, jamais de déplacement). */
const { execFile } = require("child_process");
const fs = require("fs");
const path = require("path");

const ps = cmd => new Promise(r => execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", cmd], { windowsHide: true, timeout: 15000 }, (e, out) => r(String(out || ""))));
// Seulement les processus DTK. onlyBridge : un pont resté seul enverrait encore l'ancienne partie à l'application.
async function stop(onlyBridge) {
  if (process.platform !== "win32") return;
  const node = onlyBridge ? "" : "($_.Name -eq 'node.exe' -and $_.CommandLine -match 'server\\.js') -or ";
  await ps("Get-CimInstance Win32_Process | Where-Object { " + node + "($_.Name -match '^pythonw?\\.exe$|^py\\.exe$' -and $_.CommandLine -match 'bridge\\.py\"? serve' -and $_.CommandLine -notmatch 'pycache_prefix') } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }");
}

const isOld = d => fs.existsSync(path.join(d, "server", "server.js")) && fs.existsSync(path.join(d, "ksp-bridge", "bridge.py"));
const SERVER = [".env", "dtk.db", "dtk.db-journal", "dtk.db-wal", "rpmem.json", "saves.json", "usage.json", "history.json", "staff.local.json", "ksp_choice.json"];
const mtime = f => { try { return fs.statSync(f).mtimeMs; } catch (e) { return 0; } };
// Dernière utilisation : les copies jamais lancées n'ont aucun de ces fichiers.
const used = d => Math.max(...SERVER.map(f => mtime(path.join(d, "server", f))));

const SKIP = /^(windows|program files.*|programdata|\$.*|system volume information|recovery|perflogs|appdata|node_modules|steamapps|steam|\.git|\.cache|\.vscode)$/i;
// Parcours en largeur, borné : dossiers de l'utilisateur puis disques, dix secondes au plus.
async function find(roots, limit = 10000) {
  if (!roots) {
    const home = require("os").homedir();
    roots = [path.join(home, "Desktop"), path.join(home, "Documents"), path.join(home, "Downloads"), home];
    for (const l of "CDEFGHIJKLMNOPQRSTUVWXYZ") if (fs.existsSync(l + ":\\")) roots.push(l + ":\\");
  }
  const end = Date.now() + limit, seen = new Set(), out = [];
  let level = roots.map(r => path.resolve(r));
  for (let depth = 0; depth < 7 && level.length; depth++) {
    const next = [];
    for (const d of level) {
      if (Date.now() > end) break;
      if (seen.has(d)) continue; seen.add(d);
      if (isOld(d)) out.push(d);
      let ents = []; try { ents = await fs.promises.readdir(d, { withFileTypes: true }); } catch (e) {}
      for (const e of ents) if (e.isDirectory() && !SKIP.test(e.name)) next.push(path.join(d, e.name));
    }
    // Les dossiers au nom de DTK d'abord : le temps limité doit servir à eux.
    level = next.sort((a, b) => /dtk/i.test(b) - /dtk/i.test(a));
  }
  return [...new Set(out)].filter(d => used(d) > 0).sort((a, b) => used(b) - used(a));
}

function copy(from, to) {
  fs.mkdirSync(to, { recursive: true });
  const done = [];
  const cp = (a, b) => { if (fs.existsSync(a) && !fs.existsSync(b)) { fs.copyFileSync(a, b); done.push(path.basename(b)); } };
  for (const f of SERVER) cp(path.join(from, "server", f), path.join(to, f));
  const kb = path.join(from, "ksp-bridge");
  for (const f of fs.readdirSync(kb)) if (f === "config.ini" || /^dtk_progress.*\.json$/.test(f)) cp(path.join(kb, f), path.join(to, f));
  return done;
}
module.exports = { find, copy, stop };
