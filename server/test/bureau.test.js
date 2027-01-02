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
  assert.match(meeting.inject(t[1], t, false, []), /avec Louise \(/);
});
test("réunion : chacun ne parle qu'en son nom, et peut n'avoir rien à ajouter", () => {
  const t = meeting.pick(people, ["noemie", "helene"], {});
  const own = (x, i) => meeting.own(x, t[i], people);
  assert.equal(own("**Hélène** : Non.\n\nMême pas en rêve : jamais.\nNoémie Carron: D'accord.\nMoi aussi.", 1), "Hélène : Non. Même pas en rêve : jamais.");
  assert.equal(own("Bonjour", 0), "Noémie : Bonjour"); assert.equal(own("[rien]", 0), ""); assert.equal(own("Rien ne presse.", 0), "Noémie : Rien ne presse.");
});
test("réunion : ne parlent que ceux qui ont quelque chose à dire", () => {
  const team = [["noemie", "Noémie"], ["dimitri", "Dimitri"], ["lea", "Léa"], ["ingrid", "Ingrid"]].map(([id, name]) => ({ id, name }));
  const who = (text, c) => meeting.choose(text, team, Object.assign({ out: [], in: [], deep: false, last: "", waiting: "" }, c));
  assert.deepEqual(who("Bonjour"), ["noemie"]); assert.deepEqual(who("D'accord", { last: "lea" }), ["lea"]); assert.deepEqual(who("Bonjour à tous"), ["noemie", "dimitri", "lea", "ingrid"]);
  assert.deepEqual(who("Léa, ça va ?"), ["lea"]); assert.deepEqual(who("Ça va coûter cher ?"), ["lea"]); assert.deepEqual(who("Mets 5000 de fonds"), ["noemie"]);
  assert.deepEqual(who("Quel moteur choisir ?", { deep: true }), ["dimitri", "ingrid"]); assert.deepEqual(who("Oui", { last: "lea", waiting: "noemie" }), ["noemie"]);
  assert.deepEqual(who("Vous pouvez sortir Léa", { out: ["lea"] }), ["lea"]);
});
test("réunion : chacun entend les autres et se souvient de ses propres mots", () => {
  const v = meeting.view([{ role: "user", content: "Alors ?" }, { role: "assistant", content: "Noémie : Oui.\nHélène : Non." }], { name: "Hélène Vasseur" });
  assert.deepEqual(v, [{ role: "user", content: "Directeur : Alors ?\nNoémie : Oui." }, { role: "assistant", content: "Non." }, { role: "user", content: "[À toi, Hélène.]" }]);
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
