"use strict";
/*
 Pilotage MechJeb : l'équipe de vol PROPOSE, le directeur VALIDE, le pont Python EXÉCUTE, puis rend compte.
 Même garde-fou que mod.js : l'accord est vérifié ici, jamais laissé à la seule appréciation de l'IA.
*/
const crypto = require("crypto");
const { isGo } = require("./mod");

const TTL_MS = 10 * 60 * 1000;    // une proposition oubliée ne doit pas partir une heure plus tard
const PICKUP_MS = 45 * 1000;      // validée mais pas prise par le pont : on renonce plutôt que de partir en retard
const REPORT_MS = 60 * 1000;      // prise par le pont, mais sans compte-rendu
const LABELS = { ascent: "Mise en orbite (ascension)", exec_node: "Exécuter les manœuvres planifiées", land: "Atterrissage automatique", abort: "Couper le pilote automatique" };

let action = null; // { id, action, params, label, status: pending|confirmed|running|done|failed|unknown|cancelled|expired, result, at }
let heard = () => {}; // prévenu à chaque changement d'état d'une manœuvre (registre.js)
let blocked = () => ""; // raison qui empêche de piloter maintenant (fournie par server.js)

function end(status, result) { action.status = status; if (result) action.result = result; heard(action); }
function expire() {
  if (!action) return;
  const now = Date.now();
  if (action.status === "pending" && now - action.at > TTL_MS) end("expired");
  else if (action.status === "confirmed" && now - action.okAt > PICKUP_MS) end("failed", "Rien n'a été lancé : le lien avec KSP n'a pas pris la manœuvre à temps.");
  else if (action.status === "running" && now - action.runAt > REPORT_MS) end("unknown", "KSP n'a pas confirmé la manœuvre. Vérifie dans le jeu avant de recommencer.");
}
function pending() { expire(); return action && action.status === "pending" ? action : null; }

function propose(input) {
  input = input || {};
  expire();
  const a = input.action;
  if (!Object.prototype.hasOwnProperty.call(LABELS, a)) return { ok: false, msg: "Manœuvre inconnue : ascent, exec_node, land ou abort." };
  if (action && ["confirmed", "running"].includes(action.status)) return { ok: false, msg: "Une manœuvre est déjà en cours de lancement." };
  const params = {};
  let label = LABELS[a];
  if (a === "ascent") {
    const km = input.altitude_km == null ? 100 : Number(input.altitude_km), inc = input.inclination == null ? 0 : Number(input.inclination);
    if (!(km > 0 && km <= 1e6) || !(Math.abs(inc) <= 180)) return { ok: false, msg: "Altitude ou inclinaison invalide." };
    params.altitude_m = Math.round(km * 1000); params.inclination = inc;
    label += " à " + km.toLocaleString("fr-CH", { maximumFractionDigits: 1 }) + " km, inclinaison " + inc.toLocaleString("fr-CH", { maximumFractionDigits: 1 }) + "°";
  }
  if (action && action.status === "pending") end("replaced");
  action = { id: crypto.randomUUID(), action: a, params, label, status: "pending", result: "", at: Date.now() };
  heard(action);
  return { ok: true, msg: "Proposition affichée au directeur, RIEN n'est lancé : " + label + ". Attends son accord." };
}
function confirm(id) {
  const a = pending();
  if (!a) return { ok: false, msg: action && action.status === "expired" ? "La proposition a expiré." : "Aucune manœuvre en attente." };
  if (id !== a.id) return { ok: false, msg: "Cette proposition a été remplacée par une autre." };
  const why = blocked();
  if (why) return { ok: false, msg: "Rien n'est lancé : " + why + "." };
  a.okAt = Date.now(); end("confirmed");
  return { ok: true, msg: "Accord reçu, manœuvre transmise au pilotage : " + a.label + "." };
}
function cancel(id) {
  expire();
  if (!action || !["pending", "confirmed"].includes(action.status) || (id && id !== action.id)) return { ok: false, msg: "Aucune manœuvre à annuler." };
  end("cancelled");
  return { ok: true, msg: "Manœuvre annulée, rien n'a été lancé." };
}
// Le pont réserve la manœuvre juste avant de l'exécuter : elle ne peut partir qu'une fois.
function start(id) {
  expire();
  if (!action || action.id !== id || action.status !== "confirmed" || blocked()) return { ok: false };
  action.runAt = Date.now(); end("running");
  return { ok: true };
}
function report(b) {
  expire();
  if (!action || (b && b.id !== action.id) || !["running", "unknown"].includes(action.status)) return { ok: false };
  end(b.ok ? "done" : "failed", String(b.msg || "").slice(0, 300) || (b.ok ? "Manœuvre lancée." : "La manœuvre a échoué."));
  return { ok: true };
}
function reset() { expire(); if (action && ["pending", "confirmed"].includes(action.status)) end("cancelled"); else if (action && action.status === "running") end("unknown"); action = null; }

function tools() {
  return [
    { name: "propose_flight", description: "Proposer une manœuvre pilotée par MechJeb. NE lance RIEN : une carte s'affiche et le directeur valide ou refuse. À utiliser quand le directeur demande une opération de vol (mise en orbite, manœuvre, atterrissage).", input_schema: { type: "object", properties: { action: { type: "string", enum: Object.keys(LABELS) }, altitude_km: { type: "number" }, inclination: { type: "number" } }, required: ["action"] } },
    { name: "confirm_flight", description: "Lancer la manœuvre EN ATTENTE. Uniquement si le dernier message du directeur est un accord explicite (« oui », « go », « valide »).", input_schema: { type: "object", properties: {}, required: [] } },
    { name: "cancel_flight", description: "Annuler la manœuvre en attente, si le directeur refuse.", input_schema: { type: "object", properties: {}, required: [] } }
  ];
}
// ctx.flyId : manœuvre déjà affichée AVANT ce message ; ctx.userText : dernier message du directeur.
function toolRun(name, input, ctx) {
  if (name === "propose_flight") return propose(input).msg;
  if (name === "cancel_flight") return cancel().msg;
  if (name === "confirm_flight") {
    if (!ctx.flyId) return "Rien n'est lancé : le directeur doit d'abord voir la manœuvre, puis donner son accord.";
    if (!isGo(ctx.userText)) return "Rien n'est lancé : l'accord du directeur n'est pas explicite. Demande-lui un oui clair, ou de cliquer sur « Valider ».";
    return confirm(ctx.flyId).msg;
  }
  return "Outil inconnu.";
}
// canFly : ce personnage peut piloter, et répond au directeur (pas à une consigne automatique).
function inject(canFly) {
  expire();
  if (!action) return "";
  const l = "« " + action.label + " »";
  if (action.status === "pending") return "\n\n[VOL : la manœuvre " + l + " est affichée et ATTEND l'accord du directeur. Rien n'est lancé." + (canFly ? " S'il accepte clairement, utilise confirm_flight ; s'il refuse, cancel_flight." : "") + "]";
  if (["confirmed", "running"].includes(action.status)) return "\n\n[VOL : le directeur a validé " + l + " ; le pilotage la lance.]";
  return "";
}
function status() { expire(); return action || { status: "idle" }; }

module.exports = { watch: f => { heard = f; }, propose, confirm, cancel, start, report, reset, pending, tools, toolRun, inject, status, setBlocked: f => { blocked = f; } };
