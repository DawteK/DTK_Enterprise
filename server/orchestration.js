"use strict";

const RULES = [
  { id: "lea", pattern: /\b(budget|co[uû]t|co[uû]ts|fonds|financ|rentabil|revenu|d[eé]pense|tr[eé]sorerie)\b/i },
  { id: "dimitri", pattern: /\b(propulsion|moteur|ergol|carburant|combustion|isp|pouss[eé]e|allumage)\b/i },
  { id: "clara", pattern: /\b(structure|r[eé]servoir|r[eé]servoirs|[eé]tage|masse|coque|s[eé]paration|a[eé]rodynamique)\b/i },
  { id: "yara", pattern: /\b(trajectoire|delta.?v|orbite|inclinaison|man[œo]uvre|transfert|rendez.?vous|fen[eê]tre de tir)\b/i },
  { id: "sofia", pattern: /\b(lancement|pas de tir|s[eé]quence de tir|campagne|go.?no.?go|compte [aà] rebours)\b/i },
  { id: "soren", pattern: /\b(satellite|charge utile|instrument|payload|sonde|panneau solaire)\b/i },
  { id: "priya", pattern: /\b(antenne|radio|communication|t[eé]l[eé]m[eé]trie|r[eé]seau sol|liaison rf|fr[eé]quence)\b/i },
  { id: "rafael", pattern: /\b(r[eé]cup[eé]ration|atterrissage|r[eé]utilisation|retour propulsif|parachute|r[eé]cup[eé]rer)\b/i },
  { id: "ingrid", pattern: /\b(s[eé]curit[eé]|risque|fiabilit[eé]|danger|incident|audit|go.?no.?go)\b/i },
  { id: "amara", pattern: /\b(contr[oô]le de mission|direction de vol|abort|pilotage|op[eé]rations en vol|salle de contr[oô]le)\b/i },
  { id: "marco", pattern: /\b(cyber|informatique|intrusion|chiffrement|malware|acc[eè]s|authentification|vuln[eé]rabilit[eé])\b/i },
  { id: "helene", pattern: /\b(architecture|int[eé]gration syst[eè]me|conception globale|lanceur|fus[eé]e compl[eè]te|arbitrage technique)\b/i }
];

function selectSpecialists(message, people, limit = 3) {
  const text = String(message || "");
  const active = new Map((Array.isArray(people) ? people : []).filter(p => p && p.status === "active").map(p => [p.id, p]));
  const selected = [];
  for (const rule of RULES) {
    if (rule.pattern.test(text) && active.has(rule.id) && !selected.some(p => p.id === rule.id)) selected.push(active.get(rule.id));
    if (selected.length >= Math.max(1, Math.min(5, Number(limit) || 3))) break;
  }
  return selected;
}

function buildOrganizationBrief(registry) {
  const people = (registry && Array.isArray(registry.people) ? registry.people : []).filter(p => p && p.status === "active");
  const byId = new Map(people.map(p => [p.id, p]));
  const director = byId.get("esteban");
  const liaison = people.find(p => p.orgRole === "executive_liaison") || byId.get("noemie");
  const leaders = people.filter(p => p.id !== "esteban" && p.id !== (liaison && liaison.id) && ["department_head", "team_lead", "independent_control"].includes(p.orgRole));
  return [
    "DIRECTEUR : " + (director ? director.name + " (" + director.id + ")" : "non défini"),
    "NOÉMIE : " + (liaison ? liaison.name + " (" + liaison.id + "), liaison exécutive et interlocutrice unique du directeur ; elle coordonne, ne commande pas les spécialistes." : "liaison exécutive non définie"),
    "RESPONSABLES ACTIFS : " + (leaders.map(p => p.name + " — " + p.dept + " ; rattachement : " + (byId.get(p.boss) ? byId.get(p.boss).name : "non renseigné")).join(" | ") || "aucun")
  ].join("\n");
}

function expertTask(message, specialist, company) {
  return [
    "[CONSULTATION INTERNE — RAPPORT À NOÉMIE]",
    "Tu es consulté(e) comme spécialiste de " + (specialist.dept || specialist.role) + " chez " + (company || "DTK Enterprise") + ".",
    "Le directeur a demandé : " + String(message || "").slice(0, 3000),
    "Produis un rapport technique concis et exploitable : constats, raisonnement, recommandations, risques et données manquantes.",
    "Distingue clairement les faits issus des données KSP, les calculs, les hypothèses et les inconnues.",
    "Ne parle pas directement au directeur : tu transmets ton rapport à Noémie. Aucun chiffre ni donnée ne doit être inventé."
  ].join("\n");
}

function formatExpertReports(reports) {
  if (!Array.isArray(reports) || !reports.length) return "\n\n[AUCUNE CONSULTATION SPÉCIALISTE N’A ABOUTI : ne prétends pas avoir sollicité un expert.]";
  return "\n\n[NOTES INTERNES DES SPÉCIALISTES — À SYNTHÉTISER PAR NOÉMIE]\n" + reports.map(r =>
    "— " + String(r.name || r.id || "Spécialiste") + " / " + String(r.dept || "service") + " :\n" + String(r.report || "").slice(0, 3000)
  ).join("\n\n") + "\n\nNoémie reste l’interlocutrice du directeur. Elle synthétise, signale les désaccords et les incertitudes, et ne présente pas une hypothèse comme un fait vérifié.";
}

module.exports = { selectSpecialists, buildOrganizationBrief, expertTask, formatExpertReports };
