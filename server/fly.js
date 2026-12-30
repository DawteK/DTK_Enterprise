"use strict";
/*
 Réglage et pilotage de MechJeb : la secrétaire ou l'équipe de vol PROPOSE, le directeur VALIDE, le pont Python EXÉCUTE, puis rend compte.
 Même garde-fou que mod.js : l'accord est vérifié ici, jamais laissé à la seule appréciation de l'IA.
*/
const crypto = require("crypto");
const { isGo } = require("./mod"), simulation = require("./simulation"), immersion = require("./immersion");

const TTL_MS = 10 * 60 * 1000;    // une proposition oubliée ne doit pas partir une heure plus tard
const PICKUP_MS = 45 * 1000;      // validée mais pas prise par le pont : on renonce plutôt que de partir en retard
const REPORT_MS = 60 * 1000;      // prise par le pont, mais sans compte-rendu
const ASKED = ["altitude_km", "inclinaison", "acceleration_max_g", "pression_max_kpa", "vitesse_toucher"];
const LABELS = { regler: "Régler MechJeb", ascent: "Mise en orbite (ascension)", exec_node: "Exécuter les manœuvres planifiées", land: "Atterrissage automatique", abort: "Couper le pilote automatique" };

let action = null; // { id, action, params, label, status: pending|confirmed|running|done|failed|unknown|cancelled|expired, result, at }
let epoch = 0;       // change avec la partie : une lecture lente ne propose rien dans la suivante
let heard = () => {}; // prévenu à chaque changement d'état d'une manœuvre (registre.js)
let blocked = () => ""; // raison qui empêche de piloter maintenant (fournie par server.js)

function end(status, result) { action.status = status; if (result) { action.result = result; action.said = immersion.rp(result); } heard(action); }
function expire() {
  if (!action) return;
  const now = Date.now();
  if (action.status === "pending" && now - action.at > TTL_MS) end("expired");
  else if (action.status === "confirmed" && now - action.okAt > PICKUP_MS) end("failed", "Rien n'a été lancé : le lien avec KSP n'a pas pris la manœuvre à temps.");
  else if (action.status === "running" && now - action.runAt > REPORT_MS) end("unknown", "KSP n'a pas confirmé la manœuvre. Vérifie dans le jeu avant de recommencer.");
}
function pending() { expire(); return action && action.status === "pending" ? action : null; }

const busy = () => action && ["confirmed", "running"].includes(action.status);
// Les réglages viennent du pont (ksp-bridge/reglages.py), qui lit la fusée et l'astre dans le jeu. Ni l'IA ni ce fichier ne les choisissent.
async function propose(input) {
  input = input || {};
  const a = input.action, again = { ok: false, msg: "Une manœuvre est déjà en cours de lancement." };
  if (!Object.prototype.hasOwnProperty.call(LABELS, a)) return { ok: false, msg: "Manœuvre inconnue : regler, ascent, exec_node, land ou abort." };
  expire();
  if (busy()) return again;
  const game = epoch;
  let plan = { ok: true, label: LABELS[a], params: {} };
  if (a !== "abort") {
    const why = blocked();
    if (why) return { ok: false, msg: "Rien n'est proposé : " + why + "." };
    try { plan = await simulation.ask("/reglages", Object.fromEntries(["action", "pour", ...ASKED].map(k => [k, input[k]]))) || { text: "Le lien avec KSP n'est pas démarré." }; }
    catch (e) { console.error("erreur de réglage MechJeb : " + e.message); plan = { text: "La lecture de la fusée n'a pas abouti." }; }
    if (!plan.ok) {
      heard({ id: crypto.randomUUID(), label: LABELS[a], status: "failed", result: "Pas même proposé : " + plan.text });
      return { ok: false, msg: "RIEN n'est proposé ni réglé. " + plan.text };
    }
    expire(); // l'état a pu changer pendant la lecture
    if (game !== epoch) return { ok: false, msg: "Rien n'est proposé : le directeur a changé de partie." };
    if (busy()) return again;
  }
  if (action && action.status === "pending") end("replaced");
  action = { id: crypto.randomUUID(), action: a, params: plan.params, label: plan.label, rows: plan.rows, notes: plan.notes, status: "pending", result: "", at: Date.now() };
  heard(action);
  return { ok: true, msg: "Carte affichée au directeur, RIEN n'est encore réglé ni lancé : " + plan.label + ". " + (plan.text || "") + " Dis-lui l'essentiel, sans réciter la carte, et attends son accord." };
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
function reset() { epoch++; expire(); if (action && ["pending", "confirmed"].includes(action.status)) end("cancelled"); else if (action && action.status === "running") end("unknown"); action = null; }

function tools() {
  return [
    { name: "propose_flight", description: "Régler le pilote automatique MechJeb de la fusée en place, avec ou sans départ. Le bureau lit la fusée et la planète, calcule tous les réglages et dit si l'objectif est à sa portée. N'applique RIEN : une carte s'affiche et le directeur valide ou refuse. « regler » : seulement les réglages, quand il veut configurer ou préparer MechJeb. « ascent » : régler puis décoller vers une orbite. « exec_node » : exécuter les manœuvres déjà posées. « land » : atterrir. « abort » : couper le pilote automatique.", input_schema: { type: "object", properties: {
      action: { type: "string", enum: Object.keys(LABELS) }, pour: { type: "string", enum: ["ascension", "manoeuvres", "atterrissage"], description: "Avec « regler » : ce qu'il prépare. Ascension par défaut." },
      altitude_km: { type: "number", description: "Orbite visée, dite par lui ou demandée par son contrat. Sinon ne mets rien : une orbite basse sûre est choisie." }, inclinaison: { type: "number", description: "En degrés, même règle." },
      acceleration_max_g: { type: "number", description: "Seulement s'il impose une limite." }, pression_max_kpa: { type: "number", description: "Seulement s'il impose une limite." }, vitesse_toucher: { type: "number", description: "En m/s, seulement s'il l'impose." } }, required: ["action"] } },
    { name: "confirm_flight", description: "Appliquer le réglage ou la manœuvre MechJeb EN ATTENTE. Uniquement si le dernier message du directeur est un accord explicite (« oui », « go », « valide »).", input_schema: { type: "object", properties: {}, required: [] } },
    { name: "cancel_flight", description: "Annuler la manœuvre en attente, si le directeur refuse.", input_schema: { type: "object", properties: {}, required: [] } }
  ];
}
const DOUBLE = "Rien n'est fait : deux propositions attendent son accord, et son oui peut viser l'une ou l'autre. Demande-lui de cliquer sur « Valider » de la bonne carte.";
// ctx.flyId : manœuvre déjà affichée AVANT ce message ; ctx.userText : dernier message du directeur.
async function toolRun(name, input, ctx) {
  if (name === "propose_flight") return (await propose(input)).msg;
  if (name === "cancel_flight") return cancel().msg;
  if (name === "confirm_flight") {
    if (!ctx.flyId) return "Rien n'est lancé : le directeur doit d'abord voir la manœuvre, puis donner son accord.";
    if (ctx.pendingId) return DOUBLE;
    if (!isGo(ctx.userText)) return "Rien n'est lancé : l'accord du directeur n'est pas explicite. Demande-lui un oui clair, ou de cliquer sur « Valider ».";
    return confirm(ctx.flyId).msg;
  }
  return "Outil inconnu.";
}
// canFly : ce personnage peut piloter, et répond au directeur (pas à une consigne automatique).
function inject(canFly) {
  expire();
  const rule = canFly ? "\n\n[MECHJEB, le pilote automatique du bord : pour le configurer, le faire décoller ou atterrir, appelle propose_flight tout de suite, sans demander les réglages un par un : ils viennent de la fusée en place et de la vraie taille de la planète. Ne donne aucune valeur de réglage de mémoire. Si l'objectif est hors de portée, dis-le avec les chiffres reçus. Hors de tes moyens : l'ordre des étages et la poussée des propulseurs à poudre, qui se règlent dans le hangar ; créer une manœuvre, l'amarrage, les avions et le mode PVG, qui se règlent à la main dans MechJeb.]" : "";
  if (!action) return rule;
  const l = "« " + action.label + " »";
  if (action.status === "pending") return rule + "\n\n[VOL : " + l + " est à l'écran et ATTEND l'accord du directeur. Rien n'est réglé ni lancé." + (canFly ? " S'il accepte clairement, utilise confirm_flight ; s'il refuse, cancel_flight." : "") + "]";
  if (["confirmed", "running"].includes(action.status)) return rule + "\n\n[VOL : le directeur a validé " + l + " ; le pilotage la lance.]";
  return rule;
}
function status() { expire(); return action || { status: "idle" }; }

module.exports = { watch: f => { heard = f; }, propose, confirm, cancel, start, report, reset, pending, tools, toolRun, TOOL_NAMES: new Set(tools().map(t => t.name)), DOUBLE, inject, status, setBlocked: f => { blocked = f; } };
