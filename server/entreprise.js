"use strict";
/*
 La vie de l'entreprise, par partie : qui possède quelles parts, et ce que le directeur a signé (contrats, promesses, règles).
 Un employé rédige, le directeur signe (bouton ou oui à la voix), ce fichier applique. Toute l'équipe lit le même registre :
 une décision prise avec l'un est connue des autres. Rien de tout cela n'existe dans KSP, et rien n'y est écrit.
*/
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { DATA } = require("./paths"), { first, plain } = require("./presence"), { isGo } = require("./mod"), registre = require("./registre");
const FILE = path.join(DATA, "entreprise.json"), WAIT = 10 * 60 * 1000, MAX = 400, NAME = "preparer_contrat", BOSS = "directeur";
let db = null, p = null;   // p : le seul contrat en attente de signature
const all = () => { if (!db) { try { db = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) { db = {}; } } return db; };
const read = game => { const a = all(), k = String(game || ""); return Object.prototype.hasOwnProperty.call(a, k) ? a[k] : { parts: [{ id: BOSS, pct: 100 }], actes: [] }; };   // au départ, le fondateur a tout
function write(game, x) { if (x) all()[String(game || "")] = x; else delete all()[String(game || "")]; fs.writeFileSync(FILE + ".tmp", JSON.stringify(db)); fs.renameSync(FILE + ".tmp", FILE); }
const forget = game => { if (all()[String(game || "")]) write(game, null); };

const short = (t, n) => String(t || "").replace(/[\[\]*]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const nb = x => String(Math.round(x * 100) / 100).replace(".", ",") + " %";
const note = () => registre.put({ id: p.id, kind: "acte", label: p.label, reason: p.reason, status: p.status, result: p.result });
function pending(game) {
  if (p && p.status === "pending" && Date.now() - p.at > WAIT) { p.status = "expired"; note(); }
  return p && p.status === "pending" && (game === undefined || p.game === String(game || "")) ? p : null;
}
const status = () => { pending(); return p && { id: p.id, status: p.status, label: p.label, clauses: p.clauses, effect: p.effect, reason: p.reason, result: p.result, said: p.result, by: p.by }; };

const tools = () => [{
  name: NAME,
  description: "Rédiger un contrat ou une décision de l'entreprise, à signer par le directeur : céder ou racheter des parts, promettre une prime ou une promotion, fixer une règle, créer un lieu, un service ou une tradition, organiser un événement. Toute l'équipe le saura. Tu le rédiges toi-même, sans notaire ni avocat. N'engage RIEN : le contrat s'affiche, il signe ou refuse. Pour des parts, il faut savoir à qui et combien : s'il manque l'un des deux, demande-le, avec sa raison.",
  input_schema: { type: "object", properties: {
    objet: { type: "string", description: "Titre court : « Cession de 5 % des parts à Hélène »." },
    clauses: { type: "array", items: { type: "string" }, description: "Une à cinq phrases courtes : ce que chacun donne, reçoit et promet. Seulement ce qu'il a dit, ou une condition que tu lui proposes à voix haute." },
    parts: { type: "object", description: "Seulement si des parts changent de main.", properties: { de: { type: "string", description: "Qui les cède : « directeur » par défaut, sinon un prénom ou un nom." }, a: { type: "string", description: "Qui les reçoit : « directeur », un prénom de l'équipe, ou le nom d'une personne extérieure qu'il a citée." }, pourcentage: { type: "number", description: "En pourcentage de toute l'entreprise." } }, required: ["a", "pourcentage"] },
    raison: { type: "string", description: "Pourquoi il le fait, avec ses mots." } }, required: ["objet", "clauses"] }
}];

// c : { game, director, people (toutes les fiches, avec le nom choisi pour la secrétaire) }
function holder(who, c) {
  const t = plain(short(who, 60)).trim(); if (!t) return null;
  if (/^(le |monsieur le )?directeur$|^(moi|fondateur|patron)$/.test(t) || t === plain(c.director || "").trim()) return { id: BOSS };
  const e = c.people.find(x => plain(first(x)).trim() === t || plain(x.name).trim() === t); if (e) return { id: e.id };
  return { id: "x:" + t, name: short(who, 60) };
}
const nameOf = (h, c) => { if (h.id === BOSS) return short(c.director, 40) || "le directeur"; const e = c.people.find(x => x.id === h.id); return e ? e.name : h.name || h.id; };
const share = (l, id) => (l.find(x => x.id === id) || { pct: 0 }).pct;
function move(l, t) {
  const out = l.map(x => Object.assign({}, x)), add = (h, n) => { let x = out.find(y => y.id === h.id); if (!x) out.push(x = Object.assign({ pct: 0 }, h)); x.pct = Math.round((x.pct + n) * 100) / 100; };
  add(t.de, -t.pct); add(t.a, t.pct); return out.filter(x => x.pct > 0);
}
function propose(i, c) {
  i = i || {};
  const clauses = (Array.isArray(i.clauses) ? i.clauses : []).map(t => short(t, 220)).filter(Boolean).slice(0, 5), label = short(i.objet, 120), game = String(c.game || "");
  if (!label || !clauses.length) return { ok: false, msg: "Rien n'est rédigé : il manque l'objet ou les clauses." };
  let t = null, effect = "", warn = "";
  if (i.parts && typeof i.parts === "object") {
    const de = holder(i.parts.de || BOSS, c), a = holder(i.parts.a, c), pct = Math.round(Number(i.parts.pourcentage) * 100) / 100, now = read(game).parts;
    if (!de || !a || !(pct > 0)) return { ok: false, msg: "Rien n'est rédigé : il manque à qui vont les parts, ou combien. Demande-le-lui." };
    if (de.id === a.id) return { ok: false, msg: "Rien n'est rédigé : la même personne cède et reçoit ces parts." };
    if (pct > share(now, de.id)) return { ok: false, msg: "Rien n'est rédigé : " + nameOf(de, c) + " possède " + nb(share(now, de.id)) + " de l'entreprise, pas assez pour en céder " + nb(pct) + ". Dis-le-lui et propose un chiffre possible." };
    const next = move(now, { de, a, pct }); t = { de, a, pct };
    effect = [de, a].map(h => nameOf(h, c) + " : " + nb(share(now, h.id)) + " → " + nb(share(next, h.id))).join(", ");
    if (share(now, BOSS) > 50 && share(next, BOSS) <= 50) warn = " Attention, il n'aurait plus la majorité : dis-le-lui avant qu'il signe.";
  }
  if (pending()) { p.status = "replaced"; note(); }
  p = { id: crypto.randomUUID(), game, at: Date.now(), status: "pending", label, clauses, reason: short(i.raison, 160), parts: t, by0: c.me || "", effect: effect + (warn ? ". Tu perdrais la majorité" : ""), result: "", c };
  note();
  return { ok: true, msg: "Contrat rédigé et affiché, RIEN n'est encore signé : « " + label + " »" + (effect ? ". " + effect.replace(/→/g, "puis") : "") + "." + warn + " Dis-lui l'essentiel en deux phrases, avec ce que tu en penses, et demande s'il signe." };
}
function confirm(id, by) {
  if (!pending() || (id && id !== p.id)) return { ok: false, msg: "Ce contrat n'est plus à signer." };
  const x = read(p.game), t = p.parts;
  try {
    if (t && t.pct > share(x.parts, t.de.id)) throw new Error("parts insuffisantes");
    write(p.game, { parts: t ? move(x.parts, t) : x.parts, actes: x.actes.concat({ at: Date.now(), label: p.label, clauses: p.clauses, reason: p.reason, known: [p.by0, by === "voix" && p.c.me].filter(Boolean) }).slice(-MAX) });
  } catch (e) { p.status = "failed"; p.result = "Le contrat n'a pas pu être enregistré, rien ne change."; note(); return { ok: false, msg: p.result }; }
  p.status = "done"; p.by = by; p.result = "Signé : « " + p.label + " »" + (t ? ". Parts : " + owners(p.game, p.c) : "") + "."; note();
  return { ok: true, msg: p.result };
}
function cancel(id) {
  if (!pending() || (id && id !== p.id)) return { ok: false, msg: "Ce contrat n'est plus à signer." };
  p.status = "cancelled"; note(); return { ok: true, msg: "Contrat retiré, rien n'est signé." };
}
// Un oui sec signe. « Oui, mais plutôt dix pour cent » demande un autre contrat.
const signs = text => { const t = plain(text); return !/\b(mais|plutot|sauf|change\w*|modifi\w*|ajoute\w*|d abord|avant|pas|non)\b|\d/.test(t) && !/\?\s*$/.test(String(text)) && (isGo(text) || /\b(je (le |la |les )?signe|signe|marche conclu)\b/.test(t)); };

const owners = (game, c) => read(game).parts.slice().sort((a, b) => b.pct - a.pct).map(h => nameOf(h, c) + (h.id === BOSS ? ", le directeur," : "") + " " + nb(h.pct)).join(" ; ");
const view = (game, c) => ({ action: status(), parts: read(game).parts.slice().sort((a, b) => b.pct - a.pct).map(h => ({ name: nameOf(h, c), pct: h.pct, boss: h.id === BOSS })), actes: read(game).actes.slice().reverse() });
const day = t => new Date(t).toLocaleDateString("fr-CH", { day: "2-digit", month: "2-digit" });
// Chacun apprend une décision une fois : sa réplique faite, elle n'est plus une nouvelle pour lui.
function told(game, id) {
  const x = read(game), l = x.actes.filter(a => a.known && !a.known.includes(id)); if (!l.length) return;
  l.forEach(a => a.known.push(id)); try { write(game, x); } catch (e) { console.error("registre de l'entreprise non enregistré : " + e.message); }
}
// Tout est gardé, mais l'IA ne lit que l'utile : les dernières décisions, et les plus anciennes dont il est question.
const words = t => plain(t).split(" ").filter(w => w.length > 4).map(w => w.slice(0, 6));
const deal = a => a.label + " " + a.clauses.join(" ");
// Ceux dont il est question, cinq au plus, du plus ancien au plus récent.
function related(l, text, of = deal) {
  const said = new Set(words(text));
  return l.map((a, i) => ({ i, n: new Set(words(of(a)).filter(w => said.has(w))).size })).filter(x => x.n).sort((a, b) => b.n - a.n || b.i - a.i).slice(0, 5).sort((a, b) => a.i - b.i).map(x => l[x.i]);
}
const useful = (l, text, of) => related(l.slice(0, -5), text, of).concat(l.slice(-5));
// c.me : celui qui parle, c.said : ce qui vient de se dire. canWrite : il peut rédiger dans cette réponse.
function inject(game, c, canWrite) {
  const x = read(game), l = x.actes, mine = share(x.parts, c.me), fresh = l.filter(a => a.known && !a.known.includes(c.me)).slice(-2);
  return "\n\n[REGISTRE DE L'ENTREPRISE, le même pour toute l'équipe. Parts : " + owners(game, c) + "." + (l.length ? " Signé par le directeur, " + l.length + " en tout, voici ce qui sert ici : " + useful(l, c.said).map(x => day(x.at) + ", « " + x.label + " » : " + x.clauses.join(" ").slice(0, 300)).join(" | ") + "." : " Aucune part cédée, aucun contrat signé à ce jour.") +
    (mine ? " Tu possèdes " + nb(mine) + " de l'entreprise : tu parles en associé, tu te soucies de la caisse et de l'avenir, et tu donnes ton avis sur les grandes décisions." : "") +
    (fresh.length ? " TU VIENS DE L'APPRENDRE : " + fresh.map(a => "« " + a.label + " »").join(" et ") + ". Si le moment s'y prête, réagis selon ton caractère et ce que cela change pour toi : fierté, inquiétude, jalousie, question franche." : "") +
    " Si on te demande qui possède quoi, réponds directement d'après ce registre." + (canWrite ? " Quand il veut donner des parts, promettre ou décider quelque chose de durable, c'est toi qui rédiges, avec " + NAME + "." : "") +
    (pending(game) ? " EN ATTENTE DE SA SIGNATURE, rien n'est fait : « " + p.label + " ». S'il veut changer un point, rédige à nouveau. Si une autre proposition attend aussi son accord, demande-lui de cliquer sur la bonne carte." : "") + "]";
}
module.exports = { NAME, tools, told, propose, confirm, cancel, pending, status, signs, useful, related, view, inject, forget };
