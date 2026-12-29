"use strict";
// Application Windows : reprise des parties, pose du mod, reprise de l'ancien dossier.
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const reprise = require("../reprise");
const { sync } = require("../modinstall");
const ancienne = require("../../app/ancienne");
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
const put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };

test("reprise : refusée tant que l'application ne l'a pas demandée, puis rendue une seule fois", () => {
  const data = { dtk_games: "{}", autre: "x", dtk_n: 3 };
  assert.deepEqual(reprise.receive({ data }), { ok: false });
  reprise.arm();
  assert.equal(reprise.receive({ data: { dtk_voice: "1" } }).empty, true);
  assert.equal(reprise.state().empty, true);
  assert.equal(reprise.receive({ data }).ok, true);
  assert.deepEqual(reprise.take(), { dtk_games: "{}" });
  assert.equal(reprise.take(), null);
  assert.equal(reprise.receive({ data }).ok, false);
});

test("mod : attend la fermeture de KSP, se pose, puis ne réécrit rien", async () => {
  const root = tmp(), src = tmp(), dll = path.join(root, "GameData/DTKEnterprise/DTKEnterprise.dll");
  put(path.join(src, "mod/DTKEnterprise.dll"), "v2"); put(path.join(src, "mod/DTKEnterprise.version"), "{}"); put(path.join(src, "contrats/DTKEnterprise.cfg"), "c");
  put(dll, "v1");
  assert.match(await sync(root, src, async () => true), /Ferme KSP/);
  assert.match(await sync(root, src, async () => null), /Ferme KSP/);   // on ne sait pas : on n'écrit pas
  assert.equal(fs.readFileSync(dll, "utf8"), "v1");
  assert.equal(await sync(root, src, async () => false), "copié");
  assert.equal(fs.readFileSync(dll, "utf8"), "v2");
  assert.ok(fs.existsSync(path.join(root, "GameData/DTKContracts/DTKEnterprise.cfg")));
  assert.equal(await sync(root, src, async () => { throw new Error("inutile"); }), "");
  assert.equal(await sync(tmp(), src, async () => false), "");          // pas un dossier KSP
});

test("ancien dossier : le dernier utilisé d'abord, copié sans y toucher ni écraser", async () => {
  const d = tmp(), mk = n => { put(path.join(d, n, "server/server.js"), ""); put(path.join(d, n, "ksp-bridge/bridge.py"), ""); return path.join(d, n); };
  mk("jamais"); const vieux = mk("a/DTK_Enterprise"), bon = mk("a/DTK_Enterprise/DTK_Enterprise");
  put(path.join(vieux, "server/.env"), "OLD"); fs.utimesSync(path.join(vieux, "server/.env"), 1, 1);
  put(path.join(bon, "server/.env"), "CLE"); put(path.join(bon, "server/dtk.db"), "db"); put(path.join(bon, "ksp-bridge/dtk_progress_x.json"), "{}");
  assert.deepEqual(await ancienne.find([d]), [bon, vieux]);
  const to = tmp(); put(path.join(to, "dtk.db"), "déjà là");
  assert.deepEqual(ancienne.copy(bon, to).sort(), [".env", "dtk_progress_x.json"]);
  assert.equal(fs.readFileSync(path.join(to, "dtk.db"), "utf8"), "déjà là");
  assert.equal(fs.readFileSync(path.join(bon, "server/.env"), "utf8"), "CLE");
});

test("moments : l'équipe se souvient d'un événement après l'envoi suivant, puis l'oublie", () => {
  const m = require("../moments");
  m.clear();
  m.add("DIRECTEUR DE VOL — Kerbal 1 a atteint l'orbite.  Programme : fonds 10.", 1000);
  m.add("Programme : fonds 10.", 7000);
  m.add("CONTRAT VALIDÉ DANS KSP : « Premier vol » est réussi.", 8000);
  assert.match(m.inject(130000), /il y a 2 min, Kerbal 1 a atteint l'orbite\. il y a 2 min, CONTRAT VALIDÉ/);
  assert.doesNotMatch(m.inject(130000), /fonds 10/);
  assert.equal(m.inject(16 * 60000), "");
});
