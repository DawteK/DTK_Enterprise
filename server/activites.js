"use strict";
/*
 * Situation quotidienne du personnel.
 * Les horaires et lieux sont une projection locale, pas une preuve de travail accompli.
 * Aucune tâche n'est créée, terminée ou modifiée par ce module.
 */
const WEEK = ["dimanche","lundi","mardi","mercredi","jeudi","vendredi","samedi"];
const SCHEDULE = { start: 8, lunch: 12, resume: 13, end: 17 };
const plain = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function place(task, role) {
  const t = plain((task || "") + " " + (role || ""));
  if (/moteur|propulsion|ergol|allumage|reservoir|structure|etage|assemblage|boulon/.test(t)) return "Atelier";
  if (/budget|finance|facture|contrat|cout|comptab/.test(t)) return "Bureau financier";
  if (/antenne|radio|reseau|telecom|liaison/.test(t)) return "Laboratoire télécoms";
  if (/orbite|trajectoire|guidage|mission|lancement|tir|procedure/.test(t)) return "Centre des opérations";
  if (/satellite|instrument|charge utile|batterie|energie/.test(t)) return "Laboratoire systèmes";
  if (/reunion|coordination|compte rendu|planification/.test(t)) return "Salle de réunion";
  return "Bureau";
}
function state(date) {
  const day = date.getDay(), hour = date.getHours() + date.getMinutes()/60;
  if (day === 0 || day === 6) return { code:"repos", label:"Repos", window:"Week-end" };
  if (hour < SCHEDULE.start) return { code:"avant", label:"Avant prise de poste", window:"08:00–12:00 · 13:00–17:00" };
  if (hour < SCHEDULE.lunch) return { code:"travail", label:"Matinée de travail", window:"08:00–12:00" };
  if (hour < SCHEDULE.resume) return { code:"pause", label:"Pause déjeuner", window:"12:00–13:00" };
  if (hour < SCHEDULE.end) return { code:"travail", label:"Après-midi de travail", window:"13:00–17:00" };
  return { code:"apres", label:"Fin de journée", window:"08:00–12:00 · 13:00–17:00" };
}
function view(people, tasks, now) {
  const date = now instanceof Date ? now : new Date(now == null ? Date.now() : now);
  const shift = state(date);
  const employees = (people || []).filter(p => p && p.id && !p.visitor && p.status !== "fired").map(p => {
    const list = Array.isArray(tasks && tasks[p.id]) ? tasks[p.id].filter(x => typeof x === "string" && x.trim()) : [];
    const active = shift.code === "travail" && list.length > 0;
    const status = shift.code !== "travail" ? shift : list.length ? { code:"tache", label:"Travail attribué", window:shift.window } : { code:"disponible", label:"Disponible", window:shift.window };
    return { id:p.id, name:p.name, status:status.code, statusLabel:status.label,
      location:active ? place(list[0],p.role) : shift.code === "travail" ? "Bureau" : "Hors poste",
      task:active ? list[0] : "", taskCount:list.length, taskSource:"dossier",
      schedule:shift.window, department:p.dept || p.department || "Non renseigné" };
  });
  const counts = employees.reduce((a,p)=>{ a[p.status]=(a[p.status]||0)+1; return a; },{});
  return { at:date.toISOString(), day:WEEK[date.getDay()], shift:shift.code, shiftLabel:shift.label,
    schedule:"08:00–12:00 · 13:00–17:00 (heure locale du serveur)", counts, employees };
}
module.exports = { view, state, place, SCHEDULE };
