"use strict";
// Plans de fusées : la secrétaire transmet, l'ingénieur présente, le directeur construit. Serveur réel ; pont et IA simulés.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawn } = require("node:child_process");

let ia, pont, dir, srv, base, ai = [], calls = [], asked = [], answer;
const PLAN = { text: "PLAN PRÊT ET AFFICHÉ : « Vol à 10 km ». PIÈCES : Mk16 | Mk1 | RT-10.", plan: { title: "Vol à 10 km", count: 3, stages: [], parts: [] } }, NON = { text: "AUCUN PLAN pour l'orbite : aucune fusée n'y arrive." };
const listen = f => new Promise(ok => { const s = http.createServer((q, r) => { let b = ""; q.on("data", x => b += x); q.on("end", () => r.end(JSON.stringify(f(JSON.parse(b), q)))); }); s.listen(0, "127.0.0.1", () => ok(s)); });
const post = async (p, b) => (await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();
const list = async game => (await (await fetch(base + "/api/plans?game=" + game)).json()).items;
const say = t => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });
const use = (name, input) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t", name, input }] });
const TEAM = ["noemie", "helene", "clara", "dimitri", "lea"];
const rp = (character, text, more) => { calls = []; return post("/api/rp", Object.assign({ character, messages: [{ role: "user", content: text }], company: "C", game: "g", colleagues: TEAM }, more)); };
const told = i => JSON.stringify(calls[i].messages.at(-1)), names = c => (c.tools || []).map(t => t.name);
before(async () => {
  ia = await listen(b => { calls.push(b); return ai.shift() || say("Bien."); });
  pont = await listen((b, q) => { asked.push([q.url, b]); return answer; });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
  const port = 20000 + Math.floor(Math.random() * 20000); base = "http://127.0.0.1:" + port;
  srv = spawn(process.execPath, ["server.js"], { cwd: path.join(__dirname, ".."), stdio: "ignore", env: { PATH: process.env.PATH, PORT: port, DTK_DATA_DIR: dir, ANTHROPIC_BASE: "http://127.0.0.1:" + ia.address().port, ANTHROPIC_API_KEY: "a", KSP_MOD_URL: "http://127.0.0.1:1" } });
  for (let i = 0; i < 50; i++) { try { await fetch(base + "/api/status"); return; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
});
after(async () => { srv.kill(); if (srv.exitCode === null && !srv.signalCode) await new Promise(r => srv.once("exit", r)); for (const s of [ia, pont]) { s.closeAllConnections(); s.close(); } fs.rmSync(dir, { recursive: true, force: true }); });

test("sans le pont : rien n'est dessiné, et la cause s'affiche", async () => {
  ai = [use("faire_plan", { objectif_km: 10 }), say("Je ne peux pas.")];
  assert.deepEqual((await rp("clara", "Un plan pour 10 km")).actions.map(a => a.name), ["souci"]);
  assert.deepEqual(await list("g"), []);
});
test("la secrétaire transmet sans plus ; Clara arrive avec son plan sous les yeux", async () => {
  await post("/api/ksp/saves", { root: "x", saves: [], calc: pont.address().port }); answer = PLAN;
  ai = [use("faire_plan", { objectif_km: 10 }), say("Clara arrive.")];
  const j = await rp("noemie", "Il me faut un plan pour monter à 10 km"), [it] = await list("g");
  assert.equal(asked.at(-1)[0], "/plan"); assert.equal(asked.at(-1)[1].objectif_km, 10);
  assert.match(told(1), /Demande passée à Clara, qui arrive/); assert.doesNotMatch(told(1), /RT-10/);
  assert.deepEqual(j.moves.in, ["clara"]); assert.deepEqual(j.actions, [{ name: "montrer_plan", input: { id: it.id } }]);
  assert.equal(it.by, "Clara"); assert.equal(it.text, undefined);
  await rp("reunion", "[ARRIVÉE] Clara vient d'entrer.", { people: ["noemie", "clara"], suite: ["clara"] });
  assert.match(calls[0].system, /PLANS DE FUSÉES : c'est ton travail[^\]]*Tu viens de finir[^\]]*RT-10/);
});
test("sans objectif, on le demande au lieu de déranger quelqu'un", async () => {
  const n = asked.length; ai = [use("faire_plan", {}), say("Quelle altitude ?")];
  const j = await rp("noemie", "Fais-moi un plan"); assert.match(told(1), /il manque l'objectif/); assert.deepEqual(j.moves.in, []); assert.equal(asked.length, n);
});
test("en réunion, l'ingénieur présent prend la suite ; un refus lui revient, sans plan affiché", async () => {
  answer = NON; ai = [use("faire_plan", { orbite: true }), say("Clara répond.")];
  const j = await rp("reunion", "Noémie, un plan pour l'orbite", { people: ["noemie", "lea", "clara"] });
  assert.equal(j.next[0], "clara"); assert.deepEqual(j.moves.in, []); assert.ok(!j.actions.some(a => a.name === "montrer_plan"));
  await rp("reunion", "", { people: ["noemie", "lea", "clara"], suite: ["clara"], messages: [{ role: "user", content: "Un plan" }, { role: "assistant", content: "Noémie : Clara répond." }] });
  assert.match(calls[0].system, /explique-lui le résultat : AUCUN PLAN/); assert.ok(!names(calls[0]).includes("faire_plan"));
});
test("bureau plein, poste vacant : dit franchement", async () => {
  answer = PLAN; ai = [use("faire_plan", { objectif_km: 10 }), say("Voilà.")];
  let j = await rp("reunion", "Noémie, un plan pour 10 km", { colleagues: TEAM.concat("yara", "marco"), people: ["noemie", "lea", "yara", "marco"] });
  assert.match(told(1), /bureau est plein/); assert.deepEqual(j.moves.in, []);
  const n = (await list("g")).length; ai = [use("faire_plan", { objectif_km: 10 }), say("Personne.")];
  j = await rp("noemie", "Un plan pour 10 km", { colleagues: ["noemie", "lea"] }); assert.match(told(1), /à pourvoir/); assert.equal((await list("g")).length, n);
});
test("l'ingénieur dessine lui-même et vérifie la fusée construite ; les autres n'ont pas cet outil", async () => {
  answer = PLAN; ai = [use("faire_plan", { objectif_km: 10 }), say("Voici.")];
  const j = await rp("helene", "Un plan pour 10 km"); assert.match(told(1), /RT-10/); assert.deepEqual(j.moves.in, []); assert.equal((await list("g"))[0].by, "Hélène");
  answer = { text: "Il manque 1 × aileron.", diff: ["Il manque 1 × aileron."] }; ai = [use("verifier_fusee", {}), say("Un aileron.")];
  await rp("helene", "Je l'ai construite"); assert.match(told(1), /Il manque 1/); assert.equal(asked.at(-1)[1].comparer.title, "Vol à 10 km");
  await rp("noemie", "Bonjour"); assert.ok(names(calls[0]).includes("faire_plan") && !names(calls[0]).includes("verifier_fusee"));
  await rp("clara", "[ALERTE] test"); assert.ok(!names(calls[0]).includes("faire_plan"));
});
test("les plans restent par partie, se suppriment, et entrent au registre", async () => {
  assert.deepEqual(await list("autre"), []);
  const l = await list("g"); assert.deepEqual(await post("/api/plans/compare", { game: "g", id: l[0].id }), answer);
  assert.equal((await post("/api/plans/remove", { game: "g", id: l[0].id })).ok, true); assert.equal((await list("g")).length, l.length - 1);
  await rp("noemie", "Alors ?"); assert.match(calls[0].system, /REGISTRE[^\]]*Plan de fusée « Vol à 10 km », dessiné par Clara/);
  await post("/api/rp/forget", { company: "g" }); assert.deepEqual(await list("g"), []);
});
