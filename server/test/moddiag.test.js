"use strict";
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { diagnose } = require("../moddiag");

test("le diagnostic du mod suit les étapes réelles", async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "ksp-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const on = async () => true, log = s => fs.appendFileSync(path.join(root, "KSP.log"), s);
  assert.match(await diagnose(""), /pas encore connu/);
  assert.match(await diagnose(root, on), /pas installé/);
  const dir = path.join(root, "GameData", "DTKEnterprise"); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "DTKEnterprise.dll"), "");
  assert.match(await diagnose(root, async () => false), /pas ouvert/);
  assert.match(await diagnose(root, on), /redémarre KSP/);
  log("Config(CONTRACT_GROUP) DTKContracts/DTKEnterprise/DTKEnterprise\n");
  assert.match(await diagnose(root, on), /n'a pas chargé le mod/);
  log("[LOG 12:00:00.000] Load(Assembly): DTKEnterprise/DTKEnt"); // ligne encore en cours d'écriture
  assert.match(await diagnose(root, on), /n'a pas chargé le mod/);
  log("erprise\n");
  assert.match(await diagnose(root, on), /menu principal/);
  log("[LOG 12:01:00.000] [DTKEnterprise] impossible de démarrer le serveur local : accès refusé\n");
  assert.match(await diagnose(root, on), /port 8900 : accès refusé/);
  log("[LOG 12:02:00.000] [DTKEnterprise] serveur local démarré sur http://127.0.0.1:8900/\n");
  assert.match(await diagnose(root, on), /antivirus/);
  fs.writeFileSync(path.join(root, "KSP.log"), "Nouvelle session\n");
  assert.match(await diagnose(root, on), /n'a pas chargé le mod/);
});
