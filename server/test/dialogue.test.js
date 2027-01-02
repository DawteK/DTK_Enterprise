"use strict";
// La logique des répliques : mêmes règles pour tous, placées en dernier, et aucune partie de la réponse perdue.
const test = require("node:test"), { before, after } = test, assert = require("node:assert/strict"), http = require("http"), fs = require("fs"), os = require("os"), path = require("path"), { spawn } = require("child_process");
const { deep, DEEP, RULES, whole, join, history, rest, pause } = require("../dialogue");
let fake, dir, srv, base, ai = [], calls = [];
const say = (t, stop) => ({ stop_reason: stop || "end_turn", content: [{ type: "text", text: t }] });
const rp = async (character, messages, more) => { const r = await fetch(base + "/api/rp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.assign({ character, messages, company: "C", game: "d", colleagues: ["noemie", "helene", "dimitri"] }, more)) }); const j = await r.json(); if (!r.ok && !(r.status === 502 && /Claude n.a pas voulu répondre/.test(j.error || ""))) throw new Error("/api/rp " + r.status + ": " + (j.error || JSON.stringify(j))); return j; };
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
    assert.ok(calls[0].system.endsWith(RULES), who); assert.equal(calls[0].messages.length, who === "reunion" ? 1 : 2);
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
  calls = []; await rp("reunion", [{ role: "user", content: "Mets 5000 de fonds" }], { people: ["noemie", "helene"] });
  assert.match(calls[0].system, /^Tu es Noémie/); assert.ok(calls[0].tools.some(t => t.name === "propose_compte"));
  calls = []; await rp("reunion", [{ role: "user", content: "Quel étage choisir ?" }], { people: ["noemie", "helene"] });
  assert.match(calls[0].system, /^Tu es Hélène/); assert.ok(!calls[0].tools.some(t => t.name === "propose_compte"));
  calls = []; await rp("helene", talk); assert.match(calls[0].system, /DERNIÈRE RÉUNION.*Quel étage choisir/);
  calls = []; await rp("dimitri", talk); assert.doesNotMatch(calls[0].system, /DERNIÈRE RÉUNION/);
});
test("une question de fond est reconnue, une phrase simple reste simple", () => {
  const u = (...l) => l.flatMap(t => [{ role: "assistant", content: "Bien." }, { role: "user", content: t }]);
  for (const t of ["Combien d'étages faut-il pour l'orbite ?", "Explique-moi le contrat", "Je prends la capsule Mk1 avec un RT-5, ça décolle ?", "Quel moteur choisir ?", "Compare les deux plans", "Pourquoi le Δv baisse ?", "Qu’en pensez-vous ?"]) assert.ok(deep(u(t)), t);
  for (const t of ["Bonjour Noémie", "Pourquoi la faire venir ?", "Combien on a en caisse ?", "Mets 5000 fonds", "Appelle Dimitri", "On prend ce moteur."]) assert.ok(!deep(u(t)), t);
  assert.ok(deep(u("Quel moteur choisir ?", "Et avec deux ?"))); assert.ok(!deep(u("Bonjour", "Et avec deux ?")));
});
test("question de fond : chaque employé répond en détail avec son métier, en tête-à-tête comme en réunion", async () => {
  const q = [{ role: "user", content: "Quel moteur choisir ?" }], hi = [{ role: "user", content: "Bonjour" }];
  for (const who of ["noemie", "helene", "dimitri", "clara", "lea", "sofia", "yara", "soren", "priya", "rafael", "ingrid", "amara", "marco"]) {
    calls = []; await rp(who, q); assert.ok(calls[0].system.includes(DEEP), who); assert.match(calls[0].system, /Ta façon de raisonner : tu /); assert.equal(calls[0].max_tokens, 1400);
    calls = []; await rp(who, hi); assert.ok(!calls[0].system.includes(DEEP), who); assert.equal(calls[0].max_tokens, 700);
  }
  calls = []; const j = await rp("reunion", q, { people: ["helene", "dimitri"] }); assert.match(calls[0].system, /^Tu es Dimitri/); assert.ok(calls[0].system.includes(DEEP)); assert.deepEqual(j.next, ["helene"]);
  calls = []; ai = [say("Dimitri a raison, mais la masse compte.")]; const k = await rp("reunion", q.concat({ role: "assistant", content: j.reply }), { people: ["helene", "dimitri"], suite: j.next });
  assert.match(calls[0].system, /^Tu es Hélène/); assert.ok(!calls[0].system.includes(DEEP)); assert.match(calls[0].messages.at(-1).content, /Dimitri : Bien\./); assert.equal(k.reply, "Hélène : Dimitri a raison, mais la masse compte."); assert.deepEqual(k.next, []);
  const h = await (await fetch(base + "/api/rp/history?company=d&character=reunion")).json(); assert.equal(h.messages.at(-1).content, j.reply + "\n" + k.reply);
});
test("modèle : rien ne change sans son choix, l'expert ne sert qu'aux questions de fond, et chacun à son prix", async () => {
  const q = [{ role: "user", content: "Quel moteur choisir ?" }], hi = [{ role: "user", content: "Bonjour" }];
  const get = async p => (await fetch(base + p)).json(), choose = id => fetch(base + "/api/model/choose", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id }) });
  assert.equal((await get("/api/model")).current, "rapide");
  calls = []; await rp("helene", q); assert.equal(calls[0].model, "claude-haiku-5-5"); assert.deepEqual(calls[0].thinking, { type: "disabled" });
  assert.equal((await choose("inconnu")).status, 400); assert.ok((await choose("mixte")).ok); assert.equal((await get("/api/model")).current, "mixte");
  calls = []; await rp("helene", hi); assert.equal(calls[0].model, "claude-haiku-5-5");
  calls = []; await rp("helene", q); assert.equal(calls[0].model, "claude-sonnet-5-6"); assert.equal(calls[0].thinking, undefined); assert.equal(calls[0].output_config.effort, "low"); assert.equal(calls[0].max_tokens, 5400);
  const spent = (await get("/api/usage")).spent; ai = [Object.assign(say("Le Swivel."), { model: "claude-sonnet-5-6", usage: { input_tokens: 1e6, output_tokens: 1e6 } })];
  await rp("helene", q); assert.equal(Math.round((await get("/api/usage")).spent - spent), 12);
  await choose("rapide"); assert.equal((await get("/api/model")).current, "rapide");
});
test("Hélène consulte le scientifique en fuséologie et Noémie coordonne les spécialistes", () => {
  const roles = require("../roles");
  const helene = { id: "helene", name: "Hélène Vasseur", role: "Directrice technique", dept: "Technique", skills: ["Architecture de lanceurs"] };
  const noemie = { id: "noemie", name: "Noémie Carron", role: "Secrétaire", dept: "Direction", skills: ["Coordination"] };
  const scientist = { id: "luc", name: "Dr Luc Moreau", role: "Scientifique en fuséologie", dept: "Recherche", skills: ["Analyse des fusées", "Thermodynamique", "Aérodynamique"] };
  const dimitri = { id: "dimitri", name: "Dimitri Rohan", role: "Chef propulsion", dept: "Propulsion", skills: ["Moteurs", "Ergols"] };
  const h = roles.inject(helene, {}, [helene, scientist, dimitri], {});
  assert.match(h, /analyse scientifique et fuséologie complète : Dr Luc Moreau/);
  assert.match(h, /outil transmettre/);
  assert.match(h, /données et une question précise/);
  const n = roles.inject(noemie, {}, [noemie, helene, scientist, dimitri], {});
  assert.match(n, /tu coordonnes les spécialistes utiles/);
  assert.match(n, /tu leur transmets la demande du directeur/);
  assert.match(n, /ne fais pas porter au directeur les démarches internes/);
  assert.match(n, /outil transmettre/);
  assert.match(h, /connaissances techniques fondamentales sur les pièces.*partagées par tous/);
});

test("routage : un employé ne reçoit pas l'historique privé de Noémie", async () => {
  calls = []; ai = [say("Je vous écoute.")];
  const j = await rp("noemie", [
    { role: "user", content: "Noémie, garde cette information confidentielle : SECRET_NOEMIE_4821." },
    { role: "assistant", content: "C'est noté." },
    { role: "user", content: "Dimitri, explique-moi la poussée des moteurs." }
  ]);
  assert.equal(j.character, "dimitri");
  assert.doesNotMatch(JSON.stringify(calls[0].messages), /SECRET_NOEMIE_4821/);
  assert.match(JSON.stringify(calls[0].messages), /poussée des moteurs/);
});
test("routage : deux employés nommés déclenchent une clarification", async () => {
  calls = [];
  const j = await rp("noemie", [{ role: "user", content: "Dimitri et Hélène, donnez-moi votre avis." }]);
  assert.equal(j.character, "noemie");
  assert.equal(j.clarification, true);
  assert.match(j.reply, /Dimitri.*Hélène|Hélène.*Dimitri/);
  assert.equal(calls.length, 0);
});
test("routage : Noémie passe les questions métier au bon employé et conserve le bon historique", async () => {
  calls = []; ai = [say("Je vais laisser Dimitri vous répondre.")];
  const named = await rp("noemie", [{ role: "user", content: "Dimitri, explique-moi le fonctionnement des moteurs." }]);
  assert.equal(named.character, "dimitri");
  assert.match(calls[0].system, /^Tu es Dimitri/);
  assert.equal(named.reply, "Je vais laisser Dimitri vous répondre.");

  calls = []; ai = [say("Pour la propulsion, je recommande le moteur adapté à la charge.")];
  const inferred = await rp("noemie", [{ role: "user", content: "Quel moteur choisir ?" }]);
  assert.equal(inferred.character, "dimitri");
  assert.match(calls[0].system, /^Tu es Dimitri/);

  calls = []; ai = [say("Bonjour, monsieur le directeur.")];
  const general = await rp("noemie", [{ role: "user", content: "Bonjour Noémie." }]);
  assert.equal(general.character, "noemie");
  assert.match(calls[0].system, /^Tu es Noémie/);
});
test("une réponse refusée par Claude se dit clairement", async () => { ai = [{ stop_reason: "refusal", content: [] }]; assert.match((await rp("helene", talk)).error, /autrement/); });
