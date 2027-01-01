"use strict";

/**
 * Organisation RH DTK — projection et invariants de la hiérarchie.
 * Les données de carrière restent stockées par le serveur dans staff.local.json ;
 * ce module ne possède aucun stockage parallèle.
 */
const ACTIVE = new Set(["active"]);
const ROLE_PERMISSIONS = Object.freeze({
  director: ["org:read", "org:reassign", "hr:manage", "hr:approve", "tasks:assign", "mission:approve", "budget:approve", "knowledge:validate", "system:configure"],
  executive_liaison: ["org:read", "staff:read", "reports:read", "tasks:coordinate", "specialists:delegate", "hr:propose", "agenda:manage"],
  department_head: ["org:read", "staff:read", "tasks:assign", "reports:submit", "hr:propose", "knowledge:contribute", "department:manage"],
  team_lead: ["org:read", "staff:read", "tasks:assign", "reports:submit", "knowledge:contribute"],
  independent_control: ["org:read", "risk:audit", "risk:raise", "launch:recommend_no_go", "reports:submit", "knowledge:contribute"],
  employee: ["org:read", "tasks:execute", "reports:submit", "knowledge:contribute"]
});
function permissions(person) {
  const role = typeof person === "string" ? person : (person && person.orgRole) || "employee";
  return (ROLE_PERMISSIONS[role] || ROLE_PERMISSIONS.employee).slice();
}
function can(person, permission) { return permissions(person).includes(permission); }
const EXCLUDED = person => !person || person.visitor || person.kerbal;

function validate(people) {
  const list = Array.isArray(people) ? people : [];
  const errors = [];
  const byId = new Map();

  for (const person of list) {
    if (!person || typeof person !== "object" || !person.id) {
      errors.push("Une fiche du personnel ne possède pas d'identifiant.");
      continue;
    }
    if (byId.has(person.id)) errors.push("Identifiant employé dupliqué : " + person.id + ".");
    else byId.set(person.id, person);
  }

  const active = list.filter(person => !EXCLUDED(person) && ACTIVE.has(person.status));
  for (const person of active) {
    if (person.id === "esteban") {
      if (person.boss) errors.push("Le directeur général ne peut pas dépendre d'un autre employé.");
      continue;
    }
    if (person.id === "noemie" && person.boss !== "esteban") errors.push("Noémie doit rester directement rattachée au directeur général.");
    if (person.orgRole && !ROLE_PERMISSIONS[person.orgRole]) errors.push("Rôle organisationnel inconnu pour " + person.name + ".");
    if (!person.boss) {
      errors.push("Responsable hiérarchique manquant pour " + person.name + ".");
      continue;
    }
    if (person.boss === person.id) errors.push(person.name + " ne peut pas être son propre responsable.");
    const boss = byId.get(person.boss);
    if (!boss || EXCLUDED(boss) || !ACTIVE.has(boss.status)) {
      errors.push("Responsable absent ou inactif pour " + person.name + " (" + person.boss + ").");
    } else if (boss.orgRole === "executive_liaison") {
      errors.push("Noémie est une liaison transverse, pas une responsable hiérarchique : " + person.name + ".");
    }
  }

  for (const person of active) {
    const seen = new Set();
    let cursor = person;
    while (cursor && cursor.boss) {
      if (seen.has(cursor.id)) {
        errors.push("Cycle hiérarchique détecté depuis " + person.name + ".");
        break;
      }
      seen.add(cursor.id);
      cursor = byId.get(cursor.boss);
    }
  }

  for (const person of list) {
    if (!person || EXCLUDED(person) || ACTIVE.has(person.status)) continue;
    const reports = active.filter(candidate => candidate.boss === person.id);
    if (reports.length) errors.push(person.name + " ne peut pas quitter son poste tant que ses subordonnés ne sont pas réaffectés : " + reports.map(x => x.name).join(", ") + ".");
  }
  return { valid: errors.length === 0, errors };
}

function snapshot(people) {
  const list = Array.isArray(people) ? people : [];
  const byId = new Map(list.map(person => [person.id, person]));
  const employees = list.filter(person => !EXCLUDED(person));
  const active = employees.filter(person => ACTIVE.has(person.status));
  const departments = new Map();

  for (const person of active) {
    if (person.id === "esteban" || person.id === "noemie") continue;
    const name = String(person.dept || "À affecter");
    if (!departments.has(name)) departments.set(name, []);
    departments.get(name).push(person);
  }

  const projected = employees.map(person => {
    const manager = person.boss ? byId.get(person.boss) : null;
    return {
      id: person.id,
      name: person.name,
      role: person.role,
      dept: person.dept,
      status: person.status,
      boss: person.boss || null,
      orgRole: person.orgRole || "employee",
      permissions: permissions(person),
      manager: manager ? { id: manager.id, name: manager.name, role: manager.role } : null,
      directReports: employees.filter(candidate => candidate.boss === person.id && ACTIVE.has(candidate.status)).map(candidate => candidate.id),
      skills: Array.isArray(person.skills) ? person.skills : []
    };
  });

  const director = active.find(person => person.id === "esteban") || null;
  const liaison = active.find(person => person.orgRole === "executive_liaison" || person.id === "noemie") || null;
  const validation = validate(list);

  return {
    company: "DTK Enterprise",
    counts: {
      active: active.length,
      former: employees.filter(person => person.status === "fired").length,
      departments: departments.size,
      unassigned: active.filter(person => person.id !== "esteban" && !person.boss).length
    },
    director: director && director.id,
    liaison: liaison && liaison.id,
    departments: Array.from(departments, ([name, members]) => ({
      name,
      headcount: members.length,
      leadIds: members.filter(person => ["department_head", "team_lead"].includes(person.orgRole)).map(person => person.id),
      employeeIds: members.map(person => person.id)
    })).sort((a, b) => a.name.localeCompare(b.name, "fr")),
    people: projected,
    validation
  };
}

module.exports = { validate, snapshot, permissions, can, ROLE_PERMISSIONS };
