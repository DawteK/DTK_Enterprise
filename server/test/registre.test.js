"use strict";
// Le registre des actions : ce que l'équipe sait avoir fait vient du jeu (ici un faux KSP), jamais de l'IA, et survit à un redémarrage.
const test = require("node:test"), { before, after } = test, assert = require("node:assert/strict"), http = require("http"), fs = require("fs"), os = require("os"), path = require("path"), { spawn } = require("child_process");
let ai = [], calls = [], game = { funds: 25000, reply: null }, fake, ksp, dir, srv, base;
const listen = f => new Promise(ok => { const s = http.createServer((q, r) => { let b = ""; q.on("data", x => b += x); q.on("end", () => f(q, b && JSON.parse(b), o => r.end(JSON.stringify(o)))); }); s.listen(0, "127.0.0.1", () => ok(s)); });
const url = s => "http://127.0.0.1:" + s.address().port;
const say = t => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });
const use = (name, input) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t", name, input: input || {} }] });
const post = async (p, b) => (await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();
const rp = (text, more) => post("/api/rp", Object.assign({ character: "noemie", messages: [{ role: "user", content: text }], company: "C", game: "m1", colleagues: ["noemie", "helene", "dimitri", "lea"] }, more));
// Ce que Noémie (ou un autre) lit du registre au début d'une réplique.
const read = async (more) => { calls = []; await rp("Où en est-on ?", more); return (calls[0].system.match(/\[REGISTRE DES ACTIONS[^\]]*/) || [""])[0]; };
async function start() {
  const port = 20000 + Math.floor(Math.random() * 20000); base = "http://127.0.0.1:" + port;
  srv = spawn(process.execPath, ["server.js"], { cwd: path.join(__dirname, ".."), stdio: "ignore", env: { PATH: process.env.PATH, PORT: port, DTK_DATA_DIR: dir, DTK_CHOICE_FILE: path.join(dir, "choix.json"), ANTHROPIC_BASE: url(fake), ANTHROPIC_API_KEY: "a", KSP_MOD_URL: url(ksp) } });
  for (let i = 0; i < 50; i++) { try { await fetch(base + "/api/status"); break; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
  await post("/api/ksp/saves", { root: "/k", saves: [{ name: "A", title: "A" }] });
  await post("/api/game/enter", { game: "g1", mem: "m1", save: "A" });
}
const stop = async () => { srv.kill(); if (srv.exitCode === null && !srv.signalCode) await new Promise(r => srv.once("exit", r)); };
before(async () => {
  fake = await listen((q, b, send) => { calls.push(b); send(ai.shift() || say("Bien.")); });
  ksp = await listen((q, b, send) => { if (q.url === "/state") return send({ ok: true, save: "A", folder: "A", funds: game.funds, science: 0, reputation: 0 }); if (game.reply) return send(game.reply); game.funds += b.delta; send({ ok: true, applied: b.delta, funds: game.funds }); });
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-")); await start();
});
after(async () => { await stop(); for (const s of [fake, ksp]) { s.closeAllConnections(); s.close(); } fs.rmSync(dir, { recursive: true, force: true }); });

test("argent : proposé, validé d'un clic, et elle le sait encore après plusieurs messages", async () => {
  assert.match(await read(), /aucune action enregistrée/);
  ai = [use("propose_compte", { kind: "funds", delta: 5000, reason: "test" }), say("C'est à l'écran.")];
  await rp("Ajoute 5000 en fonds");
  assert.match(await read(), /5.000 en fonds \(motif : test\) : PROPOSÉ/);
  const { action } = await (await fetch(base + "/api/mod")).json(), done = await post("/api/mod/confirm", { id: action.id });
  assert.equal(done.action.status, "done"); assert.equal(done.action.by, "bouton");
  for (let i = 0; i < 3; i++) assert.match(await read(), /5.000 en fonds \(motif : test\) : RÉUSSI\. .*Nouveau total : 30.000/);
});
test("refusé, remplacé, sans confirmation : jamais confondu avec réussi", async () => {
  await post("/api/mod/propose", { kind: "funds", delta: 1 }); const a = await post("/api/mod/propose", { kind: "funds", delta: 2 });
  await post("/api/mod/cancel", { id: a.action.id });
  game.reply = { error: "timeout" }; const b = await post("/api/mod/propose", { kind: "funds", delta: 3 }); await post("/api/mod/confirm", { id: b.action.id }); game.reply = null;
  const t = await read();
  assert.match(t, /\+1 en fonds : remplacé/); assert.match(t, /\+2 en fonds : REFUSÉ OU ANNULÉ/); assert.match(t, /\+3 en fonds : PAS CONFIRMÉ/);
});
test("les autres actions y sont aussi, avec leur vrai résultat ; un collègue ne voit que la partie", async () => {
  ai = [use("noter", { genre: "note", texte: "Boosters" }), say("Noté.")]; await rp("Note boosters");
  ai = [use("rappeler", { texte: "Flou" }), say("Quand ?")]; await rp("Rappelle-moi");
  ai = [say("Je l'appelle.")]; await rp("Appelle Dimitri dans mon bureau");
  ai = [use("transmettre", { prenom: "Hélène", message: "Prête ?" }), say("Oui, prête."), say("Elle est prête.")]; await rp("Demande à Hélène si elle est prête");
  ai = [use("open_panel", { panel: "finances" }), say("Voilà.")]; const j = await rp("Montre les finances");
  assert.match(await read(), /Ouvrir à l'écran : finances : validé, en cours/);
  assert.equal((await post("/api/actions/result", { id: j.actions[0].id, ok: true, result: "Panneau ouvert." })).ok, true);
  const t = await read();
  assert.match(t, /Boosters : RÉUSSI/); assert.match(t, /« rappeler » : ÉCHOUÉ/); assert.match(t, /Dimitri : appelé/); assert.match(t, /Message porté à Hélène.*prête/); assert.match(t, /finances : RÉUSSI\. Panneau ouvert/);
  const lea = await read({ character: "lea" }); assert.match(lea, /5.000 en fonds/); assert.doesNotMatch(lea, /Boosters/);
  const id = JSON.parse(fs.readFileSync(path.join(dir, "registre.json"))).m1[0].id;
  assert.equal((await post("/api/actions/result", { id, ok: false })).ok, false);   // la page ne réécrit pas ce que KSP a répondu
});
test("redémarrage, autre partie, partie supprimée", async () => {
  await post("/api/mod/propose", { kind: "funds", delta: 7 });
  await stop(); await start();
  const t = await read(); assert.match(t, /5.000 en fonds \(motif : test\) : RÉUSSI/); assert.match(t, /\+7 en fonds : SANS RÉPONSE/);
  assert.match(await read({ game: "m2" }), /aucune action enregistrée/);
  await post("/api/rp/forget", { company: "m1", character: "noemie" }); assert.match(await read(), /5.000/);   // effacer la conversation n'efface pas les faits
  await post("/api/rp/forget", { company: "m1" }); assert.match(await read(), /aucune action enregistrée/);
});
