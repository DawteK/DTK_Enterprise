"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const rapport = require("../rapport");

test("le rapport décrit l'état technique sans inclure le contenu de la partie", () => {
  const report = rapport.build({
    version: "0.10.0",
    kspState: {
      at: Date.now(),
      summary: "NOM_DE_PARTIE_CONFIDENTIEL — texte libre",
      data: {
        save: { crew: [{ name: "Kerbal privé" }] },
        craft: { ship: "Vaisseau confidentiel" },
        fleet: [{ ship: "Autre vaisseau privé" }],
        live: { available: true, vessel: "Nom du vaisseau privé" }
      }
    }
  });
  assert.match(report, /Rapport de diagnostic DTK/);
  assert.match(report, /Version : 0\.10\.0/);
  assert.match(report, /Connexion KSP : données reçues récemment/);
  assert.match(report, /Télémétrie kRPC : disponible/);
  assert.match(report, /Sauvegarde KSP détectée : oui/);
  assert.match(report, /Vaisseau en conception détecté : oui/);
  assert.match(report, /Plans de flotte détectés : 1/);
  assert.doesNotMatch(report, /NOM_DE_PARTIE_CONFIDENTIEL|Kerbal privé|texte libre|Vaisseau confidentiel|Autre vaisseau privé|Nom du vaisseau privé/);
  assert.match(report, /Aucun contenu de conversation, audio, clé API/);
});

test("les motifs de secrets connus sont masqués", () => {
  const previous = process.env.DTK_TEST_SECRET;
  process.env.DTK_TEST_SECRET = "secret-de-test-123456789";
  try {
    const result = rapport.clean("DTK_TEST_SECRET=secret-de-test-123456789 sk-proj-abcdefghijk ghp_123456789012345678901234");
    assert.doesNotMatch(result, /secret-de-test-123456789|sk-proj-abcdefghijk|ghp_123456789012345678901234/);
    assert.match(result, /masqué/);
  } finally {
    if (previous === undefined) delete process.env.DTK_TEST_SECRET;
    else process.env.DTK_TEST_SECRET = previous;
  }
});

test("le rapport ne publie jamais de conversation ni de donnée KSP brute", () => {
  const report = rapport.build({ version: "test", kspState: { at: Date.now(), summary: "secret", data: { save: { name: "secret" } } } });
  assert.doesNotMatch(report, /secret/);
  assert.doesNotMatch(report, /messages|transcription|audio brut/i);
});

test("les indicateurs KSP exigent des données valides et un horodatage non futur", () => {
  const report = rapport.build({
    kspState: {
      at: Date.now() + 60000,
      data: {
        save: {},
        craft: [],
        fleet: "pas une liste",
        live: { available: "true" }
      }
    }
  });
  assert.match(report, /Connexion KSP : aucune donnée récente/);
  assert.match(report, /Télémétrie kRPC : indisponible ou non configurée/);
  assert.match(report, /Sauvegarde KSP détectée : non/);
  assert.match(report, /Vaisseau en conception détecté : non/);
  assert.match(report, /Plans de flotte détectés : 0/);
});

test("les messages d'erreur des fournisseurs ne sont jamais recopiés dans le rapport", () => {
  let finish;
  const res = {
    statusCode: 500,
    json(body) { return body; },
    once(event, callback) { if (event === "finish") finish = callback; }
  };
  rapport.watch({ method: "POST", path: "/api/rp" }, res, () => {});
  res.json({ error: "PROMPT_PRIVÉ_NE_PAS_EXPORTER" });
  finish();
  const report = rapport.build();
  assert.match(report, /API Claude : HTTP 500/);
  assert.doesNotMatch(report, /PROMPT_PRIVÉ_NE_PAS_EXPORTER/);
});
