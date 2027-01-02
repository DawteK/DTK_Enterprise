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
  assert.match(told, /a répondu au 2e essai \(ECONNRESET\)/); reseau.onTrouble(() => {});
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

// Fausse connexion : s'ouvre au bout de ms, ou jamais.
const { EventEmitter } = require("node:events");
const fausse = ms => { const s = new EventEmitter(); s.destroy = () => { s.dead = true; clearTimeout(s.t); }; if (ms != null) s.t = setTimeout(() => { s.emit("lookup"); s.emit("connect"); s.emit("secureConnect"); }, ms); return s; };
test("une connexion muette n'attend pas : la suivante part en parallèle et gagne", async () => {
  let told = ""; reseau.onTrouble(t => { told = t; });
  const made = [], t0 = Date.now();
  const s = await new Promise((ok, ko) => reseau.race({ host: "api.openai.com" }, () => { made.push(fausse(made.length ? 400 : null)); return made.at(-1); }, true, (e, s) => e ? ko(e) : ok(s)));
  assert.equal(s, made[1]); assert.ok(made[0].dead && !s.dead); assert.ok(Date.now() - t0 < 2500);
  assert.match(told, /^OpenAI : connexion ouverte en .* \(adresse, ouverte\)$/); reseau.onTrouble(() => {});
});
test("une connexion lente mais bonne n'est pas abandonnée", async () => {
  const made = []; const s = await new Promise((ok, ko) => reseau.race({ host: "api.openai.com" }, () => { made.push(fausse(made.length ? null : 1800)); return made.at(-1); }, true, (e, s) => e ? ko(e) : ok(s)));
  assert.equal(s, made[0]);
});
test("les connexions préparées servent aux demandes suivantes", async () => {
  const ports = new Set(); let heads = 0, posts = 0;
  const url = await listen(http.createServer((q, r) => { ports.add(q.socket.remotePort); q.method === "GET" ? heads++ : posts++; q.resume(); q.on("end", () => r.end()); }));
  reseau.keep([{ url, n: 3 }]); for (let i = 0; i < 50 && heads < 3; i++) await new Promise(r => setTimeout(r, 20)); await new Promise(r => setTimeout(r, 50));
  reseau.keep([{ url, n: 3 }]);
  await Promise.all([1, 2, 3].map(() => reseau.call(url, { body: "x" })));
  assert.deepEqual([ports.size, heads, posts], [3, 3, 3]);
});
