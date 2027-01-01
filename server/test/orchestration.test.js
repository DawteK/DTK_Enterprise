"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const orchestration = require("../orchestration");

const people = [
  { id: "esteban", name: "Esteban", role: "Directeur", dept: "Direction", status: "active" },
  { id: "noemie", name: "Noémie", role: "Liaison", dept: "Direction", status: "active", boss: "esteban", orgRole: "executive_liaison" },
  { id: "lea", name: "Léa Morel", role: "Directrice financière", dept: "Finances", status: "active", boss: "esteban", orgRole: "department_head" },
  { id: "dimitri", name: "Dimitri Rohan", role: "Chef propulsion", dept: "Propulsion", status: "active", boss: "esteban", orgRole: "team_lead" },
  { id: "clara", name: "Clara Nieminen", role: "Cheffe structures", dept: "Structures", status: "active", boss: "esteban", orgRole: "team_lead" },
  { id: "yara", name: "Yara Okonkwo", role: "Dynamique de vol", dept: "Guidage", status: "fired", boss: "esteban", orgRole: "team_lead" }
];

test("Noémie route une demande de budget vers Léa", () => {
  const selected = orchestration.selectSpecialists("Analyse le budget et les coûts de ce lancement.", people);
  assert.deepEqual(selected.map(p => p.id), ["lea", "sofia"].filter(id => people.some(p => p.id === id && p.status === "active")));
});

test("Noémie peut consulter plusieurs domaines techniques pertinents", () => {
  const selected = orchestration.selectSpecialists("Vérifie la propulsion, les réservoirs et la trajectoire orbitale.", people, 3);
  assert.deepEqual(selected.map(p => p.id), ["dimitri", "clara"]);
});

test("un spécialiste inactif ne peut jamais être sélectionné", () => {
  const selected = orchestration.selectSpecialists("Calcule la trajectoire orbitale.", people);
  assert.equal(selected.some(p => p.id === "yara"), false);
});

test("le contexte organisationnel rappelle que Noémie coordonne sans commander", () => {
  const brief = orchestration.buildOrganizationBrief({ people });
  assert.match(brief, /interlocutrice unique du directeur/);
  assert.match(brief, /ne commande pas les spécialistes/);
  assert.match(brief, /Léa Morel/);
});

test("les rapports experts sont transmis à Noémie sans prétendre à une consultation absente", () => {
  const none = orchestration.formatExpertReports([]);
  assert.match(none, /AUCUNE CONSULTATION/);
  const report = orchestration.formatExpertReports([{ name: "Dimitri", dept: "Propulsion", report: "Données moteur insuffisantes." }]);
  assert.match(report, /Dimitri \/ Propulsion/);
  assert.match(report, /ne présente pas une hypothèse comme un fait vérifié/);
});

test("une tâche spécialiste impose un rapport interne avec faits, hypothèses et inconnues", () => {
  const task = orchestration.expertTask("Étudie le moteur", people[3], "DTK Enterprise");
  assert.match(task, /CONSULTATION INTERNE/);
  assert.match(task, /hypothèses et les inconnues/);
});
