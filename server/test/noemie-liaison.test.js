"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const roles = require("../roles");

test("Noémie receives a liaison mandate without becoming a hierarchical manager", () => {
  const people = [
    { id: "esteban", name: "Esteban", role: "Directeur général", status: "active" },
    { id: "noemie", name: "Noémie", role: "Assistante de direction", boss: "esteban", status: "active" },
    { id: "helene", name: "Hélène", role: "Directrice technique", dept: "Technique", boss: "esteban", status: "active" },
    { id: "lea", name: "Léa", role: "Directrice financière", dept: "Finance", boss: "esteban", status: "active" },
    { id: "dimitri", name: "Dimitri", role: "Chef propulsion", dept: "Propulsion", boss: "helene", status: "active" },
    { id: "former", name: "Ancien", role: "Ancien responsable", boss: "esteban", status: "fired" }
  ];
  const brief = roles.coordinationBrief(people);
  assert.match(brief, /interlocutrice principale/);
  assert.match(brief, /coordination transversale/);
  assert.match(brief, /outil transmettre/);
  assert.match(brief, /Hélène/);
  assert.match(brief, /Léa/);
  assert.doesNotMatch(brief, /Dimitri —/);
  assert.doesNotMatch(brief, /Ancien/);
  assert.doesNotMatch(brief, /tu diriges leurs services/);
});

test("Noémie does not invent a contact when the staff register is empty", () => {
  const brief = roles.coordinationBrief([]);
  assert.match(brief, /registre des responsables indisponible/);
  assert.match(brief, /ne devine pas/);
});
test("Noémie ne présente jamais un spécialiste indirect comme responsable rattaché à la direction", () => {
  const brief = roles.coordinationBrief([
    { id: "esteban", name: "Esteban", role: "Directeur général", status: "active" },
    { id: "noemie", name: "Noémie", role: "Assistante de direction", boss: "esteban", status: "active" },
    { id: "dimitri", name: "Dimitri Rohan", role: "Chef propulsion", dept: "Propulsion", boss: "helene", status: "active" },
    { id: "helene", name: "Hélène Vasseur", role: "Directrice technique", dept: "Technique", boss: "esteban", status: "fired" },
    { id: "sofia", name: "Sofia Marchetti", role: "Directrice des opérations", dept: "Opérations", boss: "esteban", status: "active" }
  ]);
  assert.match(brief, /Sofia Marchetti/);
  assert.doesNotMatch(brief, /Dimitri Rohan/);
  assert.doesNotMatch(brief, /Hélène Vasseur/);
});

test("Noémie signale l’absence de responsables directs au lieu de promouvoir implicitement tous les employés", () => {
  const brief = roles.coordinationBrief([
    { id: "esteban", name: "Esteban", status: "active" },
    { id: "noemie", name: "Noémie", boss: "esteban", status: "active" },
    { id: "dimitri", name: "Dimitri Rohan", role: "Chef propulsion", boss: "helene", status: "active" }
  ]);
  assert.match(brief, /registre des responsables indisponible/);
  assert.doesNotMatch(brief, /Dimitri Rohan/);
});
