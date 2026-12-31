"use strict";
// Reconnaissance des ordres de présence : sorties nominatives et faux positifs KSP.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const presence = require("../presence");

const people = [
  { id: "noemie", name: "Noémie Carron" },
  { id: "rafael", name: "Rafael Costa" },
  { id: "dimitri", name: "Dimitri Rohan" }
];
const here = ["noemie", "rafael", "dimitri"];

test("sortie nominative : vous pouvez sortir", () => {
  const move = presence.intent("Rafael, vous pouvez sortir.", here, people);
  assert.deepEqual(move.out, ["rafael"]);
  assert.deepEqual(move.in, []);
});
test("sortie nominative : tu peux sortir", () => {
  const move = presence.intent("Rafael, tu peux sortir.", here, people);
  assert.deepEqual(move.out, ["rafael"]);
  assert.deepEqual(move.in, []);
});
test("sortie nominative : les autres restent au bureau", () => {
  const move = presence.intent("Rafael, vous pouvez sortir, les autres restent.", here, people);
  assert.deepEqual(move.out, ["rafael"]);
});
test("une sortie différée ou refusée ne déplace personne", () => {
  assert.deepEqual(presence.intent("Rafael, vous pourrez sortir demain.", here, people).out, []);
  assert.deepEqual(presence.intent("Rafael, ne sortez pas.", here, people).out, []);
});
test("sortir une fusée ne fait pas partir un employé", () => {
  assert.deepEqual(presence.intent("Rafael, sortez la fusée du hangar.", here, people).out, []);
});

test("sortie collective : la personne nommée reste, les autres partent", () => {
  const team = [...people, { id: "helene", name: "Hélène Martin" }];
  const present = ["noemie", "dimitri", "helene"];
  const move = presence.intent("Hélène reste, les autres vous pouvez partir.", present, team);
  assert.deepEqual(move.out, ["noemie", "dimitri"]);
  assert.deepEqual(move.in, []);
});
