"use strict";
// Les modifications du personnel sont isolées par partie et l'ancien registre est migré sans perte.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawn } = require("node:child_process");

let dir, server, base, childLog = "";
const json = async (route, options) => {
  const response = await fetch(base + route, options);
  const body = await response.json();
  if (!response.ok) throw new Error(route + " HTTP " + response.status + ": " + JSON.stringify(body));
  return body;
};
const staff = game => json("/api/staff?game=" + encodeURIComponent(game));

before(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-personnel-"));
  const legacy = {
    legacyHire: {
      id: "legacyHire", name: "Recrue historique", role: "Technicienne", dept: "Essais",
      status: "active", recruit: true, boss: "esteban", personality: "Calme et méthodique"
    }
  };
  fs.writeFileSync(path.join(dir, "staff.local.json"), JSON.stringify(legacy, null, 2) + "\n", "utf8");

  const port = 20000 + Math.floor(Math.random() * 20000);
  base = "http://127.0.0.1:" + port;
  server = spawn(process.execPath, ["server.js"], {
    cwd: path.join(__dirname, ".."),
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      PATH: process.env.PATH,
      PORT: String(port),
      DTK_DATA_DIR: dir,
      ANTHROPIC_BASE: "http://127.0.0.1:1",
      ANTHROPIC_API_KEY: "test-key-not-real",
      KSP_MOD_URL: "http://127.0.0.1:1"
    }
  });
  server.stdout.on("data", chunk => { childLog += chunk.toString(); });
  server.stderr.on("data", chunk => { childLog += chunk.toString(); });
  for (let attempt = 0; attempt < 80; attempt++) {
    try { await fetch(base + "/api/status"); return; }
    catch (error) { await new Promise(resolve => setTimeout(resolve, 100)); }
  }
  throw new Error("Le serveur DTK de test n'a pas démarré.\n" + childLog);
});

after(async () => {
  if (server && server.exitCode === null && !server.signalCode) server.kill();
  if (server && server.exitCode === null && !server.signalCode) await new Promise(resolve => server.once("exit", resolve));
  if (childLog) console.error("[DTK personnel child output]\n" + childLog);
  if (dir) fs.rmSync(dir, { recursive: true, force: true });
});

test("migration de l'ancien personnel global vers la première carrière, avec sauvegarde intacte", async () => {
  const legacyPath = path.join(dir, "staff.local.json");
  const backupPath = legacyPath + ".legacy.bak.json";
  const legacyBefore = fs.readFileSync(legacyPath);
  const careerA = await staff("career-A");
  const employee = careerA.people.find(person => person.id === "legacyHire");

  assert.ok(employee, "la recrue historique reste accessible dans la première carrière");
  assert.equal(employee.boss, "esteban");
  assert.equal(employee.personality, "Calme et méthodique");
  assert.ok(fs.existsSync(backupPath), "une copie de sauvegarde du format historique est créée");
  assert.deepEqual(fs.readFileSync(backupPath), legacyBefore, "la copie de sauvegarde conserve exactement les anciens octets");

  const migrated = JSON.parse(fs.readFileSync(legacyPath, "utf8"));
  assert.equal(migrated.version, 2);
  assert.ok(migrated.games["career-A"].legacyHire);
  assert.equal((await staff("career-B")).people.some(person => person.id === "legacyHire"), false,
    "la migration ne propage pas l'ancien personnel dans une autre carrière");
});

test("recrutements, rôles et rattachements restent indépendants entre deux carrières", async () => {
  await json("/api/staff/hireA?game=career-A", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Recrue A", role: "Ingénieur A", status: "active", recruit: true, boss: "helene", personality: "Précise" })
  });
  await json("/api/staff/hireB?game=career-B", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Recrue B", role: "Ingénieur B", status: "active", recruit: true, boss: "dimitri", personality: "Curieuse" })
  });

  const a = (await staff("career-A")).people.find(person => person.id === "hireA");
  const b = (await staff("career-B")).people.find(person => person.id === "hireB");
  assert.equal(a.role, "Ingénieur A");
  assert.equal(a.boss, "helene");
  assert.equal(b.role, "Ingénieur B");
  assert.equal(b.boss, "dimitri");
  assert.equal((await staff("career-A")).people.some(person => person.id === "hireB"), false);
  assert.equal((await staff("career-B")).people.some(person => person.id === "hireA"), false);
});

test("entrée dans une autre partie synchronise le statut sans écraser les fiches du serveur", async () => {
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "staff.json"), "utf8"));
  const heleneSeed = seed.people.find(person => person.id === "helene");
  await json("/api/game/enter", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      game: "career-B", mem: "career-B", save: "Carrière B",
      people: [
        { id: "esteban", name: "Nom obsolète", role: "Poste obsolète", dept: "Ancien", status: "active" },
        { id: "helene", name: "Hélène obsolète", role: "Fausse directrice", dept: "Ancien service", status: "active" },
        { id: "hireB", name: "Recrue B obsolète", role: "Poste obsolète", dept: "Ancien service", status: "active", personality: "Fausse personnalité", boss: "esteban" },
        { id: "ghost", name: "Employé fantôme", role: "Inconnu", status: "active" }
      ]
    })
  });

  const current = await json("/api/staff");
  const personB = current.people.find(person => person.id === "hireB");
  const helene = current.people.find(person => person.id === "helene");
  assert.equal(personB.name, "Recrue B", "l'ancienne page ne remplace pas le nom de la fiche recrutée");
  assert.equal(personB.role, "Ingénieur B", "l'ancienne page ne remplace pas le poste de la fiche recrutée");
  assert.equal(personB.personality, "Curieuse", "la personnalité est conservée");
  assert.equal(personB.boss, "dimitri", "le rattachement est conservé");
  assert.equal(helene.name, heleneSeed.name, "le nom de la fiche de départ est conservé");
  assert.equal(helene.role, heleneSeed.role, "le poste de la fiche de départ est conservé");
  assert.equal(current.people.some(person => person.id === "ghost"), false, "un identifiant inconnu n'est pas ajouté au registre");

  const other = (await staff("career-A")).people.find(person => person.id === "hireA");
  assert.equal(other.name, "Recrue A");
  assert.equal(other.role, "Ingénieur A");
});
