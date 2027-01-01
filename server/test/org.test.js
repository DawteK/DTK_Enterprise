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
