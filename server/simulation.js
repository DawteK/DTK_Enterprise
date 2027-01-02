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
  description: "Analyser la fusée actuelle, ouverte dans le hangar d’assemblage, avec toutes ses pièces et leur montage réel : parachutes, boucliers thermiques, modules de pilotage, séparateurs, moteurs et réservoirs compris. Pour cette fusée actuelle, appeler avec fusee vide et sans fournir pieces ; ne jamais reconstruire la liste depuis la conversation. Utiliser pieces uniquement pour une fusée hypothétique décrite explicitement par le directeur. Signaler chaque pièce inconnue ou non reliée. Fournir masse, delta-v par étage, poussée/poids, risques et limites du calcul. Ne modifie rien. Si tu es la secrétaire et que le directeur demande une analyse complète, ce résultat est le dossier de référence à transmettre aux spécialistes : ne le résume pas avant leurs retours. Interroge au minimum Dimitri (propulsion), Clara (structures/étagement), Yara (dynamique de vol/orbite) et Rafael (rentrée/récupération) ; ajoute Ingrid pour la sécurité et Soren si la charge utile ou les systèmes embarqués sont concernés. À chacun, transmets le rapport complet et pose une question limitée à son domaine. Demande de vérifier les chiffres et les limites, pas de refaire le calcul ni d'inventer des données. Attends les réponses puis rédige une synthèse unique, en attribuant chaque avis à son spécialiste et en séparant mesures KSP, calculs, estimations et points non vérifiables.",
  input_schema: { type: "object", properties: {
    pieces: { type: "array", description: "Uniquement pour une fusée hypothétique que le directeur décrit explicitement pièce par pièce. Ne pas utiliser pour analyser la fusée actuellement ouverte dans le hangar d’assemblage : omettre pieces et utiliser fusee vide afin de lire le plan complet réel.", items: { type: "object", properties: {
      nom: { type: "string", description: "Nom le plus probable au catalogue, le micro déforme souvent les références : « RT-5 », « capsule Mk1 », « LV-T45 », « FL-T400 », « parachute »." },
      nombre: { type: "integer" },
      cote: { type: "boolean", description: "Vrai si la pièce est accrochée sur les côtés, comme des propulseurs d'appoint." } }, required: ["nom"] } },
    fusee: { type: "string", description: "Nom d'un plan enregistré. Chaîne vide pour analyser la fusée actuellement ouverte dans le hangar d’assemblage ; dans ce cas, omettre impérativement pieces pour inclure chaque pièce réellement montée." },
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
const RULE = "\n\n[FUSÉES : toute l'équipe utilise le même outil, " + NAME + ". Dès qu'il est question de construire, comparer ou lancer une fusée, utilise-le. RÈGLE PRIORITAIRE : pour analyser la fusée actuelle, assemblée ou visible dans le hangar d'assemblage, appelle l'outil avec fusee vide et sans fournir pieces. Le pont lit le plan complet du véhicule ; ne déduis jamais la liste depuis la conversation. Inventorie chaque pièce dans l'ordre réel de montage : parachutes, bouclier thermique et ablateur, boîtier ou module de guidage, batteries, antennes, instruments, découpleurs, moteurs et réservoirs. Signale explicitement les pièces inconnues ou non reliées au lieu de les ignorer. Réserve pieces aux fusées hypothétiques décrites par le directeur. Explique ensuite les résultats selon ton métier : fonctionnement, chiffres, risques et changements. Une altitude est une estimation. Aucun chiffre ne vient de ta mémoire.\n\n[ANALYSE COLLECTIVE : si tu es la secrétaire et qu'il demande une analyse complète, tu coordonnes les spécialistes après le retour de " + NAME + ". Transmets le rapport intégral avec l'outil transmettre, sans en retirer les inventaires, valeurs par étage, inconnues ou avertissements. Consulte Dimitri pour propulsion/ergols/moteurs, Clara pour structure/réservoirs/séparateurs/étagement, Yara pour delta-v/trajectoire/orbite, Rafael pour bouclier/rentrée/parachutes/récupération. Ajoute Ingrid pour les risques et la sécurité de l'équipage ; Soren pour charge utile, énergie et instruments si ces éléments sont présents. Chaque spécialiste doit répondre uniquement dans son domaine, vérifier la cohérence des données reçues et signaler explicitement ce qu'il ne peut pas vérifier. Ne leur demande pas de refaire le calcul KSP. Attends les retours utiles avant de conclure. Si un spécialiste n'est pas disponible, signale cette absence au lieu d'inventer son avis. La synthèse finale doit distinguer les données directement lues dans KSP, les calculs du simulateur, les estimations physiques et les points non simulés. Aucun avis humain simulé ne remplace une mesure ni une validation de sécurité.]";
// L'inventaire, nom par nom : sans lui, l'IA prend « pas cité » pour « pas possédé ».
function stock() {
  const a = (state() || {}).atelier; if (!a || !a.names) return "\n\n[ATELIER : inventaire des pièces pas encore lu. Ne dis d'aucune pièce que l'entreprise l'a ou ne l'a pas.]";
  const l = Object.entries(a.names).map(([c, n]) => c + " : " + n.join(", ")).join(" ; ");
  return "\n\n[ATELIER, les " + a.total + " pièces dont l'entreprise dispose" + (a.source === "jeu" ? ", relevées à l'instant" : ", au dernier inventaire, qui peut être en retard") + ". " + (l.length <= 6000 ? l + "." : a.cats.map(([c, n]) => c + " " + n).join(", ") + ". Trop nombreuses pour être nommées ici : demande la pièce à " + NAME + " avant d'en parler.") +
    " S'il affirme avoir une pièce qui n'y est pas, ne le contredis jamais de toi-même : appelle " + NAME + " avec cette pièce, l'inventaire est relu à ce moment-là. Si elle manque encore, crois-le et travaille avec elle. Une pièce absente d'une fusée étudiée n'est pas une pièce qui manque à l'atelier.]";
}
const inject = game => stock() + RULE + (last && last.game === String(game || "") && Date.now() - last.at < KEEP ? " Dernière étude faite, à reprendre telle quelle si on parle de la même fusée, à refaire sinon : " + last.text.replace(/[\[\]]/g, " ").replace(/\s+/g, " ").slice(0, 2500) : "") + "]";
module.exports = { ask, NAMES, tools, run, inject, connect: (f, g) => { port = f; state = g; } };
