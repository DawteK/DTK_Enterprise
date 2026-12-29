"use strict";
/*
 Mise en route sans fichier à éditer : clés API, connexion GitHub, choix de la partie KSP.
 Les clés restent sur la machine du joueur (server/.env) et ne ressortent jamais par l'API.
*/
const fs = require("fs");
const path = require("path");

const ENV = process.env.DTK_ENV_FILE || path.join(__dirname, ".env");
const CHOICE = process.env.DTK_CHOICE_FILE || path.join(__dirname, "ksp_choice.json"); // relu par ksp-bridge/bridge.py
const GH = process.env.GITHUB_BASE || "https://github.com";
// Identifiant PUBLIC de l'application OAuth GitHub « DTK Enterprise » (ce n'est pas un secret).
const GITHUB_CLIENT_ID = "";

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
  const vars = { [p.env]: key };
  if (name === "openai" && !["openai", "elevenlabs"].includes((process.env.TTS_PROVIDER || "").toLowerCase())) vars.TTS_PROVIDER = "openai";
  try { envSet(vars); } catch (e) { return { ok: false, error: "Impossible d'écrire server/.env : " + e.message }; }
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
let bridge = null; // { at, root, error, saves:[{name,title,mode,at}] } publié par le pont
function setBridge(b) {
  b = b || {};
  bridge = { at: Date.now(), root: String(b.root || ""), error: String(b.error || ""), saves: Array.isArray(b.saves) ? b.saves.slice(0, 100) : [] };
}
const bridgeOn = () => !!bridge && Date.now() - bridge.at < 45000;
const saves = () => ({ bridge: bridgeOn(), root: bridge ? bridge.root : "", error: bridge ? bridge.error : "", saves: bridge ? bridge.saves : [], save: choice.save });
// Titre interne de la partie choisie : le mod annonce ce titre, on peut donc repérer une autre partie ouverte.
const expectedTitle = () => { const s = choice.save && bridge && bridge.saves.find(x => x.name === choice.save); return (s && s.title) || ""; };

module.exports = { envSet, setKey, githubStart, githubPoll, choice: () => choice, setChoice, setBridge, bridgeOn, saves, expectedTitle };
