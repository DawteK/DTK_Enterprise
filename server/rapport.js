"use strict";
/*
 Le rapport de DTK : ce qu'il faut savoir pour dépanner sans deviner (versions, KSP, mod, voix, micro, erreurs).
 Il est lisible en entier par le joueur. Jamais dedans : clés, conversations, noms de parties ou de personnes,
 chemins personnels. Ce qui peut y entrer est choisi ligne par ligne ici, puis tout repasse par clean().
*/
const fs = require("fs");
const os = require("os");
const path = require("path");
const { DATA } = require("./paths");
const { scan } = require("./moddiag");
const mods = require("./modinstall");

const readTail = (f, max = 200000) => {
  let fd; try {
    fd = fs.openSync(f, "r"); const size = fs.fstatSync(fd).size, buf = Buffer.alloc(Math.min(size, max));
    fs.readSync(fd, buf, 0, buf.length, size - buf.length); return buf.toString("utf8");
  } catch (e) { return ""; } finally { if (fd !== undefined) fs.closeSync(fd); }
};
const readJson = f => { try { return JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")); } catch (e) { return null; } };
// Dans l'application, server/ est à côté du package.json de l'application ; dans le dépôt, il est dans app/.
const VERSION = ["../package.json", "../app/package.json"].map(f => (readJson(path.join(__dirname, f)) || {}).version).find(Boolean) || "inconnue";

// ---- Masquage ----
const rx = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const swap = (t, from, to) => String(from || "").length < 3 ? t : t.replace(new RegExp("(?<![\\p{L}\\d])" + rx(from) + "(?![\\p{L}\\d])", "giu"), () => to);
function clean(text, hide = {}) {
  let t = String(text == null ? "" : text);
  for (const [k, v] of Object.entries(process.env)) if (/(_KEY|_TOKEN|SECRET|PASSWORD|DTK_PONT)$/i.test(k) && v && v.length >= 6) t = t.split(v).join("[masqué]");
  t = t.replace(/\b(sk-|gh[pousr]_|github_pat_)[^\s"',;)]+/g, "[masqué]").replace(/\bBearer\s+\S+/gi, "Bearer [masqué]").replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "[adresse]");
  for (const [dir, name] of [[hide.root, "<KSP>"], [DATA, "<données DTK>"], [path.join(__dirname, ".."), "<DTK>"], [os.homedir(), "~"]])
    if (dir && dir.length > 3) for (const d of new Set([dir, dir.replace(/\\/g, "/"), dir.replace(/\\/g, "\\\\")])) t = t.replace(new RegExp(rx(d), "gi"), () => name);
  t = t.replace(/(?<![A-Za-z])[A-Za-z]:[\\/]+(?:[^\\/:*?"<>|\r\n]+[\\/]+)*/g, "…\\").replace(/\/(home|Users)\/[^/\s]+/g, "~");
  for (const n of (hide.names || []).slice().sort((a, b) => b.length - a.length)) t = swap(t, n, "[partie]");
  return t;
}

// ---- Ce que le serveur et la page signalent pendant la session ----
let notes = [], page = {}, wakeup = null;
let holes = []; // plus long silence entre deux phrases de chaque réplique, en millisecondes
let turns = []; // délais des derniers échanges à la voix, en millisecondes
const STEPS = [["ecoute", "fin de phrase reconnue"], ["texte", "transcription"], ["reponse", "réponse"], ["voix", "premier son"], ["total", "attente totale"]];
const median = l => l.slice().sort((a, b) => a - b)[Math.floor(l.length / 2)];
const calls = {}; // dernière réponse de Claude, de la voix et du micro
const hour = at => new Date(at).toLocaleTimeString("fr-CH", { hour12: false });
function note(from, text) {
  const s = String(text || "").replace(/\s+/g, " ").trim().slice(0, 300); if (!s) return;
  const last = notes.find(n => n.from === from && n.text === s);
  if (last) { last.n++; last.at = Date.now(); } else { notes = notes.concat({ from, text: s, n: 1, at: Date.now() }).slice(-20); if (wakeup) wakeup(); }
}
const WATCH = { "/api/rp": "Claude", "/api/tts": "Voix", "/api/stt": "Micro (transcription)", "/api/voice/sample": "Extrait de voix" };
function watch(req, res, next) {
  const name = req.method === "POST" && WATCH[req.path]; if (!name) return next();
  const t0 = Date.now(), json = res.json;
  let error = "";
  res.json = function (o) { if (res.statusCode >= 400) error = String((o && o.error) || "sans détail") + (o && o.detail ? " (" + o.detail + ")" : ""); return json.call(this, o); };
  res.on("finish", () => {
    calls[name] = { at: Date.now(), ms: Date.now() - t0, ok: res.statusCode < 400, code: res.statusCode };
    if (res.statusCode >= 400) note(name, res.statusCode + " " + error);
  });
  next();
}

// ---- Journaux : seulement les lignes d'erreur, le reste raconte la partie ----
const BAD = /erreur|error|exception|traceback|impossible|injoignable|échou|✗|\[arrêt (?!0\]|null\])/i;
function logs() {
  const out = [];
  for (const [f, n] of [["serveur", 6], ["pont", 6], ["maj", 3], ["serveur-precedent", 3], ["pont-precedent", 3]]) {
    const l = readTail(path.join(DATA, "journaux", f + ".log")).split(/\r?\n/).filter(x => BAD.test(x) && !/→ envoyé/.test(x)).map(x => x.trim().slice(0, 300));
    for (const x of [...new Set(l)].slice(-n)) out.push(f + " : " + x);
  }
  return out;
}

const yes = v => v ? "oui" : "non";
// Numéro de version d'un mod, lu dans son fichier .version (format KSP-AVC). "" s'il n'en donne pas.
function modVersion(dir) {
  let f; try { f = fs.readdirSync(dir).find(n => /\.version$/i.test(n)); } catch (e) {}
  const v = f && (readJson(path.join(dir, f)) || {}).VERSION;
  return !v ? "" : typeof v === "string" ? v : [v.MAJOR, v.MINOR, v.PATCH].filter(x => x != null).join(".");
}
// s : ce que server.js sait à cet instant. Rend le texte complet, déjà masqué.
async function build(s, now = Date.now()) {
  const root = s.saves.root, gd = d => !!root && fs.existsSync(path.join(root, "GameData", d));
  const ver = d => root ? modVersion(path.join(root, "GameData", d)) : "", has = d => d + " " + (gd(d) ? ver(d) || "oui" : "non");
  let user = ""; try { user = os.userInfo().username; } catch (e) {}
  // Les noms ne sont masqués que dans les textes venus d'ailleurs : une partie nommée « Micro » ou « DTK » ne doit pas trouer le rapport.
  const names = s.saves.saves.flatMap(x => [x.name, x.title]).concat(s.saves.save, s.link.open, user).filter(n => n && !/^(dtk|ksp)$/i.test(n));
  const m = x => clean(x, { root, names });
  const live = (s.data && s.data.live) || {}, contracts = (s.data && s.data.save && s.data.save.contracts) || [];
  const klog = root ? await scan(path.join(root, "KSP.log")) : null;
  const game = /Version\s+(\d+\.\d+\.\d+)/i.exec(root ? readTail(path.join(root, "readme.txt"), 20000) : "");
  const dtk = contracts.filter(c => c && c.id), by = st => dtk.filter(c => String(c.state).toLowerCase() === st);
  const act = s.mod.action, fly = s.fly && s.fly.label ? s.fly : null;
  const L = [], h = t => L.push("", "## " + t), li = (k, x) => L.push("- " + k + " : " + x);

  L.push("# Rapport DTK Enterprise", "", "Fait le " + new Date(now).toLocaleString("fr-CH", { hour12: false }));
  h("Versions");
  li("DTK", VERSION + (process.env.DTK_APP ? " (application)" : " (play.bat)"));
  li("Système", os.type() + " " + os.release() + ", Node " + process.versions.node);
  if (page.fenetre) li("Fenêtre", page.fenetre);
  h("KSP");
  li("Dossier de KSP trouvé", yes(root) + (game ? ", version " + game[1] : "") + (s.saves.error ? " (" + m(s.saves.error) + ")" : ""));
  li("KSP ouvert", s.running === null ? "inconnu" : yes(s.running));
  li("Pont démarré", yes(s.saves.bridge) + ", " + s.saves.saves.length + " partie(s) vue(s)");
  li("Partie reliée à ce bureau", yes(s.saves.save) + (s.link.open ? ", mais KSP en a ouvert une autre" : s.link.missing ? ", mais introuvable dans KSP" : ""));
  li("Données de la partie reçues", s.at ? "oui, il y a " + Math.round((now - s.at) / 1000) + " s" : "non");
  li("Jeu en direct (kRPC)", live.available ? "oui" : "non" + (live.reason ? " (" + m(live.reason) + ")" : ""));
  li("Mods présents", ["kRPC", "MechJeb2", "ContractConfigurator", "DTKContracts", "RealSolarSystem"].map(has).join(", "));
  if (root && mods.krpcVersion(root)) li("Démarrage automatique de kRPC", mods.krpcOff(root) ? "coupé" : "actif");
  if (s.game && s.game.error) li("Dernier lancement de KSP depuis DTK", m(s.game.error));
  li("Missions DTK dans la partie", dtk.length ? by("active").length + " en cours, " + by("completed").length + " réussie(s), " + (by("failed").length + by("deadlineexpired").length) + " échouée(s), " + by("offered").length + " proposée(s)" : "aucune vue");
  const seen = (s.data && s.data.quests) || [], nb = (st, dtk) => seen.filter(c => c.state === st && !!c.optional === dtk).length;
  li("Contrats affichés dans DTK", seen.length ? "carrière " + nb("active", false) + " en cours et " + nb("offered", false) + " proposé(s), DTK " + nb("active", true) + " en cours et " + nb("offered", true) + " proposée(s)" : "aucun" + (live.contracts_note ? " (" + m(live.contracts_note) + ")" : ""));
  const net = s.data && s.data.network;
  li("Réseau", !net ? "pas encore calculé" + (s.data && s.data.network_note ? " (" + m(s.data.network_note) + ")" : "") + (live.network_note ? " (" + m(live.network_note) + ")" : "") : "d'après " + (net.source === "jeu" ? "le jeu ouvert" : "la sauvegarde" + (live.network_note ? ", car le jeu a répondu « " + m(live.network_note) + " »" : "")) + ", " + net.craft.length + " engin(s), dont " + net.craft.filter(c => c.link === true).length + " relié(s), " + net.craft.filter(c => c.link === false).length + " coupé(s), " + net.craft.filter(c => c.lat != null).length + " placé(s) sur la carte, " + net.craft.filter(c => !c.read).length + " aux antennes inconnues, couverture " + net.cover + " %" + (net.on ? "" : ", CommNet désactivé"));
  const shop = s.data && s.data.atelier;
  li("Calcul des fusées", !shop ? "pièces pas encore lues" : shop.known + " pièces lues " + (shop.exact ? "telles que KSP les charge" : "dans leurs fichiers") + ", traînée " + (shop.aero ? "du jeu" : "approchée"));
  if (s.plans) li("Plans de fusées", m(s.plans));
  if (s.vols) li("Journal des vols", s.vols);
  if (shop) li("Pièces disponibles", (shop.total || 0) + ", d'après " + (shop.source === "jeu" ? "le jeu ouvert" : "la sauvegarde") + ", parachutes : " + (((shop.names || {}).Parachutes || []).join(", ") || "aucun") + ((shop.ids || []).length ? ". Noms internes : " + shop.ids.join(", ") : "") + ((shop.unknown || []).length ? ". Absentes de l'index : " + shop.unknown.join(", ") : ""));
  h("Mod DTK");
  for (const x of (klog && klog.facts) || []) li("Dans le jeu", m(x));
  li("Installé", yes(gd("DTKEnterprise/DTKEnterprise.dll")) + (ver("DTKEnterprise") ? ", fichier " + ver("DTKEnterprise") : ""));
  li("Répond", yes(s.mod.connected) + (s.mod.state && s.mod.state.version ? ", version " + s.mod.state.version : "") + (s.mod.connected && s.mod.note ? " (" + m(s.mod.note) + ")" : !s.mod.connected && s.hint ? " (" + m(s.hint) + ")" : ""));
  li("Peut écrire dans la partie", yes(s.mod.ready));
  li("Dernière écriture", act ? act.label + ", état « " + act.status + " »" + (act.result ? " : " + m(act.result) : "") : "aucune depuis le démarrage");
  if (fly) li("Dernier pilotage", fly.label.replace(/ : « .* »/, "") + ", état « " + fly.status + " »" + (fly.result ? " : " + m(fly.result) : ""));
  h("Voix, micro et IA");
  li("Clés enregistrées", "Claude " + yes(process.env.ANTHROPIC_API_KEY) + ", OpenAI " + yes(process.env.OPENAI_API_KEY));
  li("Modèle", s.model + ", voix " + (process.env.TTS_PROVIDER || "aucune"));
  const rep = Object.entries(require("./modele").times);
  if (rep.length) li("Réponses de Claude", rep.map(([n, l]) => n + " médiane " + (median(l) / 1000).toFixed(1) + " s, au pire " + (Math.max(...l) / 1000).toFixed(1) + " s (" + l.length + ")").join(", "));
  li("Micro", page.micro || "pas encore vérifié");
  for (const n of Object.values(WATCH)) if (calls[n]) li(n, (calls[n].ok ? "a répondu" : "en erreur (" + calls[n].code + ")") + " à " + hour(calls[n].at) + ", en " + (calls[n].ms / 1000).toFixed(1) + " s");
  if (turns.length) li("Délais à la voix (médiane de " + turns.length + ")", STEPS.map(([k, n]) => n + " " + (median(turns.map(t => t[k])) / 1000).toFixed(1) + " s").join(", "));
  const co = Object.entries(require("./reseau").opened);
  if (co.length) li("Ouverture des connexions", co.map(([n, l]) => n + " médiane " + (median(l) / 1000).toFixed(1) + " s, au pire " + (Math.max(...l) / 1000).toFixed(1) + " s (" + l.length + ")").join(", "));
  if (holes.length) li("Silence entre les phrases", "médiane " + (median(holes) / 1000).toFixed(2) + " s, au pire " + (Math.max(...holes) / 1000).toFixed(2) + " s");
  h("Dernières erreurs");
  const errs = notes.map(n => hour(n.at) + " " + n.from + " : " + n.text + (n.n > 1 ? " (" + n.n + " fois)" : "")).concat(logs(), ((klog && klog.errors) || []).map(x => "KSP.log : " + x));
  L.push(...(errs.length ? errs.map(e => "- " + m(e)) : ["Aucune erreur notée."]));
  return clean(L.join("\n") + "\n", { root });
}

function routes(app, info, envoi) {
  const make = async () => build(await info());
  wakeup = envoi.start(make);
  app.get("/api/rapport", async (req, res) => {
    try { res.json({ text: await make(), envoi: envoi.status() }); } catch (e) { res.status(500).json({ error: clean(e.message) }); }
  });
  // La page seule connaît le micro et ses propres erreurs.
  app.post("/api/rapport/page", (req, res) => {
    const b = req.body || {}, short = x => String(x).replace(/\s+/g, " ").slice(0, 120);
    if (b.micro) page.micro = short(b.micro);
    if (b.fenetre) page.fenetre = short(b.fenetre);
    if (b.erreur) note("Page", b.erreur);
    if (Number.isFinite(b.silence) && b.silence >= 0) holes = holes.concat(b.silence).slice(-20);
    if (b.delais && STEPS.every(([k]) => Number.isFinite(b.delais[k]) && b.delais[k] >= 0)) turns = turns.concat(b.delais).slice(-20);
    res.json({ ok: true });
  });
  app.post("/api/rapport/envoi", async (req, res) => {
    const on = (req.body || {}).on;
    if (typeof on !== "boolean") return res.status(400).json({ error: "choix manquant" });
    if (on) await envoi.enable(); else envoi.disable();
    res.json(envoi.status());
  });
}
module.exports = { build, clean, note, watch, routes, VERSION };
