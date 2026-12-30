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
