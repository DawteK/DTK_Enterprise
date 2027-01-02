"use strict";
// Une sauvegarde KSP = une partie DTK (js/games.js), sans navigateur.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");

function games(list) {
  const mem = { dtk_games: JSON.stringify({ v: 5, deleted: {}, games: Object.fromEntries(list.map(g => [g.id, g])) }) };
  const window = {}, localStorage = { getItem: k => mem[k] || null, setItem: (k, v) => { mem[k] = v; } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../../js/games.js"), "utf8"), { window, localStorage, setTimeout, clearTimeout });
  return window.DTK_GAMES;
}
const save = (name, at, o) => ({ name, title: name + " (CAREER)", mode: "CAREER", at, born: at * 1e4, ...o });
const ksp = (saves, current) => ({ bridge: true, saves, current });
const look = p => JSON.parse(JSON.stringify({ rows: p.rows.map(r => r.save.name + ":" + (r.game ? r.game.id : "-")), loose: p.loose.map(l => l.game.id + (l.renamed ? ">" + l.renamed.name : "")) })); // objets nés dans un autre contexte

test("la partie actuelle est reliée à la sauvegarde suivie jusque-là, une seule fois", () => {
  const G = games([{ id: "a", mem: "DTK", ksp: "", updated: 9 }, { id: "b", mem: "b", ksp: "", updated: 5 }]);
  const k = ksp([save("RP", 1), save("Test", 2)], "RP");
  for (let i = 0; i < 2; i++) assert.deepEqual(look(G.pair(k)), { rows: ["RP:a", "Test:-"], loose: ["b"] });
  const a = G.list()[0]; assert.equal(a.id, "a"); assert.equal(a.mem, "DTK"); assert.equal(a.auto, true);
});
test("une sauvegarde masquée n'est jamais reliée toute seule", () => {
  const G = games([{ id: "a", ksp: "", updated: 9 }]); G.hide("s:RP", true);
  assert.deepEqual(look(G.pair(ksp([save("RP", 1)], "RP"))), { rows: ["RP:-"], loose: ["a"] });
});
test("deux parties sur la même sauvegarde : la dernière jouée la garde", () => {
  const G = games([{ id: "a", ksp: "RP", updated: 1 }, { id: "b", ksp: "RP", updated: 2 }]);
  assert.deepEqual(look(G.pair(ksp([save("RP", 1)]))), { rows: ["RP:b"], loose: ["a"] });
});
test("renommée, supprimée, recréée, et pont arrêté", () => {
  const G = games([{ id: "a", ksp: "RP", updated: 1 }]);
  G.pair(ksp([save("RP", 1), save("X", 2)]));
  assert.deepEqual(look(G.pair(ksp([save("RP bis", 1, { title: "RP (CAREER)" }), save("X", 2)]))).loose, ["a>RP bis"]);
  assert.deepEqual(look(G.pair(ksp([save("X", 2)]))), { rows: ["X:-"], loose: ["a"] });
  assert.equal(G.pair(ksp([save("RP", 1, { born: 99e6 }), save("X", 2)])).rows[0].reborn, true);
  assert.deepEqual(look(G.pair({ bridge: false, saves: [] })), { rows: [], loose: ["a"] });
  assert.equal(G.list()[0].ksp, "RP");
});
test("original et copie disparus ensemble : aucune des deux n'est proposée à la place de l'autre", () => {
  const G = games([{ id: "a", ksp: "RP", kspTitle: "RP (CAREER)", updated: 1 }, { id: "b", ksp: "Copie", kspTitle: "RP (CAREER)", updated: 2 }]);
  assert.deepEqual(look(G.pair(ksp([save("Pro", 1, { title: "RP (CAREER)" })]))).loose, ["b", "a"]);
});
