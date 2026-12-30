"use strict";
// La logique des répliques : mêmes règles pour tous, placées en dernier, et aucune partie de la réponse perdue.
const test = require("node:test"), { before, after } = test, assert = require("node:assert/strict"), http = require("http"), fs = require("fs"), os = require("os"), path = require("path"), { spawn } = require("child_process");
const { RULES, whole, join, history, rest, pause } = require("../dialogue");
let fake, dir, srv, base, ai = [], calls = [];
const say = (t, stop) => ({ stop_reason: stop || "end_turn", content: [{ type: "text", text: t }] });
const rp = async (character, messages, more) => (await fetch(base + "/api/rp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.assign({ character, messages, company: "C", game: "d", colleagues: ["noemie", "helene", "dimitri"] }, more)) })).json();
const talk = [{ role: "assistant", content: "Je peux faire venir Hélène." }, { role: "user", content: "Pourquoi vous la feriez venir ?" }];
before(async () => {
  fake = http.createServer((q, r) => { let b = ""; q.on("data", x => b += x); q.on("end", () => { calls.push(JSON.parse(b)); r.end(JSON.stringify(ai.shift() || say("Bien."))); }); });
  await new Promise(r => fake.listen(0, "127.0.0.1", r));
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
  const port = 20000 + Math.floor(Math.random() * 20000); base = "http://127.0.0.1:" + port;
  srv = spawn(process.execPath, ["server.js"], { cwd: path.join(__dirname, ".."), stdio: "ignore", env: { PATH: process.env.PATH, PORT: port, DTK_DATA_DIR: dir, MAX_TOKENS: "240", ANTHROPIC_BASE: "http://127.0.0.1:" + fake.address().port, ANTHROPIC_API_KEY: "a", KSP_MOD_URL: "http://127.0.0.1:1" } });
  for (let i = 0; i < 50; i++) { try { await fetch(base + "/api/status"); return; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
});
after(async () => { srv.kill(); if (srv.exitCode === null && !srv.signalCode) await new Promise(r => srv.once("exit", r)); fake.closeAllConnections(); fake.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("chacun reçoit les mêmes règles de conversation, en dernier, et l'échange qui précède", async () => {
  for (const [who, more] of [["noemie"], ["helene"], ["dimitri"], ["reunion", { people: ["noemie", "helene"] }]]) {
    calls = []; await rp(who, talk, more);
    assert.ok(calls[0].system.endsWith(RULES), who); assert.equal(calls[0].messages.length, 2);
    assert.doesNotMatch(calls[0].system, /propose de faire venir la bonne personne|prendre des initiatives/);
    assert.ok(calls[0].max_tokens >= 700);
  }
});
test("ce qui est dit avant d'utiliser un outil n'est pas perdu", async () => {
  const both = { stop_reason: "tool_use", content: [{ type: "text", text: "Le saut demande cent kilomètres." }, { type: "tool_use", id: "t", name: "noter", input: { genre: "note", texte: "Boosters" } }] };
  ai = [both, say("Et les boosters sont notés.")];
  assert.equal((await rp("noemie", [{ role: "user", content: "Quelle altitude pour le saut ? Et note de prendre des boosters." }])).reply, "Le saut demande cent kilomètres. Et les boosters sont notés.");
  ai = [{ stop_reason: "tool_use", content: [{ type: "text", text: "Je l'appelle. [entre Dimitri]" }, both.content[1]] }, say("C'est noté.")];
  const j = await rp("noemie", [{ role: "user", content: "Il me faut un avis sur le moteur, et note-le." }]);
  assert.equal(j.reply, "Je l'appelle. C'est noté."); assert.deepEqual(j.moves.in, ["dimitri"]);
});
test("après une action, rien n'est dit deux fois", async () => {
  const start = "*Hésite un instant.* Je prépare la proposition, monsieur : +30 000 de fonds. Elle n'est pas encore appliquée. Dites-moi « oui » pour la valider, ou « non » pour l'annuler.";
  const end = "*Attend, les mains jointes.* La proposition de +30 000 de fonds est affichée. Elle n'est pas encore appliquée. Dites-moi « oui » pour la valider, ou « non » pour l'annuler.";
  assert.equal(join(start, end), "*Hésite un instant.* " + end.replace(/^\*[^*]+\* /, ""));
  assert.equal(join("Il reste 25 000 de fonds.", "Il reste 55 000 de fonds."), "Il reste 25 000 de fonds. Il reste 55 000 de fonds.");
  assert.equal(join("Noémie : C'est noté dans le carnet.\nHélène : La fusée tiendra.", "Noémie : C'est bien noté dans le carnet.", true), "Hélène : La fusée tiendra.\nNoémie : C'est bien noté dans le carnet.");
  calls = []; ai = [{ stop_reason: "tool_use", content: [{ type: "text", text: "Je le note." }, { type: "tool_use", id: "t", name: "noter", input: { genre: "note", texte: "x" } }] }, say("C'est fait.")];
  await rp("noemie", [{ role: "user", content: "Note x" }]);
  assert.match(JSON.stringify(calls[1].messages.at(-1)), /vient d'entendre : « Je le note\. »/);
});
test("une réponse trop longue s'arrête à une phrase complète", async () => {
  assert.equal(whole("Oui. Il faut 9.5 tonnes ! Ensuite, le mote"), "Oui. Il faut 9.5 tonnes !"); assert.equal(whole("Sans point"), "Sans point");
  ai = [say("D'abord la capsule. Puis le para", "max_tokens")];
  assert.equal((await rp("helene", [{ role: "user", content: "Explique tout" }])).reply, "D'abord la capsule.");
});
test("longue conversation : l'IA relit trente messages, sans les vieilles mises en scène à imiter", () => {
  const l = Array.from({ length: 50 }, (_, i) => i % 2 ? { role: "assistant", content: "*Noémie sourit.* Réponse " + i + "." } : { role: "user", content: "Question " + i }), h = history(l);
  assert.equal(h.length, 30); assert.equal(h.filter(m => /\*/.test(m.content)).length, 2); assert.match(h.at(-1).content, /^\*Noémie sourit\.\* Réponse 49/); assert.equal(h[1].content, "Réponse 21.");
  assert.equal(history([{ role: "assistant", content: "*Elle attend.*" }, l[1], l[3]])[0].content, "*Elle attend.*");   // jamais de message vide
  assert.match(rest(h), /parle directement/); assert.equal(rest([{ role: "assistant", content: "Bonjour." }]), "");
});
test("après une pause, elle sait que du temps a passé", () => {
  assert.equal(pause(0), ""); assert.equal(pause(1e9, 1e9 + 60000), ""); assert.match(pause(1e9, 1e9 + 9 * 3600000), /9 heures/); assert.match(pause(1e9, 1e9 + 50 * 3600000), /2 jours/);
});
test("réunion : Noémie peut y proposer un changement, et chacun s'en souvient ensuite en tête-à-tête", async () => {
  calls = []; ai = [say("Noémie : Je prépare ça.\nHélène : Prenez la capsule.")];
  await rp("reunion", [{ role: "user", content: "Quel étage choisir ?" }], { people: ["noemie", "helene"] });
  assert.ok(calls[0].tools.some(t => t.name === "propose_ksp"));
  calls = []; await rp("helene", talk); assert.match(calls[0].system, /DERNIÈRE RÉUNION.*Quel étage choisir/);
  calls = []; await rp("dimitri", talk); assert.doesNotMatch(calls[0].system, /DERNIÈRE RÉUNION/);
});
