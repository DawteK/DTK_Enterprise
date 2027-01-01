"use strict";
// Le mod réellement chargé dans KSP doit être celui livré avec l'application.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawn } = require("node:child_process");

let root, packaged, game, fake, srv, base;
const pause = ms => new Promise(r => setTimeout(r, ms));
const get = async p => (await fetch(base + p)).json();

before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-mod-version-"));
  const data = path.join(root, "data");
  fs.mkdirSync(data, { recursive: true });
  fs.writeFileSync(path.join(data, "bridge.token"), "a".repeat(64), { mode: 0o600 });
  const choice = path.join(data, "ksp_choice.json");
  fs.writeFileSync(choice, JSON.stringify({ save: "Career" }));
  packaged = path.join(root, "package");
  fs.mkdirSync(path.join(packaged, "mod"), { recursive: true });
  fs.writeFileSync(path.join(packaged, "mod", "DTKEnterprise.version"), JSON.stringify({ VERSION: { MAJOR: 0, MINOR: 6, PATCH: 0 } }));
  game = { version: "0.5.0" };
  fake = http.createServer((req, res) => {
    if (req.headers.authorization !== "Bearer " + "a".repeat(64)) {
      res.statusCode = 401;
      return res.end(JSON.stringify({ error: "authentification requise" }));
    }
    if (req.url === "/state") return res.end(JSON.stringify({ ok: true, mod: "DTKEnterprise", version: game.version, save: "Career", folder: "Career", funds: 1000, science: 10, reputation: 5 }));
    res.statusCode = 404; res.end(JSON.stringify({ error: "not found" }));
  });
  await new Promise(r => fake.listen(0, "127.0.0.1", r));
  const port = 23000 + Math.floor(Math.random() * 15000);
  base = "http://127.0.0.1:" + port;
  srv = spawn(process.execPath, ["server.js"], {
    cwd: path.join(__dirname, ".."), stdio: "ignore",
    env: {
      PATH: process.env.PATH, SystemRoot: process.env.SystemRoot || "",
      PORT: port, DTK_DATA_DIR: data, DTK_CHOICE_FILE: choice, DTK_APP: "1",
      DTK_MOD_DIR: packaged, KSP_MOD_URL: "http://127.0.0.1:" + fake.address().port
    }
  });
  for (let i = 0; i < 60; i++) {
    try { await get("/api/status?refresh=1"); return; }
    catch (e) { await pause(100); }
  }
  throw new Error("Le serveur de test ne démarre pas.");
});

after(async () => {
  if (srv && srv.exitCode === null && !srv.signalCode) srv.kill();
  if (srv && srv.exitCode === null && !srv.signalCode) await new Promise(r => srv.once("exit", r));
  if (fake) { fake.closeAllConnections(); fake.close(); }
  if (root) fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
});

test("une DLL KSP ancienne est refusée, puis acceptée quand sa version correspond à l'EXE", async () => {
  let s = await get("/api/status?refresh=1");
  assert.equal(s.modConnected, true);
  assert.equal(s.mod, false);
  assert.match(s.modHint, /0\.5\.0.*0\.6\.0/);
  assert.match(s.modHint, /Ferme KSP.*Relance KSP/);

  game.version = "0.6.0";
  s = await get("/api/status?refresh=1");
  assert.equal(s.modConnected, true);
  assert.equal(s.mod, true, "État après actualisation de version : " + JSON.stringify({ modConnected: s.modConnected, mod: s.mod, modHint: s.modHint }));
  assert.equal(s.modHint, "");
});
