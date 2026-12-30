"use strict";
/*
 Le métier de chacun dans l'entreprise, et ce que SA partie KSP en dit en ce moment.
 Aucun chiffre n'est écrit ici, sauf les ordres de grandeur d'échelle, choisis d'après la partie (réelle ou de base).
*/
const { first } = require("./presence");
const nf = n => Math.round(n).toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ");
const nd = n => Number(n).toLocaleString("fr-FR", { maximumFractionDigits: 2 });
const SIT = v => String(v.situation || "").toUpperCase().replace("PRE_LAUNCH", "PRELAUNCH");
const JUNK = /^(spaceobject|asteroid|comet|debris|unknown|flag|eva|deployed)/i;
const vessels = d => ((d.live && d.live.available && d.live.vessels_all) || (d.save && d.save.vessels) || []).filter(v => !JUNK.test(v.type || ""));
const names = l => l.slice(0, 6).map(v => v.name).join(", ");
const rockets = d => ((d.atelier || {}).rockets || []);
// Altitude d'un tir vertical, estimée par le pont (ksp-bridge/simulateur.py) : [cas défavorable, cas favorable] en mètres.
const top = a => a && a[0] != null && a[1] != null ? "sommet estimé " + nf(a[0] / 1000) + " à " + nf(a[1] / 1000) + " km" : "";
const plan = d => d.craft && "plan ouvert « " + (d.craft.ship || "sans nom") + " » : " + [d.craft.part_count && d.craft.part_count + " pièces", d.craft.stages && d.craft.stages + " étages", d.craft.wet_mass_t && nd(d.craft.wet_mass_t) + " t", d.craft.twr_asl && "poussée/poids au sol " + nd(d.craft.twr_asl), d.craft.dv && "delta-v " + nf(d.craft.dv) + " m/s", top(d.craft.alt)].filter(Boolean).join(", ");
const flight = d => {
  const l = d.live || {}; if (!l.available) return "pas de liaison en direct avec un vol";
  if (!l.vessel) return "aucun vaisseau piloté en ce moment";
  return "vol en cours « " + l.vessel + " », " + [l.situation, l.body && "astre " + l.body, l.altitude_m != null && "altitude " + nf(l.altitude_m) + " m", l.speed_ms != null && "vitesse " + nf(l.speed_ms) + " m/s", l.apoapsis_m != null && "apoapside " + nf(l.apoapsis_m) + " m", l.periapsis_m != null && "périapside " + nf(l.periapsis_m) + " m"].filter(Boolean).join(", ");
};
const heavy = d => { const l = (d.fleet || []).filter(p => p.twr && p.twr < 1); return l.length ? "plans qui ne décollent pas (poussée inférieure au poids) : " + l.slice(0, 5).map(p => p.ship).join(", ") : (d.fleet || []).length ? d.fleet.length + " plan(s) au hangar, aucun signalé trop lourd" : "aucun plan au hangar"; };
const engines = d => rockets(d).length ? "moteurs utilisables avec une capsule d'essai : " + rockets(d).map(r => r.engine + " (" + nf(r.dv) + " m/s, " + nf(r.thrust) + " kN au sol" + (top(r.alt) && ", " + top(r.alt)) + (r.locked ? ", PAS encore débloqué" : "") + ")").join(" ; ") : d.atelier ? "aucun moteur débloqué ne fait décoller une capsule" : "liste des pièces pas encore lue";
const missions = d => { const l = d.quests || [], say = (t, on) => { const x = l.filter(on).slice(0, 5); return x.length ? t + " : " + x.map(q => "« " + q.title + " »" + (q.rewards && q.rewards.funds ? " (" + nf(q.rewards.funds) + " fonds)" : "")).join(", ") : ""; };
  return [say("contrats en cours", q => q.state === "active"), say("contrats de carrière proposés", q => q.state !== "active" && !q.optional), say("demandes d'investisseurs, facultatives", q => q.state !== "active" && q.optional)].filter(Boolean).join(" ; ") || "aucun contrat lu"; };
const crew = d => { const c = (d.save || {}).crew || [], up = c.filter(k => k.state === "Assigned"), lost = c.filter(k => /Dead|Missing/.test(k.state)); return c.length ? c.filter(k => k.state === "Available").length + " astronaute(s) disponible(s)" + (up.length ? ", en mission : " + names(up) : "") + (lost.length ? ", perdus : " + names(lost) : "") : "aucun astronaute lu"; };
const orbit = d => { const l = vessels(d).filter(v => SIT(v) === "ORBITING"); return l.length ? l.length + " engin(s) en orbite : " + names(l) : "rien en orbite"; };
const money = (d, c) => { const s = d.save || {}, h = c.history || []; if (s.funds == null) return "cette partie n'a pas de fonds, seulement " + (s.science != null ? nf(s.science) + " points de science" : "ce que le jeu affiche"); const a = h.length > 1 && h[0][1] != null ? s.funds - h[0][1] : null; return "caisse " + nf(s.funds) + " fonds" + (a != null ? ", " + (a < 0 ? "" : "+") + nf(a) + " depuis le premier relevé" : "") + (s.reputation != null ? ", réputation " + nf(s.reputation) : ""); };

// Pour chacun : son domaine, ce que la partie en dit, et sa façon de raisonner quand on lui demande un avis.
const JOBS = {
  noemie: ["l'agenda, le carnet, les convocations, les messages et la vue d'ensemble", d => [missions(d)],
    "tu fais le point comme un bras droit : où on en est, ce qui presse, ce qui attend sa décision, et quel spécialiste consulter"],
  helene: ["l'architecture des fusées et les arbitrages techniques", d => [plan(d), engines(d)],
    "tu pars de l'objectif de la mission, puis de la charge utile, puis des étages du haut vers le bas ; tu arbitres entre simplicité, marge et coût, et tu ne changes qu'une chose à la fois entre deux essais"],
  dimitri: ["les moteurs, la poussée, les ergols et les allumages", d => [engines(d), plan(d)],
    "tu compares les moteurs sur la poussée, le rendement au sol et dans le vide, la masse et le réglage ; un propulseur à poudre pousse fort pour pas cher mais ne se règle pas en vol et ne s'éteint pas, un étage du haut a surtout besoin de rendement"],
  clara: ["les étages, les réservoirs, la masse et la tenue du lanceur", d => [plan(d), heavy(d)],
    "tu regardes la masse étage par étage, l'équilibre et la tenue ; le centre de masse doit rester devant le centre de poussée aérodynamique, des ailerons en bas aident, et un réservoir vide qu'on garde est un poids mort"],
  lea: ["la caisse, le prix des missions et ce qu'elles rapportent", (d, c) => [money(d, c), missions(d)],
    "tu compares le coût du lancement à l'avance et à la récompense, tu comptes ce qu'on récupère au retour, la pénalité en cas d'échec et ce qu'il resterait en caisse après"],
  sofia: ["la préparation des tirs, le pas de tir et la liste go/no-go", d => { const p = vessels(d).filter(v => SIT(v) === "PRELAUNCH"); return [p.length ? "sur le pas de tir : " + names(p) : "pas de tir vide", heavy(d), crew(d)]; },
    "tu déroules la liste dans l'ordre : équipage, ordre des étages, moteurs, stabilisation, parachutes ; tu finis par go ou no-go, avec le point qui bloque"],
  yara: ["les trajectoires, le Δv, les orbites et les fenêtres de tir", d => [flight(d), orbit(d)],
    "tu découpes la mission en phases, chacune avec son Δv et une marge ; pousser vers l'avant relève le côté opposé de l'orbite, on incline la fusée peu à peu pendant la montée et on circularise au point le plus haut"],
  soren: ["les satellites, leur énergie et la charge utile", d => { const s = vessels(d).filter(v => /satellite|probe|relay/i.test(v.type || "")); return [s.length ? s.length + " satellite(s) ou sonde(s) : " + names(s) : "aucun satellite ni sonde"]; },
    "tu équilibres ce que le satellite produit et consomme, les batteries pour la nuit, l'antenne, le module de contrôle et la masse, puis tu vérifies l'orbite que demande le contrat"],
  priya: ["les antennes, les liaisons et la couverture radio", d => { const a = ((d.atelier || {}).cats || []).find(x => x[0] === "Antennes"), r = vessels(d).filter(v => /relay/i.test(v.type || "")); return [d.atelier && (a ? a[1] + " antenne(s) débloquée(s)" : "aucune antenne débloquée"), r.length ? "relais : " + names(r) : "aucun relais"]; },
    "tu vérifies la portée de l'antenne, la vue dégagée vers le sol ou un relais, et l'énergie ; une sonde sans liaison risque de ne plus obéir"],
  rafael: ["la descente, les parachutes, la rentrée et la récupération", d => { const l = vessels(d).filter(v => /LANDED|SPLASHED/.test(SIT(v))); return [d.atelier && (d.atelier.chute ? "parachute disponible : " + d.atelier.chute : "aucun parachute débloqué"), l.length ? "au sol ou en mer : " + names(l) : "rien à récupérer"]; },
    "tu regardes l'angle et la vitesse de rentrée, le bouclier, la masse à poser et la vitesse à laquelle le parachute s'ouvre sans se déchirer ; se poser près du centre spatial rend plus d'argent"],
  ingrid: ["la fiabilité, les vérifications avant tir et la sécurité des équipages", d => [heavy(d), crew(d)],
    "tu cherches ce qui casserait en premier, ce qui arrive à l'équipage dans ce cas et comment l'essayer d'abord sans personne à bord ; tu sépares le risque qui bloque de celui qu'on accepte"],
  amara: ["la conduite du vol en temps réel et l'équipage en mission", d => [flight(d), crew(d)],
    "tu lis l'altitude, la vitesse, le point haut, le carburant restant et la prochaine manœuvre, puis tu dis quoi faire maintenant et quoi surveiller"],
  marco: ["la liaison entre le bureau et KSP, les données et leur protection", (d, c) => [d.live && d.live.available ? "liaison kRPC active" : "liaison kRPC inactive", c.mod ? "mod DTK connecté" : "mod DTK non connecté"],
    "tu suis la chaîne maillon par maillon, du jeu jusqu'à ce bureau, pour trouver celui qui bloque, et tu penses aux sauvegardes avant tout essai risqué"]
};
// Recrues : le service donne le métier.
const DEPT = { "Propulsion": "dimitri", "Structures": "clara", "Dynamique de vol": "yara", "Guidage": "yara", "Satellites": "soren", "Opérations": "sofia", "Réseau sol": "priya", "Communications": "priya", "Qualité": "ingrid", "Finance": "lea", "Récupération": "rafael" };
const job = p => JOBS[p.id] || JOBS[DEPT[p.dept]];
const domain = p => (job(p) || [p.kerbal ? "les missions, vues du siège de l'équipage" : "son service"])[0];
const craft = p => (job(p) || [])[2] || (p.kerbal ? "tu parles de ce que l'équipage voit, ressent et peut faire à bord" : "tu pars des faits de ton service, puis tu donnes ton avis");
function facts(p, d, c) { const j = job(p); return d && j ? j[1](d, c || {}).filter(Boolean).join(" ; ") : ""; }

// L'échelle change tous les ordres de grandeur : on la lit dans la partie, on ne la suppose pas.
function scale(d) {
  const r = d && d.atelier && typeof d.atelier.rss === "boolean" ? d.atelier.rss : d && d.live && d.live.body === "Earth" ? true : null;
  if (r === true) return "\n\n[ÉCHELLE DE CETTE PARTIE : système solaire RÉEL (RSS). La planète est la Terre et sa lune est la Lune, même si un texte de mission dit Kerbin ou Mun. L'atmosphère finit vers 140 km, et l'orbite basse demande 9 000 à 9 500 m/s de Δv. N'utilise jamais les valeurs du KSP de base (70 km, 3 400 m/s).]";
  if (r === false) return "\n\n[ÉCHELLE DE CETTE PARTIE : KSP de base, planète Kerbin. L'atmosphère finit à 70 km, et l'orbite basse demande environ 3 400 m/s de Δv.]";
  return "\n\n[ÉCHELLE DE CETTE PARTIE : pas encore lue. Ne donne ni altitude d'espace ni Δv d'orbite tant que tu ne la connais pas : dis qu'il faut vérifier.]";
}
function inject(p, d, people, c) {
  const f = facts(p, d, c), others = people.filter(x => x.id !== p.id);
  return "\n\n[TON MÉTIER ici : " + domain(p) + "." + (f ? " Ce que la partie en dit maintenant : " + f + "." : " Tu n'as pas de données de la partie pour ton service en ce moment : dis-le si on te demande un chiffre.") +
    " Ta façon de raisonner : " + craft(p) + ". C'est ce métier qui guide ton avis ; ta vie privée reste en arrière-plan. Hors de ton domaine, réponds avec ce que la partie en dit et nomme le collègue qui en saurait plus, sans parler à sa place." +
    (others.length ? " Collègues en poste : " + others.map(x => first(x) + " (" + domain(x) + ")").join(", ") + "." : "") + " Personne d'autre ne travaille ici : si un métier manque, dis que le poste est à pourvoir.]";
}
module.exports = { inject, facts, domain, craft, scale };
