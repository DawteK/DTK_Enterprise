"use strict";
// Pour l'équipe, l'entreprise est réelle : aucun mot du jeu dans ce que l'IA lit ni dans ce qu'elle dit. Le problème technique, lui, reste affiché.
const test = require("node:test"), { before, after } = test, assert = require("node:assert/strict"), http = require("http"), fs = require("fs"), os = require("os"), path = require("path"), { spawn } = require("child_process");
const im = require("../immersion"), roles = require("../roles"), dialogue = require("../dialogue"), staff = require("../staff.json").people.filter(p => p.id !== "esteban");
const BAD = /(?<![\p{L}\d])(KSP|kRPC|RSS|CKAN|Kerbal Space Program|joueurs?|sauvegardes?|mods?|débloqu\p{L}*|(?:la|cette|notre|votre|sa|autre|de) partie(?! de| du| des| haute| basse)|(?<!en )jeu|(?<!mises? |être |est |sont )en jeu)(?![\p{L}\d])/iu;
const clean = (t, where) => { const m = String(t).match(BAD); assert.ok(!m, where + " : « " + (m && String(t).slice(Math.max(0, m.index - 60), m.index + 60)) + " »"); };
let fake, dir, srv, base, ai = [], calls = [];
const say = t => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });
const use = (name, input) => ({ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t", name, input }] });
const post = async (p, b) => (await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) })).json();
const rp = (character, text, more) => { calls = []; return post("/api/rp", Object.assign({ character, messages: [{ role: "user", content: text }], company: "C", game: "a", director: "Jebediah Kerman" }, more)); };
function toolDescriptions(value, output) {
  output = output || [];
  if (Array.isArray(value)) value.forEach(item => toolDescriptions(item, output));
  else if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      if (key === "description" && typeof item === "string") output.push(item);
      else if (item && typeof item === "object") toolDescriptions(item, output);
    }
  }
  return output;
}
const all = where => calls.forEach(c => {
  clean(c.system, where + ", consignes");
  for (const description of toolDescriptions(c.tools || [])) clean(description, where + ", description d'outil");
});
before(async () => {
  fake = http.createServer((q, r) => { let b = ""; q.on("data", x => b += x); q.on("end", () => { calls.push(JSON.parse(b)); r.end(JSON.stringify(ai.shift() || say("Bien."))); }); });
  await new Promise(r => fake.listen(0, "127.0.0.1", r));
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
  const port = 20000 + Math.floor(Math.random() * 20000); base = "http://127.0.0.1:" + port;
  srv = spawn(process.execPath, ["server.js"], { cwd: path.join(__dirname, ".."), stdio: "ignore", env: { PATH: process.env.PATH, PORT: port, DTK_DATA_DIR: dir, ANTHROPIC_BASE: "http://127.0.0.1:" + fake.address().port, ANTHROPIC_API_KEY: "a", KSP_MOD_URL: "http://127.0.0.1:1" } });
  for (let i = 0; i < 50; i++) { try { await fetch(base + "/api/status"); return; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
});
after(async () => { srv.kill(); if (srv.exitCode === null && !srv.signalCode) await new Promise(r => srv.once("exit", r)); fake.closeAllConnections(); fake.close(); fs.rmSync(dir, { recursive: true, force: true }); });

test("traduction : les mots changent, pas le sens, et le français ordinaire reste intact", () => {
  assert.equal(im.rp("Je ne vois pas ce parachute dans les pièces débloquées de notre partie."), "Je ne vois pas ce parachute dans les pièces homologuées de notre entreprise.");
  assert.equal(im.rp("Impossible d'écrire dans KSP : mod KSP non détecté."), "Impossible d'écrire au centre spatial : plus de liaison avec le centre spatial.");
  assert.match(im.rp("KSP n'a pas confirmé. À vérifier dans le jeu (fonds) avant de recommencer."), /^Le centre spatial n'a pas confirmé\. À vérifier/);
  assert.match(im.rp("absent du dernier inventaire, qui peut être en retard"), /^absent du dernier inventaire/);
  for (const t of ["La partie haute de la fusée est lourde.", "Elle est partie.", "Une grande partie du carburant.", "Des vies sont en jeu.", "Faire partie de l'équipe.", "La banque va débloquer des fonds.", "Kerbal X, 38 pièces."]) assert.equal(im.rp(t), t);
});
test("tout ce que le pont et le mod peuvent écrire ressort sans un mot du jeu", () => {
  const root = path.join(__dirname, "../..");
  for (const f of ["ksp-bridge/etude.py", "ksp-bridge/plans.py", "ksp-bridge/quests.py", "ksp-bridge/save.py", "ksp-bridge/live.py", "ksp-bridge/craft.py", "ksp-bridge/reglages.py", "ksp-bridge/mechjeb.py", "server/mod.js", "server/plans.js", "server/fly.js", "server/registre.js", "mod/src/DTKEnterprise.cs"])
    for (const m of fs.readFileSync(path.join(root, f), "utf8").replace(/"""[\s\S]*?"""/g, "").matchAll(/"((?:[^"\\\n]|\\.)*)"/g)) if (/\p{L}+ /u.test(m[1])) clean(im.rp(m[1]), f);
});
test("chacun, à chaque échelle, lit des consignes sans jeu, écrites ainsi dès la source", async () => {
  for (const t of [dialogue.STAGE, dialogue.DEEP, dialogue.RULES, roles.scale({ atelier: { rss: true } }), roles.scale({ atelier: { rss: false } }), roles.scale(null)]) clean(t, "règles");
  const atelier = { total: 1, source: "jeu", rss: true, cats: [["Parachutes", 1]], names: { Parachutes: ["Parachute Mk16"] }, rockets: [{ engine: "RT-5", dv: 900, thrust: 160, locked: true }] };
  for (const data of [null, { atelier, save: { funds: 5, vessels: [], crew: [{ name: "Jebediah Kerman", trait: "Pilot", state: "Available" }] }, live: { available: false }, quests: [{ title: "Lancer", state: "offered" }] }]) {
    if (data) await post("/api/ksp", { summary: "CONTRAT VALIDÉ DANS KSP : Lancer. Contrats de la carrière KSP acceptés : « Lancer ». Missions DTK proposées", data });
    for (const p of staff) { clean(roles.inject(p, data, staff, {}), p.id); await rp(p.id, "Quel parachute prendre ?"); all(p.id); }
    await rp("reunion", "Vos avis ?", { people: ["noemie", "helene", "marco"] }); all("réunion");
  }
  await rp("rafael", "Bonjour"); assert.match(calls[0].system, /parachutes en stock : Parachute Mk16/);
});
test("sa réplique et ses vieilles paroles sont relues ; celles du directeur restent les siennes", async () => {
  ai = [say("Cette pièce n'est pas débloquée dans notre partie.")];
  const j = await rp("helene", "", { messages: [{ role: "user", content: "Mon KSP" }, { role: "assistant", content: "Ouvrez votre sauvegarde." }, { role: "user", content: "Et dans le jeu ?" }] });
  assert.equal(j.reply, "Cette pièce n'est pas homologuée dans notre entreprise.");
  clean(calls[0].messages[1].content, "mémoire"); assert.equal(calls[0].messages[2].content, "Et dans le jeu ?");
});
test("une panne se dit avec ses mots, et sa vraie cause s'affiche", async () => {
  ai = [use("propose_compte", { kind: "funds", delta: 5, reason: "x" }), say("Je n'ai plus la liaison.")];
  const j = await rp("noemie", "Ajoute 5"), told = calls[1].messages.at(-1).content[0].content;
  clean(told, "résultat"); assert.match(told, /Impossible.*plus de liaison avec le centre spatial/);
  assert.match(j.actions.find(a => a.name === "souci").input.texte, /KSP/);
  ai = [use("transmettre", { prenom: "Hélène", message: "Ça va ?" }), use("simuler_fusee", {}), say("Le jeu est fermé."), say("Voilà.")];
  await rp("noemie", "Demande à Hélène"); all("collègue absent"); assert.match(JSON.stringify(calls[3].messages.at(-1)), /centre spatial est fermé/);
});
test("HRP : hors du rôle, elle parle du jeu et donne l'état technique ; au message suivant, c'est fini", async () => {
  ai = [say("Ta partie n'est pas reliée à KSP.")];
  assert.equal((await rp("noemie", "HRP : pourquoi ça ne marche pas ?")).reply, "Ta partie n'est pas reliée à KSP.");
  assert.match(calls[0].system, /HORS RÔLE[^\]]*Kerbal Space Program[^\]]*mod KSP non détecté/);
  await rp("noemie", "Merci"); assert.doesNotMatch(calls[0].system, /HORS RÔLE/);
});
