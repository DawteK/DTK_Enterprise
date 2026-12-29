"use strict";
// Accueil : clés, connexion GitHub, choix de la partie KSP. Serveur réel, services externes simulés.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawn } = require("node:child_process");

let fake, srv, dir, base, polls = 0, port;
const KEY = "k".repeat(30);
const post = async (p, b, h) => { const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json", ...h }, body: JSON.stringify(b) }); return { code: r.status, j: await r.json().catch(() => null) }; };
const get = async p => (await fetch(base + p)).json();

before(async () => {
  fake = http.createServer((q, r) => {
    const send = (c, o) => { r.statusCode = c; r.end(JSON.stringify(o)); };
    if (q.url === "/login/device/code") return send(200, { device_code: "D", user_code: "ABCD-1234", verification_uri: "https://github.com/login/device", interval: 1, expires_in: 900 });
    if (q.url === "/login/oauth/access_token") return send(200, polls++ ? { access_token: "tok" } : { error: "authorization_pending" });
    return send((q.headers["x-api-key"] || q.headers.authorization || "").includes(KEY) ? 200 : 401, {});
  });
  await new Promise(r => fake.listen(0, "127.0.0.1", r));
  const f = "http://127.0.0.1:" + fake.address().port;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
  fs.cpSync(path.join(__dirname, "../.."), dir, { recursive: true, filter: s => !/[\\/](\.git|staff\.local\.json|ksp_choice\.json|\.env|dtk\.db)$/.test(s) });
  fs.writeFileSync(path.join(dir, "server/.env"), "# note\r\nANTHROPIC_API_KEY=\r\nPRICE_IN=1\r\nPRICE_IN=2\r\n");
  port = 20000 + Math.floor(Math.random() * 20000); base = "http://127.0.0.1:" + port;
  srv = spawn(process.execPath, ["server.js"], { cwd: path.join(dir, "server"), stdio: "ignore", env: { PATH: process.env.PATH, PORT: port, GITHUB_BASE: f, GITHUB_CLIENT_ID: "id", ANTHROPIC_BASE: f, OPENAI_BASE: f, KSP_MOD_URL: "http://127.0.0.1:1" } });
  for (let i = 0; i < 50; i++) { try { await get("/api/status"); return; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
});
after(async () => { srv.kill(); if (srv.exitCode === null && !srv.signalCode) await new Promise(r => srv.once("exit", r)); fake.closeAllConnections(); fake.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("clé : refusée si mauvaise, enregistrée si bonne, jamais renvoyée", async () => {
  assert.equal((await post("/api/setup/key", { name: "anthropic", key: "x".repeat(30) })).j.ok, false);
  assert.equal((await post("/api/setup/key", { name: "anthropic", key: KEY + "\nPORT=1" })).j.ok, false);
  assert.equal((await get("/api/status")).anthropic, false);
  assert.deepEqual((await post("/api/setup/key", { name: "anthropic", key: KEY })).j, { ok: true, checked: true });
  await post("/api/setup/key", { name: "openai", key: KEY });
  const s = await get("/api/status");
  assert.ok(s.anthropic && s.openai && s.tts);
  assert.ok(!JSON.stringify(s).includes(KEY));
  const env = fs.readFileSync(path.join(dir, "server/.env"), "utf8");
  assert.ok(env.startsWith("# note\r\nANTHROPIC_API_KEY=" + KEY + "\r\nPRICE_IN=1\r\n"));
  assert.match(env, /TTS_PROVIDER=openai/);
});

test("rien de privé n'est servi, et un autre site ne peut ni lire ni agir", async () => {
  for (const p of ["/server/.env", "/server/dtk.db", "/server/staff.json", "/ksp-bridge/config.example.ini", "/.gitignore"]) assert.equal((await fetch(base + p)).status, 404, p);
  assert.equal((await fetch(base + "/")).status, 200);
  assert.equal((await fetch(base + "/js/home.js")).status, 200);
  assert.equal((await fetch(base + "/api/status", { headers: { origin: "https://evil.example" } })).headers.get("access-control-allow-origin"), null);
  assert.equal((await post("/api/setup/key", { name: "openai", key: KEY }, { origin: "https://evil.example" })).code, 403);
  const rebind = await new Promise(r => http.get({ host: "127.0.0.1", port, path: "/api/status", headers: { host: "evil.example" } }, x => { x.resume(); r(x.statusCode); }));
  assert.equal(rebind, 403);
});

test("GitHub : code, attente, puis connexion", async () => {
  assert.equal((await post("/api/github/start", {})).j.code, "ABCD-1234");
  assert.deepEqual((await post("/api/github/poll", {})).j, { pending: true });
  assert.deepEqual((await post("/api/github/poll", {})).j, { token: "tok" });
  assert.match((await post("/api/github/poll", {})).j.error, /expiré/);
});

test("changer de partie : données, Kerbals et équipe ne se mélangent pas", async () => {
  await post("/api/ksp/saves", { root: "/k", saves: [{ name: "A", title: "A (CAREER)" }, { name: "B", title: "B (CAREER)" }] });
  await post("/api/game/enter", { game: "g1", save: "A", people: [{ id: "helene", status: "fired" }] });
  await post("/api/ksp", { summary: "a", data: { save_name: "A", save: { funds: 1 } } });
  await post("/api/staff/k_jeb", { name: "Jeb", kerbal: true });
  assert.equal((await get("/api/ksp")).data.save.funds, 1);
  await post("/api/game/enter", { game: "g2", save: "B" });
  assert.equal((await get("/api/ksp")).at, 0);
  await post("/api/ksp", { summary: "en retard", data: { save_name: "A", save: { funds: 1 } } });
  assert.equal((await get("/api/ksp")).at, 0);
  const people = (await get("/api/staff")).people;
  assert.ok(!people.some(p => p.kerbal));
  assert.notEqual(people.find(p => p.id === "helene").status, "fired");
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "server/ksp_choice.json"))).save, "B");
  assert.equal((await post("/api/game/enter", { game: "g", save: "../x" })).code, 400);
});
