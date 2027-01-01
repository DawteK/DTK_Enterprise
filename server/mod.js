"use strict";
/*
 Écriture dans KSP via le mod natif (mod/DTKEnterprise.dll, 127.0.0.1:8900).
 Garde-fou : la secrétaire PROPOSE, le directeur VALIDE (bouton ou voix), le mod APPLIQUE.
 Une proposition ne s'applique qu'une fois, expire, et reste liée à la partie où elle est née.
*/
const crypto = require("crypto"), fs = require("fs"), path = require("path");

const BASE = process.env.KSP_MOD_URL || "http://127.0.0.1:8900";

// En mode application, le même jeton que celui créé par le mod C# est requis.
// Le mode développement non packagé reste utilisable sans installation KSP.
function loadBridgeToken() {
  if (process.env.DTK_KSP_TOKEN) {
    const token = String(process.env.DTK_KSP_TOKEN).trim();
    if (!/^[0-9a-f]{64}$/i.test(token)) throw new Error("Jeton KSP invalide.");
    return token;
  }
  const dataDir = process.env.DTK_DATA_DIR ||
    (process.env.APPDATA && path.join(process.env.APPDATA, "DTK Enterprise", "donnees"));
  if (!dataDir) throw new Error("Dossier de données DTK introuvable pour l'authentification KSP.");
  let token;
  try {
    token = fs.readFileSync(path.join(dataDir, "bridge.token"), "utf8").replace(/^\\uFEFF/, "").trim();
  } catch (e) {
    throw new Error("Jeton KSP absent. Lance KSP avec le mod DTK installé.");
  }
  if (!/^[0-9a-f]{64}$/i.test(token)) throw new Error("Jeton KSP absent ou invalide. Lance KSP avec le mod DTK installé.");
  return token;
}
const expectedVersion = (() => {
  if (!process.env.DTK_APP) return "";
  try {
    const f = path.join(process.env.DTK_MOD_DIR || "", "mod", "DTKEnterprise.version");
    const v = JSON.parse(fs.readFileSync(f, "utf8").replace(/^\uFEFF/, "")).VERSION;
    if (![v.MAJOR, v.MINOR, v.PATCH].every(Number.isInteger)) return null;
    return [v.MAJOR, v.MINOR, v.PATCH].join(".");
  } catch (e) { return null; }
})();
const TTL_MS = 10 * 60 * 1000;   // une proposition oubliée ne doit pas s'appliquer une heure plus tard
const FRESH_MS = 15 * 1000;      // au-delà, on ne présente plus les chiffres du mod comme « en direct »
// Mêmes plafonds que mod/src/DTKEnterprise.cs : le montant affiché doit être celui appliqué.
const KINDS = {
  funds: { max: 1000000, nom: "fonds", field: "funds" },
  science: { max: 1000, nom: "science", field: "science" },
  reputation: { max: 100, nom: "réputation", field: "reputation" }
};

let live = null;      // dernier /state valide du mod
let liveAt = 0;
let connected = false;
let note = "";        // pourquoi on ne peut pas écrire
let expected = null;  // sauvegarde de ce bureau : { folder, title, twin } (null = jamais réglé, réservé aux tests)
let other = "";       // partie ouverte dans KSP si ce n'est pas la bonne
let inflight = null;
let action = null;    // proposition courante ou dernier résultat
let heard = () => {}; // prévenu à chaque changement d'état d'une action (registre.js)
const immersion = require("./immersion");
const set = (a, status, result) => { a.status = status; if (result) { a.result = result; a.said = immersion.rp(result); } heard(a); };   // said : ce que l'équipe en dit

const fmt = n => Math.round(n * 100 % 100) ? n.toLocaleString("fr-CH", { maximumFractionDigits: 2 }) : Math.round(n).toLocaleString("fr-CH");
const amount = (k, n) => fmt(n) + (k.field === "funds" ? "\u00a0$" : "");
const change = (k, n) => signed(n) + (k.field === "funds" ? "\u00a0$" : " en " + k.nom);   // « +5 000 $ », « +10 en science »
const signed = n => (n > 0 ? "+" : "−") + fmt(Math.abs(n));

async function call(path, payload) {
  const headers = payload ? { "content-type": "application/json; charset=utf-8" } : {};
  if (process.env.DTK_APP === "1") headers.Authorization = "Bearer " + loadBridgeToken();
  const r = await fetch(BASE + path, {
    method: payload ? "POST" : "GET",
    headers,
    body: payload ? JSON.stringify(payload) : undefined,
    signal: AbortSignal.timeout(5000)
  });
  // Une réponse illisible vient quand même d'un mod présent : ne pas la confondre avec « pas de mod ».
  const body = await r.json().catch(() => ({ error: "réponse illisible du mod" }));
  if (r.status === 401) {
    const error = new Error(body.error || "authentification du pont KSP refusée");
    error.code = "KSP_AUTH";
    throw error;
  }
  return body;
}

function runRefresh() {
  const task = (async () => {
    try {
      const s = await call("/state");
      connected = true;
      if (process.env.DTK_APP && !expectedVersion) {
        live = null; liveAt = 0; other = "";
        note = "Le fichier de version du mod DTK manque dans l'application. Répare ou réinstalle DTK Enterprise.";
        return;
      }
      if (expectedVersion && s && s.ok && String(s.version || "") !== expectedVersion) {
        live = null; liveAt = 0; other = "";
        const actual = String(s.version || "ancienne version sans numéro");
        note = "Le mod chargé dans KSP est " + actual + " ; DTK attend " + expectedVersion + ". Ferme KSP : DTK synchronisera la DLL. Relance KSP ensuite.";
        return;
      }
      const doubt = s && s.ok ? mismatch(s) : "";
      if (doubt) { live = null; liveAt = 0; note = doubt; }
      else if (s && s.ok) { live = s; liveAt = Date.now(); note = ""; }
      else {
        live = null; liveAt = 0; other = "";
        note = s && s.error === "timeout" ? frozen(s) : (s && s.error) || "réponse illisible du mod";
      }
    } catch (e) {
      connected = false; other = ""; live = null; liveAt = 0;
      note = e && e.code === "KSP_AUTH" ? "authentification du pont KSP refusée : ferme puis relance KSP et DTK" : "mod KSP non détecté";
    }
  })();
  let tracked;
  tracked = task.finally(() => { if (inflight === tracked) inflight = null; });
  inflight = tracked;
  return tracked;
}

function refresh(force) {
  if (inflight) {
    if (!force) return inflight;
    // Un refresh forcé attend la lecture en cours, puis impose une nouvelle lecture.
    // Plusieurs appels forcés simultanés partagent cette nouvelle lecture au lieu de la déclencher en cascade.
    const previous = inflight;
    return previous.catch(() => {}).then(() => {
      if (inflight && inflight !== previous) return inflight;
      return runRefresh();
    });
  }
  if (!force && Date.now() - liveAt < 2500) return Promise.resolve();
  return runRefresh();
}

function expect(e) { if (JSON.stringify(e) !== JSON.stringify(expected)) { expected = e; other = ""; live = null; liveAt = 0; } }
// Partie ouverte dans KSP contre partie de ce bureau. Au moindre doute on n'écrit pas : renvoie la raison.
function mismatch(s) {
  other = "";
  if (!expected) return "";
  if (!expected.folder) return "ce bureau n'est relié à aucune sauvegarde KSP";
  if (typeof s.folder === "string") { if (s.folder.toLowerCase() !== expected.folder.toLowerCase()) other = s.folder; }
  else { // mod d'avant la version 0.3 : il n'annonce que le titre interne
    if (!expected.title) return "je ne peux pas vérifier quelle sauvegarde est ouverte dans KSP";
    if (s.save !== expected.title) other = s.save || "une autre partie";
    else if (expected.twin) return "deux sauvegardes portent le même nom interne : ferme KSP et relance DTK pour mettre le mod à jour";
  }
  return other ? "KSP a ouvert « " + other + " », ce n'est pas la partie choisie ici" : "";
}
const openId = s => typeof s.folder === "string" ? s.folder : s.save || "";

const frozen = s => s.sleeps ? "KSP est en pause parce que sa fenêtre n'est pas devant (active « Simulate in background » dans ses réglages)" : "KSP ne répond pas (chargement en cours ?)";

const freshLive = () => (live && Date.now() - liveAt < FRESH_MS ? live : null);

function expire() {
  if (action && action.status === "pending" && Date.now() - action.at > TTL_MS) set(action, "expired");
}
function pending() { expire(); return action && action.status === "pending" ? action : null; }

async function propose(input) {
  input = input || {};
  const r = await prepare(input), k = Object.prototype.hasOwnProperty.call(KINDS, input.kind) && KINDS[input.kind];
  if (r.ok) heard(action);
  else if (k && Number.isFinite(input.delta)) heard({ id: crypto.randomUUID(), label: (input.delta ? change(k, input.delta) : "0"), reason: input.reason, status: "failed", result: "Pas même proposé : " + r.msg });
  return r;
}
async function prepare(input) {
  const k = Object.prototype.hasOwnProperty.call(KINDS, input.kind) ? KINDS[input.kind] : null;
  if (!k) return { ok: false, msg: "Type inconnu : funds, science ou reputation." };
  const asked = typeof input.delta === "number" ? input.delta : NaN;
  if (!Number.isFinite(asked)) return { ok: false, msg: "Montant invalide." };
  if (action && action.status === "applying") return { ok: false, msg: "Une action est déjà en cours d'application." };
  await refresh(true);
  if (!live) return { ok: false, msg: "Impossible d'écrire dans KSP : " + note + "." };
  const before = live[k.field];
  if (typeof before !== "number") return { ok: false, msg: "Cette partie n'a pas de " + k.nom + " (il faut le mode Carrière)." };
  let delta = Math.max(-k.max, Math.min(k.max, asked));
  if (input.kind !== "reputation") delta = Math.max(delta, -Math.max(0, before)); // on ne retire pas plus que ce qu'il y a
  delta = Math.round(delta * 100) / 100;
  if (!delta) return { ok: false, msg: "Rien à modifier : le montant est nul." };
  const reason = String(input.reason || "").replace(/["\\\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 160);
  if (pending()) set(action, "replaced");
  action = {
    id: crypto.randomUUID(), kind: input.kind, delta, reason, before, after: before + delta,
    label: change(k, delta), save: openId(live), status: "pending", result: "", at: Date.now()
  };
  const capped = delta !== asked ? " Montant ramené à la limite autorisée." : "";
  return { ok: true, msg: "Proposition affichée au directeur, RIEN n'est encore appliqué : " + action.label + "." + capped };
}

// by : « bouton » quand le directeur a cliqué, sinon il a parlé et la réplique en cours donne déjà le résultat.
async function confirm(id, by) {
  const a = pending();
  if (!a) return { ok: false, msg: action && action.status === "expired" ? "La proposition a expiré." : "Aucune proposition en attente." };
  if (id !== a.id) return { ok: false, msg: "Cette proposition a été remplacée par une autre." };
  a.by = by || "voix"; set(a, "applying"); // posé AVANT tout await : un double clic ne peut pas créditer deux fois
  const end = (status, result) => { a.endedAt = Date.now(); set(a, status, result); return { ok: status === "done", msg: result }; };
  await refresh(true);
  if (!live) return end("failed", "Rien n'a été appliqué : " + note + ".");
  if (openId(live) !== a.save) return end("failed", "Rien n'a été appliqué : tu as changé de partie depuis la proposition.");
  const k = KINDS[a.kind];
  try {
    const r = await call("/" + a.kind, { delta: a.delta, reason: a.reason, save: (expected && expected.folder) || undefined });
    if (r && r.ok) {
      if (typeof r[k.field] === "number" && live) live[k.field] = r[k.field];
      const applied = typeof r.applied === "number" ? r.applied : a.delta;
      return end("done", change(k, applied) + " appliqué dans KSP. Nouveau total : " + amount(k, r[k.field]) + ".");
    }
    if (r && r.error === "timeout" && !r.cancelled) throw new Error("timeout");
    return end("failed", "Rien n'a été appliqué : " + (r && r.error === "timeout" ? frozen(r) : (r && r.error) || "réponse illisible du mod") + ".");
  } catch (e) {
    // La demande est partie mais la réponse manque : ne jamais réessayer tout seul.
    return end("unknown", "KSP n'a pas confirmé. À vérifier dans le jeu (" + k.nom + ") avant de recommencer.");
  }
}

function cancel(id) {
  const a = pending();
  if (!a || (id && id !== a.id)) return { ok: false, msg: "Aucune proposition en attente." };
  set(a, "cancelled");
  return { ok: true, msg: "Proposition annulée, rien n'a changé dans KSP." };
}

// Le directeur a-t-il VRAIMENT donné son accord ? Vérifié ici, pas seulement par l'IA.
// En cas de doute on refuse : le bouton « Valider » reste à l'écran.
function isGo(text) {
  const raw = String(text || "").trim();
  if (!raw || raw[0] === "[" || /\?\s*$/.test(raw)) return false; // consigne automatique, ou question
  let s = " " + raw.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ") + " ";
  s = s.replace(/ (pas de|sans) (probleme|souci)s? /g, " ");   // « oui, pas de problème » est un accord
  if (/ (non|pas|jamais|annul\w*|refus\w*|attend\w*|stop|no|not|don|cancel|wait) /.test(s)) return false;
  return / (oui|ouais|go|ok|okay|d accord|valid\w*|confirm\w*|approuv\w*|vas y|allez y|feu vert|c est bon|c est parti|bien sur|absolument|fais le|faites le|entendu|yes) /.test(s);
}

const TOOL_NAMES = new Set(["propose_compte", "confirm_compte", "cancel_compte"]);
function tools() {
  return [
    { name: "propose_compte", description: "Proposer une modification RÉELLE des comptes de l'entreprise : fonds, science ou réputation. N'applique RIEN : une carte s'affiche et le directeur valide ou refuse. À appeler TOUT DE SUITE quand le directeur demande un ajout ou un retrait, sans lui redemander s'il est sûr : la carte sert à ça. S'il n'a pas donné de montant, demande-le-lui au lieu d'en inventer un.", input_schema: { type: "object", properties: { kind: { type: "string", enum: Object.keys(KINDS) }, delta: { type: "number", description: "Montant signé : positif pour ajouter, négatif pour retirer. Limites : fonds 1000000, science 1000, réputation 100." }, reason: { type: "string", description: "Motif court, en français." } }, required: ["kind", "delta", "reason"] } },
    { name: "confirm_compte", description: "Appliquer la proposition de compte EN ATTENTE. Uniquement si le dernier message du directeur est un accord explicite (« oui », « valide », « vas-y »).", input_schema: { type: "object", properties: {}, required: [] } },
    { name: "cancel_compte", description: "Annuler la proposition de compte en attente, si le directeur refuse.", input_schema: { type: "object", properties: {}, required: [] } }
  ];
}
// ctx.pendingId : proposition déjà affichée AVANT ce message ; ctx.userText : dernier message du directeur.
async function toolRun(name, input, ctx) {
  if (name === "propose_compte") return (await propose(input)).msg;
  if (name === "cancel_compte") return cancel().msg;
  if (name === "confirm_compte") {
    if (!ctx.pendingId) return "Rien n'est appliqué : le directeur doit d'abord voir la proposition, puis donner son accord.";
    if (!isGo(ctx.userText)) return "Rien n'est appliqué : l'accord du directeur n'est pas explicite. Demande-lui un oui clair, ou de cliquer sur « Valider ».";
    return (await confirm(ctx.pendingId)).msg;
  }
  return "Outil inconnu.";
}

function inject() {
  const s = freshLive(); let t = "";
  if (s) {
    const bits = Object.values(KINDS).filter(k => typeof s[k.field] === "number").map(k => k.nom + " " + amount(k, s[k.field]));
    if (bits.length) t += "\n\n[COMPTES DE L'ENTREPRISE, exacts à l'instant (ils priment sur tout autre chiffre donné ici) : " + bits.join(", ") + ".]";
  }
  if (other) t += "\n\n[ATTENTION : le centre spatial travaille en ce moment pour une AUTRE entreprise (« " + other + " »). Le vol en direct n'est pas le nôtre : préviens le directeur.]";
  const p = pending();
  if (p) t += "\n\n[COMPTES : proposition affichée, EN ATTENTE de l'accord du directeur : « " + p.label + " »" + (p.reason ? " (" + p.reason + ")" : "") + ". Rien n'est appliqué. S'il accepte clairement, utilise confirm_compte ; s'il refuse, cancel_compte.]";
  t += "\n\n[ARGENT, SCIENCE, RÉPUTATION : " + (s ? "tu peux proposer un changement avec tes outils ; il n'est appliqué qu'après l'accord du directeur." : "tu ne peux rien changer pour l'instant (" + (note || "mod KSP non détecté") + "). Si on te le demande, dis-le franchement.") + "]";
  return t;
}

// La sauvegarde lue par le pont date du dernier enregistrement : le mod donne la valeur de l'instant.
function overlay(ksp) {
  if (other && ksp && ksp.data) return Object.assign({}, ksp, { data: Object.assign({}, ksp.data, { live: { available: false, reason: note } }) });
  const s = freshLive();
  if (!s || !ksp || !ksp.data || !ksp.data.save) return ksp;
  const save = Object.assign({}, ksp.data.save);
  for (const k of Object.values(KINDS)) if (typeof s[k.field] === "number") save[k.field] = s[k.field];
  return Object.assign({}, ksp, { data: Object.assign({}, ksp.data, { save }) });
}

function status() {
  expire();
  return { connected, ready: !!freshLive(), note, state: freshLive(), action };
}

module.exports = { watch: f => { heard = f; }, wrongSave: () => other, refresh, expect, propose, confirm, cancel, pending, isGo, tools, toolRun, TOOL_NAMES, inject, overlay, status };
