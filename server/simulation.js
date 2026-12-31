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
  description: "Étudier une fusée avec les vraies pièces de l'entreprise : masse, delta-v par étage, poussée/poids, altitude estimée, espace/orbite, sécurité et éléments manquants. IMPORTANT : si le directeur demande d'analyser sa fusée actuelle, celle qu'il vient d'assembler ou celle visible dans le VAB/SPH, lire obligatoirement le vaisseau ouvert dans KSP en appelant avec fusee vide et sans fournir pieces. Cela récupère le plan complet de KSP, y compris parachutes, boucliers thermiques, modules MechJeb, équipements, séparateurs et pièces ajoutées récemment, dans leur montage réel. Ne jamais reconstruire cette fusée à partir des seuls éléments cités dans la conversation. Utiliser pieces uniquement pour une conception hypothétique décrite explicitement par le directeur. Ne modifie rien.",
  input_schema: { type: "object", properties: {
    pieces: { type: "array", description: "Uniquement pour une fusée hypothétique que le directeur décrit explicitement pièce par pièce. Ne pas utiliser pour analyser la fusée déjà assemblée dans le VAB/SPH : dans ce cas, omettre pieces et utiliser fusee vide afin de lire le plan complet réel de KSP.", items: { type: "object", properties: {
      nom: { type: "string", description: "Nom le plus probable au catalogue, le micro déforme souvent les références : « RT-5 », « capsule Mk1 », « LV-T45 », « FL-T400 », « parachute »." },
      nombre: { type: "integer" },
      cote: { type: "boolean", description: "Vrai si la pièce est accrochée sur les côtés, comme des propulseurs d'appoint." } }, required: ["nom"] } },
    fusee: { type: "string", description: "Nom d'un plan enregistré. Chaîne vide pour analyser la fusée actuellement ouverte dans le VAB/SPH ; dans ce cas, omettre impérativement pieces pour inclure chaque pièce réellement montée." },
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
const RULE = "\n\n[FUSÉES : toute l'équipe a le même outil, " + NAME + ". Dès qu'il parle d'une pièce ou d'une fusée à construire, à comparer ou à lancer, utilise-le. RÈGLE PRIORITAIRE : s'il demande l'analyse de la fusée actuelle, assemblée ou visible dans le VAB/SPH, appelle l'outil avec fusee vide et SANS pieces. Le pont lit alors le .craft complet fourni par KSP ; ne déduis jamais la liste depuis les seuls éléments nommés dans la conversation. Cela doit inclure et inventorier chaque pièce dans l'ordre de montage, notamment parachutes, bouclier thermique/ablateur, boîtier ou module MechJeb, batteries, antennes, instruments, découpleurs, moteurs et réservoirs. Signale explicitement les pièces inconnues ou non reliées au lieu de les ignorer. Réserve pieces aux fusées hypothétiques décrites par le directeur. Explique ensuite les résultats selon ton métier : fonctionnement, chiffres, risques et changements. Une altitude est une estimation. Aucun chiffre ne vient de ta mémoire.";
// L'inventaire, nom par nom : sans lui, l'IA prend « pas cité » pour « pas possédé ».
function stock() {
  const a = (state() || {}).atelier; if (!a || !a.names) return "\n\n[ATELIER : inventaire des pièces pas encore lu. Ne dis d'aucune pièce que l'entreprise l'a ou ne l'a pas.]";
  const l = Object.entries(a.names).map(([c, n]) => c + " : " + n.join(", ")).join(" ; ");
  return "\n\n[ATELIER, les " + a.total + " pièces dont l'entreprise dispose" + (a.source === "jeu" ? ", relevées à l'instant" : ", au dernier inventaire, qui peut être en retard") + ". " + (l.length <= 6000 ? l + "." : a.cats.map(([c, n]) => c + " " + n).join(", ") + ". Trop nombreuses pour être nommées ici : demande la pièce à " + NAME + " avant d'en parler.") +
    " S'il affirme avoir une pièce qui n'y est pas, ne le contredis jamais de toi-même : appelle " + NAME + " avec cette pièce, l'inventaire est relu à ce moment-là. Si elle manque encore, crois-le et travaille avec elle. Une pièce absente d'une fusée étudiée n'est pas une pièce qui manque à l'atelier.]";
}
const inject = game => stock() + RULE + (last && last.game === String(game || "") && Date.now() - last.at < KEEP ? " Dernière étude faite, à reprendre telle quelle si on parle de la même fusée, à refaire sinon : " + last.text.replace(/[\[\]]/g, " ").replace(/\s+/g, " ").slice(0, 2500) : "") + "]";
module.exports = { ask, NAMES, tools, run, inject, connect: (f, g) => { port = f; state = g; } };
