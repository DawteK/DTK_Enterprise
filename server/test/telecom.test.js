"use strict";
const test = require("node:test"), assert = require("node:assert");
const telecom = require("../telecom"), roles = require("../roles"), immersion = require("../immersion");
const sat = o => Object.assign({ name: "Relais 1", situation: "orbiting", body: "Earth", home: true, link: true, via: [], relay: "HG-5", folded: false, read: true, lat: 0, lon: 0, angle: 70, serves: true }, o);
const net = (craft, cells, o) => Object.assign({ source: "jeu", on: true, earth: true, craft, cover: 40, day: { avg: 50, cells: cells || Array(648).fill(0) }, ready: [], stock: true }, o);

test("sans satellite : aucun abonné, et un premier pas adapté aux pièces", () => {
  const v = telecom.view(net([]));
  assert.equal(v.clients, 0); assert.equal(v.linked, 0); assert.match(v.next, /recherche/);
  assert.match(telecom.view(net([], null, { ready: ["HG-5"] })).next, /« HG-5 », déjà disponible/);
  assert.match(telecom.view(net([sat({ relay: null, serves: undefined })])).next, /ne relaie pas/);
  assert.match(telecom.view(net([sat({ folded: true, serves: undefined })])).next, /repliée/);
  assert.equal(telecom.view(undefined), null);
});
test("les abonnés suivent la couverture, l'internet demande presque tout le temps", () => {
  const half = telecom.view(net([sat()], Array(648).fill(50))), full = telecom.view(net([sat()], Array(648).fill(100)));
  assert.ok(half.clients > 0 && Math.abs(full.clients - 2 * half.clients) < 12);
  assert.ok(half.towns.every(t => t.service === "Téléphone") && full.towns.every(t => t.service === "Internet"));
  assert.equal(full.towns[0].name, "Port-Selve");
});
test("le trou annoncé est celui du calcul", () => {
  const cells = i => Array.from({ length: 648 }, (_, k) => i(Math.floor(k / 36)));
  assert.match(telecom.view(net([sat()], cells(r => r < 3 ? 0 : 90))).next, /pôle nord/);
  assert.match(telecom.view(net([sat()], cells(r => r > 14 ? 0 : 90))).next, /pôle sud/);
  assert.match(telecom.view(net([sat()], cells(r => r < 3 || r > 14 ? 0 : 90))).next, /deux pôles/);
  assert.match(telecom.view(net([sat({ link: false, serves: false })])).next, /sans liaison/);
});
test("la secrétaire et Priya connaissent le réseau, avec leurs mots", () => {
  const n = net([sat(), sat({ name: "Sonde", relay: null, serves: undefined, via: ["Relais 1"] }), sat({ name: "Loin", link: false, serves: undefined })], Array(648).fill(50)), d = { network: n, telecom: telecom.view(n) };
  for (const id of ["noemie", "priya"]) {
    const t = roles.facts({ id }, d);
    assert.match(t, /« Sonde » en passant par Relais 1/); assert.match(t, /sans liaison : « Loin »/); assert.match(t, /sans aucun effet sur la caisse/);
    assert.equal(immersion.rp(t), t);
  }
  assert.equal(telecom.line({}), "");
});
