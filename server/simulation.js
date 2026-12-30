"use strict";
/*
 Le calcul des fusées, ouvert à toute l'équipe. Le pont KSP calcule (ksp-bridge/etude.py) avec les vraies pièces de
 la partie ; ici on lui passe la demande et on garde le dernier résultat, pour que tout le monde cite les mêmes chiffres.
*/
const NAME = "simuler_fusee", NAMES = [NAME], KEEP = 30 * 60 * 1000;
const PONT = process.env.DTK_PONT || "";
let port = () => 0, state = () => null, last = null; // { game, text, at }
const tools = () => [{
  name: NAME,
  description: "Étudier une fusée avec les vraies pièces de l'entreprise, et vérifier si une pièce est disponible à l'atelier : fiches (masse, carburant, poussée, impulsion, prix), masse totale, delta-v par étage, poussée par rapport au poids, altitude estimée d'un tir vertical, espace ou orbite possible, ce qui manque et quoi changer. Sert aussi à lire la fiche d'une seule pièce, à comparer (un appel par version) et à lire la fusée ouverte dans KSP. Ne modifie rien dans le jeu.",
  input_schema: { type: "object", properties: {
    pieces: { type: "array", description: "Ce qu'il a cité, de haut en bas, séparateurs compris. N'ajoute rien qu'il n'a pas dit. Reprends les pièces déjà citées dans la conversation si la question les prolonge.", items: { type: "object", properties: {
      nom: { type: "string", description: "Nom le plus probable dans KSP, le micro déforme souvent les références : « RT-5 », « capsule Mk1 », « LV-T45 », « FL-T400 », « parachute »." },
      nombre: { type: "integer" },
      cote: { type: "boolean", description: "Vrai si la pièce est accrochée sur les côtés, comme des propulseurs d'appoint." } }, required: ["nom"] } },
    fusee: { type: "string", description: "Sans « pieces » : nom d'un plan enregistré, ou vide pour la fusée ouverte en ce moment dans KSP." },
    objectif_km: { type: "number", description: "Altitude visée, s'il en a donné une." } }, required: [] }
}];
// Une question au pont : il lit et calcule, sans rien changer dans le jeu. null : il n'est pas démarré.
async function ask(route, body) {
  const p = port(); if (!p) return null;
  const r = await fetch("http://127.0.0.1:" + p + route, { method: "POST", headers: { "content-type": "application/json", "x-dtk-pont": PONT }, body: JSON.stringify(body), signal: AbortSignal.timeout(12000) });
  if (!r.ok) throw new Error("réponse " + r.status);
  return r.json();
}
// contexte : { game }. Rend { text, view } : le texte pour l'IA, la vue pour l'écran (action « montrer_simulation »).
async function run(name, input, { game } = {}) {
  if (!NAMES.includes(name)) return { text: "Outil inconnu." };
  const i = input || {};
  try {
    const j = await ask("/etude", { pieces: i.pieces, fusee: i.fusee, objectif_km: i.objectif_km });
    if (!j) return { text: "Calcul impossible : le lien avec KSP n'est pas démarré. Aucun chiffre à donner de mémoire." };
    if (j.view) last = { game: String(game || ""), text: j.text, at: Date.now() };
    return { text: String(j.text || ""), view: j.view };
  } catch (e) { console.error("erreur de calcul de fusée : " + e.message); return { text: "Le calcul n'a pas abouti. Aucun chiffre à donner de mémoire : le dire simplement." }; }
}
const RULE = "\n\n[FUSÉES : toute l'équipe a le même outil, " + NAME + ". Dès qu'il parle d'une pièce ou d'une fusée à construire, à comparer ou à lancer, utilise-le, puis explique ses résultats selon ton métier : d'abord si ça marche ou non, ensuite les chiffres qui comptent, arrondis, et quoi changer. Une altitude est une estimation, dis-le. Aucun chiffre de pièce ou de fusée ne vient de ta mémoire.";
// L'inventaire, nom par nom : sans lui, l'IA prend « pas cité » pour « pas possédé ».
function stock() {
  const a = (state() || {}).atelier; if (!a || !a.names) return "\n\n[ATELIER : inventaire des pièces pas encore lu. Ne dis d'aucune pièce que l'entreprise l'a ou ne l'a pas.]";
  const l = Object.entries(a.names).map(([c, n]) => c + " : " + n.join(", ")).join(" ; ");
  return "\n\n[ATELIER, les " + a.total + " pièces dont l'entreprise dispose" + (a.source === "jeu" ? ", relevées à l'instant" : ", au dernier inventaire, qui peut être en retard") + ". " + (l.length <= 6000 ? l + "." : a.cats.map(([c, n]) => c + " " + n).join(", ") + ". Trop nombreuses pour être nommées ici : demande la pièce à " + NAME + " avant d'en parler.") +
    " S'il affirme avoir une pièce qui n'y est pas, ne le contredis jamais de toi-même : appelle " + NAME + " avec cette pièce, l'inventaire est relu à ce moment-là. Si elle manque encore, crois-le et travaille avec elle. Une pièce absente d'une fusée étudiée n'est pas une pièce qui manque à l'atelier.]";
}
const inject = game => stock() + RULE + (last && last.game === String(game || "") && Date.now() - last.at < KEEP ? " Dernière étude faite, à reprendre telle quelle si on parle de la même fusée, à refaire sinon : " + last.text.replace(/[\[\]]/g, " ").replace(/\s+/g, " ").slice(0, 2500) : "") + "]";
module.exports = { ask, NAMES, tools, run, inject, connect: (f, g) => { port = f; state = g; } };
