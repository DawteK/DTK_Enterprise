"use strict";
/*
 Les plans de fusées, par partie. Le pont les calcule (ksp-bridge/plans.py), un ingénieur les présente, le directeur construit
 lui-même. Les autres, secrétaire comprise, ne font que passer la demande à celui dont c'est le métier.
*/
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { DATA } = require("./paths"), simulation = require("./simulation"), { first } = require("./presence");
const FILE = path.join(DATA, "plans.json"), MAX = 30, FRESH = 30 * 60 * 1000, JUST = 3 * 60 * 1000;
const MAKE = "faire_plan", CHECK = "verifier_fusee", NAMES = [MAKE, CHECK], DESIGNERS = ["clara", "helene", "dimitri"];
let db = null, refused = null;   // refused : le dernier refus, que l'ingénieur doit pouvoir expliquer
const all = () => { if (!db) { try { db = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) { db = {}; } } return db; };
const items = game => { const a = all(), k = String(game || ""); return Object.prototype.hasOwnProperty.call(a, k) && Array.isArray(a[k]) ? a[k] : []; };
function write(game, l) {
  if (l) all()[String(game || "")] = l.slice(-MAX); else delete all()[String(game || "")];
  fs.writeFileSync(FILE + ".tmp", JSON.stringify(db)); fs.renameSync(FILE + ".tmp", FILE);
}
function remove(game, id) { const l = items(game), n = l.filter(x => x.id !== id); if (n.length === l.length) return false; write(game, n); return true; }
const forget = game => { if (items(game).length) write(game, null); };

const rank = p => { const k = DESIGNERS.indexOf(p.id); return k >= 0 ? k : DESIGNERS.indexOf(p.base); };
const draws = p => rank(p) >= 0;
const author = people => people.filter(draws).sort((a, b) => rank(a) - rank(b))[0] || null;
const LOST = "Le plan n'a pas abouti. Aucune fusée à donner de mémoire : le dire simplement.", OFF = "Impossible : le lien avec KSP n'est pas démarré. Aucune fusée à donner de mémoire.";

function tools(p) {
  const mine = draws(p);
  return [{
    name: MAKE,
    description: (mine ? "Dessiner le plan complet d'une fusée avec les pièces disponibles : dessin coté, liste, montage pas à pas, étages, chiffres, contrôles. Le choix et les vérifications sont faits par l'outil." : "Passer à l'ingénieur la demande d'un plan ou d'une fusée à concevoir : il dessine et vient présenter. À utiliser au lieu de « transmettre ».") + " Ne construit rien. S'il manque l'objectif, demande-le d'abord en une phrase.",
    input_schema: { type: "object", properties: {
      objectif_km: { type: "number", description: "Altitude visée en kilomètres, telle qu'il l'a dite." },
      orbite: { type: "boolean", description: "Vrai s'il veut rester en orbite." },
      equipage: { type: "integer", description: "Nombre d'astronautes à bord, 1 par défaut, 0 pour une sonde." },
      pieces: { type: "array", description: "Seulement s'il impose toutes les pièces : de haut en bas, séparateurs compris.", items: { type: "object", properties: { nom: { type: "string" }, nombre: { type: "integer" } }, required: ["nom"] } } }, required: [] }
  }].concat(mine ? [{ name: CHECK, description: "Comparer la fusée ouverte au hangar avec le dernier plan : pièces manquantes ou en trop, empilement, ordre des étages. À utiliser dès qu'il dit l'avoir construite ou demande si elle est bonne.", input_schema: { type: "object", properties: {}, required: [] } }] : []);
}
// Rend { text, item } : ce que lit l'ingénieur, et le plan gardé s'il y en a un. item : null, refus à expliquer ; absent, rien n'a été étudié.
async function make(game, i, by) {
  i = i || {};
  if (!(Number(i.objectif_km) > 0) && !i.orbite && !(Array.isArray(i.pieces) && i.pieces.length)) return { text: "Rien n'est dessiné : il manque l'objectif. Demande au directeur quelle altitude il vise, ou s'il veut une orbite." };
  try {
    const j = await simulation.ask("/plan", { objectif_km: i.objectif_km, orbite: i.orbite, equipage: i.equipage, pieces: i.pieces });
    if (!j) return { text: OFF };
    const text = String(j.text || LOST);
    if (!j.plan) { refused = { game: String(game || ""), text, at: Date.now() }; return { text, item: null }; }
    const item = { id: crypto.randomUUID(), at: Date.now(), by: first(by), plan: j.plan, text };
    write(game, items(game).concat(item)); refused = null;
    return { text, item };
  } catch (e) { console.error("erreur de plan de fusée : " + e.message); return { text: LOST }; }
}
async function compare(game, id) {
  const l = items(game), it = id ? l.find(x => x.id === id) : l[l.length - 1];
  if (!it) return { text: "Rien à comparer : aucun plan n'est enregistré." };
  try { return await simulation.ask("/plan", { comparer: it.plan }) || { text: OFF }; }
  catch (e) { console.error("erreur de comparaison : " + e.message); return { text: "La comparaison n'a pas abouti." }; }
}
// auto : une consigne de la page, par exemple « [ARRIVÉE] ». Seul l'ingénieur a alors besoin de son plan.
function inject(game, p, people, auto) {
  const mine = draws(p), who = author(people), l = items(game), it = l[l.length - 1], now = Date.now(), flat = t => t.replace(/[\[\]]/g, " ").replace(/\s+/g, " ");
  if (auto && !mine) return "";
  let t = "\n\n[PLANS DE FUSÉES : " + (mine
    ? "c'est ton travail. Dès qu'il veut une fusée ou un plan, utilise " + MAKE + " et ne compose jamais une fusée de tête. Tu dessines, lui seul construit au hangar : ne dis jamais que tu l'as construite, posée ou prête à lancer. Présente ce qu'elle fera, pourquoi elle tient et sa limite ; le dessin et la liste sont à l'écran, ne les récite pas. Propose ensuite de le guider dans le montage, une étape à la fois."
    : who ? first(who) + " les dessine, le directeur construit. S'il en veut un, passe la demande avec " + MAKE + " et n'en dis pas plus : ni pièce, ni chiffre." : "personne en poste ne sait les dessiner. S'il en veut un, dis que le poste d'ingénieur est à pourvoir.");
  if (mine && refused && refused.game === String(game || "") && now - refused.at < JUST) t += " Tu viens d'étudier sa demande, explique-lui le résultat : " + flat(refused.text);
  else if (it && (mine || now - it.at < FRESH)) t += (mine && now - it.at < JUST ? " Tu viens de finir celui-ci, présente-le s'il ne l'est pas déjà : " : " Dernier plan, par " + it.by + " : ") + flat(it.text).slice(0, 3000);
  if (l.length > 1) t += " Plans plus anciens, dans l'onglet Plans : " + l.slice(-6, -1).map(x => "« " + x.plan.title + " »").join(", ") + ".";
  return t + "]";
}
// Pour le rapport : combien de plans sont gardés, le dernier, et le dernier refus.
function summary() {
  const l = Object.values(all()).filter(Array.isArray).flat().sort((a, b) => a.at - b.at), v = l.length && l[l.length - 1].plan;
  return (v ? l.length + " gardé(s), dernier « " + v.title + " », " + v.count + " pièces, " + v.stages.length + " étages, pièces " + (v.exact ? "telles que KSP les charge" : "lues dans leurs fichiers") : "aucun") + (refused ? ". Dernier refus : " + refused.text.slice(0, 300) : "");
}
module.exports = { MAKE, CHECK, NAMES, items, remove, forget, draws, author, tools, make, compare, inject, summary };
