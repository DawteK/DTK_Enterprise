"use strict";
/*
 Les appels vers Claude et OpenAI, faits pour tenir pendant que KSP occupe l'ordinateur et le réseau.

 - L'adresse d'un service est gardée en mémoire : la redemander à Windows à chaque connexion peut prendre des secondes.
 - Si une connexion tarde, une autre part en parallèle, sans abandonner la première : la plus rapide gagne.
 - Les connexions restent ouvertes pendant la conversation et un peu après.
*/
const http = require("http"), https = require("https"), net = require("net"), dns = require("dns");
dns.setDefaultResultOrder("ipv4first");
net.setDefaultAutoSelectFamilyAttemptTimeout(1500); // 250 ms par défaut : trop court sur un PC chargé
const NAMES = [[/openai/i, "OpenAI"], [/anthropic/i, "Claude"], [/elevenlabs/i, "ElevenLabs"]];
const nameOf = host => (NAMES.find(n => n[0].test(host)) || [0, "le service"])[1];

// ---- Adresses. Remplace dns.lookup pour que les WebSocket de la voix en profitent aussi. ----
const FRESH = 5 * 60000, systemLookup = dns.lookup, known = new Map(); // nom -> { list, at, wait }
function ask(host) {
  const k = known.get(host) || {}; known.set(host, k);
  if (!k.wait) k.wait = new Promise((ok, ko) => systemLookup(host, { all: true }, (e, list) => { k.wait = null; if (e) return ko(e); k.list = list; k.at = Date.now(); ok(list); }));
  return k.wait;
}
dns.lookup = function (host, opts, cb) {
  if (typeof opts === "function") { cb = opts; opts = {}; }
  if (!NAMES.some(n => n[0].test(host))) return systemLookup(host, opts, cb);
  const o = typeof opts === "number" ? { family: opts } : opts || {}, family = o.family === "IPv4" ? 4 : o.family === "IPv6" ? 6 : o.family || 0;
  const give = list => {
    const l = list.filter(x => !family || x.family === family);
    if (!l.length) return cb(Object.assign(new Error("adresse introuvable : " + host), { code: "ENOTFOUND" }));
    o.all ? cb(null, l) : cb(null, l[0].address, l[0].family);
  };
  const k = known.get(host);
  // Une adresse un peu ancienne sert tout de suite ; la nouvelle se cherche derrière.
  if (k && k.list) { if (Date.now() - k.at > FRESH) ask(host).catch(() => {}); return process.nextTick(give, k.list); }
  ask(host).then(give, cb);
};

// ---- Connexions ----
const IDLE = 110000, LIMIT = 12000;
const STARTS = [{ at: 0, family: 4 }, { at: 1200 }, { at: 3000, family: 4 }, { at: 6000, family: 4 }]; // départ de chaque essai
let tell = () => {}; // le rapport note les connexions difficiles, même rattrapées
const opened = {};   // service -> dernières durées d'ouverture, pour le rapport
function race(options, connect, secure, done) {
  const t0 = Date.now(), tries = [], timers = []; let over = false, failed = 0;
  // Où chaque essai s'est arrêté : adresse, connexion ou chiffrement.
  const where = () => tries.map(x => x.step + (x.code ? " " + x.code : "")).join(", ");
  const end = (err, sock) => {
    if (over) return; over = true; timers.forEach(clearTimeout);
    tries.forEach(x => { if (x.s !== sock) { x.s.on("error", () => {}); x.s.destroy(); } });
    const ms = Date.now() - t0, name = nameOf(options.host);
    if (err) return done(Object.assign(err, { where: where() }));
    opened[name] = (opened[name] || []).concat(ms).slice(-20);
    if (ms > 1500) tell(name + " : connexion ouverte en " + (ms < 3000 ? "1,5 à 3" : ms < 6000 ? "3 à 6" : "plus de 6") + " s (" + where() + ")");
    done(null, sock);
  };
  const go = t => {
    if (over) return;
    const x = { step: net.isIP(options.host) || options.host === "localhost" ? "connexion" : "adresse" }; tries.push(x);
    const s = x.s = connect(Object.assign({}, options, t.family ? { family: t.family } : {}));
    s.once("lookup", () => { x.step = "connexion"; });
    s.once("connect", () => { x.step = secure ? "chiffrement" : "ouverte"; if (!secure) end(null, s); });
    if (secure) s.once("secureConnect", () => { x.step = "ouverte"; end(null, s); });
    s.once("error", e => {
      if (over) return; x.code = codeOf(e); failed++;
      if (failed === STARTS.length) end(e); else if (failed === tries.length) next(); // refus immédiat : inutile d'attendre l'heure de l'essai suivant
    });
  };
  let n = 0;
  const next = () => { if (n < STARTS.length) go(STARTS[n++]); };
  next();
  STARTS.slice(1).forEach((t, i) => timers.push(setTimeout(() => { if (n === i + 1) next(); }, t.at)));
  timers.push(setTimeout(() => end(Object.assign(new Error("connexion trop longue"), { code: "CONNEXION_TROP_LONGUE" })), LIMIT));
}
const racing = (Base, secure) => class extends Base {
  createConnection(options, cb) { race(options, o => super.createConnection(o), secure, cb); }
};
const agents = { "http:": new (racing(http.Agent, false))({ keepAlive: true, timeout: IDLE }), "https:": new (racing(https.Agent, true))({ keepAlive: true, timeout: IDLE }) };

const codeOf = e => String((e && (e.code || (e.errors && e.errors[0] && e.errors[0].code) || e.message)) || "inconnue");

function once(u, o) {
  return new Promise((resolve, reject) => {
    let over = false;
    const stop = e => { if (over) return; over = true; clearTimeout(all); reject(e); req.destroy(); };
    const req = (u.protocol === "https:" ? https : http).request(u, { method: o.method || "POST", headers: o.headers, agent: agents[u.protocol] });
    const all = setTimeout(() => stop(Object.assign(new Error("trop long"), { code: "REPONSE_TROP_LONGUE" })), o.timeout || 60000);
    req.on("error", e => { if (req.reusedSocket) e.stale = true; stop(e); });
    req.on("response", r => {
      const chunks = [];
      r.on("data", d => chunks.push(d));
      r.on("error", stop);
      r.on("end", () => {
        if (over) return; over = true; clearTimeout(all);
        const body = Buffer.concat(chunks);
        resolve({ status: r.statusCode, ok: r.statusCode >= 200 && r.statusCode < 300, buffer: () => body, text: () => body.toString("utf8"), json: () => JSON.parse(body.toString("utf8")) });
      });
    });
    req.end(o.body);
  });
}

// o : { method, headers, body (texte, Buffer ou FormData), timeout }. Rend { status, ok, buffer(), text(), json() }.
async function call(url, o) {
  const u = new URL(url), t0 = Date.now(), codes = [];
  o = Object.assign({}, o, { headers: Object.assign({}, o.headers) });
  if (o.body instanceof FormData) { const r = new Response(o.body); o.headers["content-type"] = r.headers.get("content-type"); o.body = Buffer.from(await r.arrayBuffer()); }
  if (o.body != null) { if (typeof o.body === "string") o.body = Buffer.from(o.body); o.headers["content-length"] = o.body.length; }
  for (let i = 0; i < 3; i++) {
    try {
      const r = await once(u, o);
      if (codes.length) tell(nameOf(u.hostname) + " a répondu au " + (codes.length + 1) + "e essai (" + codes.join(", ") + ")");
      return r;
    } catch (e) {
      codes.push(codeOf(e) + (e.where ? " [" + e.where + "]" : ""));
      // Demande arrivée mais sans réponse : la refaire doublerait l'attente et le coût. Connexion impossible : tout a déjà été essayé.
      if (e.code === "REPONSE_TROP_LONGUE" || e.where) break;
      if (e.stale) { i--; if (codes.length > 5) break; } // une vieille connexion fermée entre-temps n'est pas une panne
      else if (i < 2) await new Promise(r => setTimeout(r, 200 * (i + 1)));
    }
  }
  const slow = codes.includes("REPONSE_TROP_LONGUE"), err = new Error(slow ? nameOf(u.hostname) + " met trop de temps à répondre." : "Impossible de joindre " + nameOf(u.hostname) + ". Vérifie ta connexion internet.");
  err.network = true; err.detail = codes.join(", ") + ", en " + ((Date.now() - t0) / 1000).toFixed(1) + " s";
  throw err;
}

/* Garde n connexions prêtes vers chaque service tant que la conversation dure, puis STAY de plus.
   Aucune clé, aucun coût : une page vide, qui évite aussi que la connexion s'endorme. */
const STAY = 5 * 60000, BEAT = 45000;
let hot = [], until = 0, beat = null;
const keyOf = u => u.hostname + ":" + (u.port || (u.protocol === "https:" ? 443 : 80));
const count = (l, key) => Object.keys(l).filter(k => k.startsWith(key + ":")).reduce((t, k) => t + l[k].length, 0);
function pulse() {
  for (const { url, n } of hot) {
    const u = new URL(url), a = agents[u.protocol], key = keyOf(u);
    // Chaque demande simultanée occupe une connexion : les libres sont rafraîchies, les manquantes ouvertes.
    for (let i = count(a.sockets, key) + count(a.requests, key); i < n; i++) once(u, { method: "GET", timeout: 15000 }).catch(() => {});
  }
}
function keep(list) {
  hot = list; until = Date.now() + STAY;
  const short = hot.some(({ url, n }) => { const u = new URL(url), a = agents[u.protocol], key = keyOf(u); return count(a.sockets, key) + count(a.requests, key) + count(a.freeSockets, key) < n; });
  if (short) pulse();
  if (!beat) { beat = setInterval(() => { if (Date.now() < until) return pulse(); clearInterval(beat); beat = null; }, BEAT); beat.unref(); }
}

module.exports = { call, keep, opened, race, onTrouble: f => { tell = f; } };
