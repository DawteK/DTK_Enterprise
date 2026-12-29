"use strict";
/*
 Les appels vers Claude et OpenAI, faits pour tenir pendant que KSP occupe l'ordinateur.

 fetch abandonne l'essai de chaque adresse au bout de 250 ms. Quand le PC est chargé, une adresse qui marche est
 jugée trop lente, et la dernière (souvent IPv6, muette sur beaucoup de box) fait attendre 10 s avant
 « fetch failed ». Ici : IPv4 d'abord, des délais raisonnables, plusieurs essais, et des connexions gardées ouvertes.
*/
const http = require("http"), https = require("https"), net = require("net"), dns = require("dns");
// Vaut aussi pour les fetch et les WebSocket du reste du serveur.
dns.setDefaultResultOrder("ipv4first");
net.setDefaultAutoSelectFamilyAttemptTimeout(1500);

const IDLE = 30000; // une connexion inactive plus longtemps peut être morte sans le dire
const agents = { "http:": new http.Agent({ keepAlive: true, timeout: IDLE }), "https:": new https.Agent({ keepAlive: true, timeout: IDLE }) };
// Un essai par ligne : délai de connexion, et famille d'adresses imposée ou libre.
const TRIES = [{ wait: 3000, family: 4 }, { wait: 5000 }, { wait: 6000, family: 4 }];
const NAMES = [[/openai/i, "OpenAI"], [/anthropic/i, "Claude"], [/elevenlabs/i, "ElevenLabs"]];
const nameOf = host => (NAMES.find(n => n[0].test(host)) || [0, "le service"])[1];
let tell = () => {}; // le rapport note les connexions difficiles, même rattrapées

const codeOf = e => String((e && (e.code || (e.errors && e.errors[0] && e.errors[0].code) || e.message)) || "inconnue");

function once(u, o, t) {
  return new Promise((resolve, reject) => {
    const S = u.protocol === "https:", t0 = Date.now();
    let up = false, timer = null, over = false;
    const stop = e => { if (over) return; over = true; clearTimeout(timer); clearTimeout(all); e.sent = up; reject(e); req.destroy(); };
    const fail = code => stop(Object.assign(new Error(code), { code }));
    const req = (S ? https : http).request(u, { method: o.method || "POST", headers: o.headers, agent: agents[u.protocol], family: t.family });
    const all = setTimeout(() => fail("REPONSE_TROP_LONGUE"), o.timeout || 60000);
    req.on("socket", s => {
      if (req.reusedSocket || (!s.connecting && !S)) { up = true; return; }
      timer = setTimeout(() => fail("CONNEXION_TROP_LONGUE"), t.wait);
      s.once(S ? "secureConnect" : "connect", () => { up = true; clearTimeout(timer); });
    });
    req.on("error", e => { if (req.reusedSocket) e.stale = true; stop(e); });
    req.on("response", r => {
      const chunks = [];
      r.on("data", d => chunks.push(d));
      r.on("error", stop);
      r.on("end", () => {
        if (over) return; over = true; clearTimeout(timer); clearTimeout(all);
        const body = Buffer.concat(chunks);
        resolve({ status: r.statusCode, ok: r.statusCode >= 200 && r.statusCode < 300, ms: Date.now() - t0, buffer: () => body, text: () => body.toString("utf8"), json: () => JSON.parse(body.toString("utf8")) });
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
  for (let i = 0; i < TRIES.length; i++) {
    try {
      const r = await once(u, o, TRIES[i]);
      if (codes.length) tell(nameOf(u.hostname) + " joint au " + (codes.length + 1) + "e essai (" + codes.join(", ") + ")");
      return r;
    } catch (e) {
      codes.push(codeOf(e));
      if (e.code === "REPONSE_TROP_LONGUE") break; // la demande est arrivée : la refaire doublerait l'attente et le coût
      if (e.stale) { i--; if (codes.length > 5) break; } // une vieille connexion fermée entre-temps n'est pas une panne
      else if (i < TRIES.length - 1) await new Promise(r => setTimeout(r, 200 * (i + 1)));
    }
  }
  const slow = codes.includes("REPONSE_TROP_LONGUE"), err = new Error(slow ? nameOf(u.hostname) + " met trop de temps à répondre." : "Impossible de joindre " + nameOf(u.hostname) + ". Vérifie ta connexion internet.");
  err.network = true; err.detail = codes.join(", ") + ", en " + ((Date.now() - t0) / 1000).toFixed(1) + " s";
  throw err;
}

// Ouvre la connexion pendant que le joueur parle : elle est prête quand il a fini. Aucune clé, aucun coût.
function warm(url) {
  const u = new URL(url), free = agents[u.protocol].freeSockets;
  if (Object.keys(free).some(k => k.startsWith(u.hostname + ":" + (u.port || (u.protocol === "https:" ? 443 : 80))))) return;
  once(u, { method: "HEAD", timeout: 10000 }, TRIES[0]).catch(() => {});
}

module.exports = { call, warm, TRIES, onTrouble: f => { tell = f; } };
