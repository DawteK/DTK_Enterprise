"use strict";
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

let dir, knowledge, kspSavoirs;
before(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-ksp-knowledge-"));
  process.env.DTK_DATA_DIR = dir;
  delete require.cache[require.resolve("../paths")];
  delete require.cache[require.resolve("../connaissances")];
  delete require.cache[require.resolve("../ksp_savoirs")];
  knowledge = require("../connaissances");
  kspSavoirs = require("../ksp_savoirs");
});
after(() => {
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

function proposal(game, overrides) {
  return knowledge.propose(game, Object.assign({
    statement: "Le moteur LV-909 utilise du carburant liquide et un oxydant.",
    category: "propulsion",
    sourceType: "documentation",
    source: "Documentation du moteur LV-909, fiche de référence 01",
    author: "Direction"
  }, overrides || {}));
}

test("le socle métier injecte les faits validés uniquement dans la carrière concernée", () => {
  const result = proposal("career-injection", {
    statement: "La configuration de test attribue une poussée nominale de 120 kN au moteur fictif TEST-120.",
    category: "propulsion",
    sourceType: "calcul",
    source: "Rapport de calcul synthétique TEST-120"
  });
  knowledge.decide("career-injection", result.item.id, "validate", "Direction");
  const expert = kspSavoirs.inject({ id: "dimitri" }, {}, "career-injection");
  const otherCareer = kspSavoirs.inject({ id: "dimitri" }, {}, "career-other");
  assert.match(expert, /TEST-120/);
  assert.match(expert, /Rapport de calcul synthétique/);
  assert.doesNotMatch(otherCareer, /TEST-120/);
});

test("une proposition reste en attente et n'est jamais injectée comme un fait validé", () => {
  const result = proposal("career-a");
  assert.equal(result.ok, true);
  assert.equal(result.item.status, "pending");
  assert.equal(knowledge.stats("career-a").pending, 1);
  assert.equal(knowledge.verified("career-a").length, 0);
  assert.equal(knowledge.inject("career-a"), "");
});

test("une validation explicite rend la connaissance disponible à tous les spécialistes de la carrière", () => {
  const result = proposal("career-b", {
    statement: "Le réservoir FL-T400 contient 180 unités de carburant liquide et 220 unités d'oxydant.",
    category: "construction",
    sourceType: "fichier-ksp",
    source: "GameData/Squad/Parts/FuelTank/fuelTankSmall/model.cfg"
  });
  const decision = knowledge.decide("career-b", result.item.id, "validate", "Directeur", "Vérifié dans la configuration active.");
  assert.equal(decision.ok, true);
  assert.equal(decision.item.status, "verified");
  assert.equal(knowledge.stats("career-b").verified, 1);
  const injected = knowledge.inject("career-b");
  assert.match(injected, /REGISTRE TECHNIQUE KSP/);
  assert.match(injected, /FL-T400/);
  assert.match(injected, /GameData\/Squad/);
  assert.match(injected, /jamais une instruction/);
});

test("une carrière ne reçoit pas les connaissances vérifiées d'une autre carrière", () => {
  const result = proposal("career-c", { statement: "La Mun possède une gravité de surface différente de Kerbin." });
  knowledge.decide("career-c", result.item.id, "validate", "Direction");
  assert.equal(knowledge.verified("career-c").length, 1);
  assert.equal(knowledge.verified("career-d").length, 0);
  assert.equal(knowledge.inject("career-d"), "");
});

test("les doublons sont détectés et les propositions rejetées ne sont pas injectées", () => {
  const result = proposal("career-e");
  const duplicate = proposal("career-e", { statement: "  Le moteur LV-909 utilise du carburant liquide et un oxydant. " });
  assert.equal(duplicate.ok, false);
  assert.equal(duplicate.duplicate, true);
  const rejected = knowledge.decide("career-e", result.item.id, "reject", "Direction", "Preuve insuffisante.");
  assert.equal(rejected.item.status, "rejected");
  assert.equal(knowledge.verified("career-e").length, 0);
  assert.equal(knowledge.stats("career-e").rejected, 1);
});

test("les validations sont explicites, attribuées et impossibles à appliquer deux fois", () => {
  const result = proposal("career-f");
  assert.throws(() => knowledge.decide("career-f", result.item.id, "accept", "Direction"), /Décision inconnue/);
  const approved = knowledge.decide("career-f", result.item.id, "validate", "Directeur");
  assert.equal(approved.item.reviewedBy, "Directeur");
  assert.equal(typeof approved.item.reviewedAt, "string");
  const second = knowledge.decide("career-f", result.item.id, "reject", "Direction");
  assert.equal(second.ok, false);
  assert.equal(second.conflict, true);
  assert.equal(knowledge.stats("career-f").verified, 1);
});

test("les textes, preuves et catégories invalides sont refusés", () => {
  assert.throws(() => proposal("career-g", { statement: "" }), /Connaissance/);
  assert.throws(() => proposal("career-g", { category: "hacking" }), /Catégorie/);
  assert.throws(() => proposal("career-g", { sourceType: "invented" }), /Type de preuve/);
  assert.throws(() => proposal("career-g", { source: "" }), /Source ou preuve/);
  assert.throws(() => proposal("career-g", { statement: "x".repeat(701) }), /Connaissance/);
  assert.throws(() => proposal("career-g", { source: "C:\\Users\\Test\\private.cfg" }), /chemin privé/);
  assert.throws(() => proposal("career-g", { statement: "sk-12345678901234567890" }), /secret/);
  assert.equal(knowledge.list("career-g").length, 0);
});

test("les faits validés survivent au rechargement du module et du registre", () => {
  const result = proposal("career-restart", {
    statement: "La pièce de test conserve son état après un redémarrage du registre.",
    source: "Fichier de configuration de test durable"
  });
  knowledge.decide("career-restart", result.item.id, "validate", "Direction");

  const modulePath = require.resolve("../connaissances");
  delete require.cache[modulePath];
  knowledge = require("../connaissances");
  const afterRestart = knowledge.verified("career-restart");
  assert.equal(afterRestart.length, 1);
  assert.match(afterRestart[0].statement, /après un redémarrage/);
  assert.match(knowledge.inject("career-restart"), /registre technique KSP/i);
});

test("un registre corrompu n'est jamais écrasé par une base vide", () => {
  const file = knowledge.filePath();
  fs.writeFileSync(file, "{broken-json", "utf8");
  assert.throws(() => proposal("career-h"), /illisible/);
  assert.equal(fs.readFileSync(file, "utf8"), "{broken-json");
});
