"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const organisation = require("../organisation");

const base = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "staff.json"), "utf8"));

test("le registre initial possède des responsables valides et aucune boucle", () => {
  const result = organisation.validate(base.people);
  assert.equal(result.valid, true, result.errors.join("\n"));
  assert.equal(base.people.filter(p => p.status === "active").length, 14);
});

test("Noémie est rattachée au directeur mais n'est jamais responsable hiérarchique", () => {
  const view = organisation.snapshot(base.people);
  const noemie = view.people.find(p => p.id === "noemie");
  assert.equal(view.director, "esteban");
  assert.equal(view.liaison, "noemie");
  assert.equal(noemie.boss, "esteban");
  assert.equal(noemie.orgRole, "executive_liaison");
  assert.deepEqual(noemie.directReports, []);
  assert.equal(view.departments.some(d => d.employeeIds.includes("noemie")), false);
});

test("un employé actif sans responsable est refusé", () => {
  const people = base.people.map(p => p.id === "dimitri" ? { ...p, boss: undefined } : p);
  const result = organisation.validate(people);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /Responsable hiérarchique manquant/);
});

test("un cycle hiérarchique est refusé", () => {
  const people = base.people.map(p => p.id === "helene" ? { ...p, boss: "dimitri" } : p);
  const result = organisation.validate(people);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /Cycle hiérarchique/);
});

test("un employé ne peut pas dépendre d'un responsable inactif", () => {
  const people = base.people.map(p => p.id === "helene" ? { ...p, status: "pool" } : p);
  const result = organisation.validate(people);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /Responsable absent ou inactif/);
});

test("un responsable avec des subordonnés actifs ne peut pas être licencié", () => {
  const people = base.people.map(p => p.id === "helene" ? { ...p, status: "fired" } : p);
  const result = organisation.validate(people);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(" "), /subordonnés.*réaffectés/);
});

test("les Kerbals et les visiteurs ne deviennent pas des employés de l'organigramme", () => {
  const people = base.people.concat([
    { id: "jeb", name: "Jeb", role: "Pilote", dept: "Équipage", status: "active", kerbal: true },
    { id: "notaire", name: "Notaire", role: "Notaire", dept: "Extérieur", status: "active", visitor: true }
  ]);
  const view = organisation.snapshot(people);
  assert.equal(view.counts.active, 14);
  assert.equal(view.people.some(p => p.id === "jeb" || p.id === "notaire"), false);
});

test("les permissions séparent la coordination de Noémie de l'autorité du directeur", () => {
  const noemie = base.people.find(p => p.id === "noemie");
  const esteban = base.people.find(p => p.id === "esteban");
  const ingrid = base.people.find(p => p.id === "ingrid");
  assert.equal(organisation.can(noemie, "hr:propose"), true);
  assert.equal(organisation.can(noemie, "hr:manage"), false);
  assert.equal(organisation.can(noemie, "org:reassign"), false);
  assert.equal(organisation.can(esteban, "hr:manage"), true);
  assert.equal(organisation.can(esteban, "org:reassign"), true);
  assert.equal(organisation.can(ingrid, "risk:audit"), true);
  assert.equal(organisation.can(ingrid, "hr:manage"), false);
});
