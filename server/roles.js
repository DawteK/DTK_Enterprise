"use strict";
/*
 Le métier de chacun dans l'entreprise, et ce que SA partie KSP en dit en ce moment.
 Aucun chiffre n'est écrit ici, sauf les ordres de grandeur d'échelle, choisis d'après la partie (réelle ou de base).
*/
const { first, plain } = require("./presence"), telecom = require("./telecom"), competences = require("./competences"), kspSavoirs = require("./ksp_savoirs");
const nf = n => Math.round(n).toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ");
const nd = n => Number(n).toLocaleString("fr-FR", { maximumFractionDigits: 2 });
const SIT = v => String(v.situation || "").toUpperCase().replace("PRE_LAUNCH", "PRELAUNCH");
const JUNK = /^(spaceobject|asteroid|comet|debris|unknown|flag|eva|deployed)/i;
const vessels = d => ((d.live && d.live.available && d.live.vessels_all) || (d.save && d.save.vessels) || []).filter(v => !JUNK.test(v.type || ""));
const names = l => l.slice(0, 6).map(v => v.name).join(", ");
const rockets = d => ((d.atelier || {}).rockets || []);
// Altitude d'un tir vertical, estimée par le pont (ksp-bridge/simulateur.py) : [cas défavorable, cas favorable] en mètres.
const top = a => a && a[0] != null && a[1] != null ? "sommet estimé " + nf(a[0] / 1000) + " à " + nf(a[1] / 1000) + " km" : "";
const plan = d => {
  const c = d.craft; if (!c) return "";
  const parts = (c.parts || []).slice(0, 24).map(p => (p.count || 1) + " × " + (p.title || p.name) + (p.mass != null ? " (" + nd(p.mass) + " t/pièce" + ")" : "") + (p.maxThrust ? ", poussée max " + nf(p.maxThrust) + " kN" : "")).join("; ");
  return "plan ouvert « " + (c.ship || "sans nom") + " » : " + [c.part_count && c.part_count + " pièces", c.stages && c.stages + " étages", c.wet_mass_t && nd(c.wet_mass_t) + " t", c.twr_asl && "poussée/poids au sol " + nd(c.twr_asl), c.dv && "delta-v " + nf(c.dv) + " m/s", top(c.alt), parts && "inventaire connu : " + parts].filter(Boolean).join(", ") + ((c.parts || []).length > 24 ? " ; inventaire tronqué pour le contexte" : "");
};
const flight = d => {
  const l = d.live || {}; if (!l.available) return "pas de liaison en direct avec un vol";
  if (!l.vessel) return "aucun vaisseau piloté en ce moment";
  return "vol en cours « " + l.vessel + " », " + [l.situation, l.body && "astre " + l.body, l.altitude_m != null && "altitude " + nf(l.altitude_m) + " m", l.speed_ms != null && "vitesse " + nf(l.speed_ms) + " m/s", l.apoapsis_m != null && "apoapside " + nf(l.apoapsis_m) + " m", l.periapsis_m != null && "périapside " + nf(l.periapsis_m) + " m"].filter(Boolean).join(", ");
};
const heavy = d => { const l = (d.fleet || []).filter(p => p.twr && p.twr < 1); return l.length ? "plans qui ne décollent pas (poussée inférieure au poids) : " + l.slice(0, 5).map(p => p.ship).join(", ") : (d.fleet || []).length ? d.fleet.length + " plan(s) au hangar, aucun signalé trop lourd" : "aucun plan au hangar"; };
const engines = d => rockets(d).length ? "moteurs utilisables avec une capsule d'essai : " + rockets(d).map(r => r.engine + " (" + nf(r.dv) + " m/s, " + nf(r.thrust) + " kN au sol" + (top(r.alt) && ", " + top(r.alt)) + (r.locked ? ", PAS encore homologué par le bureau de recherche" : "") + ")").join(" ; ") : d.atelier ? "aucun moteur en stock ne fait décoller une capsule" : "inventaire des pièces pas encore reçu";
const chutes = d => { const a = d.atelier, l = a && ((a.names || {}).Parachutes || (a.chute ? [a.chute] : [])); return a && (l.length ? "parachutes en stock : " + l.slice(0, 6).join(", ") : "aucun parachute au dernier inventaire"); };
const missions = d => { const l = d.quests || [], say = (t, on) => { const x = l.filter(on).slice(0, 5); return x.length ? t + " : " + x.map(q => "« " + q.title + " »" + (q.rewards && q.rewards.funds ? " (" + nf(q.rewards.funds) + " $)" : "")).join(", ") : ""; };
  return [say("contrats en cours", q => q.state === "active"), say("contrats du programme proposés", q => q.state !== "active" && !q.optional), say("demandes d'investisseurs, facultatives", q => q.state !== "active" && q.optional)].filter(Boolean).join(" ; ") || "aucun contrat lu"; };
const crew = d => { const c = (d.save || {}).crew || [], up = c.filter(k => k.state === "Assigned"), lost = c.filter(k => /Dead|Missing/.test(k.state)); return c.length ? c.filter(k => k.state === "Available").length + " astronaute(s) disponible(s)" + (up.length ? ", en mission : " + names(up) : "") + (lost.length ? ", perdus : " + names(lost) : "") : "aucun astronaute lu"; };
const orbit = d => { const l = vessels(d).filter(v => SIT(v) === "ORBITING"); return l.length ? l.length + " engin(s) en orbite : " + names(l) : "rien en orbite"; };
const money = (d, c) => { const s = d.save || {}, h = c.history || []; if (s.funds == null) return "l'entreprise ne tient pas de compte de fonds, seulement " + (s.science != null ? nf(s.science) + " points de science" : "ce que montrent les relevés"); const a = h.length > 1 && h[0][1] != null ? s.funds - h[0][1] : null; return "caisse " + nf(s.funds) + " $" + (a != null ? ", " + (a < 0 ? "" : "+") + nf(a) + " $ depuis le premier relevé" : "") + (s.reputation != null ? ", réputation " + nf(s.reputation) : ""); };

// Pour chacun : son domaine, ce que la partie en dit, sa façon de raisonner et les mots qui l'appellent en réunion.
const JOBS = {
  noemie: ["l'agenda, le carnet, les convocations, les messages et la vue d'ensemble", d => [missions(d), telecom.line(d)],
    "tu fais le point comme un bras droit : où on en est, ce qui presse, ce qui attend sa décision, et quel spécialiste consulter",
    /\b(agenda|rendez vous|rappel\w*|note\w*|convoqu\w*|carnet|message|resume\w*|compte rendu|planning)\b/g],
  helene: ["l'architecture des fusées et les arbitrages techniques", d => [plan(d), engines(d)],
    "tu pars de l'objectif de la mission, puis de la charge utile, puis des étages du haut vers le bas ; tu arbitres entre simplicité, marge et coût, et tu ne changes qu'une chose à la fois entre deux essais",
    /\b(fusees?|architecture|conce\w+|lanceurs?|arbitr\w+|assembl\w+)\b/g],
  dimitri: ["les moteurs, la poussée, les ergols et les allumages", d => [engines(d), plan(d)],
    "tu compares les moteurs sur la poussée, le rendement au sol et dans le vide, la masse et le réglage ; un propulseur à poudre pousse fort pour pas cher mais ne se règle pas en vol et ne s'éteint pas, un étage du haut a surtout besoin de rendement",
    /\b(moteurs?|propuls\w+|pouss\w+|ergols?|allum\w+|boosters?|poudre|carburant|rt \d+|twr)\b/g],
  clara: ["les étages, les réservoirs, la masse et la tenue du lanceur", d => [plan(d), heavy(d)],
    "tu regardes la masse étage par étage, l'équilibre et la tenue ; le centre de masse doit rester devant le centre de poussée aérodynamique, des ailerons en bas aident, et un réservoir vide qu'on garde est un poids mort",
    /\b(etages?|etagement|reservoirs?|masse|poids|pes\w+|structure\w*|ailerons?|stab\w+|decoupl\w+)\b/g],
  lea: ["la caisse, le prix des missions et ce qu'elles rapportent", (d, c) => [money(d, c), missions(d)],
    "tu compares le coût du lancement à l'avance et à la récompense, tu comptes ce qu'on récupère au retour, la pénalité en cas d'échec et ce qu'il resterait en caisse après",
    /\b(argent|fonds|budget|cout\w*|cher|chere|prix|rentab\w+|caisse|financ\w+|recompense\w*|investisseurs?|deviser?|paye\w*)\b/g],
  sofia: ["la préparation des tirs, le pas de tir et la liste go/no-go", d => { const p = vessels(d).filter(v => SIT(v) === "PRELAUNCH"); return [p.length ? "sur le pas de tir : " + names(p) : "pas de tir vide", heavy(d), crew(d)]; },
    "tu déroules la liste dans l'ordre : équipage, ordre des étages, moteurs, stabilisation, parachutes ; tu finis par go ou no-go, avec le point qui bloque",
    /\b(lancement|lancer|tir|decoll\w+|compte a rebours|no go|prets?)\b/g],
  yara: ["les trajectoires, le Δv, les orbites et les fenêtres de tir", d => [flight(d), orbit(d)],
    "tu découpes la mission en phases, chacune avec son Δv et une marge ; pousser vers l'avant relève le côté opposé de l'orbite, on incline la fusée peu à peu pendant la montée et on circularise au point le plus haut",
    /\b(orbit\w+|trajectoire|delta ?v|fenetre|transfert|apo\w+|peri\w+|inclin\w+|circulari\w+)\b/g],
  soren: ["les satellites, leur énergie et la charge utile", d => { const s = vessels(d).filter(v => /satellite|probe|relay/i.test(v.type || "")); return [s.length ? s.length + " satellite(s) ou sonde(s) : " + names(s) : "aucun satellite ni sonde"]; },
    "tu équilibres ce que le satellite produit et consomme, les batteries pour la nuit, l'antenne, le module de contrôle et la masse, puis tu vérifies l'orbite que demande le contrat",
    /\b(satellites?|sondes?|panneaux?|batteries?|charge utile|electri\w+|energie)\b/g],
  priya: ["les antennes, les liaisons et la couverture radio", d => { const a = ((d.atelier || {}).cats || []).find(x => x[0] === "Antennes"); return [d.atelier && (a ? a[1] + " antenne(s) en stock" : "aucune antenne en stock"), telecom.line(d)]; },
    "tu vérifies la portée de l'antenne, la vue dégagée vers le sol ou un relais, et l'énergie ; une sonde sans liaison risque de ne plus obéir",
    /\b(antennes?|relais|radio|signal|liaison|communications?|reseau|couverture|abonnes?|telecom|telephone|internet)\b/g],
  rafael: ["la descente, les parachutes, la rentrée et la récupération", d => { const l = vessels(d).filter(v => /LANDED|SPLASHED/.test(SIT(v))); return [chutes(d), l.length ? "au sol ou en mer : " + names(l) : "rien à récupérer"]; },
    "tu regardes l'angle et la vitesse de rentrée, le bouclier, la masse à poser et la vitesse à laquelle le parachute s'ouvre sans se déchirer ; se poser près du centre spatial rend plus d'argent",
    /\b(parachutes?|rentree|atterri\w+|amerri\w+|recuper\w+|descente|bouclier|retour|poser)\b/g],
  ingrid: ["la fiabilité, les vérifications avant tir et la sécurité des équipages", d => [heavy(d), crew(d)],
    "tu cherches ce qui casserait en premier, ce qui arrive à l'équipage dans ce cas et comment l'essayer d'abord sans personne à bord ; tu sépares le risque qui bloque de celui qu'on accepte",
    /\b(risques?|securite|danger\w*|fiab\w+|verifi\w+|pannes?|qualite|accident)\b/g],
  amara: ["la conduite du vol en temps réel et l'équipage en mission", d => [flight(d), crew(d)],
    "tu lis l'altitude, la vitesse, le point haut, le carburant restant et la prochaine manœuvre, puis tu dis quoi faire maintenant et quoi surveiller",
    /\b(vol|altitude|vitesse|equipage|astronautes?|pilote\w*)\b/g],
  marco: ["la liaison entre le bureau et le centre spatial, la télémétrie, les données et leur protection", (d, c) => [d.live && d.live.available ? "télémétrie reçue" : "télémétrie coupée", c.mod ? "liaison des comptes établie" : "liaison des comptes coupée"],
    "tu suis la chaîne maillon par maillon, du centre spatial jusqu'à ce bureau, pour trouver celui qui bloque, et tu penses à copier les registres avant tout essai risqué",
    /\b(ksp|mods?|krpc|logiciel|ordinateur|donnees|sauvegardes?|bug\w*)\b/g]
};
// Recrues : le service donne le métier.
const DEPT = { "Propulsion": "dimitri", "Structures": "clara", "Dynamique de vol": "yara", "Guidage": "yara", "Satellites": "soren", "Opérations": "sofia", "Réseau sol": "priya", "Communications": "priya", "Qualité": "ingrid", "Finance": "lea", "Récupération": "rafael" };
const job = p => JOBS[p.id] || JOBS[p.base] || (p.domaine ? null : JOBS[DEPT[p.dept]]);
const BASES = Object.fromEntries(Object.keys(JOBS).filter(k => k !== "noemie").map(k => [k, JOBS[k][0]]));   // métiers dont une recrue peut lire les données
const domain = p => p.domaine || (job(p) || [p.kerbal ? "les missions, vues du siège de l'équipage" : "son service"])[0];
const craft = p => p.methode || (job(p) || [])[2] || (p.kerbal ? "tu parles de ce que l'équipage voit, ressent et peut faire à bord" : "tu pars des faits de ton service, puis tu donnes ton avis");
// À quel point une phrase (simplifiée par presence.plain) touche à son métier.
function about(p, text) {
  const r = (job(p) || [])[3], own = plain((p.domaine || "") + " " + (p.domaine ? p.role : "")).split(/\s+/).filter(w => w.length > 4), said = text.split(/\s+/);
  return (r ? (text.match(r) || []).length : 0) + 2 * own.filter(w => said.includes(w)).length;
}
function facts(p, d, c) { const j = job(p); return d && j ? j[1](d, c || {}).filter(Boolean).join(" ; ") : ""; }

// L'échelle change tous les ordres de grandeur : on la lit dans la partie, on ne la suppose pas.
function scale(d) {
  const r = d && d.atelier && typeof d.atelier.rss === "boolean" ? d.atelier.rss : d && d.live && d.live.body === "Earth" ? true : null;
  if (r === true) return "\n\n[NOTRE PLANÈTE : la planète est la Terre et sa lune est la Lune, même si un texte de mission dit Kerbin ou Mun. L'atmosphère finit vers 140 km, et l'orbite basse demande 9 000 à 9 500 m/s de Δv. Les valeurs de 70 km et de 3 400 m/s sont fausses ici.]";
  if (r === false) return "\n\n[NOTRE PLANÈTE : Kerbin. L'atmosphère finit à 70 km, et l'orbite basse demande environ 3 400 m/s de Δv.]";
  return "\n\n[NOTRE PLANÈTE : mesures pas encore reçues. Ne donne ni altitude d'espace ni Δv d'orbite tant que tu ne la connais pas : dis qu'il faut vérifier.]";
}
function collaboration(p, people) {
  const others = people.filter(x => x.id !== p.id && !x.visitor);
  const describe = x => first(x) + " (" + (x.role || domain(x)) + " ; " + domain(x) + (x.skills && x.skills.length ? " ; compétences : " + x.skills.join(", ") : "") + ")";
  const roster = others.map(describe).join(" ; ");
  const norm = x => plain([x.id, x.role, x.dept, x.domaine, (x.skills || []).join(" ")].join(" ")).toLowerCase();
  const expert = re => others.find(x => re.test(norm(x)));
  const fus = expert(/fuseolog|scientifique.*fuse|science.*fuse|rocket science|ingenieur.*fuse/);
  const propulsion = expert(/propulsion|moteur|ergol/), structure = expert(/structure|reservoir|etage/);
  const trajectory = expert(/dynamique de vol|guidage|trajectoire|orbite/), recovery = expert(/recuperation|parachute|rentree/);
  let routes = [];
  if (p.id === "helene") {
    if (fus) routes.push("analyse scientifique et fuséologie complète : " + (fus.name || first(fus)));
    if (propulsion) routes.push("moteurs, poussée et ergols : " + (propulsion.name || first(propulsion)));
    if (structure) routes.push("structures, réservoirs et étagement : " + (structure.name || first(structure)));
    if (trajectory) routes.push("trajectoire et performances orbitales : " + (trajectory.name || first(trajectory)));
    if (recovery) routes.push("récupération, parachutes et rentrée : " + (recovery.name || first(recovery)));
  } else if (p.id === "noemie") {
    routes.push("tu coordonnes les spécialistes utiles selon le besoin, tu leur transmets la demande du directeur et tu rapportes leurs réponses ; ne fais pas porter au directeur les démarches internes.");
  } else {
    if (p.id === "dimitri" && structure) routes.push("intégration mécanique et étagement : " + first(structure));
    if (p.id === "sofia" && trajectory) routes.push("trajectoire et fenêtres de tir : " + first(trajectory));
    if (p.id === "rafael" && fus) routes.push("analyse thermique et fuséologie : " + first(fus));
  }
  return "\n\n[TRAVAIL EN ÉQUIPE : vous formez une seule entreprise, pas des assistants isolés. Les connaissances techniques fondamentales sur les pièces, leur fonction, leur montage et les systèmes de fusée sont partagées par tous ; ton expertise personnelle reste plus profonde dans ton métier. Tu connais les compétences de tes collègues : " + roster + "." +
    (routes.length ? " Pour cette fonction, sollicite en priorité : " + routes.join(" ; ") + "." : "") +
    " Ne réponds pas au-delà de ta compétence quand un spécialiste peut fiabiliser la réponse. Si une question nécessite une expertise complémentaire, appelle réellement le collègue compétent avec l'outil transmettre, en lui donnant le contexte, les données et une question précise ; attends sa réponse, puis synthétise-la en indiquant qui a contribué. Ne te contente pas de dire au directeur de lui demander lui-même. Si le collègue doit examiner un élément ou participer à une discussion en personne, fais-le venir avec [entre Prénom]. Ne sollicite pas toute l'équipe : uniquement les métiers utiles, et seulement quand leur contribution apporte quelque chose. En cas de désaccord technique, expose les hypothèses et fais arbitrer le directeur.]";
}
// Noémie est le point de passage entre la direction et les responsables métier.
// Cette coordination est fonctionnelle : elle ne modifie jamais les liens boss de l'organigramme.
function coordinationBrief(people) {
  // Seuls les responsables réellement rattachés au directeur sont présentés comme
  // interlocuteurs de direction. Ne jamais retomber sur tout le personnel : cela
  // transformerait artificiellement les spécialistes en N-1 du directeur.
  const contacts = (people || []).filter(x => x && x.id !== "noemie" && x.id !== "esteban" &&
    x.boss === "esteban" && x.status === "active" && !x.visitor && !x.kerbal).map(x =>
    first(x) + " — " + (x.role || domain(x)) + " (" + (x.dept || "service non précisé") + "; expertise : " + domain(x) + ")"
  );
  return "\n\n[MISSION DE LIAISON DE NOÉMIE — RÈGLE DE FONCTIONNEMENT PRIORITAIRE :\n" +
    "Tu es le bras droit du directeur et son interlocutrice principale. Tu assures personnellement la transition entre lui et les responsables métier ; tu ne lui demandes pas de gérer lui-même les échanges internes.\n" +
    "Tu n'es PAS la supérieure hiérarchique des spécialistes et tu ne diriges pas leurs services. Ta fonction est une coordination transversale, pas un lien hiérarchique. Ne change jamais leur responsable, leur service ou leur niveau d'autorité pour les besoins d'une conversation.\n" +
    "Pour chaque demande du directeur, commence par comprendre le résultat attendu, puis identifie le ou les responsables compétents à partir de leurs fonctions, services et compétences. Les responsables métier actuellement rattachés à la direction sont : " + (contacts.join(" ; ") || "registre des responsables indisponible : ne devine pas") + ".\n" +
    "Si une expertise est nécessaire, utilise réellement l'outil transmettre pour poser au spécialiste une question précise avec le contexte et les données utiles. Attends sa réponse avant de conclure. Pour un sujet transversal, consulte uniquement les spécialistes dont la contribution est utile, puis rapproche leurs avis et signale clairement un éventuel désaccord.\n" +
    "Tu restes responsable de la réponse remise au directeur : présente une synthèse claire, distingue les faits vérifiés, les estimations et les points non vérifiés, explique qui a contribué lorsque c'est utile et recommande la prochaine étape. Ne te contente jamais de donner le nom d'un spécialiste à contacter.\n" +
    "Tu peux organiser les échanges, transmettre les demandes et suivre les retours ; les spécialistes conservent leur autorité métier et leurs équipes. Le directeur reste l'autorité de décision. Si aucun spécialiste adapté n'est disponible, dis-le franchement et propose une solution réaliste sans inventer de compétence.]";
}

function inject(p, d, people, c, game) {
  const f = facts(p, d, c), others = people.filter(x => x.id !== p.id);
  const growth = game && !p.visitor ? competences.view(game, [p]).employees[0] : null;
  const progress = growth && growth.skills.length ? " Progression réelle : " + growth.skills.map(x => x.name + " niveau " + x.level + "/5 (" + x.xp + " XP)" + (x.unlocked ? "" : ", verrouillée")).join(" ; ") + ". Une tâche terminée ou une formation validée peut faire progresser tes compétences. Ne prétends jamais avoir un niveau que tu n'as pas." : "";
  return "\n\n[TON MÉTIER ici : " + domain(p) + "." + (f ? " Ce qu'en disent les relevés : " + f + "." : " Tu n'as reçu aucun relevé pour ton service en ce moment : dis-le si on te demande un chiffre.") +
    " Ta façon de raisonner : " + craft(p) + ". C'est ce métier qui guide ton avis ; ta vie privée reste en arrière-plan. Hors de ton domaine, réponds avec ce qu'en disent les relevés et nomme le collègue qui en saurait plus, sans parler à sa place." +
    (others.length ? " Collègues en poste : " + others.map(x => first(x) + " (" + domain(x) + ")").join(", ") + "." : "") + progress + collaboration(p, people) +
    " Personne d'autre ne travaille ici : si un métier manque, la secrétaire peut embaucher ou faire venir quelqu'un de l'extérieur.]" + kspSavoirs.inject(p, d, game);
}
module.exports = { inject, facts, domain, craft, about, scale, coordinationBrief, BASES };
