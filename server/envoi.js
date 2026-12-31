"use strict";
/*
 Envoi automatique du rapport vers un dépôt GitHub PRIVÉ, avec Git déjà installé sur l'ordinateur.
 DTK ne voit et ne garde aucun jeton : c'est Git qui ouvre la page de connexion de GitHub, une seule fois.
 Coupé tant que le joueur ne l'a pas activé. Seul un compte invité dans ce dépôt peut y envoyer.
 Chaque ordinateur a sa branche (pc-xxxxxx) : les envois sont non forcés ; un historique distant divergent doit être signalé, jamais écrasé.
*/
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const { DATA } = require("./paths");

const TO = () => process.env.DTK_RAPPORT_GIT || "https://github.com/DawteK/dtk-rapports.git";
const FILE = path.join(DATA, "rapport.json"), DIR = path.join(DATA, "rapports-git");
const EVERY = 5 * 60 * 1000, SOON = 20 * 1000;

let cfg = { on: false, id: "" };
try { cfg = Object.assign(cfg, JSON.parse(fs.readFileSync(FILE, "utf8"))); } catch (e) {}
const keep = () => fs.writeFileSync(FILE, JSON.stringify(cfg));
let make = null, last = { at: 0, tried: 0, text: "", error: "" }, busy = null, timer = null;

function git(args, ask) {
  const env = Object.assign({}, process.env, { GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", GCM_INTERACTIVE: ask ? "auto" : "never", LC_ALL: "C" });
  // Git n'a besoin ni des clés du joueur ni des réglages d'un autre dépôt.
  for (const k of Object.keys(env)) if (/_API_KEY$|^DTK_|^GIT_(DIR|WORK_TREE|INDEX_FILE)$/.test(k)) delete env[k];
  const base = ["-c", "user.name=DTK", "-c", "user.email=dtk@localhost", "-c", "commit.gpgsign=false", "-c", "core.hooksPath=/dev/null", "-c", "core.autocrlf=false"];
  return new Promise((ok, ko) => execFile("git", base.concat(args), { cwd: DIR, env, windowsHide: true, timeout: ask ? 5 * 60 * 1000 : 60000 }, (e, out, err) => e ? ko(Object.assign(e, { said: String(err || "") })) : ok(out)));
}
function why(e) {
  const t = (e.said || "") + " " + e.message;
  if (e.code === "ENOENT") return "Git n'est pas installé sur cet ordinateur.";
  if (e.killed) return "Pas de réponse à temps. Réessaie.";
  if (/not found|403|denied|permission/i.test(t)) return "Ce compte GitHub n'a pas accès au dossier privé des rapports.";
  if (/authenti|could not read|credential|interacti|401/i.test(t)) return "GitHub demande une connexion. Réessaie, puis connecte-toi dans la fenêtre qui s'ouvre.";
  return "L'envoi n'a pas abouti. Vérifie ta connexion internet.";
}
const same = t => t.replace(/^Fait le .*$/m, "").replace(/il y a \d+ s/g, "");
function send(ask) {
  if (busy) return busy;
  return busy = (async () => {
    last.tried = Date.now();
    try {
      const text = await make();
      if (!ask && !last.error && same(text) === last.text) return;
      fs.mkdirSync(DIR, { recursive: true });
      if (!fs.existsSync(path.join(DIR, ".git"))) await git(["init", "-q"]);
      fs.writeFileSync(path.join(DIR, "rapport.md"), text);
      await git(["add", "rapport.md"]);
      await git(["commit", "-q", "--allow-empty", "-m", "Rapport du " + new Date().toLocaleString("fr-CH", { hour12: false })]);
      await git(["push", "-q", TO(), "HEAD:refs/heads/pc-" + cfg.id], ask);
      last = { at: Date.now(), tried: last.tried, text: same(text), error: "" };
    } catch (e) { last.error = why(e); }
  })().finally(() => { busy = null; });
}
function plan(ms) { clearTimeout(timer); if (cfg.on) { timer = setTimeout(async () => { await send(false); plan(EVERY); }, ms); timer.unref(); } }

async function enable() {
  if (busy) await busy;
  if (!cfg.id) cfg.id = crypto.randomBytes(3).toString("hex");
  await send(true);
  if (!last.error) { cfg.on = true; keep(); plan(EVERY); }
}
function disable() { cfg.on = false; last.error = ""; clearTimeout(timer); keep(); }
// Rend la fonction à appeler quand une nouvelle erreur est notée : l'envoi suivant est avancé, une fois par minute au plus.
function start(f) { make = f; plan(SOON); return () => { if (cfg.on && !busy) plan(Math.max(SOON, last.tried + 60000 - Date.now())); }; }
module.exports = { start, enable, disable, status: () => ({ on: cfg.on, at: last.at, error: last.error, id: cfg.id }) };
