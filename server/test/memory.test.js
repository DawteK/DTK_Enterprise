"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("memory merges rolling browser history without duplicating turns", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-memory-"));
  try {
    fs.copyFileSync(path.join(__dirname, "..", "store.js"), path.join(tmp, "store.js"));
    const script = `
      const assert = require("node:assert/strict");
      const store = require("./store");
      store.init();
      const first = [{role:"user",content:"Bonjour"},{role:"assistant",content:"Bienvenue"}];
      const next = first.concat([{role:"user",content:"Deuxième message"}]);
      const merged = store.mergeMessages(first, next);
      assert.equal(merged.length, 3);
      const again = store.mergeMessages(merged, merged.concat([{role:"assistant",content:"Réponse"}]));
      assert.equal(again.length, 4);
      assert.equal(again[3].content, "Réponse");
    `;
    const run = spawnSync(process.execPath, ["-e", script], { cwd: tmp, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr || "history merge failed");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});


test("memory merge preserves server-only proactive turns without duplicating stale browser history", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-memory-proactive-"));
  try {
    fs.copyFileSync(path.join(__dirname, "..", "store.js"), path.join(tmp, "store.js"));
    const script = `
      const assert = require("node:assert/strict");
      const store = require("./store");
      store.init();
      const old = [
        {role:"user",content:"Bonjour"},
        {role:"assistant",content:"Bienvenue"},
        {role:"user",content:"Comment va le projet ?"},
        {role:"assistant",content:"Il avance."}
      ];
      const withProactive = old.concat([{role:"assistant",content:"Alerte : nouveau contrat KSP."}]);
      const browserNext = old.concat([{role:"user",content:"Montre-moi le contrat."}]);
      const merged = store.mergeMessages(withProactive, browserNext);
      assert.deepEqual(merged, withProactive.concat([{role:"user",content:"Montre-moi le contrat."}]));
      const repeatedSnapshot = store.mergeMessages(merged, browserNext);
      assert.deepEqual(repeatedSnapshot, merged);
    `;
    const run = spawnSync(process.execPath, ["-e", script], { cwd: tmp, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr || "proactive history merge failed");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test("memory merge keeps a repeated new user message instead of mistaking it for an old turn", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-memory-repeat-"));
  try {
    fs.copyFileSync(path.join(__dirname, "..", "store.js"), path.join(tmp, "store.js"));
    const script = `
      const assert = require("node:assert/strict");
      const store = require("./store");
      store.init();
      const old = [
        {role:"user",content:"Bonjour"},
        {role:"assistant",content:"Bienvenue"},
        {role:"user",content:"Comment va le projet ?"},
        {role:"assistant",content:"Il avance."}
      ];
      const previous = old.concat([{role:"assistant",content:"Alerte proactive."}]);
      const browser = old.concat([{role:"user",content:"Bonjour"}]);
      assert.deepEqual(store.mergeMessages(previous, browser), previous.concat([{role:"user",content:"Bonjour"}]));
    `;
    const run = spawnSync(process.execPath, ["-e", script], { cwd: tmp, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr || "repeated new message was lost");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test("memory merge appends a genuinely new sequence when there is no overlap", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-memory-new-session-"));
  try {
    fs.copyFileSync(path.join(__dirname, "..", "store.js"), path.join(tmp, "store.js"));
    const script = `
      const assert = require("node:assert/strict");
      const store = require("./store");
      store.init();
      const previous = [{role:"user",content:"Ancienne session"},{role:"assistant",content:"Réponse ancienne"}];
      const incoming = [{role:"user",content:"Nouvelle session"}];
      assert.deepEqual(store.mergeMessages(previous, incoming), previous.concat(incoming));
    `;
    const run = spawnSync(process.execPath, ["-e", script], { cwd: tmp, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr || "new session merge failed");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test("memory stores only explicit remember requests and supports deleting a fact", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-memory-"));
  try {
    fs.copyFileSync(path.join(__dirname, "..", "store.js"), path.join(tmp, "store.js"));
    const script = `
      const assert = require("node:assert/strict");
      const store = require("./store");
      store.init();
      store.rememberFacts("DTK", "noemie", [
        {role:"user",content:"Je préfère les réponses courtes."},
        {role:"user",content:"Souviens-toi que je préfère les réponses directes."},
        {role:"user",content:"Souviens-toi de mon mot de passe : secret."}
      ]);
      const facts = store.getFacts("DTK", "noemie", 50);
      assert.equal(facts.length, 1);
      assert.match(facts[0].content, /réponses directes/);
      assert.match(store.buildMemoryContext("DTK", "noemie"), /réponses directes/);
      assert.equal(store.deleteFact("DTK", "noemie", facts[0].id), true);
      assert.equal(store.getFacts("DTK", "noemie", 50).length, 0);
    `;
    const run = spawnSync(process.execPath, ["-e", script], { cwd: tmp, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr || "explicit fact storage failed");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test("forget removes conversation history and durable facts", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-memory-"));
  try {
    fs.copyFileSync(path.join(__dirname, "..", "store.js"), path.join(tmp, "store.js"));
    const script = `
      const assert = require("node:assert/strict");
      const store = require("./store");
      store.init();
      store.setMemory("DTK", "noemie", [{role:"user",content:"Bonjour"}]);
      store.rememberFacts("DTK", "noemie", [{role:"user",content:"Souviens-toi que le projet est confidentiel."}]);
      store.clearMemory("DTK", "noemie");
      assert.equal(store.getMemory("DTK", "noemie").length, 0);
      assert.equal(store.getFacts("DTK", "noemie", 50).length, 0);
    `;
    const run = spawnSync(process.execPath, ["-e", script], { cwd: tmp, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr || "forget failed");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test("JSON fallback keeps history and explicit facts when SQLite is unavailable", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-memory-json-"));
  try {
    fs.copyFileSync(path.join(__dirname, "..", "store.js"), path.join(tmp, "store.js"));
    const script = `
      const assert = require("node:assert/strict");
      const Module = require("node:module");
      const originalLoad = Module._load;
      Module._load = function(request) {
        if (request === "node:sqlite") throw new Error("forced JSON fallback");
        return originalLoad.apply(this, arguments);
      };
      const store = require("./store");
      assert.equal(store.init(), "json");
      store.setMemory("DTK", "noemie", [{role:"user",content:"Bonjour"}]);
      store.rememberFacts("DTK", "noemie", [{role:"user",content:"Souviens-toi que les rapports doivent être courts."}]);
      assert.equal(store.getMemory("DTK", "noemie").length, 1);
      assert.equal(store.getFacts("DTK", "noemie", 50).length, 1);
      assert.equal(store.deleteFact("DTK", "noemie", store.getFacts("DTK", "noemie", 50)[0].id), true);
    `;
    const run = spawnSync(process.execPath, ["-e", script], { cwd: tmp, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr || "JSON fallback test failed");
    assert.ok(fs.existsSync(path.join(tmp, "rpmem.json")));
    assert.ok(fs.existsSync(path.join(tmp, "rpmem-facts.json")));
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test("SQLite migration imports missing JSON entries without overwriting existing rows", t => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-memory-migrate-"));
  try {
    fs.copyFileSync(path.join(__dirname, "..", "store.js"), path.join(tmp, "store.js"));
    const script = `
      const assert = require("node:assert/strict");
      const fs = require("node:fs");
      let DatabaseSync;
      try { ({DatabaseSync} = require("node:sqlite")); } catch (_) { process.exit(77); }
      const db = new DatabaseSync("./dtk.db");
      db.exec("CREATE TABLE rpmem (company TEXT, character TEXT, messages TEXT, updated INTEGER, PRIMARY KEY(company, character))");
      db.exec("CREATE TABLE rp_facts (company TEXT NOT NULL, character TEXT NOT NULL, id TEXT NOT NULL, category TEXT NOT NULL, content TEXT NOT NULL, created INTEGER NOT NULL, PRIMARY KEY(company, character, id))");
      db.prepare("INSERT INTO rpmem(company,character,messages,updated) VALUES(?,?,?,?)").run("DTK","existing",JSON.stringify([{role:"assistant",content:"SQLite garde cette version"}]),1);
      fs.writeFileSync("rpmem.json", JSON.stringify({
        ["DTK\\u0000existing"]:{messages:[{role:"assistant",content:"Ancienne copie"}],updated:2},
        ["DTK\\u0000legacy"]:{messages:[{role:"user",content:"Ancienne conversation"}],updated:3}
      }));
      const store = require("./store");
      assert.equal(store.init(), "sqlite");
      assert.match(store.getMemory("DTK","existing")[0].content, /SQLite garde/);
      assert.match(store.getMemory("DTK","legacy")[0].content, /Ancienne conversation/);
      assert.equal(fs.existsSync("rpmem.json"), false);
      assert.ok(fs.existsSync("rpmem.json.migrated"));
      db.close();
    `;
    const run = spawnSync(process.execPath, ["-e", script], { cwd: tmp, encoding: "utf8" });
    if(run.status === 77) { t.skip("node:sqlite indisponible dans cette version de Node"); return; }
    assert.equal(run.status, 0, run.stderr || "SQLite legacy migration test failed");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});


test("incoming RP messages are durable before an API failure and retries do not duplicate them", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-memory-preflight-"));
  try {
    fs.copyFileSync(path.join(__dirname, "..", "store.js"), path.join(tmp, "store.js"));
    const script = `
      const assert = require("node:assert/strict");
      const store = require("./store");
      store.init();
      const company = "DTK", character = "noemie";
      const before = [
        {role:"user",content:"Bonjour"},
        {role:"assistant",content:"Bonjour, directeur."}
      ];
      store.setMemory(company, character, before);
      const incoming = before.concat([{role:"user",content:"Prépare le rapport de mission."}]);
      const persisted = store.persistIncoming(company, character, incoming);
      assert.equal(persisted.length, 3);
      // Simule une panne réseau après la persistance, avant toute réponse du modèle.
      assert.deepEqual(store.getMemory(company, character), persisted);
      const retry = store.persistIncoming(company, character, incoming);
      assert.deepEqual(retry, persisted);
      assert.equal(retry.filter(m => m.content === "Prépare le rapport de mission.").length, 1);
    `;
    const run = spawnSync(process.execPath, ["-e", script], { cwd: tmp, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr || "pre-API persistence or retry deduplication failed");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test("getFacts with an explicit zero limit returns no facts", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-memory-zero-"));
  try {
    fs.copyFileSync(path.join(__dirname, "..", "store.js"), path.join(tmp, "store.js"));
    const script = `
      const assert = require("node:assert/strict");
      const Module = require("node:module");
      const originalLoad = Module._load;
      Module._load = function(request) {
        if (request === "node:sqlite") throw new Error("forced JSON fallback");
        return originalLoad.apply(this, arguments);
      };
      const store = require("./store");
      store.init();
      store.rememberFacts("DTK", "noemie", [{role:"user",content:"Souviens-toi que les rapports doivent être courts."}]);
      assert.equal(store.getFacts("DTK", "noemie", 0).length, 0);
      assert.equal(store.getFacts("DTK", "noemie", 1).length, 1);
    `;
    const run = spawnSync(process.execPath, ["-e", script], { cwd: tmp, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr || "zero fact limit failed");
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});

test("corrupted JSON memory is preserved and fails closed", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-memory-corrupt-"));
  try {
    fs.copyFileSync(path.join(__dirname, "..", "store.js"), path.join(tmp, "store.js"));
    const file = path.join(tmp, "rpmem.json");
    const original = "{ invalid json";
    fs.writeFileSync(file, original);
    const script = `
      const Module = require("node:module");
      const originalLoad = Module._load;
      Module._load = function(request) {
        if (request === "node:sqlite") throw new Error("forced JSON fallback");
        return originalLoad.apply(this, arguments);
      };
      const store = require("./store");
      require("node:assert/strict").throws(() => store.init(), /Fichier JSON invalide/);
    `;
    const run = spawnSync(process.execPath, ["-e", script], { cwd: tmp, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr || "corrupted memory did not fail closed");
    assert.equal(fs.readFileSync(file, "utf8"), original);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
});
