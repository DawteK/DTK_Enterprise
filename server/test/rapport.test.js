"use strict";
// Rapport de dépannage : utile, sans rien de privé, et envoyé seulement si on l'a demandé.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const { execFileSync, spawn } = require("node:child_process");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-rap-")), ksp = path.join(dir, "Mes jeux", "Kerbal Space Program"), depot = path.join(dir, "depot.git");
const KEY = "cle-secrete-" + "z".repeat(20), PONT = "mot-de-passe-du-pont";
const put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const port = 20000 + Math.floor(Math.random() * 20000), base = "http://127.0.0.1:" + port;
const post = async (p, b) => (await fetch(base + p, { method: "POST", headers: { "content-type": "application/json", origin: base, "x-dtk-pont": PONT }, body: JSON.stringify(b) })).json();
const get = async p => (await fetch(base + p)).json();
let srv;

before(async () => {
  put(path.join(ksp, "GameData/DTKEnterprise/DTKEnterprise.dll"), ""); put(path.join(ksp, "readme.txt"), "Version 1.12.5\n");
  put(path.join(ksp, "KSP.log"), "[LOG 12:00:00.000] tout va bien\n[ERR 12:00:01.000] ContractConfigurator: DTK_sub1 invalide\n[WRN 12:00:01.000] CONTRACT_GROUP 'DTKEnterprise': highly recommended\n[WRN 12:00:02.000] ContractConfigurator.IsNotVesselFactory: CONTRACT_TYPE 'DTK_megaconst': unexpected attribute 'vessel' found, ignored.\n");
  put(path.join(ksp, "GameData/kRPC/kRPC.version"), JSON.stringify({ VERSION: { MAJOR: 0, MINOR: 9, PATCH: 0 } }));
  put(path.join(dir, "donnees/journaux/pont.log"), "[12:00:00] → envoyé : échoué Projet Secret\nerreur: délai dépassé dans C:\\Users\\Jean Dupont\\jeu\\a.py\n");
  srv = spawn(process.execPath, ["server.js"], { cwd: path.join(__dirname, ".."), stdio: "ignore", env: { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot || "", PORT: port, DTK_DATA_DIR: path.join(dir, "donnees"), DTK_PONT: PONT, DTK_RAPPORT_GIT: depot, ANTHROPIC_API_KEY: KEY, ANTHROPIC_BASE: "http://127.0.0.1:1", KSP_MOD_URL: "http://127.0.0.1:1" } });
  for (let i = 0; i < 80; i++) { try { await get("/api/usage"); return; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
});
after(async () => { srv.kill(); if (srv.exitCode === null && !srv.signalCode) await new Promise(r => srv.once("exit", r)); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); });

test("le rapport dit l'état et les erreurs, sans rien de privé", async () => {
  await post("/api/ksp/saves", { root: ksp, saves: [{ name: "Projet Secret", title: "Projet Secret (CAREER)", at: 1 }, { name: "DTK", title: "DTK (CAREER)", at: 1 }, { name: "Micro", title: "Micro (CAREER)", at: 1 }] });
  await post("/api/game/enter", { save: "Projet Secret", game: "g" });
  await post("/api/ksp", { summary: "x", data: { save_name: "Projet Secret", save: { contracts: [{ id: "sub1", state: "Completed" }] }, live: { available: false, reason: "kRPC fermé" } } });
  await post("/api/rapport/page", { micro: "détecté, autorisation refusée", erreur: "clé " + KEY + " jean.dupont@exemple.ch sk-proj-abcdef Projet Secret" });
  await post("/api/rp", { character: "noemie", messages: [{ role: "user", content: "phrase confidentielle" }] });
  const { text, envoi } = await get("/api/rapport");
  for (const r of [/^# Rapport DTK Enterprise/, /DTK : \d+\.\d+\.\d+/, /^- Micro : /m, /kRPC 0\.9\.0, MechJeb2 non/, /version 1\.12\.5/, /1 réussie/, /kRPC fermé/, /autorisation refusée/, /Claude : 502/, /Claude : en erreur/, /pont : erreur: délai dépassé/, /KSP\.log : .*DTK_sub1 invalide/]) assert.match(text, r);
  for (const x of [KEY, PONT, "dupont", "sk-proj", "Projet Secret", "confidentielle", "Mes jeux", "recommended", os.homedir()]) assert.ok(!text.toLowerCase().includes(x.toLowerCase()), "privé : " + x);
  assert.equal(envoi.on, false);
});

test("envoi : rien sans accord, une raison claire en cas d'échec, puis le rapport arrive", async () => {
  assert.ok(!fs.existsSync(path.join(dir, "donnees/rapports-git")));
  let s = await post("/api/rapport/envoi", { on: true });
  assert.equal(s.on, false); assert.ok(s.error);
  execFileSync("git", ["init", "-q", "--bare", depot]);
  s = await post("/api/rapport/envoi", { on: true });
  assert.deepEqual([s.on, s.error], [true, ""]);
  const seen = () => execFileSync("git", ["--git-dir", depot, "show", "pc-" + s.id + ":rapport.md"], { encoding: "utf8" });
  assert.match(seen(), /^# Rapport DTK/); assert.ok(!seen().includes(KEY));
  assert.match(execFileSync("git", ["--git-dir", depot, "log", "-1", "--format=%an %ae", "pc-" + s.id], { encoding: "utf8" }), /^DTK dtk@localhost/);
  assert.equal((await post("/api/rapport/envoi", { on: false })).on, false);
});
