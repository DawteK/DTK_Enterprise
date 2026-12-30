"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const guard = require("../origin-guard");

test("local DTK origins are allowed", () => {
  const allowed = new Set(["http://localhost:8787", "http://127.0.0.1:8787"]);
  assert.equal(guard.isAllowedOrigin("http://localhost:8787", allowed), true);
  assert.equal(guard.isAllowedOrigin("http://127.0.0.1:8787", allowed), true);
});
test("remote browser origins are rejected", () => {
  const allowed = new Set(["http://localhost:8787", "http://127.0.0.1:8787"]);
  assert.equal(guard.isAllowedOrigin("https://evil.example", allowed), false);
  assert.equal(guard.isAllowedOrigin("https://github.io", allowed), false);
});
test("native clients without Origin remain supported", () => {
  const allowed = new Set(["http://localhost:8787"]);
  assert.equal(guard.isAllowedOrigin(undefined, allowed), true);
  assert.equal(guard.isAllowedOrigin("", allowed), true);
});
