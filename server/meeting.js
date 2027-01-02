"use strict";
/*
 Réunion : chaque présent est un agent à part, avec son propre appel à l'IA, ses consignes, sa mémoire et ses outils.
 Le code choisit qui a quelque chose à dire. Le premier répond tout de suite ; la page demande les suivants pendant
 qu'il parle, et chacun a entendu ceux d'avant. Une réplique tient sur une ligne, « Prénom : … ».
*/
const MAX = 4;
const { first, find, plain } = require("./presence"), roles = require("./roles");

function pick(people, ids, ctx) {
  const out = [];
  for (const id of Array.isArray(ids) ? ids : []) {
    const p = people.find(x => x.id === id && !x.kerbal && x.status !== "fired");
    if (!p || out.some(x => x.id === p.id)) continue;
    out.push(p.id === "noemie" && ctx.secretaryName ? Object.assign({}, p, { name: String(ctx.secretaryName).slice(0, 40) }) : p);
    if (out.length === MAX) break;
  }
  return out;
}

const EVERYONE = /\b(tout le monde|tous|toutes|chacun|vos avis|l equipe|tour de table)\b/;
const CLERK = /\b(mets|mettez|mettre|ajoute[rz]?|retire[rz]?|enleve[rz]?|verse[rz]?|note[rz]?|rappell?e[rz]?|annule[rz]?|valide[rz]?|appelle[rz]?|convoque[rz]?|(fais|faites|faire) venir|notaires?|avocate?s?|banquiere?s?|journalistes?)\b/;   // ce que seule la secrétaire sait faire
const CRITICS = ["ingrid", "helene", "lea", "clara", "sofia"];   // sur une question de fond, un second regard

/* Qui répond, dans l'ordre. c : { out, in } demandés par le directeur, deep, last (dernier à avoir parlé), waiting (celui dont la proposition attend un accord). */
function choose(text, team, c) {
  const ids = team.map(p => p.id), t = plain(text), here = l => l.filter((id, i, a) => ids.includes(id) && a.indexOf(id) === i), named = find(text, team);
  const say = l => here(l).length ? here(l) : [ids[0]];
  if (c.out.length) return say(c.out).slice(0, 2);
  if (c.in.length) return say(["noemie"]);
  if (c.waiting && ids.includes(c.waiting)) return [c.waiting];
  if (EVERYONE.test(t)) return say(named.concat(ids));
  if (named.length) return say(named).slice(0, 3);
  const able = team.map(p => ({ id: p.id, n: roles.about(p, t) })).filter(x => x.n).sort((a, b) => b.n - a.n).map(x => x.id);
  if (CLERK.test(t) && ids.includes("noemie")) return say(["noemie"].concat(c.deep ? able : [])).slice(0, 2);
  if (c.deep) return say(able.slice(0, 3).concat(able.length < 2 ? CRITICS.filter(id => ids.includes(id) && !able.includes(id)).slice(0, 2 - able.length) : []));
  return say(able.length ? able.slice(0, 1) : [c.last, "noemie"]).slice(0, 1);
}

const LINE = /^([^:]{1,40}?) : (.+)$/;
const speaker = m => { const l = String((m || {}).content || "").split("\n").pop().match(LINE); return l ? l[1] : ""; };
// La conversation vue par l'un d'eux : ses propres mots sont les siens, le reste est ce qu'il a entendu.
function view(messages, me) {
  const out = [], add = (role, t) => { const p = out[out.length - 1]; if (p && p.role === role) p.content += "\n" + t; else out.push({ role, content: t }); };
  for (const m of messages) {
    if (m.role === "user") add("user", /^\s*\[/.test(m.content) ? m.content : "Directeur : " + m.content);
    else for (const t of m.content.split(/\n+/)) { const l = t.match(LINE); if (l && l[1] === first(me)) add("assistant", l[2]); else if (t.trim()) add("user", t); }
  }
  add("user", "[À toi, " + first(me) + ".]");
  return out;
}

function inject(me, team, after, next) {
  return "\n\n[RÉUNION : tu es dans le bureau du directeur avec " + team.filter(p => p.id !== me.id).map(p => first(p) + " (" + roles.domain(p) + ")").join(", ") + ". Dans la conversation, « Prénom : » marque ce que tu as entendu. Chacun a sa tête et parle pour lui-même : ne réponds qu'en ton nom, sans écrire « " + first(me) + " : » ni la réplique d'un autre." +
    (after ? " Tes collègues viennent de répondre : reprends l'idée de l'un d'eux en le nommant, puis apporte ce que ton métier y ajoute, ou contredis-le franchement s'il se trompe. Une à trois phrases, sans mise en scène. Si tu n'as rien d'utile à ajouter, réponds seulement [rien]."
      : next.length ? " Tu réponds en premier ; " + next.map(first).join(" et ") + " parleront ensuite : reste dans ton domaine et laisse-leur le leur." : "") + "]";
}

// Sa réplique, sur une ligne. S'il a écrit pour quelqu'un d'autre, ces lignes-là sont jetées. "" : rien à ajouter.
function own(text, me, everyone) {
  const names = everyone.map(first), out = []; let skip = false;
  for (const raw of String(text || "").split(/\n+/)) {
    const line = raw.replace(/\*\*/g, "").trim(), m = line.match(/^[-–•]?\s*([^\s:]{1,40})[^:]{0,30}?\s*:\s*(.*)$/), who = m && names.concat("Directeur").find(n => n.toLowerCase() === m[1].toLowerCase());
    if (who) skip = who !== first(me);
    if (!skip && line) out.push(who ? m[2] : line);
  }
  const t = out.join(" ").trim();
  return /^\W*rien\W*$/i.test(t) || !t ? "" : first(me) + " : " + t;
}

module.exports = { pick, choose, view, speaker, inject, own, MAX };
