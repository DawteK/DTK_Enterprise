"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const org = require("../org");

function fixture() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-org-"));
  const file = path.join(dir, "staff.json");
  const registry = {
    company: "DTK Test",
    people: [
      { id: "esteban", name: "Esteban", role: "Directeur", dept: "Direction", status: "active" },
      { id: "helene", name: "Hélène", role: "CTO", dept: "Technique", status: "active", boss: "esteban" },
      { id: "noemie", name: "Noémie", role: "Liaison", dept: "Direction", status: "active", boss: "esteban", orgRole: "executive_liaison" },
      { id: "dimitri", name: "Dimitri", role: "Propulsion", dept: "Propulsion", status: "active", boss: "helene" }
    ]
  };
  fs.writeFileSync(file, JSON.stringify(registry, null, 2));
  return { dir, file, registry };
}

test("le registre initial DTK possède une hiérarchie cohérente", () => {
  const registry = org.readRegistry(path.join(__dirname, "..", "staff.json"));
  const result = org.validateRegistry(registry);
  assert.equal(result.valid, true, result.errors.join("\n"));
  assert.equal(registry.people.find(p => p.id === "noemie").orgRole, "executive_liaison");
});

test("la synthèse distingue la liaison de direction des responsables hiérarchiques", () => {
  const { registry } = fixture();
  const view = org.snapshot(registry);
  assert.equal(view.director, "esteban");
  assert.equal(view.liaison, "noemie");
  assert.equal(view.people.find(p => p.id === "dimitri").manager.id, "helene");
  assert.deepEqual(view.people.find(p => p.id === "helene").directReports, ["dimitri"]);
  assert.equal(view.counts.active, 4);
});

test("une mutation qui crée un cycle hiérarchique est refusée sans modifier le fichier", () => {
  const { file } = fixture();
  const before = fs.readFileSync(file, "utf8");
  const result = org.updatePerson("helene", { boss: "dimitri" }, file);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /Cycle hiérarchique/);
  assert.equal(fs.readFileSync(file, "utf8"), before);
});

test("un responsable ne peut pas être désactivé avec des subordonnés actifs", () => {
  const { file } = fixture();
  const result = org.updatePerson("helene", { status: "fired" }, file);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /subordonnés actifs/);
});

test("un recrutement exige un responsable actif et persiste une fiche minimale", () => {
  const { file } = fixture();
  const rejected = org.createPerson({ id: "nouveau", name: "Nouveau", role: "Ingénieur", dept: "Technique", boss: "inconnu" }, file);
  assert.equal(rejected.ok, false);
  const created = org.createPerson({ id: "nouveau", name: "Nouveau", role: "Ingénieur", dept: "Technique", boss: "helene", skills: ["Structures"] }, file);
  assert.equal(created.ok, true);
  const saved = org.readRegistry(file).people.find(p => p.id === "nouveau");
  assert.equal(saved.boss, "helene");
  assert.deepEqual(saved.skills, ["Structures"]);
});

test("les champs d'identité et les propriétés inconnues ne peuvent pas être modifiés par PATCH", () => {
  const { file } = fixture();
  const result = org.updatePerson("dimitri", { id: "esteban", name: "Autre", isAdmin: true }, file);
  assert.equal(result.ok, false);
  assert.match(result.errors.join(" "), /Champs non modifiables/);
  assert.equal(org.readRegistry(file).people.find(p => p.id === "dimitri").name, "Dimitri");
});

test("un transfert RH change ensemble le département et le responsable", () => {
  const { file } = fixture();
  const result = org.transferPerson("dimitri", { dept: "Opérations", boss: "esteban", role: "Responsable propulsion" }, file);
  assert.equal(result.ok, true);
  const saved = org.readRegistry(file).people.find(p => p.id === "dimitri");
  assert.equal(saved.dept, "Opérations");
  assert.equal(saved.boss, "esteban");
  assert.equal(saved.role, "Responsable propulsion");
});

test("la désactivation d'un responsable exige une réaffectation atomique de ses subordonnés", () => {
  const { file } = fixture();
  const before = fs.readFileSync(file, "utf8");
  const refused = org.setStatus("helene", "fired", {}, file);
  assert.equal(refused.ok, false);
  assert.match(refused.errors.join(" "), /Réaffectation requise/);
  assert.equal(fs.readFileSync(file, "utf8"), before);

  const fired = org.setStatus("helene", "fired", { reassignTo: "esteban" }, file);
  assert.equal(fired.ok, true);
  assert.deepEqual(fired.reassigned, ["dimitri"]);
  const saved = org.readRegistry(file);
  assert.equal(saved.people.find(p => p.id === "helene").status, "fired");
  assert.equal(saved.people.find(p => p.id === "dimitri").boss, "esteban");
  assert.equal(org.validateRegistry(saved).valid, true);
});

test("un employé actif ne peut pas être rattaché à une branche isolée de la direction", () => {
  const { file } = fixture();
  const registry = org.readRegistry(file);
  registry.people.push({ id: "isole", name: "Isolé", role: "Ingénieur", dept: "Essais", status: "active", boss: "dimitri" });
  registry.people.find(p => p.id === "dimitri").boss = "isole";
  const result = org.validateRegistry(registry);
  assert.equal(result.valid, false);
  assert.ok(result.errors.some(error => /Cycle hiérarchique/.test(error)));
});

test("une promotion de responsable est persistée sans modifier l'identité de l'employé", () => {
  const { file } = fixture();
  const result = org.updatePerson("dimitri", { role: "Directeur propulsion", orgRole: "department_head" }, file);
  assert.equal(result.ok, true);
  const saved = org.readRegistry(file).people.find(p => p.id === "dimitri");
  assert.equal(saved.id, "dimitri");
  assert.equal(saved.role, "Directeur propulsion");
  assert.equal(saved.orgRole, "department_head");
});
test("la réembauche efface la date de départ tout en restaurant un statut actif valide", () => {
  const { file } = fixture();
  const registry = org.readRegistry(file);
  const person = registry.people.find(p => p.id === "dimitri");
  person.status = "fired";
  person.firedOn = "2026-12-01";
  fs.writeFileSync(file, JSON.stringify(registry));
  const result = org.updatePerson("dimitri", { status: "active" }, file);
  assert.equal(result.ok, true);
  const saved = org.readRegistry(file).people.find(p => p.id === "dimitri");
  assert.equal(saved.status, "active");
  assert.equal(saved.firedOn, null);
});
