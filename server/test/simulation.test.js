"use strict";
// Calcul des fusées : le même outil pour toute l'équipe. Serveur réel ; pont et IA simulés.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawn } = require("node:child_process");

let ia, pont, dir, srv, base, ai = [], calls = [], asked = [];
const listen = f => new Promise(ok => { const s = http.createServer((q, r) => { let b = ""; q.on("data", x => b += x); q.on("end", () => r.end(JSON.stringify(f(JSON.parse(b), q)))); }); s.listen(0, "127.0.0.1", () => ok(s)); });
const post = async (p, b) => (await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();
const say = t => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });
const use = (...l) => ({ stop_reason: "tool_use", content: l.map(([name, input], i) => ({ type: "tool_use", id: "t" + i, name, input })) });
const RT5 = ["simuler_fusee", { pieces: [{ nom: "Mk1" }, { nom: "RT-5" }] }];
const rp = (character, text, more) => post("/api/rp", Object.assign({ character, messages: [{ role: "user", content: text }], company: "C", game: "g", colleagues: ["noemie", "helene", "dimitri", "lea"] }, more));
const has = c => (c.tools || []).some(t => t.name === "simuler_fusee");
before(async () => {
  ia = await listen(b => { calls.push(b); return ai.shift() || say("Bien."); });
  pont = await listen((b, q) => { asked.push([q.headers["x-dtk-pont"], b]); return { text: "CALCUL : delta-v 910 m/s", view: { title: "Essai " + asked.length } }; });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
  const port = 20000 + Math.floor(Math.random() * 20000); base = "http://127.0.0.1:" + port;
  srv = spawn(process.execPath, ["server.js"], { cwd: path.join(__dirname, ".."), stdio: "ignore", env: { PATH: process.env.PATH, PORT: port, DTK_DATA_DIR: dir, ANTHROPIC_BASE: "http://127.0.0.1:" + ia.address().port, ANTHROPIC_API_KEY: "a" } });
  for (let i = 0; i < 50; i++) { try { await fetch(base + "/api/status"); return; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
});
after(async () => { srv.kill(); if (srv.exitCode === null && !srv.signalCode) await new Promise(r => srv.once("exit", r)); for (const s of [ia, pont]) { s.closeAllConnections(); s.close(); } fs.rmSync(dir, { recursive: true, force: true }); });

test("sans le pont : aucun chiffre, et c'est dit à l'IA", async () => {
  calls = []; ai = [use(RT5), say("Je ne peux pas calculer.")];
  assert.deepEqual((await rp("dimitri", "Et avec un RT-5 ?")).actions.map(a => a.name), ["souci"]);
  assert.match(JSON.stringify(calls[1].messages), /Calcul impossible/); assert.equal(asked.length, 0);
});
test("chaque employé a l'outil, le résultat va à l'IA et à l'écran, puis reste connu des collègues", async () => {
  await post("/api/ksp/saves", { root: "x", saves: [], calc: pont.address().port });
  for (const who of ["noemie", "helene", "dimitri", "lea"]) {
    calls = []; ai = [use(RT5), say("910 mètres par seconde.")];
    const j = await rp(who, "Capsule Mk1 et RT-5 ?");
    assert.ok(has(calls[0]), who);
    const rocketTool = calls[0].tools.find(t => t.name === "simuler_fusee");
    assert.match(rocketTool.description, /fusée actuelle[\s\S]*fusee vide et sans fournir pieces/i);
    assert.match(rocketTool.input_schema.properties.pieces.description, /fusée hypothétique[\s\S]*omettre pieces/i);
    assert.match(rocketTool.input_schema.properties.fusee.description, /actuellement ouverte[\s\S]*chaque pièce réellement montée/i);
    assert.equal(j.reply, "910 mètres par seconde.");
    assert.match(JSON.stringify(calls[1].messages), /delta-v 910/);
    assert.deepEqual(j.actions.map(a => [a.name, a.input.etudes.length]), [["montrer_simulation", 1]]);
  }
  calls = []; await rp("helene", "Alors ?"); assert.match(calls[0].system, /Dernière étude[^\]]*910/);
  calls = []; await rp("helene", "Alors ?", { game: "autre" }); assert.doesNotMatch(calls[0].system, /Dernière étude/);
});
test("chacun connaît l'inventaire nom par nom ; sans lui, personne n'affirme rien", async () => {
  calls = []; await rp("helene", "Bonjour"); assert.match(calls[0].system, /inventaire des pièces pas encore lu/);
  const atelier = { total: 2, source: "sauvegarde", cats: [["Capsules", 1], ["Parachutes", 1]], names: { Capsules: ["Capsule Mk1"], Parachutes: ["Parachute Mk16"] }, ids: ["parachuteSingle"], rockets: [] };
  await post("/api/ksp", { summary: "x", data: { atelier } });
  for (const who of ["noemie", "helene", "dimitri", "lea"]) { calls = []; await rp(who, "Quel parachute ?"); assert.match(calls[0].system, /ATELIER, les 2 pièces[^\]]*Parachutes : Parachute Mk16/, who); assert.match(calls[0].system, /ne le contredis jamais/); }
  calls = []; ai = [use(["transmettre", { prenom: "Dimitri", message: "Un parachute ?" }]), say("Oui."), say("Il dit oui.")];
  await rp("noemie", "Demande à Dimitri"); assert.match(calls[1].system, /Parachute Mk16/);
  assert.match((await (await fetch(base + "/api/rapport")).json()).text, /Pièces disponibles : 2, d'après la sauvegarde, parachutes : Parachute Mk16.*parachuteSingle/);
});
test("comparer en plusieurs tours, mais trois au plus ; une alerte automatique ne calcule rien", async () => {
  calls = []; ai = [use(RT5), use(RT5, ["open_panel", { panel: "fusees" }]), use(RT5), use(RT5)];
  const j = await rp("lea", "Compare");
  assert.equal(calls.length, 4); assert.match(JSON.stringify(calls[2].messages), /Pas fait/); assert.ok(j.reply);
  assert.deepEqual(j.actions.map(a => a.name), ["montrer_simulation"]); assert.equal(j.actions[0].input.etudes.length, 3);
  calls = []; await rp("dimitri", "[ALERTE] fonds bas"); assert.ok(!has(calls[0]));
});
test("un collègue interrogé à distance calcule lui aussi", async () => {
  calls = []; ai = [use(["transmettre", { prenom: "Dimitri", message: "Le RT-5 suffit-il ?" }]), use(RT5), say("910."), say("Dimitri dit 910.")];
  assert.equal((await rp("noemie", "Demande à Dimitri si le RT-5 suffit")).reply, "Dimitri dit 910.");
  assert.ok(has(calls[1])); assert.match(JSON.stringify(calls[2].messages), /delta-v 910/);
});
