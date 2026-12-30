"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

test("budget ledger reserves, blocks concurrent overcommit, settles and releases", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-budget-"));
  try {
    fs.copyFileSync(path.join(__dirname, "..", "budget.js"), path.join(tmp, "budget.js"));
    const script = `
      const b = require("./budget");
      const a = b.reserve(7, 10, "test-a");
      const c = b.reserve(4, 10, "test-b");
      if (!a.ok || c.ok) process.exit(2);
      if (Math.abs(b.state(10).reserved - 7) > 1e-9) process.exit(3);
      b.settle(a.id, 6.5);
      if (Math.abs(b.spent() - 6.5) > 1e-9) process.exit(4);
      const d = b.reserve(3, 10, "test-c");
      if (!d.ok) process.exit(5);
      b.release(d.id);
      if (b.reserved() !== 0) process.exit(6);
    `;
    const run = spawnSync(process.execPath, ["-e", script], { cwd: tmp, encoding: "utf8" });
    assert.equal(run.status, 0, run.stderr || "budget ledger test failed");
    const usage = JSON.parse(fs.readFileSync(path.join(tmp, "usage.json"), "utf8"));
    assert.ok(Object.values(usage).some(v => Math.abs(v - 6.5) < 1e-9));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
