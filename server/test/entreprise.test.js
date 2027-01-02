"use strict";
// Parts, contrats, visiteurs et façon de discuter : les scènes réclamées par l'auteur. Serveur réel, IA simulée.
const test = require("node:test"), { before, after } = test, assert = require("node:assert/strict"), http = require("http"), fs = require("fs"), os = require("os"), path = require("path"), { spawn } = require("child_process");
const entreprise = require("../entreprise"), dialogue = require("../dialogue"), modele = require("../modele");
let fake, dir, srv, base, ai = [], calls = [], crew = ["noemie", "helene", "dimitri"];
const say = t => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });
const use = (name, input) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t", name, input }] });
const post = async (p, b) => (await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();
const rp = async (character, text, more) => { calls = []; const r = await fetch(base + "/api/rp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.assign({ character, messages: [{ role: "user", content: text }], company: "C", director: "Esteban", game: "a", secretaryName: "Natacha Roy", colleagues: crew }, more)) }); const j = await r.json(); if (!r.ok) throw new Error("/api/rp " + r.status + ": " + (j.error || JSON.stringify(j))); return j; };
const text = c => typeof c.system === "string" ? c.system : c.system.map(x => x.text).join(""), told = () => JSON.stringify(calls[1].messages.at(-1));
const firm = async (game = "a") => (await fetch(base + "/api/entreprise?game=" + game + "&director=Esteban&secretary=Natacha%20Roy")).json();
const DEAL = { objet: "Cession de 5 % des parts à Natacha", clauses: ["Esteban cède 5 % de l'entreprise à Natacha.", "Elle garde son poste."], parts: { a: "Natacha", pourcentage: 5 }, raison: "sa loyauté" };
before(async () => {
  fake = http.createServer((q, r) => { let b = ""; q.on("data", x => b += x); q.on("end", () => { calls.push(JSON.parse(b)); r.end(JSON.stringify(ai.shift() || say("Bien."))); }); });
  await new Promise(r => fake.listen(0, "127.0.0.1", r));
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
  const port = 20000 + Math.floor(Math.random() * 20000); base = "http://127.0.0.1:" + port;
  srv = spawn(process.execPath, ["server.js"], { cwd: path.join(__dirname, ".."), stdio: "ignore", env: { PATH: process.env.PATH, PORT: port, DTK_DATA_DIR: dir, ANTHROPIC_BASE: "http://127.0.0.1:" + fake.address().port, ANTHROPIC_API_KEY: "a", KSP_MOD_URL: "http://127.0.0.1:1" } });
  for (let i = 0; i < 50; i++) { try { await fetch(base + "/api/status"); return; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
});
after(async () => { srv.kill(); if (srv.exitCode === null && !srv.signalCode) await new Promise(r => srv.once("exit", r)); fake.closeAllConnections(); fake.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("ses parts : chacun sait, dès le premier jour et sans notaire", async () => {
  for (const who of crew) { await rp(who, "Combien de parts je possède ?"); assert.match(text(calls[0]), /Parts : Esteban, le directeur, 100 %/); assert.match(text(calls[0]), /Va dans son sens/); }
  await rp("noemie", "Combien de parts je possède ?"); assert.match(text(calls[0]), /Ce dont il parle touche aux gens/); assert.ok(calls[0].tools.some(t => t.name === "preparer_contrat"));
});
test("offrir des parts : un contrat, rien sans signature, puis tout le monde est au courant", async () => {
  ai = [use("preparer_contrat", DEAL), say("Voici le contrat.")]; await rp("noemie", "Je vous offre 5 % des parts");
  assert.match(told(), /RIEN n'est encore signé.*Esteban : 100 % puis 95 %, Natacha Roy : 0 % puis 5 %/); assert.equal((await firm()).parts[0].pct, 100);
  await rp("noemie", "Oui, mais plutôt 10 %"); assert.equal((await firm()).action.status, "pending");
  ai = [use("preparer_contrat", Object.assign({}, DEAL, { parts: { a: "Natacha", pourcentage: 10 } })), say("Corrigé.")]; await rp("noemie", "Mettez 10 %"); 
  await rp("noemie", "Oui, je signe"); assert.match(text(calls[0]), /À L'INSTANT.*Signé.*Esteban, le directeur, 90 % ; Natacha Roy 10 %/);
  assert.deepEqual((await firm()).parts.map(p => [p.name, p.pct]), [["Esteban", 90], ["Natacha Roy", 10]]);
  await rp("noemie", "Bonjour"); assert.match(text(calls[0]), /Tu possèdes 10 %.*en associé/); assert.doesNotMatch(text(calls[0]), /VIENS DE L'APPRENDRE/);
  await rp("dimitri", "Bonjour"); assert.match(text(calls[0]), /VIENS DE L'APPRENDRE : « Cession/); await rp("dimitri", "Et sinon ?"); assert.doesNotMatch(text(calls[0]), /VIENS DE L'APPRENDRE/);
  assert.equal((await firm("b")).parts[0].pct, 100);
});
test("cent décisions gardées : seules les récentes et celles dont on parle sont relues", () => {
  const l = Array.from({ length: 100 }, (_, i) => ({ label: i === 7 ? "Création du musée des fusées" : "Règle " + i, clauses: ["Point " + i + "."] }));
  assert.deepEqual(entreprise.useful(l, "Où en est notre musée ?").map(a => a.label), ["Création du musée des fusées", "Règle 95", "Règle 96", "Règle 97", "Règle 98", "Règle 99"]); assert.equal(entreprise.useful(l, "Bonjour").length, 5);
});
test("un refus, un excès, une perte de majorité, un clic", async () => {
  const deal = async (a, pourcentage, de) => { ai = [use("preparer_contrat", { objet: "Parts", clauses: ["Il cède ses parts."], parts: { de, a, pourcentage } }), say("Voilà.")]; await rp("noemie", "Prépare des parts"); return told(); };
  assert.match(await deal("Hélène", 95), /possède 90 %.*pas assez/); assert.match(await deal("Hélène", 45), /plus la majorité/);
  await rp("noemie", "Non, laisse"); assert.equal((await firm()).action.status, "cancelled");
  await deal("Wernher", 3, "Natacha"); const a = (await firm()).action, r = await post("/api/entreprise/confirm", { id: a.id }); assert.equal(r.action.status, "done");
  assert.deepEqual((await firm()).parts.map(p => p.pct), [90, 7, 3]);
  await rp("dimitri", "Bonjour"); assert.match(text(calls[0]), /Wernher 3 %/);
  assert.ok(entreprise.signs("Je signe") && entreprise.signs("Oui, vas-y") && !entreprise.signs("Je signe où ?") && !entreprise.signs("Oui, d'abord on en parle"));
});
test("le notaire réclamé vient, fait son travail, repart, et revient le même", async () => {
  const CALL = { prenom: "Armand", nom: "Delcourt", genre: "h", metier: "notaire", motif: "Établir la cession de parts." };
  ai = [use("appeler_exterieur", CALL), say("Je l'appelle.")]; let j = await rp("noemie", "Je veux un notaire"); const f = j.actions.find(a => a.name === "visiteur").input.fiche;
  assert.deepEqual(j.moves.in, [f.id]); assert.match(told(), /Armand Delcourt, notaire, arrive/);
  const all = { colleagues: crew.concat(f.id) }; await rp(f.id, "Bonjour maître", all); const s = text(calls[0]);
  assert.match(s, /^Tu es Armand Delcourt, notaire, de l'extérieur.*Établir la cession de parts\. Tu ne fais/); assert.doesNotMatch(s, /undefined/);
  assert.ok(calls[0].tools.some(t => t.name === "preparer_contrat") && !calls[0].tools.some(t => /compte|embauche|flight|confier|open_panel/.test(t.name)));
  await rp("noemie", "Bonjour", all); assert.match(text(calls[0]), /3 personnes en poste/);
  j = await rp("reunion", "Merci maître, vous pouvez partir", Object.assign({ people: ["noemie", f.id] }, all)); assert.deepEqual(j.moves.out, [f.id]);
  ai = [say("Mes respects. [sort]")]; j = await rp(f.id, "Merci maître", all); assert.deepEqual(j.moves.out, [f.id]);
  ai = [use("appeler_exterieur", Object.assign({}, CALL, { prenom: "Luc" })), say("Il revient.")]; j = await rp("noemie", "Rappelle le notaire"); assert.equal(j.actions[0].input.fiche.id, f.id);
  ai = [use("appeler_exterieur", Object.assign({}, CALL, { prenom: "Hélène", metier: "avocate" })), say("Bien.")]; j = await rp("noemie", "Une avocate"); assert.deepEqual(j.actions, []); assert.match(told(), /porte déjà le prénom/);
});
test("souvenirs : la secrétaire retient et s'en sert", async () => {
  ai = [say("C'est noté. [retiens : il rêve d'aller sur Duna]")]; assert.equal((await rp("noemie", "Mon rêve, c'est Duna")).reply, "C'est noté.");
  await rp("noemie", "Bonjour"); assert.match(text(calls[0]), /tu retiens : il rêve d'aller sur Duna/); await rp("helene", "Bonjour"); assert.doesNotMatch(text(calls[0]), /rêve d'aller/);
});
test("dollars partout, et le ton suit le sujet", async () => {
  ai = [say("Nous avons 31 200 fonds en caisse, soit 5 000 en fonds de plus.")]; assert.match((await rp("noemie", "La caisse ?")).reply, /31 200 \$ en caisse, soit 5 000 \$ de plus/);
  const u = content => ({ role: "user", content }); assert.ok(dialogue.life([u("Je veux vous offrir des parts")]) && dialogue.life([u("J'ai une idée"), { role: "assistant", content: "Oui ?" }, u("Et vous ?")]) && !dialogue.life([u("Où en est le hangar ?")]));
});
test("Sonnet pour la secrétaire seule : ses consignes fixes sont gardées en cache", () => {
  const was = Object.assign({}, process.env); Object.assign(process.env, modele.CHOICES.find(c => c.id === "secretaire").env);
  assert.equal(modele.current(), "secretaire"); assert.match(modele.pick(false, true), /sonnet/); assert.match(modele.pick(false, false), /haiku/); assert.match(modele.pick(true, false), /sonnet/);
  const q = modele.prompt(modele.pick(false, true), [{ name: "x" }, { name: "y" }], "a", "b"); assert.deepEqual([q.tools[0].cache_control, q.tools[1].cache_control, q.system[0].cache_control, q.system[1].cache_control], [undefined, { type: "ephemeral" }, { type: "ephemeral" }, undefined]);
  assert.deepEqual(modele.prompt(modele.pick(false, false), [], "a", "b"), { system: "ab" });
  for (const k of ["MODEL", "MODEL_HARD", "MODEL_SECRETARY"]) if (k in was) process.env[k] = was[k]; else delete process.env[k];
});
