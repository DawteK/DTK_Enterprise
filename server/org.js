"use strict";

/**
 * Référentiel organisationnel DTK.
 * - staff.json reste la source de vérité des personnes.
 * - boss est l'identifiant stable du responsable hiérarchique.
 * - orgRole décrit une fonction transverse sans créer de lien hiérarchique.
 * - toute mutation est validée puis écrite atomiquement.
 */
const fs = require("node:fs");
const path = require("node:path");

const DEFAULT_FILE = path.join(__dirname, "staff.json");
const MUTABLE_FIELDS = new Set(["boss", "dept", "role", "status", "skills", "orgRole"]);

function readRegistry(file = DEFAULT_FILE) {
  let data;
  try { data = JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (error) {
    if (error.code === "ENOENT") return { company: "DTK Enterprise", people: [] };
    throw new Error("Registre du personnel illisible : " + error.message);
  }
  if (!data || !Array.isArray(data.people)) throw new Error("Format du registre invalide : people doit être un tableau.");
  return data;
}

function validateRegistry(registry) {
  const errors = [];
  const people = Array.isArray(registry && registry.people) ? registry.people : [];
  const byId = new Map();

  for (const person of people) {
    if (!person || typeof person !== "object") { errors.push("Une fiche employé est invalide."); continue; }
    if (typeof person.id !== "string" || !/^[a-z0-9][a-z0-9_-]{1,63}$/i.test(person.id)) {
      errors.push("Identifiant employé invalide : " + String(person.id));
      continue;
    }
    if (byId.has(person.id)) errors.push("Identifiant employé dupliqué : " + person.id);
    else byId.set(person.id, person);
    if (!String(person.name || "").trim()) errors.push("Nom manquant pour " + person.id + ".");
    if (!String(person.role || "").trim()) errors.push("Fonction manquante pour " + person.id + ".");
    if (!String(person.dept || "").trim()) errors.push("Département manquant pour " + person.id + ".");
    if (person.status === "active" && person.id !== "esteban" && !person.boss) errors.push("Responsable hiérarchique manquant pour " + person.id + ".");
    if (!["active", "fired", "inactive", "leave"].includes(person.status)) {
      errors.push("Statut invalide pour " + person.id + ".");
    }
  }

  for (const person of people) {
    if (!person || !person.id || !person.boss) continue;
    if (person.boss === person.id) errors.push(person.id + " ne peut pas être son propre responsable.");
    const boss = byId.get(person.boss);
    if (!boss) errors.push("Responsable inconnu " + person.boss + " pour " + person.id + ".");
    else if (boss.status !== "active") errors.push("Le responsable " + boss.id + " de " + person.id + " n'est pas actif.");
  }

  // Détection des cycles dans chaque chaîne hiérarchique.
  for (const person of people) {
    const seen = new Set();
    let cursor = person;
    while (cursor && cursor.boss) {
      if (seen.has(cursor.id)) {
        errors.push("Cycle hiérarchique détecté depuis " + person.id + ".");
        break;
      }
      seen.add(cursor.id);
      cursor = byId.get(cursor.boss);
    }
  }

  // Un responsable ne peut pas être désactivé tant que des subordonnés actifs lui sont rattachés.
  for (const person of people) {
    if (person && person.status !== "active") {
      const reports = people.filter(p => p && p.status === "active" && p.boss === person.id);
      if (reports.length) errors.push(person.id + " a encore des subordonnés actifs : " + reports.map(p => p.id).join(", ") + ".");
    }
  }
  return { valid: errors.length === 0, errors, people: byId };
}

function snapshot(registry) {
  const people = registry.people;
  const byId = new Map(people.map(p => [p.id, p]));
  const active = people.filter(p => p.status === "active");
  const departments = new Map();
  for (const person of active) {
    const key = person.dept || "À affecter";
    if (!departments.has(key)) departments.set(key, []);
    departments.get(key).push(person);
  }
  const members = active.map(person => ({
    ...person,
    manager: person.boss ? (byId.get(person.boss) || null) : null,
    directReports: active.filter(candidate => candidate.boss === person.id).map(candidate => candidate.id)
  }));
  const director = active.find(p => p.id === "esteban") || null;
  const liaison = active.find(p => p.orgRole === "executive_liaison") || active.find(p => p.id === "noemie") || null;
  return {
    company: registry.company || "DTK Enterprise",
    updated: registry.updated || null,
    counts: {
      active: active.length,
      inactive: people.length - active.length,
      departments: departments.size,
      unassigned: active.filter(p => p.id !== "esteban" && !p.boss).length
    },
    director: director && director.id,
    liaison: liaison && liaison.id,
    departments: Array.from(departments, ([name, staff]) => ({
      name,
      headcount: staff.length,
      leadIds: staff.filter(p => ["department_head", "team_lead"].includes(p.orgRole)).map(p => p.id),
      employeeIds: staff.map(p => p.id)
    })).sort((a, b) => a.name.localeCompare(b.name, "fr")),
    people: members,
    validation: (() => { const result = validateRegistry(registry); return { valid: result.valid, errors: result.errors }; })()
  };
}

function writeAtomic(file, data) {
  const dir = path.dirname(file);
  const temp = path.join(dir, "." + path.basename(file) + "." + process.pid + "." + Date.now() + ".tmp");
  const fd = fs.openSync(temp, "wx", 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(data, null, 2) + "\n", "utf8");
    fs.fsyncSync(fd);
  } finally { fs.closeSync(fd); }
  try { fs.renameSync(temp, file); }
  catch (error) { try { fs.unlinkSync(temp); } catch (_) {} throw error; }
}

function updatePerson(id, patch, file = DEFAULT_FILE) {
  if (!/^[a-z0-9][a-z0-9_-]{1,63}$/i.test(String(id || ""))) {
    return { ok: false, status: 400, errors: ["Identifiant employé invalide."] };
  }
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) {
    return { ok: false, status: 400, errors: ["Corps de requête invalide."] };
  }
  const forbidden = Object.keys(patch).filter(key => !MUTABLE_FIELDS.has(key));
  if (forbidden.length) return { ok: false, status: 400, errors: ["Champs non modifiables : " + forbidden.join(", ") + "."] };

  const registry = readRegistry(file);
  const index = registry.people.findIndex(person => person.id === id);
  if (index < 0) return { ok: false, status: 404, errors: ["Employé introuvable : " + id + "."] };
  const previous = registry.people[index];
  const candidate = { ...previous, ...patch };
  if (candidate.id === "esteban" && candidate.status !== "active") {
    return { ok: false, status: 409, errors: ["Le directeur général ne peut pas être désactivé par cette route."] };
  }
  if (patch.skills && (!Array.isArray(patch.skills) || patch.skills.some(skill => typeof skill !== "string"))) {
    return { ok: false, status: 400, errors: ["skills doit être un tableau de chaînes."] };
  }
  if (patch.boss === "") delete candidate.boss;
  registry.people[index] = candidate;
  const checked = validateRegistry(registry);
  if (!checked.valid) return { ok: false, status: 409, errors: checked.errors };
  registry.updated = new Date().toISOString().slice(0, 10);
  writeAtomic(file, registry);
  return { ok: true, person: candidate, registry };
}

function createPerson(input, file = DEFAULT_FILE) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, status: 400, errors: ["Corps de requête invalide."] };
  }
  const allowed = new Set(["id", "name", "role", "dept", "boss", "skills", "orgRole", "hired"]);
  const forbidden = Object.keys(input).filter(key => !allowed.has(key));
  if (forbidden.length) return { ok: false, status: 400, errors: ["Champs non autorisés : " + forbidden.join(", ") + "."] };
  const id = String(input.id || "").trim();
  if (!/^[a-z0-9][a-z0-9_-]{1,63}$/i.test(id)) return { ok: false, status: 400, errors: ["Identifiant employé invalide."] };
  const registry = readRegistry(file);
  if (registry.people.some(person => person.id === id)) return { ok: false, status: 409, errors: ["Cet identifiant existe déjà."] };
  const person = {
    id,
    name: String(input.name || "").trim().slice(0, 100),
    role: String(input.role || "").trim().slice(0, 120),
    dept: String(input.dept || "").trim().slice(0, 80),
    status: "active",
    hired: input.hired || new Date().toISOString().slice(0, 10),
    skills: Array.isArray(input.skills) ? input.skills.filter(skill => typeof skill === "string").slice(0, 40) : [],
    ...(input.boss ? { boss: String(input.boss) } : {}),
    ...(input.orgRole ? { orgRole: String(input.orgRole).slice(0, 60) } : {})
  };
  registry.people.push(person);
  const checked = validateRegistry(registry);
  if (!checked.valid) return { ok: false, status: 409, errors: checked.errors };
  registry.updated = new Date().toISOString().slice(0, 10);
  writeAtomic(file, registry);
  return { ok: true, person, registry };
}

module.exports = { readRegistry, validateRegistry, snapshot, updatePerson, createPerson };
