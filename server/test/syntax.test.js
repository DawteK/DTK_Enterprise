"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "../..");
const serverFiles = ["server.js", "budget.js", "store.js", "events.js", "life.js", "origin-guard.js", "rapport.js"].map(name => path.join(__dirname, "..", name));
const browserDir = path.join(root, "js");
const browserFiles = fs.readdirSync(browserDir).filter(name => name.endsWith(".js")).map(name => path.join(browserDir, name));
const allFiles = serverFiles.concat(browserFiles);

for (const file of allFiles) {
  test("JavaScript syntax: " + path.relative(root, file), () => {
    const result = spawnSync(process.execPath, ["--check", file], { encoding:"utf8" });
    assert.equal(result.status, 0, result.stderr || result.stdout || "node --check failed");
  });
}
