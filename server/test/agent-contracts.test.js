"use strict";

// Tests unitaires sans API réseau : contrat de cohérence des agents et des réunions.
const test = require("node:test");
const assert = require("node:assert/strict");
const dialogue = require("../dialogue");
const meeting = require("../meeting");

const team = [
  { id: "noemie", name: "Noémie Carron", role: "Secrétaire" },
  { id: "helene", name: "Hélène Vasseur", role: "Directrice technique" },
  { id: "dimitri", name: "Dimitri Rohan", role: "Chef propulsion" }
];

test("détecte les questions techniques même avec accents et formulations courtes", () => {
  const messages = text => [{ role: "user", content: text }];
  for (const text of [
    "Explique-moi le delta-v nécessaire.",
    "Quel moteur choisir pour cette fusée ?",
    "Combien d'étages pour atteindre l'orbite ?",
    "Compare les deux trajectoires.",
    "Pourquoi la poussée est insuffisante ?"
  ]) assert.equal(dialogue.deep(messages(text)), true, text);

  for (const text of ["Bonjour Noémie", "Appelle Dimitri", "On lance demain.", "Merci pour le rapport."])
    assert.equal(dialogue.deep(messages(text)), false, text);
});

test("conserve le contexte des questions de suivi sans confondre un nouveau sujet", () => {
  const prior = [
    { role: "user", content: "Quel moteur choisir ?" },
    { role: "assistant", content: "Le moteur A." },
    { role: "user", content: "Et avec deux étages ?" }
  ];
  assert.equal(dialogue.deep(prior), true);
  assert.equal(dialogue.deep([{ role: "user", content: "Bonjour" }, { role: "user", content: "Et avec deux ?" }]), false);
});

test("l'historique est borné, nettoie les anciennes mises en scène et ne modifie pas l'entrée", () => {
  const input = Array.from({ length: 50 }, (_, i) => i % 2
    ? { role: "assistant", content: "*Noémie sourit.* Réponse " + i + "." }
    : { role: "user", content: "Question " + i });
  const before = JSON.stringify(input);
  const result = dialogue.history(input);

  assert.equal(JSON.stringify(input), before);
  assert.equal(result.length, 30);
  assert.equal(result.filter(m => /\*/.test(m.content)).length, 2);
  assert.match(result.at(-1).content, /Réponse 49/);
  assert.equal(result[1].content, "Réponse 21.");
});

test("le rappel temporel ne qualifie pas une conversation récente de retrouvaille", () => {
  const now = 2_000_000_000_000;
  assert.equal(dialogue.pause(0, now), "");
  assert.equal(dialogue.pause(now - 10 * 60_000, now), "");
  assert.match(dialogue.pause(now - 3 * 60 * 60_000, now), /3 heures/);
  assert.match(dialogue.pause(now - 50 * 60 * 60_000, now), /2 jours/);
});

test("une réunion ne fait parler que les personnes sélectionnées et limite le nombre d'agents", () => {
  const selected = meeting.pick(team, ["helene", "helene", "dimitri", "noemie", "inconnu"], {});
  assert.deepEqual(selected.map(p => p.id), ["helene", "dimitri", "noemie"]);
  assert.deepEqual(meeting.pick(team, ["helene"], {}).map(p => p.id), ["helene"]);
});

test("un agent ne peut pas attribuer la parole d'un collègue à sa propre réponse", () => {
  assert.equal(
    meeting.own("Dimitri : Le moteur est prêt.\nHélène : Je valide la structure.\nJe recommande un essai statique.", team[1], team),
    "Hélène : Je valide la structure. Je recommande un essai statique."
  );
  assert.equal(meeting.own("[rien]", team[1], team), "");
  assert.equal(meeting.own("rien", team[1], team), "");
});

test("les conversations de réunion distinguent la parole du directeur et celle des collègues", () => {
  const messages = [
    { role: "user", content: "Dimitri, quel est l'état du moteur ?" },
    { role: "assistant", content: "Dimitri : Le banc est prêt.\nHélène : La structure est vérifiée." }
  ];
  const view = meeting.view(messages, team[2]);
  assert.deepEqual(view.at(-1), { role: "user", content: "[À toi, Dimitri.]" });
  assert.ok(view.some(m => m.role === "assistant" && m.content === "Le banc est prêt."));
  assert.ok(view.some(m => m.role === "user" && m.content.includes("Hélène : La structure est vérifiée.")));
});
