"use strict";
// Équipe : entrées et sorties, texte dit, métiers, carnet, transmission. Serveur réel, IA simulée.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http"), fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { spawn } = require("node:child_process");
const TEAM_TEST_DATA = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-team-hierarchy-"));
process.env.DTK_DATA_DIR = TEAM_TEST_DATA;
const presence = require("../presence"), speech = require("../speech"), roles = require("../roles"), equipe = require("../equipe");

const P = [["noemie", "Noémie Carron"], ["helene", "Hélène Vasseur"], ["dimitri", "Dimitri Rohan"], ["rafael", "Rafael Ortega"], ["clara", "Clara Nieminen"], ["sofia", "Sofia Marchetti"]].map(([id, name]) => ({ id, name }));
const go = (t, here) => { const m = presence.intent(t, here, P); return [m.out.join(), m.in.join()]; };

test("sortir : une personne, plusieurs, tout le monde, tout le monde sauf une", () => {
  const all = ["noemie", "helene", "dimitri"];
  for (const [t, here, out, inn] of [
    ["Dimitri, tu peux partir.", all, "dimitri"], ["Dimitry sortez s'il vous plaît", all, "dimitri"], ["Vous pouvez disposer.", ["helene"], "helene"],
    ["Merci, tu peux y aller", ["dimitri"], "dimitri"], ["Hélène et Dimitri, laissez-nous.", all, "helene,dimitri"], ["Tout le monde dehors, sortez !", all, "noemie,helene,dimitri"],
    ["Sortez tous sauf Hélène", all, "noemie,dimitri"], ["Laissez-moi seul avec Dimitri", all, "noemie,helene"], ["Laisse-moi seul avec Dimitri", ["noemie"], "noemie", "dimitri"],
    ["Hélène reste, les autres vous pouvez partir", all, "noemie,dimitri"], ["Hélène reste. Les autres, sortez.", all, "noemie,dimitri"], ["Noémie, dis à Dimitri de partir", all, "dimitri"], ["Noémie, raccompagne Hélène", all, "helene"],
    ["Laissez-moi", all, "noemie,helene,dimitri"], ["Pars", ["dimitri"], "dimitri"], ["Dimitri, pouvez-vous nous laisser ?", all, "dimitri"], ["sors de mon bureau", ["dimitri"], "dimitri"],
    ["Dimitri peut retourner à son poste, il peut partir", all, "dimitri"]
  ]) assert.deepEqual(go(t, here), [out, inn || ""], t);
});
test("venir : Noémie appelle, une réunion se forme, et l'ordre inverse aussi", () => {
  for (const [t, here, inn, out] of [
    ["Noémie, appelle Dimitri et fais-le venir dans mon bureau", ["noemie"], "dimitri"], ["Fais venir Hélène et Raphaël", ["noemie"], "helene,rafael"],
    ["Pouvez-vous appeler Sophia ?", ["noemie"], "sofia"], ["Je voudrais voir Clara", ["noemie"], "clara"], ["Demande à Dimitri de passer", ["noemie"], "dimitri"], ["Dis à Dimitri de venir", ["noemie"], "dimitri"],
    ["Appelle Dimitri et laisse-nous", ["noemie"], "dimitri", "noemie"], ["Réunis l'équipe", ["noemie"], "helene,dimitri,rafael"], ["Dimitri, tu peux partir, et appelle Clara", ["dimitri"], "clara", "dimitri"],
    ["Appelle-moi Dimitri", ["noemie"], "dimitri"], ["Reviens Noémie", ["dimitri"], "noemie"]
  ]) assert.deepEqual(go(t, here), [out || "", inn], t);
});
test("ni une fusée, ni un refus, ni un projet ne font bouger quelqu'un", () => {
  for (const t of ["Dimitri, la fusée peut partir ?", "Ne partez pas", "Dimitri, ne pars pas", "On peut partir sur trois étages", "Je pars en réunion", "Tu peux partir sur un moteur plus gros", "Rappelle-moi d'appeler Dimitri dans dix minutes",
    "N'appelle pas Clara", "Que pense Dimitri du moteur ?", "Dis à Clara que le réservoir est trop lourd", "Comment s'appelle Dimitri ?", "Quand Dimitri pourra partir, dis-le-moi", "Il fait froid dehors", "Laisse-moi voir les finances", "Sors les chiffres du mois", "Tout le monde va bien ?", "On va y aller"])
    assert.deepEqual(go(t, ["noemie", "dimitri"]), ["", ""], t);
});
test("quatre personnes au plus, et les marques de l'IA complètent sans contredire", () => {
  const m = presence.intent("Appelle Clara", ["noemie", "helene", "dimitri", "rafael"], P);
  assert.deepEqual([m.in, m.full], [[], ["clara"]]);
  const t = presence.tags("Dimitri : J'y vais. [sort]\nNoémie : Je l'appelle. [entre Clara]", "", P);
  assert.deepEqual([t.out, t.in], [["dimitri"], ["clara"]]);
  assert.deepEqual(presence.tags("Très bien. [sort]", "helene", P).out, ["helene"]);
  assert.deepEqual(presence.tags("[entre Kévin]", "noemie", P).unknown, ["Kévin"]);
  assert.equal(presence.strip("J'y vais. [sort]\nBien. [entre : Clara]"), "J'y vais.\nBien.");
});
test("voix : gestes joués, mots appuyés gardés, unités et nombres prononçables", () => {
  const p = speech.prepare("*sourit* Il manque 25’000 √ et 3 400 m/s de Δv. *soupire* Ce n'est *pas* prêt à 100 km.");
  assert.equal(p.text, "Il manque 25000 dollars et 3400 mètres par seconde de delta V. Ce n'est pas prêt à 100 kilomètres.");
  assert.deepEqual(p.cues, ["sourit", "soupire"]);
  assert.equal(speech.prepare("Le LV-T45 pousse à 215 kN — TWR de 1.4, T-10 s.").text, "Le L V T 45 pousse à 215 kilonewtons, rapport poussée-poids de 1,4, T moins 10 secondes.");
  assert.equal(speech.prepare("Bonjour, monsieur le directeur.").text, "Bonjour, monsieur le directeur.");
  assert.equal(speech.prepare("Peut-être, dit-il, en 2027 : 5 missions (dont 2 vers Mun).").text, "Peut-être, dit-il, en 2027 : 5 missions, dont 2 vers Mun.");
  assert.match(speech.style("dimitri", p), /volcanique.*sourit ; soupire.*delta vé/);
  assert.doesNotMatch(speech.style("dimitri", speech.prepare("Bonjour")), /Prononciation|Jeu pour/);
});
test("métiers : chacun lit SES données, à l'échelle de la partie, et ne suppose rien", () => {
  const d = { save: { funds: 25000, crew: [{ name: "Jeb", state: "Dead" }], vessels: [{ name: "Sat", type: "Probe", situation: "ORBITING" }] }, atelier: { rss: true, rockets: [{ engine: "Flea", dv: 900, thrust: 160 }], cats: [] } };
  assert.match(roles.facts({ id: "dimitri" }, d), /Flea \(900 m\/s/);
  assert.match(roles.facts({ id: "lea" }, d, { history: [[1, 20000], [2, 25000]] }), /25 000 \$, \+5 000 \$/);
  assert.match(roles.facts({ id: "recX", dept: "Satellites" }, d), /Sat/);
  assert.equal(roles.facts({ id: "dimitri" }, null), "");
  assert.match(roles.scale(d), /140 km/); assert.match(roles.scale({ atelier: { rss: false } }), /3 400/); assert.match(roles.scale(null), /pas encore reçues/);
});

test("hiérarchie initiale : chaque employé actif dépend de la direction, sans cycle", () => {
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "staff.json"), "utf8"));
  const active = seed.people.filter(person => person.status === "active");
  const byId = new Map(active.map(person => [person.id, person]));
  assert.equal(active.length, 14, "quatorze profils initiaux sont actifs");
  assert.ok(byId.has("esteban") && !byId.get("esteban").boss, "Esteban est la racine de l'organigramme");
  function reachesDirector(person, visited = new Set()) {
    if (person.id === "esteban") return !person.boss;
    if (!person.boss || visited.has(person.id)) return false;
    const manager = byId.get(person.boss);
    if (!manager) return false;
    const next = new Set(visited);
    next.add(person.id);
    return reachesDirector(manager, next);
  }
  for (const person of active) {
    assert.ok(reachesDirector(person), person.id + " doit être rattaché à Esteban sans cycle");
  }
});

test("Noémie garde la connaissance du responsable même s'il n'est pas présent dans le bureau", () => {
  const noemie = { id: "noemie", name: "Noémie Carron", role: "Secrétaire personnelle", status: "active" };
  const dimitri = { id: "dimitri", name: "Dimitri Rohan", role: "Chef propulsion", status: "active", boss: "helene" };
  const helene = { id: "helene", name: "Hélène Vasseur", role: "Directrice technique", status: "active", boss: "esteban" };
  const context = { game: "test-hierarchy", people: [noemie, dimitri], all: [noemie, dimitri, helene], cap: 17, man: false };
  assert.match(equipe.inject(context), /Dimitri, Chef propulsion, adjoint de Hélène/);
});

test("recrutement : sans responsable choisi, la nouvelle recrue dépend de la direction", () => {
  const director = { id: "esteban", name: "Esteban (DawteK)", role: "Directeur général", dept: "Direction", status: "active" };
  let saved = null;
  const context = {
    game: "test-hierarchy", people: [director], all: [director], cap: 17,
    man: false, save: fiche => { saved = Object.assign({}, fiche); }
  };
  const result = equipe.run("proposer_embauche", {
    prenom: "Hugo", nom: "Keller", metier: "Technicien essais", proche_de: "aucun",
    domaine: "Instrumentation des bancs d'essai", raison: "Renfort des essais"
  }, context);
  assert.match(result.msg, /sous la responsabilité de Esteban/);
  const proposal = equipe.status();
  assert.ok(proposal && proposal.status === "pending", "une proposition d'embauche est créée");
  assert.equal(proposal.fiche.boss, "esteban");
  assert.ok(equipe.confirm(proposal.id, "bouton").ok, "l'embauche est confirmable");
  assert.equal(saved.boss, "esteban", "le rattachement est persistant dans la fiche enregistrée");
});

test("départ d'un responsable : ses collaborateurs sont réaffectés dans la même écriture", () => {
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "staff.json"), "utf8"));
  const director = seed.people.find(person => person.id === "esteban");
  const manager = seed.people.find(person => person.id === "helene");
  let saved = null;
  const context = {
    game: "test-hierarchy", people: [director, manager], all: seed.people,
    cap: 17, man: false,
    save: changes => { saved = Array.isArray(changes) ? changes : [changes]; return true; }
  };
  const result = equipe.run("proposer_depart", { prenom: "Hélène", raison: "Test de transfert hiérarchique" }, context);
  const proposal = equipe.status();
  assert.ok(proposal && proposal.status === "pending", "une proposition de départ est créée");
  assert.match(proposal.detail, /5 personne\(s\) seront rattachées à Esteban/);
  assert.ok(equipe.confirm(proposal.id, "bouton").ok, "la proposition peut être validée");
  assert.ok(Array.isArray(saved), "les modifications sont enregistrées dans un seul lot");
  const updates = new Map(saved.map(person => [person.id, person]));
  assert.equal(updates.get("helene").status, "fired");
  for (const id of ["dimitri", "clara", "soren", "priya", "marco"]) {
    assert.equal(updates.get(id).boss, "esteban", id + " est réaffecté à la direction");
  }
});

test("le directeur général fondateur ne peut pas être supprimé", () => {
  const seed = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "staff.json"), "utf8"));
  const director = seed.people.find(person => person.id === "esteban");
  const context = { game: "test-hierarchy", people: [director], all: seed.people, cap: 17, man: false, save: () => true };
  const result = equipe.run("proposer_depart", { prenom: "Esteban" }, context);
  assert.match(result.msg, /directeur général fondateur ne peut pas être retiré/);
});

let fake, dir, srv, base, ai = [], calls = [];
const post = async (p, b) => { const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); return r.status === 204 ? 204 : r.json(); };
const say = t => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });
const use = (name, input) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t", name, input }] });
const C = ["noemie", "helene", "dimitri", "rafael"];
const rp = (character, text, more) => post("/api/rp", Object.assign({ character, messages: [{ role: "user", content: text }], company: "C", game: "g", colleagues: C }, more));
before(async () => {
  fake = http.createServer((q, r) => { let b = ""; q.on("data", x => b += x); q.on("end", () => { calls.push(JSON.parse(b)); r.end(JSON.stringify(ai.shift() || say("Bien."))); }); });
  await new Promise(r => fake.listen(0, "127.0.0.1", r));
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
  const port = 20000 + Math.floor(Math.random() * 20000); base = "http://127.0.0.1:" + port;
  srv = spawn(process.execPath, ["server.js"], { cwd: path.join(__dirname, ".."), stdio: "ignore", env: { PATH: process.env.PATH, PORT: port, DTK_DATA_DIR: dir, ANTHROPIC_BASE: "http://127.0.0.1:" + fake.address().port, ANTHROPIC_API_KEY: "a", TTS_PROVIDER: "openai", OPENAI_API_KEY: "o", KSP_MOD_URL: "http://127.0.0.1:1" } });
  for (let i = 0; i < 50; i++) { try { await fetch(base + "/api/status"); return; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
});
after(async () => { srv.kill(); if (srv.exitCode === null && !srv.signalCode) await new Promise(r => srv.once("exit", r)); fake.closeAllConnections(); fake.close(); fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(TEAM_TEST_DATA, { recursive: true, force: true }); });

test("convocation : Dimitri arrive même si l'IA oublie la marque, et elle est prévenue", async () => {
  calls = []; ai = [say("Je l'appelle tout de suite.")];
  const j = await rp("noemie", "Noémie, appelle Dimitri dans mon bureau");
  assert.deepEqual(j.moves, { out: [], in: ["dimitri"] });
  assert.match(calls[0].system, /MAINTENANT, à sa demande, Dimitri arrive/);
  ai = [say("Tout de suite. [entre Clara]")];                      // Clara n'est pas embauchée dans cette partie
  const k = await rp("noemie", "J'ai besoin de quelqu'un pour les étages");
  assert.deepEqual(k.moves.in, []); assert.match(k.reply, /je ne trouve personne/); assert.doesNotMatch(k.reply, /\[/);
});
test("réunion : le parti ne parle plus, sa ligne n'est pas prêtée à un autre ; bureau vide : un prénom suffit", async () => {
  ai = [say("Dimitri : Bien, j'y retourne. [sort]\nNoémie : Au revoir.")];
  const j = await rp("reunion", "Dimitri, vous pouvez y aller", { people: ["noemie", "dimitri", "helene"] });
  assert.deepEqual(j.moves.out, ["dimitri"]); assert.equal(j.reply, "Dimitri : Bien, j'y retourne.");
  ai = [say("Noémie : Oui.\nDimitri : Moi aussi !")];
  assert.equal((await rp("reunion", "On continue", { people: ["noemie", "helene"] })).reply, "Noémie : Oui.");
  const n = calls.length;
  assert.deepEqual((await rp("vide", "Noémie ?")).moves.in, ["noemie"]); assert.equal(calls.length, n);
  ai = [say("Je sors. [sort]")];
  assert.deepEqual((await rp("noemie", "[ALERTE PROACTIVE] fonds bas, tu peux partir")).moves, { out: [], in: [] });
});
test("secrétaire : le carnet est écrit pour de vrai, le rappel sonne une fois, le message est porté", async () => {
  ai = [use("noter", { genre: "note", texte: "Commander des boosters" }), say("C'est noté.")];
  await rp("noemie", "Note de commander des boosters");
  ai = [use("rappeler", { texte: "Briefing", dans_minutes: 0.001 }), say("Entendu.")];
  await rp("noemie", "Rappelle-moi le briefing");
  ai = [use("rappeler", { texte: "Flou" }), say("À quelle heure ?")];
  calls = []; await rp("noemie", "Rappelle-moi un truc");
  assert.match(JSON.stringify(calls[1].messages), /Aucun rappel programmé/); assert.match(calls[0].system, /1\. note : Commander/);
  assert.equal((await (await fetch(base + "/api/carnet?game=g")).json()).items.length, 2);
  await new Promise(r => setTimeout(r, 80));
  assert.equal((await post("/api/carnet/due", { game: "g" })).item.text, "Briefing");
  assert.equal((await post("/api/carnet/due", { game: "g" })).item, null);
  calls = []; ai = [use("transmettre", { prenom: "Dimitri", message: "Le moteur tiendra-t-il ?" }), say("*rit* Il tiendra."), say("Dimitri dit qu'il tiendra.")];
  assert.equal((await rp("noemie", "Demande à Dimitri si le moteur tiendra")).reply, "Dimitri dit qu'il tiendra.");
  assert.match(calls[1].system, /Tu es Dimitri/); assert.match(JSON.stringify(calls[2].messages), /Dimitri a répondu/);
  const h = await (await fetch(base + "/api/rp/history?company=g&character=dimitri")).json();
  assert.equal(h.messages.length, 2);
  ai = [use("noter", { genre: "compte rendu", texte: "Décision : tir demain" }), say("Noémie : C'est noté.")];
  assert.equal((await rp("reunion", "Noémie, notez la décision", { people: ["noemie", "helene"] })).reply, "Noémie : C'est noté.");
});
test("recrue : fiche courte sans « undefined », et une réplique faite d'un seul geste reste muette", async () => {
  await post("/api/staff/rec1?game=g", { status: "active", name: "Hugo Keller", role: "Ingénieur", dept: "Propulsion" });
  calls = []; await rp("rec1", "Bonjour", { colleagues: C.concat("rec1") });
  assert.doesNotMatch(calls[0].system, /undefined|null/); assert.match(calls[0].system, /les moteurs, la poussée/);
  assert.equal(await post("/api/tts", { text: "*hoche la tête*", role: "dimitri" }), 204);
});
