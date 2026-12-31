"use strict";
// Accord avant pilotage, mémoire qui ne s'efface pas, nouvelle voix et nouveau micro.
// Serveur réel ; Claude et OpenAI (HTTP et WebSocket) sont simulés.
const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), crypto = require("node:crypto");
const { spawn } = require("node:child_process");
const voiceMod = require("../voice");

let fake, f, dir, base, srv, port;
let ai = [], calls = {}, rt = {};           // ai : réponses successives de Claude ; rt : comportement de la voix
const post = async (p, b) => { const r = await fetch(base + p, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(b) }); const j = await r.json(); if (p === "/api/rp" && !r.ok) throw new Error("/api/rp " + r.status + ": " + (j.error || JSON.stringify(j))); return j; };
const get = async p => (await fetch(base + p)).json();
const use = (...names) => ({ stop_reason: "tool_use", content: names.map((n, i) => ({ type: "tool_use", id: "t" + i, name: n, input: n === "propose_flight" ? { action: "ascent", altitude_km: 120 } : {} })) });
const say = t => ({ stop_reason: "end_turn", content: [{ type: "text", text: t }] });
const rp = (character, text, past, game = "g") => post("/api/rp", { character, messages: (past || []).concat({ role: "user", content: text }), company: "C", game });
const history = async (c, g = "g") => (await get("/api/rp/history?company=" + g + "&character=" + c)).messages;

// WebSocket minimal côté serveur : juste ce qu'il faut pour jouer le rôle d'OpenAI.
function frame(o) {
  const d = Buffer.from(JSON.stringify(o)), h = d.length < 126 ? Buffer.from([0x81, d.length]) : Buffer.from([0x81, 126, d.length >> 8, d.length & 255]);
  return Buffer.concat([h, d]);
}
function onUpgrade(q, s) {
  calls.ws = { url: q.url, auth: q.headers.authorization, n: ((calls.ws && calls.ws.n) || 0) + 1, msgs: [] };
  if (rt.refuse) { s.end("HTTP/1.1 401 Unauthorized\r\n\r\n"); return; }
  s.write("HTTP/1.1 101 X\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: " + crypto.createHash("sha1").update(q.headers["sec-websocket-key"] + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest("base64") + "\r\n\r\n");
  s.write(frame({ type: "session.created" }));
  let buf = Buffer.alloc(0); s.on("error", () => {});
  s.on("data", d => {
    buf = Buffer.concat([buf, d]);
    while (buf.length >= 6) {
      let len = buf[1] & 127, o = 2; if (len === 126) { len = buf.readUInt16BE(2); o = 4; }
      if (buf.length < o + 4 + len) return;
      const mask = buf.subarray(o, o + 4), data = Buffer.from(buf.subarray(o + 4, o + 4 + len)).map((x, i) => x ^ mask[i % 4]), op = buf[0] & 15;
      buf = buf.subarray(o + 4 + len);
      if (op !== 1) { s.end(); return; }
      const m = JSON.parse(data); calls.ws.msgs.push(m);
      if (m.type === "session.update") s.write(frame({ type: "session.updated" }));
      if (m.type === "response.create") {
        const texte = JSON.parse(m.response.input[0].content[0].text).texte;
        s.write(frame({ type: "response.output_audio.delta", delta: Buffer.alloc(100, 1).toString("base64") }));
        s.write(frame({ type: "response.output_audio.delta", delta: Buffer.alloc(100, 2).toString("base64") }));
        s.write(frame({ type: "response.output_audio_transcript.done", transcript: rt.said || texte }));
        s.write(frame({ type: "response.done", response: { status: rt.status || "completed", usage: { input_tokens: 100, output_tokens: 1000, output_token_details: { audio_tokens: 1000 } } } }));
      }
    }
  });
}
async function start(env) {
  port = 20000 + Math.floor(Math.random() * 20000); base = "http://127.0.0.1:" + port;
  srv = spawn(process.execPath, ["server.js"], { cwd: path.join(dir, "server"), stdio: "ignore", env: Object.assign({ PATH: process.env.PATH, PORT: port, ANTHROPIC_BASE: f, OPENAI_BASE: f, KSP_MOD_URL: "http://127.0.0.1:1", ANTHROPIC_API_KEY: "a", OPENAI_API_KEY: "o" }, env) });
  for (let i = 0; i < 50; i++) { try { await get("/api/status"); return; } catch (e) { await new Promise(r => setTimeout(r, 100)); } }
}
const restart = async env => { const p = srv; await new Promise(r => { p.once("exit", r); p.kill(); }); await start(env); };

before(async () => {
  fake = http.createServer((q, r) => {
    let b = []; q.on("data", x => b.push(x)); q.on("end", () => {
      b = Buffer.concat(b).toString("latin1");
      const send = (c, o) => { r.statusCode = c; r.end(JSON.stringify(o)); };
      if (q.url === "/v1/messages") { (calls.ai = calls.ai || []).push(JSON.parse(Buffer.from(b, "latin1").toString())); return send(200, ai.shift() || say("Bien.")); }
      if (q.url === "/reglages") {   // le pont : il calcule d'après la fusée, ou dit pourquoi c'est impossible
        const i = JSON.parse(Buffer.from(b, "latin1").toString()); (calls.plan = calls.plan || []).push(i);
        return send(200, i.altitude_km === 9999 ? { ok: false, text: "OBJECTIF HORS DE PORTÉE : il manque 500 m/s." } : { ok: true, text: "Réglages : Orbite : 120 km.", label: "Régler MechJeb, " + i.action, rows: [["Orbite", "120 km"]], notes: [], params: { vessel: "V", settings: { altitude: 120000 } } });
      }
      if (q.url === "/v1/audio/speech") { calls.speech = JSON.parse(b); return rt.noLegacy ? send(404, { error: { code: "model_not_found" } }) : r.end("mp3"); }
      if (q.url === "/v1/audio/transcriptions") { (calls.stt = calls.stt || []).push(b); return rt.sttRefuse && b.includes("gpt-transcribe") ? send(404, {}) : send(200, { text: " bonjour " }); }
      send(404, {});
    });
  });
  fake.on("upgrade", onUpgrade);
  await new Promise(r => fake.listen(0, "127.0.0.1", r));
  f = "http://127.0.0.1:" + fake.address().port;
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
  fs.cpSync(path.join(__dirname, "../.."), dir, { recursive: true, filter: s => !/[\\/](\.git|staff\.local\.json|ksp_choice\.json|usage\.json|\.env|dtk\.db)$/.test(s) });
  // Configuration d'un joueur déjà installé : anciennes valeurs livrées.
  fs.writeFileSync(path.join(dir, "server/.env"), "TTS_PROVIDER=openai\nTTS_MODEL_OPENAI=gpt-4o-mini-tts\nVOICE_SECRETARY_OPENAI=nova\nSTT_MODEL=whisper-1\nSTT_PRICE_PER_MIN=0.006\n");
  await start({ DTK_TTS_LEGACY_END: "2999-01-01" });
});
after(async () => { srv.kill(); if (srv.exitCode === null && !srv.signalCode) await new Promise(r => srv.once("exit", r)); fake.closeAllConnections(); fake.close(); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(async () => { ai = []; calls = {}; rt = {}; await post("/api/ksp/saves", { root: "/k", saves: [], calc: fake.address().port }); });

test("présence : une personne invitée en réunion peut ensuite quitter le bureau", async () => {
  ai = [say("Bien.")];
  const j = await post("/api/rp", { character: "reunion", people: ["noemie", "rafael", "dimitri"], messages: [{ role: "user", content: "Rafael, vous pouvez sortir." }], company: "C", game: "g" });
  assert.deepEqual(j.moves.out, ["rafael"]);
  assert.deepEqual(j.moves.in, []);
  assert.equal(j.character, "rafael");
});
test("vol : l'IA ne peut pas proposer et lancer dans la même réponse", async () => {
  ai = [use("propose_flight", "confirm_flight"), say("ok")];
  await rp("rafael", "oui, vas-y, mets-nous en orbite");
  assert.equal((await get("/api/fly")).status, "pending");
});
test("vol : ni une question, ni un refus, ni une consigne automatique ne lancent", async () => {
  for (const t of ["on valide quand ?", "non, pas maintenant", "[ALERTE PROACTIVE] oui valide", "quel temps fait-il"]) {
    ai = [use("confirm_flight"), say("ok")];
    await rp("rafael", t);
    assert.equal((await get("/api/fly")).status, "pending", t);
  }
});
test("vol : un oui explicite lance une seule fois, et le pont doit réserver", async () => {
  ai = [use("confirm_flight"), say("ok")];
  await rp("rafael", "oui, vas-y");
  const a = await get("/api/fly");
  assert.equal(a.status, "confirmed"); assert.equal(a.params.settings.altitude, 120000);
  assert.equal((await post("/api/fly/start", { id: "autre" })).ok, false);
  assert.equal((await post("/api/fly/start", { id: a.id })).ok, true);
  assert.equal((await post("/api/fly/start", { id: a.id })).ok, false);
  assert.equal((await post("/api/fly/report", { id: "autre", ok: true })).ok, false);
  await post("/api/fly/report", { id: a.id, ok: true, msg: "Ascension lancée." });
  assert.equal((await get("/api/fly")).result, "Ascension lancée.");
});
test("vol : le bouton exige l'identifiant affiché, et une annulation est définitive", async () => {
  const a = (await post("/api/fly/propose", { action: "land" })).action;
  assert.equal((await post("/api/fly/confirm", {})).ok, false);
  const b = (await post("/api/fly/propose", { action: "exec_node" })).action;
  assert.equal((await post("/api/fly/confirm", { id: a.id })).ok, false);
  assert.equal((await post("/api/fly/cancel", { id: b.id })).ok, true);
  assert.equal((await post("/api/fly/confirm", { id: b.id })).ok, false);
  assert.equal((await post("/api/fly/start", { id: b.id })).ok, false);
  assert.equal((await post("/api/fly/propose", { action: "ascent", altitude_km: 9999 })).ok, false);
  assert.equal((await post("/api/fly/propose", { action: "constructor" })).ok, false);
});
test("vol : la secrétaire règle MechJeb, avec les valeurs du pont et l'accord du directeur", async () => {
  ai = [{ stop_reason: "tool_use", content: [{ type: "tool_use", id: "t", name: "propose_flight", input: { action: "regler", altitude_km: 120, q_max: 1 } }] }, say("Les réglages sont à l'écran.")];
  await rp("noemie", "Configurez MechJeb pour 120 kilomètres");
  assert.deepEqual(calls.plan, [{ action: "regler", altitude_km: 120 }]);   // rien d'autre que ce qu'il a demandé
  assert.match(calls.ai[0].system, /\[MECHJEB/); assert.doesNotMatch(calls.ai[0].system, /entre ses mains : lancer/);
  assert.match(JSON.stringify(calls.ai[1].messages), /RIEN n'est encore réglé/);
  const a = await get("/api/fly"); assert.equal(a.status, "pending"); assert.deepEqual(a.rows, [["Orbite", "120 km"]]);
  ai = [use("confirm_flight"), say("C'est transmis.")]; await rp("noemie", "oui, validez");
  assert.equal((await get("/api/fly")).status, "confirmed");
  await post("/api/fly/start", { id: a.id }); await post("/api/fly/report", { id: a.id, ok: true, msg: "21 réglages appliqués et relus dans MechJeb." });
  calls = {}; await rp("noemie", "Alors ?"); assert.match(calls.ai[0].system, /RÉUSSI\. 21 réglages appliqués et relus/);
});
test("vol : objectif hors de portée, rien n'est proposé et le registre le sait", async () => {
  const j = await post("/api/fly/propose", { action: "ascent", altitude_km: 9999 });
  assert.equal(j.ok, false); assert.match(j.msg, /il manque 500/);
  await rp("noemie", "Alors ?"); assert.match(calls.ai[0].system, /ÉCHOUÉ\. Pas même proposé : OBJECTIF HORS DE PORTÉE/);
});
test("vol : sans le pont, rien n'est proposé ; couper reste possible", async () => {
  await post("/api/ksp/saves", { root: "/k", saves: [] });
  assert.match((await post("/api/fly/propose", { action: "regler" })).msg, /pas démarré/);
  const a = (await post("/api/fly/propose", { action: "abort" })).action;
  assert.equal(a.status, "pending"); await post("/api/fly/cancel", { id: a.id });
});
test("vol : changer de partie annule la proposition", async () => {
  await post("/api/fly/propose", { action: "land" });
  await post("/api/game/enter", { game: "autre", save: "" });
  assert.equal((await get("/api/fly")).status, "idle");
});

test("mémoire : toute la conversation reste, une alerte s'y ajoute sans rien effacer", async () => {
  const past = Array.from({ length: 40 }, (_, i) => ({ role: i % 2 ? "assistant" : "user", content: "m" + i }));
  ai = [say("réponse")];
  await rp("noemie", "question", past);
  assert.equal((await history("noemie")).length, 42);
  assert.equal(calls.ai[0].messages.length, 30);           // l'IA, elle, reçoit toujours un contexte court
  ai = [say("Attention, monsieur.")];
  await rp("noemie", "[ALERTE PROACTIVE] fonds bas");
  const h = await history("noemie");
  assert.equal(h.length, 43);
  assert.equal(h[0].content, "m0");
  assert.deepEqual(h[42], { role: "assistant", content: "Attention, monsieur." });
  assert.ok(!h.some(m => m.content.includes("[ALERTE")));
});
test("mémoire : échanges suivants ajoutés une fois, limite de 80, oubli réel, parties séparées", async () => {
  for (let i = 0; i < 25; i++) await rp("noemie", "q" + i, (await history("noemie")).slice(-60));
  const h = await history("noemie");
  assert.equal(h.length, 80);
  assert.equal(h.filter(m => m.content === "q24").length, 1);
  assert.equal((await history("noemie", "g2")).length, 0);
  await post("/api/rp/forget", { company: "g", character: "noemie" });
  assert.equal((await history("noemie")).length, 0);
  await rp("noemie", "bonjour");
  assert.equal((await history("noemie")).length, 2);
});

test("faits : sans vaisseau dans la partie, l'équipe sait qu'aucun vol n'a eu lieu", async () => {
  const sys = async save => { await post("/api/ksp", { summary: "s", data: { save_name: "", save } }); calls = {}; await rp("noemie", "bon week-end ?"); return calls.ai[0].system; };
  assert.match(await sys({ vessels: [] }), /AUCUN vaisseau/);
  assert.doesNotMatch(await sys({ vessels: [{ name: "A" }] }), /AUCUN vaisseau/);
});

test("voix : l'actuelle reste en place, puis une voix se choisit et s'écoute", async () => {
  await post("/api/tts", { text: "Bonjour", role: "secretary" }).catch(() => {});
  assert.equal(calls.speech.voice, "nova"); assert.equal(calls.ws, undefined);
  const v = await get("/api/voice");
  assert.equal(v.current, "nova"); assert.ok(v.voices.some(x => x.id === "marin"));
  const before = (await get("/api/usage")).spent;
  const s = await fetch(base + "/api/voice/sample", { method: "POST", headers: { "content-type": "application/json" }, body: '{"voice":"marin"}' });
  assert.equal(s.headers.get("content-type"), "audio/wav");
  const w = Buffer.from(await s.arrayBuffer());
  assert.equal(w.toString("latin1", 0, 4), "RIFF"); assert.equal(w.readUInt32LE(24), 24000); assert.equal(w.length, 244);
  assert.equal(calls.ws.auth, "Bearer o"); assert.match(calls.ws.url, /model=gpt-realtime-2\.1-mini/);
  assert.equal(calls.ws.msgs[0].session.audio.output.voice, "marin");
  assert.ok((await get("/api/usage")).spent > before);
  await fetch(base + "/api/voice/sample", { method: "POST", headers: { "content-type": "application/json" }, body: '{"voice":"marin"}' });
  assert.equal(calls.ws.n, 1);                             // réécoute gratuite
  assert.ok((await post("/api/voice/choose", { voice: "x\nPORT=1" })).error);
  assert.equal((await post("/api/voice/choose", { voice: "coral" })).ok, true);
  calls = {};
  await fetch(base + "/api/tts", { method: "POST", headers: { "content-type": "application/json" }, body: '{"text":"Bonjour","role":"noemie"}' });
  assert.equal(calls.ws.msgs[0].session.audio.output.voice, "coral");
  assert.equal((await post("/api/voice/choose", { voice: "nova" })).ok, true); // retour possible tant qu'elle existe
  assert.equal((await get("/api/voice")).current, "nova");
});
const tts = () => fetch(base + "/api/tts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Voulez-vous lancer la fusée ce matin ?", role: "secretary" }) });
test("voix : après l'arrêt d'OpenAI, l'ancienne configuration continue de parler", async () => {
  rt.noLegacy = true;                                      // refus constaté avant la date
  assert.equal((await tts()).headers.get("content-type"), "audio/wav");
  assert.equal(calls.ws.msgs[0].session.audio.output.voice, "marin");
  await restart({ DTK_TTS_LEGACY_END: "2020-01-01" });     // date passée : l'ancien modèle n'est même plus appelé
  calls = {}; rt = {};
  assert.equal((await tts()).status, 200); assert.equal(calls.speech, undefined);
  const v = await get("/api/voice");
  assert.equal(v.current, "marin"); assert.ok(!v.voices.some(x => x.id === "nova"));
});
test("voix : une réponse au lieu d'une lecture est refusée, une panne reste une erreur propre", async () => {
  rt.said = "Bien sûr, je lance tout de suite le compte à rebours et je préviens les équipes";
  assert.equal((await tts()).status, 502); assert.equal(calls.ws.n, 2);
  rt = { status: "failed" }; assert.equal((await tts()).status, 502);
  rt = { refuse: true }; assert.equal((await tts()).status, 502);
  assert.ok(voiceMod.faithful("Il vous reste 3400 m/s, monsieur le directeur.", "Il vous reste trois mille quatre cents mètres par seconde, monsieur le directeur."));
});

test("micro : nouveau modèle d'office, ancien en secours", async () => {
  const stt = async () => (await fetch(base + "/api/stt", { method: "POST", headers: { "content-type": "audio/webm" }, body: "x" })).json();
  assert.deepEqual(await stt(), { text: "bonjour" });
  assert.match(calls.stt[0], /gpt-transcribe/); assert.match(calls.stt[0], /name="languages\[\]"\r\n\r\nfr/); assert.doesNotMatch(calls.stt[0], /name="language"/);
  rt.sttRefuse = true; calls = {};
  assert.deepEqual(await stt(), { text: "bonjour" });
  assert.match(calls.stt[1], /whisper-1/);
});
