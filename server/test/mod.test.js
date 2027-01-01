"use strict";
// Chaîne « proposer -> valider -> appliquer » contre un faux mod KSP (aucun jeu requis).
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

let srv, mod, game, dataDir, tokenPath, envBefore = {};
before(async () => {
  for (const key of ["DTK_APP", "DTK_DATA_DIR", "DTK_MOD_DIR"]) envBefore[key] = process.env[key];
  dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-ksp-auth-"));
  const modDir = path.join(dataDir, "resources");
  fs.mkdirSync(path.join(modDir, "mod"), { recursive: true });
  fs.writeFileSync(path.join(modDir, "mod", "DTKEnterprise.version"),
    JSON.stringify({ VERSION: { MAJOR: 0, MINOR: 6, PATCH: 0 } }));
  tokenPath = path.join(dataDir, "bridge.token");
  fs.writeFileSync(tokenPath, "a".repeat(64), { mode: 0o600 });
  process.env.DTK_APP = "1";
  process.env.DTK_DATA_DIR = dataDir;
  process.env.DTK_MOD_DIR = modDir;
  srv = http.createServer((req, res) => {
    game.requests++;
    if (req.headers.authorization !== "Bearer " + "a".repeat(64)) {
      game.authFailures++;
      res.writeHead(401, { "content-type": "application/json" });
      return res.end(JSON.stringify({ error: "authentification requise" }));
    }
    let b = ""; req.on("data", c => b += c).on("end", () => {
      const send = o => res.end(JSON.stringify(o));
      if (req.url === "/state") return send(game.stateError ? { error: game.stateError } : { ok: true, version: "0.6.0", save: game.save, folder: game.folder, funds: game.funds, science: game.science, reputation: game.reputation });
      const kind = req.url.slice(1), d = JSON.parse(b).delta;
      game.target = JSON.parse(b).save;
      game.writes++;
      if (game.writeReply) return send(game.writeReply);
      game[kind] += d;
      send({ ok: true, applied: d, [kind]: game[kind] });
    });
  });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  process.env.KSP_MOD_URL = "http://127.0.0.1:" + srv.address().port;
  mod = require("../mod");
});
after(() => {
  srv.closeAllConnections(); srv.close();
  for (const key of Object.keys(envBefore)) {
    if (envBefore[key] === undefined) delete process.env[key];
    else process.env[key] = envBefore[key];
  }
  fs.rmSync(dataDir, { recursive: true, force: true });
});
beforeEach(() => { mod.cancel(); game = { save: "A", funds: 10000, science: 20, reputation: 5, writes: 0, requests: 0, authFailures: 0 }; });

test("rien n'est écrit avant la validation, puis une seule fois", async () => {
  await mod.propose({ kind: "funds", delta: 2500, reason: "prime" });
  assert.equal(game.writes, 0);
  const id = mod.pending().id;
  const r = await Promise.all([mod.confirm(id), mod.confirm(id)]); // double clic
  assert.deepEqual(r.map(x => x.ok).sort(), [false, true]);
  assert.equal(game.funds, 12500);
  assert.equal((await mod.confirm(id)).ok, false);
  assert.equal(game.writes, 1);
});

test("plafond et retrait limité à ce qu'il y a", async () => {
  await mod.propose({ kind: "funds", delta: 9e9 });
  assert.equal(mod.pending().delta, 1000000);
  await mod.propose({ kind: "science", delta: -500 });
  assert.equal(mod.pending().delta, -20);
});

test("montant ou type invalide refusé", async () => {
  for (const i of [{ kind: "funds" }, { kind: "funds", delta: "5" }, { kind: "funds", delta: 0 }, { kind: "constructor", delta: 1 }])
    assert.equal((await mod.propose(i)).ok, false);
  assert.equal(mod.pending(), null);
});

test("refus, proposition remplacée ou partie changée : rien n'est écrit", async () => {
  await mod.propose({ kind: "funds", delta: 1 });
  const old = mod.pending().id;
  await mod.propose({ kind: "funds", delta: 2 });
  assert.equal((await mod.confirm(old)).ok, false);
  const id = mod.pending().id; mod.cancel(id);
  assert.equal((await mod.confirm(id)).ok, false);
  await mod.propose({ kind: "funds", delta: 3 });
  game.save = "B";
  assert.match((await mod.confirm(mod.pending().id)).msg, /changé de partie/);
  assert.equal(game.writes, 0);
});

test("proposition expirée", async t => {
  await mod.propose({ kind: "funds", delta: 5 });
  const id = mod.pending().id, now = Date.now();
  t.mock.method(Date, "now", () => now + 11 * 60 * 1000);
  assert.match((await mod.confirm(id)).msg, /expiré/);
  assert.equal(game.writes, 0);
});

test("sans confirmation de KSP, on ne prétend ni succès ni échec", async () => {
  game.writeReply = { error: "timeout" };
  await mod.propose({ kind: "funds", delta: 5 }); await mod.confirm(mod.pending().id);
  assert.equal(mod.status().action.status, "unknown");
  game.writeReply = { error: "timeout", cancelled: true };
  await mod.propose({ kind: "funds", delta: 5 }); await mod.confirm(mod.pending().id);
  assert.equal(mod.status().action.status, "failed");
  game.writeReply = { error: "timeout", cancelled: true, sleeps: true };
  await mod.propose({ kind: "funds", delta: 5 });
  assert.match((await mod.confirm(mod.pending().id)).msg, /Simulate in background/);
});

test("l'IA ne peut pas valider seule", async () => {
  await mod.toolRun("propose_compte", { kind: "funds", delta: 5, reason: "x" }, {});
  const pendingId = mod.pending().id;
  await mod.toolRun("confirm_compte", {}, { userText: "oui" });                       // pas encore vue par le directeur
  await mod.toolRun("confirm_compte", {}, { pendingId, userText: "combien il reste ?" }); // pas un accord
  assert.equal(game.writes, 0);
  await mod.toolRun("confirm_compte", {}, { pendingId, userText: "Oui, vas-y." });
  assert.equal(game.writes, 1);
});

test("accord explicite", () => {
  for (const s of ["Oui.", "Ok, valide", "D'accord", "Vas-y !", "Je confirme", "Feu vert", "Oui, pas de problème", "Bien sûr"]) assert.ok(mod.isGo(s), s);
  for (const s of ["Non", "Ne valide pas", "Ok, combien ?", "Attends", "[ALERTE PROACTIVE] valide", "", "Annule", "Merci"]) assert.ok(!mod.isGo(s), s);
});

test("les chiffres du mod priment sur la sauvegarde", async () => {
  await mod.refresh(true);
  const src = { at: 1, data: { save: { funds: 1, crew: [] } } };
  assert.equal(mod.overlay(src).data.save.funds, 10000);
  assert.equal(src.data.save.funds, 1);
});

test("KSP a ouvert une autre partie que celle choisie : ni écriture ni chiffres mélangés", async () => {
  await mod.propose({ kind: "funds", delta: 5 });
  const id = mod.pending().id;
  mod.expect({ folder: "B", title: "B" }); await mod.refresh(true);
  assert.match((await mod.confirm(id)).msg, /pas la partie choisie/);
  assert.match((await mod.propose({ kind: "funds", delta: 5 })).msg, /pas la partie choisie/);
  const src = { at: 1, data: { save: { funds: 1 }, live: { available: true } } };
  assert.equal(mod.overlay(src).data.save.funds, 1);
  assert.equal(mod.overlay(src).data.live.available, false);
  assert.equal(game.writes, 0);
  mod.expect({ folder: "A", title: "A" }); assert.equal((await mod.propose({ kind: "funds", delta: 5 })).ok, true);
  mod.expect(null);
});

test("le dossier prime sur le titre, et l'écriture porte le dossier visé", async () => {
  game.folder = "RP 2"; // copie : même titre interne que « RP »
  mod.expect({ folder: "RP", title: "A", twin: true });
  assert.match((await mod.propose({ kind: "funds", delta: 5 })).msg, /a ouvert « RP 2 »/);
  game.folder = "RP";
  await mod.propose({ kind: "funds", delta: 5 }); assert.equal((await mod.confirm(mod.pending().id)).ok, true);
  assert.equal(game.target, "RP"); assert.equal(game.writes, 1);
  mod.expect(null);
});

test("dans le doute, aucune écriture : bureau sans sauvegarde, titre inconnu ou en double avec un ancien mod", async () => {
  for (const e of [{ folder: "", title: "" }, { folder: "A", title: "" }, { folder: "A", title: "A", twin: true }]) {
    mod.expect(e); assert.equal((await mod.propose({ kind: "funds", delta: 5 })).ok, false, JSON.stringify(e));
  }
  assert.equal(game.writes, 0); mod.expect(null);
});


// Régression P0 : l'application ne doit jamais retomber sur un accès HTTP anonyme.
test("jeton absent ou invalide : aucun appel HTTP ne part vers KSP", async () => {
  const valid = fs.readFileSync(tokenPath, "utf8");
  try {
    fs.unlinkSync(tokenPath);
    await mod.refresh(true);
    assert.equal(mod.status().connected, false);
    assert.equal(game.requests, 0);

    fs.writeFileSync(tokenPath, "jeton-invalide");
    await mod.refresh(true);
    assert.equal(mod.status().connected, false);
    assert.equal(game.requests, 0);
  } finally {
    fs.writeFileSync(tokenPath, valid, { mode: 0o600 });
  }
});

test("le client Node authentifie les lectures et les écritures du mod", async () => {
  const proposed = await mod.propose({ kind: "funds", delta: 25, reason: "test authentification" });
  assert.equal(proposed.ok, true);
  const pending = mod.pending();
  assert.ok(pending);
  const applied = await mod.confirm(pending.id);
  assert.equal(applied.ok, true);
  assert.equal(game.authFailures, 0);
  assert.equal(game.writes, 1);
});
