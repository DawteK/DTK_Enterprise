"use strict";
// Le mod réellement chargé dans KSP doit être celui livré avec l'application.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawn, spawnSync } = require("node:child_process");

let root, packaged, game, fake, srv, base;
const pause = ms => new Promise(r => setTimeout(r, ms));
const get = async p => (await fetch(base + p)).json();

before(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-mod-version-"));
  const data = path.join(root, "data");
  fs.mkdirSync(data, { recursive: true });
  const choice = path.join(data, "ksp_choice.json");
  fs.writeFileSync(choice, JSON.stringify({ save: "Career" }));
  packaged = path.join(root, "package");
  fs.mkdirSync(path.join(packaged, "mod"), { recursive: true });
  fs.writeFileSync(path.join(packaged, "mod", "DTKEnterprise.version"), JSON.stringify({ VERSION: { MAJOR: 0, MINOR: 6, PATCH: 0 } }));
  game = { version: "0.5.0" };
  fake = http.createServer((req, res) => {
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

test("le pont refuse toute adresse du mod KSP qui n'est pas loopback", () => {
  const run = url => spawnSync(process.execPath, ["-e", "require('./mod')"], {
    cwd: path.join(__dirname, ".."),
    encoding: "utf8",
    env: { ...process.env, KSP_MOD_URL: url }
  });
  const remote = run("http://192.168.1.20:8900");
  assert.notEqual(remote.status, 0, "une adresse LAN ne doit jamais être contactée");
  assert.match(remote.stderr, /Adresse du mod refusée/);
  const https = run("https://127.0.0.1:8900");
  assert.notEqual(https.status, 0, "le protocole inattendu doit être refusé");
  const local = run("http://127.0.0.1:8900");
  assert.equal(local.status, 0, local.stderr);
  const ipv6 = run("http://[::1]:8900");
  assert.equal(ipv6.status, 0, ipv6.stderr);
});
