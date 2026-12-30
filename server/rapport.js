"use strict";

const crypto = require("crypto");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");

const DATA = process.env.DTK_DATA_DIR || __dirname;
const FILE = path.join(DATA, "rapport.json");
const DIR = path.join(DATA, "rapports-git");
const DEST = () => process.env.DTK_RAPPORT_GIT || "https://github.com/DawteK/dtk-rapports.git";
const INTERVAL = 5 * 60 * 1000;
const watched = new Map();
const calls = new Map();

function clean(value) {
  let text = String(value == null ? "" : value);
  for (const [key, secret] of Object.entries(process.env)) {
    if (/(KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL)/i.test(key) && secret && secret.length >= 6) {
      text = text.split(secret).join("[masqué]");
    }
  }
  return text
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, "[clé masquée]")
    .replace(/\bgh[pousr]_[A-Za-z0-9_]{20,}/g, "[clé masquée]")
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}/g, "[clé masquée]")
    .replace(/\bBearer\s+\S+/gi, "Bearer [masqué]")
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, "[adresse masquée]")
    .replace(/(?:[A-Za-z]:\\Users\\|\/home\/|\/Users\/)[^\s]+/g, "[chemin masqué]");
}

function watch(req, res, next) {
  const name = req.method === "POST" && watched.get(req.path);
  if (!name) return next();
  const started = Date.now();
  const json = res.json;
  res.json = function (body) {
    return json.call(this, body);
  };
  res.once("finish", () => {
    const item = { at: Date.now(), ok: res.statusCode < 400, code: res.statusCode, ms: Date.now() - started };
    calls.set(name, item);
    if (!item.ok) {
      // Ne jamais recopier le message d'erreur du fournisseur : il peut contenir du contenu privé.
      const entry = { at: item.at, text: name + " : HTTP " + item.code };
      const list = watched.get("errors") || [];
      list.push(entry);
      watched.set("errors", list.slice(-12));
    }
  });
  next();
}
for (const [route, name] of [["/api/rp", "API Claude"], ["/api/tts", "Synthèse vocale"], ["/api/stt", "Transcription audio"]]) watched.set(route, name);
watched.set("errors", []);

function isRecord(value) {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
function hasData(value) {
  return isRecord(value) && Object.keys(value).length > 0;
}
function build(state = {}) {
  const now = Date.now();
  const ksp = isRecord(state.kspState) ? state.kspState : null;
  const age = ksp && Number.isFinite(ksp.at) ? now - ksp.at : Infinity;
  const fresh = age >= 0 && age < 120000;
  const kspData = fresh && isRecord(ksp.data) ? ksp.data : {};
  const live = isRecord(kspData.live) ? kspData.live : {};
  const fleetCount = Array.isArray(kspData.fleet) ? kspData.fleet.length : 0;
  const lines = [
    "# Rapport de diagnostic DTK Enterprise",
    "",
    "Généré le " + new Date(now).toISOString(),
    "",
    "## Application",
    "- Version : " + clean(state.version || "inconnue"),
    "- Système : " + clean(os.type() + " " + os.release() + " (" + os.arch() + ")"),
    "- Node.js : " + process.versions.node,
    "",
    "## Services",
    "- Serveur local : actif",
    "- Connexion KSP : " + (fresh ? "données reçues récemment" : "aucune donnée récente"),
    "- Télémétrie kRPC : " + (live.available === true ? "disponible" : "indisponible ou non configurée"),
    "- Sauvegarde KSP détectée : " + (hasData(kspData.save) ? "oui" : "non"),
    "- Vaisseau en conception détecté : " + (hasData(kspData.craft) ? "oui" : "non"),
    "- Plans de flotte détectés : " + fleetCount,
    "- Clé Claude configurée : " + (process.env.ANTHROPIC_API_KEY ? "oui" : "non"),
    "- Clé OpenAI configurée : " + (process.env.OPENAI_API_KEY ? "oui" : "non"),
    "- Fournisseur vocal : " + clean(process.env.TTS_PROVIDER || "désactivé"),
    "",
    "## Dernières réponses des services"
  ];
  if (!calls.size) lines.push("- Aucune requête surveillée depuis le démarrage.");
  else for (const [name, item] of calls) {
    lines.push("- " + name + " : " + (item.ok ? "OK" : "erreur HTTP " + item.code) + ", " + item.ms + " ms.");
  }
  lines.push("", "## Erreurs récentes");
  const errors = watched.get("errors") || [];
  if (!errors.length) lines.push("- Aucune erreur HTTP enregistrée.");
  else for (const item of errors) lines.push("- " + new Date(item.at).toISOString() + " — " + item.text);
  lines.push("", "## Pistes de vérification");
  if (!fresh) lines.push("- KSP : lancer le pont avec le mode serve et vérifier l'adresse du serveur DTK.");
  if (fresh && live.available !== true) lines.push("- kRPC : vérifier que le serveur kRPC est actif et que son adresse est correcte.");
  if (fresh && !hasData(kspData.save)) lines.push("- Sauvegarde : vérifier le chemin de persistent.sfs et les droits de lecture du pont.");
  if (fresh && !hasData(kspData.craft)) lines.push("- Conception : vérifier le dossier Ships/VAB ou Ships/SPH et la présence d'un fichier .craft.");
  for (const [name, item] of calls) {
    if (!item.ok) lines.push("- " + name + " : consulter les journaux du serveur et vérifier la configuration du fournisseur (HTTP " + item.code + ").");
  }
  if (fresh && live.available === true && hasData(kspData.save) && hasData(kspData.craft) && !Array.from(calls.values()).some(item => !item.ok)) {
    lines.push("- Aucun défaut détecté dans les indicateurs collectés.");
  }
  lines.push("", "## Confidentialité", "- Aucun contenu de conversation, audio, clé API, nom de partie ou fichier de sauvegarde n'est inclus.", "");
  return lines.join("\n");
}

let config = { enabled: false, id: "" };
try {
  const loaded = JSON.parse(fs.readFileSync(FILE, "utf8"));
  if (loaded && typeof loaded === "object" && !Array.isArray(loaded)) {
    config.enabled = loaded.enabled === true;
    config.id = typeof loaded.id === "string" && /^[a-f0-9]{12}$/.test(loaded.id) ? loaded.id : "";
  }
} catch (_) {}
let make = () => build();
let timer = null;
let busy = null;
let lastText = "";
let status = { at: 0, error: "" };

function git(args, interactive) {
  const env = Object.assign({}, process.env, {
    GIT_TERMINAL_PROMPT: "0",
    GIT_ASKPASS: "",
    GCM_INTERACTIVE: interactive ? "auto" : "never",
    LC_ALL: "C"
  });
  for (const key of Object.keys(env)) {
    if (/(API_KEY|TOKEN|SECRET|PASSWORD)/i.test(key) || /^DTK_/i.test(key)) delete env[key];
  }
  const hooksPath = process.platform === "win32" ? "NUL" : "/dev/null";
  return new Promise((resolve, reject) => {
    execFile("git", ["-c", "user.name=DTK Enterprise", "-c", "user.email=dtk@localhost", "-c", "core.hooksPath=" + hooksPath, ...args], {
      cwd: DIR, env, windowsHide: true, timeout: interactive ? 300000 : 60000
    }, (error, stdout, stderr) => {
      if (error) return reject(Object.assign(error, { stderr: String(stderr || "") }));
      resolve(String(stdout || ""));
    });
  });
}

function explain(error) {
  const detail = String((error && error.stderr) || "") + " " + String((error && error.message) || "");
  if (error && error.code === "ENOENT") return "Git n'est pas installé sur cet ordinateur.";
  if (/non-fast-forward|fetch first|rejected/i.test(detail)) return "Le dépôt distant a avancé. Aucun historique n'a été écrasé ; une synchronisation est nécessaire.";
  if (/403|denied|permission|repository not found/i.test(detail)) return "Le compte GitHub connecté n'a pas accès au dépôt privé des rapports.";
  if (/auth|credential|terminal prompts disabled|could not read/i.test(detail)) return "GitHub demande une authentification. Connecte-toi avec Git Credential Manager, puis réessaie.";
  if (error && error.killed) return "GitHub n'a pas répondu dans le délai prévu.";
  return "Échec de l'envoi. Vérifie Git, la connexion et les droits GitHub.";
}

function destination() {
  const raw = DEST();
  let url;
  try { url = new URL(raw); } catch (_) { throw new Error("URL du dépôt de rapports invalide."); }
  if (url.protocol !== "https:" || url.hostname !== "github.com" ||
      url.username || url.password || url.search || url.hash ||
      (url.pathname.endsWith("/") ? url.pathname.slice(0, -1) : url.pathname) !== "/DawteK/dtk-rapports.git") {
    throw new Error("La destination doit être le dépôt privé DawteK/dtk-rapports sur GitHub.");
  }
  return url.toString();
}
function saveConfig() {
  fs.mkdirSync(DATA, { recursive: true });
  const temporary = FILE + ".tmp";
  fs.writeFileSync(temporary, JSON.stringify(config, null, 2), { encoding: "utf8", mode: 0o600 });
  fs.renameSync(temporary, FILE);
}
function schedule(delay = INTERVAL) {
  clearTimeout(timer);
  if (!config.enabled) return;
  timer = setTimeout(async () => {
    await send(false);
    schedule();
  }, delay);
  if (timer.unref) timer.unref();
}

async function send(interactive) {
  // Un appel concurrent attend le résultat réel de l'envoi déjà engagé.
  if (busy) return busy;
  busy = (async () => {
    try {
      const report = make();
      const comparable = report.replace(/^Généré le .*$/m, "");
      if (!interactive && !status.error && comparable === lastText) return true;
      fs.mkdirSync(DIR, { recursive: true });
      if (!fs.existsSync(path.join(DIR, ".git"))) await git(["init", "-q"]);
      fs.writeFileSync(path.join(DIR, "rapport.md"), report, "utf8");
      await git(["add", "rapport.md"]);
      await git(["commit", "-q", "--allow-empty", "-m", "Rapport de diagnostic DTK"]);
      // Synchronisation en fast-forward/rebase uniquement : aucun push forcé.
      const remote = destination();
      const remoteBranch = "refs/heads/pc-" + config.id;
      try {
        await git(["fetch", "-q", remote, remoteBranch]);
        await git(["rebase", "-q", "FETCH_HEAD"]);
      } catch (syncError) {
        await git(["rebase", "--abort"]).catch(() => {});
        const detail = String((syncError && syncError.stderr) || "") + " " + String((syncError && syncError.message) || "");
        if (!/couldn't find remote ref|no such ref|remote branch .* not found/i.test(detail)) throw syncError;
      }
      await git(["push", "-q", remote, "HEAD:" + remoteBranch], interactive);
      lastText = comparable;
      status = { at: Date.now(), error: "" };
      return true;
    } catch (error) {
      status.error = explain(error);
      return false;
    }
  })().finally(() => { busy = null; });
  return busy;
}

async function enable() {
  const previous = { enabled: config.enabled, id: config.id };
  if (!config.id) config.id = crypto.randomBytes(6).toString("hex");
  const sent = await send(true);
  if (sent && !status.error) {
    config.enabled = true;
    try {
      saveConfig();
      schedule();
    } catch (error) {
      config.enabled = previous.enabled;
      config.id = previous.id;
      status.error = "Le rapport a été envoyé, mais le réglage local n'a pas pu être enregistré.";
    }
  }
  return getStatus();
}
function disable() {
  const previous = config.enabled;
  config.enabled = false;
  try {
    saveConfig();
  } catch (error) {
    config.enabled = previous;
    status.error = "Impossible d'enregistrer la désactivation du rapport.";
    return getStatus();
  }
  clearTimeout(timer);
  status.error = "";
  return getStatus();
}
function getStatus() {
  return { enabled: !!config.enabled, lastSentAt: status.at || null, error: status.error || "" };
}
function routes(app, info) {
  make = () => build(info());
  app.get("/api/rapport", (req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ text: make(), envoi: getStatus() });
  });
  app.post("/api/rapport/envoi", async (req, res) => {
    const enabled = req.body && req.body.enabled;
    if (typeof enabled !== "boolean") return res.status(400).json({ error: "Le choix d'activation est invalide." });
    try {
      const result = enabled ? await enable() : disable();
      res.json(result);
    } catch (_) {
      res.status(500).json({ enabled: !!config.enabled, lastSentAt: status.at || null, error: "Impossible d'enregistrer le réglage du rapport sur cet ordinateur." });
    }
  });
  if (config.enabled) schedule(20000);
}
module.exports = { build, clean, watch, routes, status: getStatus };
