"use strict";
// Connexions difficiles : ce qui arrive quand KSP occupe l'ordinateur ou que le réseau vacille.
const { test, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http"), net = require("node:net");
const reseau = require("../reseau");
const open = []; const listen = s => new Promise(r => s.listen(0, "127.0.0.1", () => { open.push(s); r("http://127.0.0.1:" + s.address().port); }));
after(() => open.forEach(s => { if (s.closeAllConnections) s.closeAllConnections(); s.close(); }));

test("un serveur occupé plus longtemps que le délai de Node ne casse pas la connexion", async () => {
  const url = await listen(http.createServer((q, r) => r.end("ok")));
  const p = reseau.call(url, { body: "x" });
  setImmediate(() => { const end = Date.now() + 700; while (Date.now() < end); });
  assert.equal((await p).text(), "ok");
});
test("une connexion coupée est refaite toute seule, et le rapport le sait", async () => {
  let n = 0, told = ""; reseau.onTrouble(t => { told = t; });
  const url = await listen(http.createServer((q, r) => { if (n++ < 1) return q.socket.destroy(); let b = ""; q.on("data", d => b += d); q.on("end", () => r.end(b)); }));
  assert.equal((await reseau.call(url, { body: "son" })).text(), "son");
  assert.match(told, /2e essai \(ECONNRESET\)/); reseau.onTrouble(() => {});
});
test("panne complète : phrase claire pour le joueur, vraie cause à part", async () => {
  const s = net.createServer(), url = await listen(s); await new Promise(r => s.close(r));
  await assert.rejects(reseau.call(url, { body: "x" }), e => /^Impossible de joindre/.test(e.message) && e.network && /ECONNREFUSED.*ECONNREFUSED.*ECONNREFUSED/.test(e.detail));
});
test("une demande arrivée mais sans réponse n'est pas refaite", async () => {
  let n = 0; const url = await listen(http.createServer(() => { n++; }));
  await assert.rejects(reseau.call(url, { body: "x", timeout: 300 }), /trop de temps/); assert.equal(n, 1);
});
test("la connexion est gardée ouverte, et refaite si elle a été fermée entre-temps", async () => {
  const ports = new Set(), s = http.createServer((q, r) => { ports.add(q.socket.remotePort); q.resume(); q.on("end", () => r.end("ok")); }), url = await listen(s);
  for (let i = 0; i < 3; i++) assert.equal((await reseau.call(url, { body: "x" })).ok, true);
  assert.equal(ports.size, 1);
  s.closeAllConnections(); assert.equal((await reseau.call(url, { body: "x" })).ok, true);
});
