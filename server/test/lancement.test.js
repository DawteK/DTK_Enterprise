"use strict";
// Préparer et lancer KSP depuis l'application : quoi installer, dans quel ordre, et ne rien perdre si CKAN échoue.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const { spawn } = require("child_process");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
process.env.DTK_APP = "1"; process.env.DTK_DATA_DIR = tmp();
const m = require("../modinstall");
const put = (f, t = "") => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const krpc = (root, minor) => put(path.join(root, "GameData/kRPC/kRPC.version"), JSON.stringify({ VERSION: { MAJOR: 0, MINOR: minor, PATCH: 0 } }));
const registry = (root, ...ids) => put(path.join(root, "CKAN/registry.json"), JSON.stringify({ installed_modules: Object.fromEntries(ids.map(i => [i, {}])) }));
const ready = minor => { const r = tmp(); for (const d of ["MechJeb2", "ContractConfigurator"]) fs.mkdirSync(path.join(r, "GameData", d), { recursive: true }); krpc(r, minor); return r; };
const closed = async () => false, exe = async () => "ckan";
// Faux CKAN : note les ordres, et pose les mods si « marche ».
const ckan = (root, works = true) => { const calls = []; return { calls, exec: async (e, a) => { calls.push(a[0] + " " + a.slice(4).filter(x => x[0] !== "-").join(" ")); if (works && a[0] !== "update" && a[0] !== "remove") for (const id of a.slice(4)) if (id === "kRPC") krpc(root, 9); else if (id[0] !== "-") fs.mkdirSync(path.join(root, "GameData", id), { recursive: true }); } }; };

test("KSP neuf : tout est installé en une fois", async () => {
  const root = tmp(), c = ckan(root); fs.mkdirSync(path.join(root, "GameData"));
  assert.deepEqual(m.needs(root).map(n => n.id + ":" + n.todo), ["kRPC:install", "MechJeb2:install", "ContractConfigurator:install"]);
  await m.installMods(root, async () => true, c.exec, exe);
  assert.match(m.job().error, /Ferme KSP/); assert.deepEqual(c.calls, []);
  await m.installMods(root, closed, c.exec, exe);
  assert.deepEqual(c.calls, ["update ", "install kRPC MechJeb2 ContractConfigurator"]);
  assert.deepEqual(m.needs(root), []); assert.equal(m.job().error, "");
});

test("kRPC trop ancien posé par CKAN : l'ancien complément part d'abord", async () => {
  const root = ready(5), c = ckan(root); registry(root, "kRPC", "kRPC-MechJeb");
  await m.installMods(root, closed, c.exec, exe);
  assert.deepEqual(c.calls, ["update ", "remove kRPC-MechJeb", "upgrade kRPC"]);
  assert.deepEqual(m.needs(root), []);
});

test("kRPC posé à la main : mis de côté, et remis si CKAN échoue", async () => {
  const root = ready(5), mine = path.join(root, "GameData/kRPC/mon-fichier.txt"); put(mine, "à moi");
  await m.installMods(root, closed, ckan(root, false).exec, exe);
  assert.match(m.job().error, /mis à jour/); assert.equal(fs.readFileSync(mine, "utf8"), "à moi");
  await m.installMods(root, closed, ckan(root).exec, exe);
  assert.deepEqual(m.krpcVersion(root), [0, 9, 0]);
  const kept = fs.readdirSync(path.join(root, "DTK - anciens mods"), { recursive: true });
  assert.ok(kept.some(f => f.endsWith("mon-fichier.txt")));
});

test("démarrage de kRPC : seuls les deux réglages utiles changent, sans CKAN", async () => {
  const root = ready(9), f = path.join(root, "GameData/kRPC/PluginData/settings.cfg"), c = ckan(root);
  assert.equal(m.krpcOff(root), false);   // pas de fichier : kRPC 0.9 démarre déjà seul
  put(f, "KRPCConfiguration\r\n{\r\n\tautoStartServers = False\r\n\tautoAcceptConnections = false\r\n\tconfirmRemoveClient = False\r\n}\r\n");
  assert.deepEqual(m.needs(root), [{ id: "kRPC", todo: "settings" }]);
  await m.installMods(root, closed, c.exec, exe);
  assert.deepEqual(c.calls, []);
  assert.equal(fs.readFileSync(f, "utf8"), "KRPCConfiguration\r\n{\r\n\tautoStartServers = True\r\n\tautoAcceptConnections = True\r\n\tconfirmRemoveClient = False\r\n}\r\n");
});

test("CKAN déjà ouvert : on le dit et on ne touche à rien", async () => {
  const root = tmp(), c = ckan(root); fs.mkdirSync(path.join(root, "GameData")); put(path.join(root, "CKAN/registry.locked"), String(process.pid));
  await m.installMods(root, closed, c.exec, exe);
  assert.match(m.job().error, /CKAN est ouvert/); assert.deepEqual(c.calls, []);
});

test("KSP et CKAN ne reçoivent aucune clé", () => {
  Object.assign(process.env, { ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "b", ELEVENLABS_API_KEY: "c", DTK_PONT: "d" });
  const e = m.cleanEnv();
  for (const k of ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "ELEVENLABS_API_KEY", "DTK_PONT"]) { assert.ok(!(k in e), k); delete process.env[k]; }
  assert.ok(Object.keys(e).some(k => /^path$/i.test(k)));   // « Path » sous Windows
});

// Le vrai serveur et un faux jeu : bouton, puis ouverture automatique au lancement suivant seulement.
test("lancement : le bouton ouvre KSP, puis DTK l'ouvre tout seul une fois prêt", { skip: process.platform === "win32" }, async () => {
  const root = ready(9), data = tmp(), port = 20000 + Math.floor(Math.random() * 20000), base = "http://localhost:" + port, mark = path.join(root, "ouvert.txt");
  put(path.join(root, "KSP.x86_64"), '#!/bin/sh\necho "$PWD" >> ouvert.txt\nsleep 4\n'); fs.chmodSync(path.join(root, "KSP.x86_64"), 0o755);
  const opened = () => { try { return fs.readFileSync(mark, "utf8").trim().split("\n").length; } catch (e) { return 0; } };
  const until = async f => { for (let i = 0; i < 100; i++) { if (await f()) return; await new Promise(r => setTimeout(r, 100)); } throw new Error("jamais arrivé : " + f); };
  const post = (p, b) => fetch(base + p, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify(b) });
  const game = async () => (await (await fetch(base + "/api/status")).json()).game;
  const run = async (first, f) => {
    const srv = spawn(process.execPath, [path.join(__dirname, "../server.js")], { stdio: "ignore", env: { PATH: process.env.PATH, PORT: port, DTK_APP: "1", DTK_LANCER: first ? "1" : "", DTK_DATA_DIR: data, KSP_MOD_URL: "http://127.0.0.1:1" } });
    try { await until(() => fetch(base).then(() => true, () => false)); await post("/api/ksp/saves", { root, saves: [] }); await f(); }
    finally { srv.kill(); if (srv.exitCode === null && !srv.signalCode) await new Promise(r => srv.once("exit", r)); }
  };
  await run(true, async () => {
    assert.deepEqual((await game()).auto, null);
    await new Promise(r => setTimeout(r, 2500)); assert.equal(opened(), 0);   // jamais sans un premier clic
    await post("/api/ksp/launch", { go: true, auto: true });
    await until(() => opened() === 1);
  });
  await new Promise(r => setTimeout(r, 4500));
  await run(false, async () => { await new Promise(r => setTimeout(r, 2500)); assert.equal(opened(), 1); });   // serveur relancé après une panne
  await run(true, () => until(() => opened() === 2));
});
