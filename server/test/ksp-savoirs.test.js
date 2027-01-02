"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const savoirs = require("../ksp_savoirs");
const roles = require("../roles");

test("le socle KSP 1 est partagé par tous les employés", () => {
  for (const id of Object.keys(savoirs.SPECIAL)) {
    const prompt = savoirs.inject({ id }, {});
    assert.match(prompt, /SOCLE COMMUN À TOUT LE PERSONNEL/);
    assert.match(prompt, /VAB/);
    assert.match(prompt, /delta-v/i);
    assert.match(prompt, /N'infère jamais la présence d'un équipement additionnel/i);
  }
});

test("chaque spécialiste reçoit son domaine sans perdre le socle commun", () => {
  assert.match(savoirs.inject({ id: "dimitri" }, {}), /Propulsion : moteurs/);
  assert.match(savoirs.inject({ id: "yara" }, {}), /mécanique orbitale/);
  assert.match(savoirs.inject({ id: "noemie" }, {}), /Coordination : comprendre le vocabulaire/);
  assert.match(savoirs.inject({ id: "sofia" }, {}), /Préparation des opérations/);
  assert.match(savoirs.inject({ id: "lea" }, {}), /Économie de carrière/);
  assert.match(savoirs.inject({ id: "nouvelle_recrue" }, {}), /socle commun du simulateur spatial ci-dessus/);
});

test("le contexte métier injecte le socle commun à chaque employé", () => {
  for (const id of Object.keys(savoirs.SPECIAL)) {
    assert.match(roles.inject({ id, role: id }, {}, [], {}, null), /SOCLE COMMUN À TOUT LE PERSONNEL/);
  }
});

test("les mods ne sont cités que s'ils sont présents dans les relevés", () => {
  const known = savoirs.inject({ id: "marco" }, {
    mods: ["ModuleManager", "MechJeb2"],
    mod_inventory: { available: true, modulemanager_cache: true }
  });
  assert.match(known, /ModuleManager, MechJeb2/);
  assert.match(known, /ModuleManager.ConfigCache est présent/);
});

test("les relevés de mods distinguent les manifestes et le cache chargé", () => {
  const prompt = savoirs.inject({ id: "marco" }, {
    mods: ["MechJeb2 2.14.3"],
    mod_inventory: { available: true, official: ["Contenu standard"], modulemanager_cache: true }
  });
  assert.match(prompt, /MechJeb2 2.14.3/);
  assert.match(prompt, /ModuleManager.ConfigCache est présent/);
  assert.match(prompt, /Contenu standard/);
});

test("un index absent ne permet pas d'affirmer qu'aucun mod n'est installé", () => {
  const prompt = savoirs.inject({ id: "marco" }, { mod_inventory: { available: false } });
  assert.match(prompt, /l'index des pièces est encore en construction/);
});
