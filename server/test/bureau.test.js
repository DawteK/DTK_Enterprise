"use strict";
// Bureau vivant : réunion à plusieurs et historique des fonds.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), os = require("node:os"), path = require("node:path");
const meeting = require("../meeting");
const people = [{ id: "noemie", name: "Noémie Carron" }, { id: "helene", name: "Hélène Vasseur", role: "CTO" }, { id: "viktor", name: "Viktor L", status: "fired" }, { id: "k", name: "Jeb", kerbal: true }];

test("réunion : seuls les employés en poste sont invités, une fois chacun", () => {
  const t = meeting.pick(people, ["noemie", "helene", "helene", "viktor", "k", "x"], { secretaryName: "Louise Petit" });
  assert.deepEqual(t.map(p => p.name), ["Louise Petit", "Hélène Vasseur"]);
  assert.deepEqual(meeting.pick(people, "noemie", {}), []);
  assert.match(meeting.system(t, {}), /- Louise \(Louise Petit\)/);
});
test("réunion : chaque ligne gardée porte le prénom d'une personne présente", () => {
  const t = meeting.pick(people, ["noemie", "helene"], {});
  assert.equal(meeting.clean("**Hélène** : Non.\n\nMême pas en rêve : jamais.\nNoémie Carron: D'accord.", t), "Hélène : Non. Même pas en rêve : jamais.\nNoémie : D'accord.");
  assert.equal(meeting.clean("Bonjour", t), "Noémie : Bonjour");
});
test("historique : un point par changement, par partie, sans inventer de fonds en mode Science", () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
  fs.copyFileSync(path.join(__dirname, "../store.js"), path.join(d, "store.js"));
  fs.copyFileSync(path.join(__dirname, "../paths.js"), path.join(d, "paths.js"));
  const s = require(path.join(d, "store.js"));
  assert.equal(s.addPoint("a", { funds: 100.4, science: 0, reputation: 0 }, 1), true);
  assert.equal(s.addPoint("a", { funds: 100, science: 0, reputation: 0 }, 2), false);
  assert.equal(s.addPoint("b", { science: 5 }, 3), true);
  assert.equal(s.addPoint("b", {}, 4), false);
  assert.equal(s.addPoint("", { funds: 1 }, 5), false);
  assert.deepEqual(s.getHistory("a"), [[1, 100, 0, 0]]);
  assert.deepEqual(s.getHistory("b"), [[3, null, 5, null]]);
  fs.rmSync(d, { recursive: true });
});
