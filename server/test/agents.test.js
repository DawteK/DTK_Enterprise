"use strict";
// Chaque employé est un agent ; la secrétaire répartit le travail, propose embauches et départs, le directeur valide.
const test = require("node:test"), { before, after } = test, assert = require("node:assert/strict"), http = require("http"), fs = require("fs"), os = require("os"), path = require("path"), { spawn } = require("child_process");
let fake, dir, srv, base, ai = [], calls = [], crew = ["noemie", "helene", "dimitri"], childLog = "";
const say = t => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });
const use = (name, input) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t", name, input }] });
const post = async (p, b) => (await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();
const rp = async (character, text, more) => { calls = []; const r = await fetch(base + "/api/rp", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(Object.assign({ character, messages: [{ role: "user", content: text }], company: "C", game: "a", secretaryName: "Natacha Roy", colleagues: crew }, more)) }); const j = await r.json(); if (!r.ok) throw new Error("/api/rp " + r.status + ": " + (j.error || JSON.stringify(j))); return j; };
const told = () => JSON.stringify(calls[1].messages.at(-1));
const NEW = { prenom: "Hugo", nom: "Keller", genre: "h", metier: "Responsable énergie", proche_de: "aucun", domaine: "les panneaux solaires et les batteries", methode: "tu comptes d'abord ce qui est consommé", caractere: "Calme, un peu taquin", parcours: "Dix ans sur des centrales.", raison: "Personne ne suit l'énergie." };
before(async () => {
  fake = http.createServer((q, r) => { let b = ""; q.on("data", x => b += x); q.on("end", () => { calls.push(JSON.parse(b)); r.end(JSON.stringify(ai.shift() || say("Bien."))); }); });
  await new Promise(r => fake.listen(0, "127.0.0.1", r));
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
  const port = 20000 + Math.floor(Math.random() * 20000); base = "http://127.0.0.1:" + port;
  srv = spawn(process.execPath, ["server.js"], { cwd: path.join(__dirname, ".."), stdio: ["ignore", "pipe", "pipe"], env: { PATH: process.env.PATH, PORT: port, DTK_DATA_DIR: dir, ANTHROPIC_BASE: "http://127.0.0.1:" + fake.address().port, ANTHROPIC_API_KEY: "a", KSP_MOD_URL: "http://127.0.0.1:1" } });
  srv.stdout.on("data", b => childLog += b.toString());
  srv.stderr.on("data", b => childLog += b.toString());
  srv.on("exit", (code, signal) => { if (code !== 0 && !signal) childLog += `\\n[serveur quitté avec code ${code}]`; });
  for (let i = 0; i < 50; i++) { try { await fetch(base + "/api/status"); return; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
});
after(async () => { if (srv.exitCode === null && !srv.signalCode) srv.kill(); if (srv.exitCode === null && !srv.signalCode) await new Promise(r => srv.once("exit", r)); if (childLog) console.error("[DTK server child output]\\n" + childLog); fake.closeAllConnections(); fake.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("un spécialiste peut proposer automatiquement un fait sourcé sans l'approuver lui-même", async () => {
  const fact = "La pièce FACT-PROPOSAL-7 présente un débit nominal de 2.75 unités par seconde.";
  ai = [
    use("proposer_connaissance", {
      statement: fact,
      category: "propulsion",
      sourceType: "calcul",
      source: "Rapport de banc synthétique FACT-PROPOSAL-7"
    }),
    say("J'ai soumis ce constat à la direction pour validation.")
  ];
  const result = await rp("dimitri", "Consigne le fait mesuré dans le registre.", { game: "knowledge-agent-proposal" });
  assert.match(result.reply, /soumis ce constat/i);
  assert.ok(calls[0].tools.some(tool => tool.name === "proposer_connaissance"),
    "les spécialistes doivent recevoir l'outil de proposition");
  const record = await (await fetch(base + "/api/knowledge?game=knowledge-agent-proposal")).json();
  assert.equal(record.stats.pending, 1);
  assert.equal(record.stats.verified, 0);
  assert.equal(record.items[0].proposedBy, "Dimitri Rohan");
  assert.equal(record.items[0].status, "pending");

  ai = [say("Cette proposition attend encore la validation de la direction.")];
  await rp("dimitri", "Qu'en est-il de ce fait ?", { game: "knowledge-agent-proposal" });
  assert.doesNotMatch(calls[0].system, /FACT-PROPOSAL-7/,
    "le spécialiste ne doit pas connaître une proposition non approuvée");
});

test("Noémie peut faire proposer un fait par un spécialiste consulté et le conserver en attente", async () => {
  ai = [
    use("transmettre", {
      prenom: "Dimitri",
      message: "Tu viens de vérifier un fait technique dans ton rapport. Propose-le au registre avec sa preuve, sans l'approuver."
    }),
    use("proposer_connaissance", {
      statement: "Le composant CONSULT-ENGINE-4 possède un débit mesuré de 4.2 unités par seconde dans le rapport synthétique.",
      category: "propulsion",
      sourceType: "calcul",
      source: "Rapport de test CONSULT-ENGINE-4"
    }),
    say("J'ai soumis le résultat du rapport au registre pour validation."),
    say("Dimitri a vérifié le point et l'a soumis à la direction.")
  ];
  await rp("noemie", "Demande à Dimitri de soumettre son constat technique au registre.", { game: "knowledge-through-secretary" });
  assert.ok(calls.length >= 4, "Noémie consulte le spécialiste puis reçoit son retour");
  assert.ok(calls[1].tools.some(tool => tool.name === "proposer_connaissance"),
    "le spécialiste consulté reçoit l'outil de proposition");
  const record = await (await fetch(base + "/api/knowledge?game=knowledge-through-secretary")).json();
  assert.equal(record.stats.pending, 1);
  assert.equal(record.stats.verified, 0);
  assert.equal(record.items[0].proposedBy, "Dimitri Rohan");
  assert.match(record.items[0].statement, /CONSULT-ENGINE-4/);
});

test("connaissances KSP : proposition, validation humaine, partage dans la carrière et persistance", async () => {
  const fact = "Le moteur LV-909 utilise du propergol liquide et un oxydant dans la configuration KSP testée.";
  const proposed = await post("/api/knowledge/proposals", {
    game: "knowledge-career-a", statement: fact, category: "propulsion",
    sourceType: "documentation", source: "Fiche moteur LV-909 — référence synthétique de test", author: "Direction"
  });
  assert.equal(proposed.ok, true);
  assert.equal(proposed.item.status, "pending");

  const pending = await (await fetch(base + "/api/knowledge?game=knowledge-career-a")).json();
  assert.equal(pending.stats.pending, 1);
  assert.equal(pending.stats.verified, 0);

  ai = [say("Je vais vérifier les relevés de propulsion.")];
  await rp("dimitri", "Quel moteur est concerné ?", { game: "knowledge-career-a" });
  assert.doesNotMatch(calls[0].system, /propergol liquide et un oxydant/,
    "une proposition non validée ne doit pas influencer les spécialistes");

  const decision = await post("/api/knowledge/" + encodeURIComponent(proposed.item.id) + "/decision", {
    game: "knowledge-career-a", decision: "validate", reviewer: "Direction générale", note: "Référence contrôlée dans le test."
  });
  assert.equal(decision.ok, true);
  assert.equal(decision.item.status, "verified");

  const persisted = await (await fetch(base + "/api/knowledge?game=knowledge-career-a")).json();
  assert.equal(persisted.stats.verified, 1);
  ai = [say("Je prends en compte le registre technique validé.")];
  await rp("dimitri", "Quel moteur est concerné ?", { game: "knowledge-career-a" });
  assert.match(calls[0].system, /REGISTRE TECHNIQUE/);
  assert.match(calls[0].system, /LV-909/);
  assert.match(calls[0].system, /Fiche moteur LV-909/);

  ai = [say("Je consulte les données de cette autre carrière.")];
  await rp("dimitri", "Quel moteur est concerné ?", { game: "knowledge-career-b" });
  assert.doesNotMatch(calls[0].system, /LV-909/,
    "une connaissance approuvée dans une carrière ne doit pas fuiter dans une autre");

  const duplicate = await fetch(base + "/api/knowledge/proposals", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ game: "knowledge-career-a", statement: fact, category: "propulsion",
      sourceType: "documentation", source: "Fiche moteur LV-909 — référence synthétique de test" })
  });
  assert.equal(duplicate.status, 409, "les doublons sont signalés");
});

test("dossier : chacun garde ses avis et ses tâches, les marques ne se voient pas, et les autres n'en savent rien", async () => {
  ai = [say("Je m'en charge, et je suis contre le RT-10. [confié : choisir le moteur du premier étage] [avis : contre le RT-10, trop lourd]")];
  assert.equal((await rp("dimitri", "Choisis-moi un moteur")).reply, "Je m'en charge, et je suis contre le RT-10.");
  await rp("dimitri", "Alors ?"); assert.match(calls[0].system, /1\. [\d.]+, tâche confiée : choisir le moteur[^|]*\| 2\. [\d.]+, ton avis : contre le RT-10/);
  await rp("helene", "Bonjour"); assert.doesNotMatch(calls[0].system, /contre le RT-10/); assert.match(calls[0].system, /TON DOSSIER[^\]]*vide/);
  await rp("dimitri", "Alors ?", { game: "b" }); assert.doesNotMatch(calls[0].system, /RT-10/);
  await rp("noemie", "Bonjour"); assert.match(calls[0].system, /choisir le moteur du premier étage/, "Noémie doit voir la tâche réelle confiée à Dimitri, quel que soit le libellé hiérarchique");
  ai = [say("C'est réglé. [fini : 1]")]; await rp("dimitri", "Merci"); await rp("dimitri", "Alors ?"); assert.doesNotMatch(calls[0].system, /tâche confiée/);
});
test("réunion : on ne sait que ce qu'on a entendu, et un collègue interroge un absent", async () => {
  const messages = [{ role: "user", content: "Secret un", who: ["noemie", "helene"] }, { role: "assistant", content: "Noémie : Compris.", who: ["noemie", "helene"] }, { role: "user", content: "Dimitri, bonjour", who: ["noemie", "dimitri"] }];
  await rp("reunion", "", { messages, people: ["noemie", "dimitri"] }); assert.match(calls[0].system, /^Tu es Dimitri/); assert.doesNotMatch(JSON.stringify(calls[0].messages), /Secret un/);
  await rp("dimitri", "Bonjour"); assert.match(calls[0].system, /DERNIÈRE RÉUNION/); assert.doesNotMatch(calls[0].system, /Secret un/);
  ai = [use("transmettre", { prenom: "Hélène", message: "Combien d'étages ?" }), say("Deux."), say("Hélène dit deux.")];
  assert.equal((await rp("dimitri", "Demande à Hélène")).reply, "Hélène dit deux."); assert.match(calls[1].system, /^Tu es Hélène/); assert.match(JSON.stringify(calls[1].messages.at(-1)), /question de Dimitri, ton collègue/);
});
test("tâches : confiées une seule fois, et la surcharge est signalée", async () => {
  const give = async (prenom, tache, action) => { ai = [use("confier", { action: action || "confier", prenom, tache }), say("Bien.")]; await rp("noemie", "Organise"); return told(); };
  assert.match(await give("Hélène", "dessiner la fusée du satellite"), /Confié à Hélène/);
  assert.match(await give("Dimitri", "dessiner la fusée du satellite météo"), /Hélène s'en occupe déjà/);
  for (const t of ["compter les boulons", "ranger le hangar", "peindre la tour"]) await give("Hélène", t);
  assert.match(await give("Hélène", "relire les manuels"), /5 tâches, c'est trop/);
  await rp("noemie", "Bonjour"); assert.match(calls[0].system, /SURCHARGE, 5 tâches/);
  assert.match(await give("Hélène", "peindre la tour", "terminer"), /Tâche terminée/);
  assert.equal((await (await fetch(base + "/api/equipe/taches?game=a")).json()).taches.helene.length, 4);
});
test("embauche : doublon signalé, rien sans accord, puis un agent complet qui arrive", async () => {
  ai = [use("proposer_embauche", Object.assign({}, NEW, { proche_de: "les moteurs, la poussée, les ergols et les allumages" })), say("Dimitri s'en occupe déjà.")];
  await rp("noemie", "Engage un motoriste"); assert.match(told(), /Dimitri s'occupe déjà de ce domaine/); assert.equal((await (await fetch(base + "/api/equipe")).json()).action, null);
  ai = [use("proposer_embauche", Object.assign({}, NEW, { prenom: "Hélène" })), say("Pardon.")]; await rp("noemie", "Engage"); assert.match(told(), /s'appelle déjà Hélène/);
  ai = [use("proposer_embauche", NEW), say("Je vous propose Hugo.")]; let j = await rp("noemie", "Engage quelqu'un pour l'énergie");
  assert.deepEqual(j.actions, []); assert.deepEqual(j.moves.in, []); assert.ok(!(await (await fetch(base + "/api/staff")).json()).people.some(p => p.name === "Hugo Keller"));
  j = await rp("noemie", "Oui, engage-le"); const f = j.actions[0].input.fiche;
  assert.equal(j.actions[0].name, "embauche"); assert.equal(f.face, "n4"); assert.equal(f.voice, "ash"); assert.deepEqual(j.moves.in, [f.id]); assert.match(calls[0].system, /À L'INSTANT.*Hugo Keller fait partie de l'équipe/);
  const careerA = await (await fetch(base + "/api/staff?game=a")).json();
  const careerB = await (await fetch(base + "/api/staff?game=b")).json();
  assert.ok(careerA.people.some(p => p.id === f.id && p.name === "Hugo Keller"), "la recrue est persistée dans sa carrière");
  assert.ok(!careerB.people.some(p => p.id === f.id), "la recrue n'apparaît pas dans une autre carrière");
  crew.push(f.id); await rp(f.id, "Bonjour Hugo");
  assert.match(calls[0].system, /^Tu es Hugo Keller, Responsable énergie/); assert.match(calls[0].system, /TON MÉTIER ici : les panneaux solaires et les batteries/); assert.match(calls[0].system, /tu comptes d'abord/); assert.doesNotMatch(calls[0].system, /undefined/);
  assert.ok(!calls[0].tools.some(t => /fly|flight|ksp|embauche|confier/.test(t.name)));
  await rp("dimitri", "Bonjour"); assert.match(calls[0].system, /Hugo \(les panneaux solaires/); assert.match(calls[0].system, /Engager Hugo Keller, Responsable énergie.*RÉUSSI/);
  const k = await rp("reunion", "Et les batteries ?", { people: ["noemie", "dimitri", f.id] }); assert.match(k.reply, /^Hugo : /);
});
test("adjoint sous un responsable, équipe au complet, refus et départ", async () => {
  const deputy = Object.assign({}, NEW, { prenom: "Zoé", genre: "f", metier: "Adjointe propulsion", proche_de: "les moteurs, la poussée, les ergols et les allumages", responsable: "Dimitri" });
  ai = [use("proposer_embauche", deputy), say("Non.")]; await rp("noemie", "Engage", { cap: 4 }); assert.match(told(), /au complet, 4 personnes/);
  ai = [use("proposer_embauche", deputy), say("Zoé ?")]; await rp("noemie", "Engage"); let j = await rp("noemie", "Non, laisse"); assert.deepEqual(j.actions, []); assert.match(calls[0].system, /Proposition annulée/);
  ai = [use("proposer_embauche", deputy), say("Zoé ?")]; await rp("noemie", "Engage"); let a = (await (await fetch(base + "/api/equipe")).json()).action;
  a = (await post("/api/equipe/confirm", { id: a.id })).action; assert.equal(a.status, "done"); assert.equal(a.by, "bouton"); crew.push(a.fiche.id);
  await rp(a.fiche.id, "Bonjour"); assert.match(calls[0].system, /ton responsable est Dimitri/); assert.ok(calls[0].tools.some(t => t.name === "propose_flight"));
  await rp("dimitri", "Bonjour"); assert.match(calls[0].system, /sous ta responsabilité : Zoé/);
  ai = [use("proposer_depart", { prenom: "Hélène" }), say("Confirmez-vous ?")]; await rp("noemie", "Renvoie Hélène"); assert.match(JSON.stringify((await (await fetch(base + "/api/equipe")).json()).action), /4 tâche\(s\) à redonner/);
  j = await rp("noemie", "Oui"); assert.equal(j.actions[0].name, "depart"); crew = crew.filter(x => x !== "helene");
  await rp("noemie", "Bonjour"); assert.match(calls[0].system, /Sans titulaire, à redonner : .*laissé par Hélène/);
});
