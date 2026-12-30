"use strict";
/*
 Mise en route sans fichier à éditer : clés API, connexion GitHub, choix de la partie KSP.
 Les clés restent sur la machine du joueur (server/.env, ou cles.bin chiffré dans l'application Windows) et ne ressortent jamais par l'API.
*/
const fs = require("fs");
const path = require("path");

const { DATA } = require("./paths");
const ENV = process.env.DTK_ENV_FILE || path.join(DATA, ".env");
const CHOICE = process.env.DTK_CHOICE_FILE || path.join(DATA, "ksp_choice.json"); // relu par ksp-bridge/bridge.py
const GH = process.env.GITHUB_BASE || "https://github.com";
// Identifiant PUBLIC de l'application OAuth GitHub « DTK Enterprise » (ce n'est pas un secret).
const GITHUB_CLIENT_ID = "";

// ---- Clés, dans l'application Windows : chiffrées par le programme principal (app/cles.js), jamais en clair sur le disque ----
const port = process.env.DTK_CLES ? process.parentPort : null, waiting = new Map();
let asks = 0;
if (port) port.on("message", e => { const d = e.data || {}, f = waiting.get(d.clesFait); if (f) { waiting.delete(d.clesFait); f(d.error); } });
function keySet(vars) {
  if (!port) return envSet(vars);
  return new Promise((ok, ko) => {
    const id = ++asks, t = setTimeout(() => { waiting.delete(id); ko(new Error("pas de réponse")); }, 10000);
    waiting.set(id, err => { clearTimeout(t); if (err) return ko(new Error(err)); Object.assign(process.env, vars); ok(); });
    port.postMessage({ cles: vars, id });
  });
}

// ---- server/.env ----
function envSet(vars) {
  let txt = "";
  try { txt = fs.readFileSync(ENV, "utf8"); }
  catch (e) { try { txt = fs.readFileSync(path.join(__dirname, ".env.example"), "utf8"); } catch (e2) {} }
  const eol = txt.includes("\r\n") ? "\r\n" : "\n";
  for (const [k, v] of Object.entries(vars)) {
    const re = new RegExp("^" + k + "=.*$", "gm"), line = k + "=" + v;
    if (re.test(txt)) txt = txt.replace(re, () => line);
    else txt += (txt && !txt.endsWith("\n") ? eol : "") + line + eol;
  }
  fs.writeFileSync(ENV, txt);
  Object.assign(process.env, vars);
}

const PROVIDERS = {
  anthropic: { env: "ANTHROPIC_API_KEY", nom: "Claude", url: (process.env.ANTHROPIC_BASE || "https://api.anthropic.com") + "/v1/models?limit=1", hdr: k => ({ "x-api-key": k, "anthropic-version": "2023-06-01" }) },
  openai: { env: "OPENAI_API_KEY", nom: "OpenAI", url: (process.env.OPENAI_BASE || "https://api.openai.com") + "/v1/models", hdr: k => ({ authorization: "Bearer " + k }) }
};
// Essaie la clé (appel gratuit) puis l'enregistre. Seul un refus net (401) l'écarte.
async function setKey(name, raw) {
  const p = Object.prototype.hasOwnProperty.call(PROVIDERS, name) ? PROVIDERS[name] : null;
  const key = String(raw || "").trim();
  if (!p) return { ok: false, error: "Service inconnu." };
  if (!/^[\w-]{20,}$/.test(key)) return { ok: false, error: "Cette clé " + p.nom + " semble incomplète : recopie-la en entier." };
  let checked = false;
  try {
    const r = await fetch(p.url, { headers: p.hdr(key), signal: AbortSignal.timeout(10000) });
    if (r.status === 401) return { ok: false, error: p.nom + " refuse cette clé. Vérifie-la, ou crée-en une nouvelle." };
    checked = r.ok;
  } catch (e) {}
  const vars = {};
  if (name === "openai" && !["openai", "elevenlabs"].includes((process.env.TTS_PROVIDER || "").toLowerCase())) vars.TTS_PROVIDER = "openai";
  try { await keySet({ [p.env]: key }); if (Object.keys(vars).length) envSet(vars); } catch (e) { return { ok: false, error: "Impossible d'enregistrer la clé : " + e.message }; }
  return { ok: true, checked };
}

// ---- GitHub : connexion par code (device flow), sans jeton à fabriquer ni secret ----
let device = null; // { code, interval, until }
const clientId = () => process.env.GITHUB_CLIENT_ID || GITHUB_CLIENT_ID;
async function ghPost(p, body) {
  const r = await fetch(GH + p, { method: "POST", headers: { accept: "application/json", "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000) });
  return r.json();
}
async function githubStart() {
  if (!clientId()) return { unavailable: true };
  try {
    const j = await ghPost("/login/device/code", { client_id: clientId(), scope: "gist" });
    if (!j.device_code) return { unavailable: true, error: j.error_description || "GitHub n'a pas répondu comme prévu." };
    device = { code: j.device_code, until: Date.now() + (j.expires_in || 900) * 1000 };
    return { code: j.user_code, url: j.verification_uri, interval: j.interval || 5 };
  } catch (e) { return { error: "GitHub est injoignable. Vérifie ta connexion internet." }; }
}
async function githubPoll() {
  if (!device || Date.now() > device.until) { device = null; return { error: "Le code a expiré. Recommence." }; }
  try {
    const j = await ghPost("/login/oauth/access_token", { client_id: clientId(), device_code: device.code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" });
    if (j.access_token) { device = null; return { token: j.access_token }; }
    if (j.error === "authorization_pending") return { pending: true };
    if (j.error === "slow_down") return { pending: true, interval: j.interval || 10 };
    device = null;
    return { error: j.error === "access_denied" ? "Connexion refusée sur GitHub." : "Le code a expiré. Recommence." };
  } catch (e) { return { pending: true }; } // coupure passagère : la page réessaiera
}

// ---- Partie KSP choisie (vide = la plus récente, comme avant) ----
let choice = { save: "", root: "", game: "" };
try { choice = Object.assign(choice, JSON.parse(fs.readFileSync(CHOICE, "utf8"))); } catch (e) {}
function setChoice(patch) { Object.assign(choice, patch); fs.writeFileSync(CHOICE, JSON.stringify(choice)); }
let bridge = null; // { at, root, error, current, saves:[{name,title,mode,at,born}] } publié par le pont
function setBridge(b) {
  b = b || {};
  bridge = { at: Date.now(), root: String(b.root || ""), error: String(b.error || ""), current: String(b.current || ""), saves: Array.isArray(b.saves) ? b.saves.slice(0, 100) : [], calc: Number.isInteger(b.calc) && b.calc > 0 && b.calc < 65536 ? b.calc : 0 };
}
const bridgeOn = () => !!bridge && Date.now() - bridge.at < 45000;
const saves = () => ({ bridge: bridgeOn(), root: bridge ? bridge.root : "", error: bridge ? bridge.error : "", current: bridge ? bridge.current : "", saves: bridge ? bridge.saves : [], save: choice.save });
const list = () => (bridge && bridge.saves) || [];
const okName = n => typeof n === "string" && !!n && !/[\\/]/.test(n) && n !== "." && n !== "..";
// Ce que le mod doit trouver ouvert dans KSP. twin : une copie porte le même titre interne, il ne suffit donc pas.
function expected() {
  const s = list().find(x => x.name === choice.save), title = (s && s.title) || "";
  return { folder: choice.save, title, twin: !!title && list().filter(x => x.title === title).length > 1 };
}
/* La sauvegarde de ce bureau et celle ouverte dans le jeu sont-elles bien la même ?
   wrong : ce que dit le mod (sûr). Sans mod, le jeu en marche et une AUTRE sauvegarde enregistrée
   à l'instant sont un indice : on prévient, sans affirmer. */
function link(wrong, live, modOn) {
  const l = list(), mine = l.find(x => x.name === choice.save), last = l.slice().sort((a, b) => b.at - a.at)[0];
  let open = "", sure = false;
  if (wrong) { sure = true; const m = l.filter(x => x.name.toLowerCase() === wrong.toLowerCase()), t = l.filter(x => x.title === wrong); open = m.length ? m[0].name : t.length === 1 ? t[0].name : wrong; }
  else if (!modOn && live && choice.save && last && last.name !== choice.save && Date.now() - last.at < 10 * 60 * 1000) open = last.name;
  return { save: choice.save, missing: bridgeOn() && l.length > 0 && !!choice.save && !mine, unlinked: !!choice.game && !choice.save && l.length > 0, open, sure, known: l.some(x => x.name === open) };
}
// Dossier renommé dans KSP : le pont reprend la progression des missions sous le nouveau nom.
function renamed(from, to) {
  if (!okName(from) || !okName(to) || from === to) return false;
  setChoice({ renamed: Object.assign({}, choice.renamed, { [to]: from }) });
  return true;
}

// Partie effacée puis recréée sous le même nom : ses missions repartent de zéro.
function fresh(name) {
  if (!okName(name)) return false;
  const r = Object.assign({}, choice.renamed); delete r[name];
  setChoice({ renamed: r, fresh: Object.assign({}, choice.fresh, { [name]: Date.now() }) });
  return true;
}
const calcPort = () => bridgeOn() ? bridge.calc : 0; // là où le pont répond aux calculs de fusée
module.exports = { calcPort, fresh, envSet, setKey, githubStart, githubPoll, choice: () => choice, setChoice, setBridge, bridgeOn, saves, expected, link, renamed, okName };
