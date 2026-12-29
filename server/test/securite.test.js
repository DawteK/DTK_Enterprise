"use strict";
// Clés chiffrées, origine des demandes, en-têtes, CKAN.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path"), http = require("node:http");
const { spawn } = require("node:child_process");
const { vault } = require("../../app/cles");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
// Faux chiffrement de Windows : réversible, mais la clé n'y est pas lisible telle quelle.
const safe = { encryptString: s => Buffer.from(s).map(b => b ^ 90), decryptString: b => Buffer.from(b).map(x => x ^ 90).toString() };

test("coffre : la clé en clair passe dans cles.bin, le reste de .env ne bouge pas", () => {
  const d = tmp(), env = path.join(d, ".env"), c = vault(d, safe);
  c.migrate();                                                      // pas de .env : rien à faire
  fs.writeFileSync(env, "# note\r\nANTHROPIC_API_KEY=sk-a # la mienne\r\nMODEL=x\r\nOPENAI_API_KEY=\"sk-o\"\r\nELEVENLABS_API_KEY=\r\n");
  c.migrate();
  assert.equal(fs.readFileSync(env, "utf8"), "# note\r\nANTHROPIC_API_KEY=\r\nMODEL=x\r\nOPENAI_API_KEY=\r\nELEVENLABS_API_KEY=\r\n");
  assert.deepEqual(c.read(), { ANTHROPIC_API_KEY: "sk-a", OPENAI_API_KEY: "sk-o" });
  assert.ok(!fs.readFileSync(path.join(d, "cles.bin")).includes("sk-a"));
  c.save({ OPENAI_API_KEY: "sk-2" }); c.migrate();                  // un .env vidé n'efface pas les clés
  assert.deepEqual(c.read(), { ANTHROPIC_API_KEY: "sk-a", OPENAI_API_KEY: "sk-2" });
});

test("coffre : si le chiffrement échoue, la clé reste dans .env", () => {
  const d = tmp(), env = path.join(d, ".env");
  fs.writeFileSync(env, "OPENAI_API_KEY=sk-o\n");
  assert.throws(() => vault(d, { encryptString: () => Buffer.from("?"), decryptString: () => { throw new Error(); } }).migrate());
  assert.equal(fs.readFileSync(env, "utf8"), "OPENAI_API_KEY=sk-o\n");
});

test("CKAN : un fichier inattendu n'est pas reconnu", () => {
  const { genuine } = require("../modinstall");
  assert.equal(genuine(Buffer.from("autre chose")), false);
  assert.equal(genuine(null), false);
});

test("application : seul son pont ou sa page peut agir, et rien d'étranger ne s'exécute", async () => {
  const port = 20000 + Math.floor(Math.random() * 20000), base = "http://localhost:" + port;
  const srv = spawn(process.execPath, [path.join(__dirname, "../server.js")], { stdio: "ignore", env: { PATH: process.env.PATH, PORT: port, DTK_APP: "1", DTK_DATA_DIR: tmp(), DTK_PONT: "secret", KSP_MOD_URL: "http://127.0.0.1:1" } });
  try {
    let page; for (let i = 0; i < 80 && !page; i++) page = await fetch(base + "/").catch(() => new Promise(r => setTimeout(r, 100)));
    const csp = page.headers.get("content-security-policy");
    assert.match(csp, /script-src 'self';/); assert.match(csp, /frame-ancestors 'none'/);
    assert.equal(page.headers.get("x-powered-by"), null);
    const act = h => new Promise((ok, ko) => { const q = http.request({ host: "127.0.0.1", port, path: "/api/ksp/saves", method: "POST", headers: { host: "localhost:" + port, "content-type": "application/json", ...h } }, r => { r.resume(); ok(r.statusCode); }); q.on("error", ko); q.end('{"saves":[]}'); });
    assert.equal(await act({}), 403);
    assert.equal(await act({ "x-dtk-pont": "faux" }), 403);
    assert.equal(await act({ "x-dtk-pont": "secret" }), 200);
    assert.equal(await act({ origin: base }), 200);
    assert.equal(await act({ origin: "http://localhost:3000" }), 403);   // un autre programme local dans le navigateur
    assert.equal(await act({ origin: "https://evil.example", "x-dtk-pont": "secret" }), 403);
    assert.match((await fetch(base + "/reprise")).headers.get("content-security-policy"), /script-src 'sha256-/);
  } finally { srv.kill(); if (srv.exitCode === null && !srv.signalCode) await new Promise(r => srv.once("exit", r)); }
});
