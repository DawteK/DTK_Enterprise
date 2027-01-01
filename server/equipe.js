"use strict";
/*
 La secrétaire gère l'équipe : qui fait quoi, qui est surchargé, embauches, adjoints et départs.
 Elle propose, le directeur valide (bouton ou oui à la voix), et ce fichier applique. Embaucher crée un agent complet :
 métier, caractère, voix, visage, mémoire et dossier. Personne ne coûte rien tant qu'il ne parle pas.
*/
const crypto = require("crypto"), competences = require("./competences");
const { first, plain } = require("./presence"), roles = require("./roles"), dossier = require("./dossier"), registre = require("./registre");
const CAP = 8, LOAD = 5, WAIT = 10 * 60 * 1000;
const NAMES = new Set(["proposer_embauche", "proposer_depart", "confier"]), VISIT = "appeler_exterieur";
const FACES = { f: ["n1", "n3"], h: ["n4", "n2"] }, VOICES = { f: ["coral", "shimmer"], h: ["ash", "onyx"] };
let p = null;   // la seule proposition en attente

const short = (t, n) => String(t || "").replace(/[\[\]]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const cap = n => Math.min(17, Math.max(2, parseInt(n, 10) || CAP));
const work = (game, id) => dossier.items(game, id).filter(x => x.kind === "tache");
const pool = e => e.all.filter(x => x.id !== "esteban" && x.name && !x.kerbal && !x.recruit && x.status !== "fired" && !e.people.some(y => y.id === x.id));
const note = status => registre.put({ id: p.id, kind: "équipe", label: p.label, reason: p.reason, status, result: p.result });
function pending(game) {
  if (p && p.status === "pending" && Date.now() - p.at > WAIT) { p.status = "expired"; note("expired"); }
  return p && p.status === "pending" && (game === undefined || p.game === String(game || "")) ? p : null;
}
const status = () => { pending(); return p && { id: p.id, status: p.status, label: p.label, detail: p.detail, reason: p.reason, result: p.result, by: p.by, kind: p.kind, fiche: p.fiche }; };

function tools(e) {
  const here = e.people.filter(x => x.id !== "noemie" && !x.visitor).map(first), free = pool(e), str = (description, more) => Object.assign({ type: "string", description }, more);
  return [
    { name: "confier", description: "Tenir la liste de qui fait quoi : confier une tâche du directeur à un employé, la clore, ou la retirer pour la donner à un autre. Choisis toi-même la bonne personne d'après les métiers s'il ne nomme personne.", input_schema: { type: "object", properties: { action: str("", { enum: ["confier", "terminer", "retirer"] }), prenom: str("", { enum: here }), tache: str("La tâche, en une phrase courte ; pour terminer ou retirer, reprends ses mots dans la liste.") }, required: ["action", "prenom", "tache"] } },
    { name: "proposer_embauche", description: "Proposer d'engager quelqu'un. N'engage PERSONNE : une carte s'affiche et le directeur valide. Avant : si quelqu'un fait déjà ce travail, dis-lui qui, sans appeler cet outil. S'il manque l'essentiel, pose une seule question ; sinon imagine un profil crédible et propose." + (free.length ? " Candidats déjà connus, à préférer si le métier convient : " + free.map(x => first(x) + " (" + x.role + ")").join(", ") + "." : ""), input_schema: { type: "object", properties: Object.assign(free.length ? { candidat: str("Prénom d'un candidat déjà connu ; alors seul « raison » compte.", { enum: free.map(first) }) } : {}, {
      prenom: str("Prénom que personne ne porte déjà dans l'équipe."), nom: str("Nom de famille."), genre: str("", { enum: ["f", "h"] }), age: { type: "integer" },
      metier: str("Intitulé du poste."), proche_de: str("Le collègue dont le métier est le plus voisin : le nouveau lira les mêmes relevés. « aucun » si rien n'y ressemble.", { enum: Object.keys(roles.BASES).map(k => roles.BASES[k]).concat("aucun") }),
      domaine: str("Ce dont il s'occupe, en quelques mots : « les panneaux solaires et les batteries »."), methode: str("Comment il raisonne, à la deuxième personne : « tu compares d'abord… »."), caractere: str("Deux ou trois traits de caractère."), parcours: str("Son expérience, en une phrase, sans vol ni exploit ici."),
      responsable: str("Pour un adjoint : le prénom de son responsable.", { enum: here }), raison: str("Pourquoi l'entreprise en a besoin, en une phrase.") }), required: ["raison"] } },
    ...(here.length ? [{ name: "proposer_depart", description: "Proposer de se séparer d'un employé, si le directeur le demande. Ne renvoie PERSONNE : le directeur valide. Pour le faire seulement sortir du bureau, n'utilise pas cet outil.", input_schema: { type: "object", properties: { prenom: str("", { enum: here }), raison: str("") }, required: ["prenom"] } }] : [])
  ];
}

const least = (l, used) => l.slice().sort((a, b) => used.filter(x => x === a).length - used.filter(x => x === b).length)[0];
function propose(e, kind, fiche, label, detail, reason, changes) {
  if (pending()) { p.status = "replaced"; note("replaced"); }
  p = { id: crypto.randomUUID(), game: String(e.game || ""), at: Date.now(), status: "pending", kind, fiche,
    changes: Array.isArray(changes) && changes.length ? changes : null,
    label, detail: short(detail.charAt(0).toUpperCase() + detail.slice(1), 260), reason: short(reason, 160), result: "", save: e.save };
  note("pending");
  return "Proposé, rien n'est fait : « " + label + " ». La carte est à l'écran. Présente la proposition en deux phrases et demande son accord.";
}
function hire(e, i) {
  if (staffOf(e).length >= e.cap) return "Impossible : l'équipe est au complet, " + staffOf(e).length + " personnes pour un maximum de " + e.cap + ". Propose de répartir le travail, ou un départ ; le directeur peut aussi relever ce maximum, dans le dossier du personnel (Menu, Personnel).";
  const known = pool(e).find(x => first(x) === i.candidat);
  if (known) return propose(e, "embauche", { id: known.id, name: known.name, role: known.role, dept: known.dept, status: "active" }, "Engager " + known.name + ", " + known.role, roles.domain(known), i.raison);
  const prenom = short(i.prenom, 24).split(" ")[0], metier = short(i.metier, 60), domaine = short(i.domaine, 140);
  if (!prenom || !metier || !domaine) return "Pas encore proposé : il manque le prénom, le métier ou le domaine.";
  if (e.all.concat(e.people).some(x => plain(first(x)) === plain(prenom))) return "Pas proposé : quelqu'un s'appelle déjà " + prenom + ". Choisis un autre prénom et rappelle l'outil.";
  const base = Object.keys(roles.BASES).find(k => roles.BASES[k] === i.proche_de), requestedBoss = e.people.find(x => first(x) === i.responsable), same = base && e.people.find(x => x.id === base || x.base === base);
  if (same && !requestedBoss) return "Pas proposé : " + first(same) + " s'occupe déjà de ce domaine (" + roles.domain(same) + "), avec " + work(e.game, same.id).length + " tâche(s) en cours. Dis-le au directeur. S'il veut quand même du renfort, propose un adjoint avec « responsable » : " + first(same) + ".";
  // Aucun nouvel employé ne reste orphelin : sans responsable explicite, il relève du directeur.
  const boss = requestedBoss || e.people.find(x => x.id === "esteban") || e.people.find(x => !x.boss);
  const genre = i.genre === "h" ? "h" : "f", hired = e.people.filter(x => x.recruit);
  const fiche = { id: "rec" + Date.now().toString(36), recruit: true, status: "active", name: (prenom + " " + short(i.nom, 30)).trim(), genre, age: Math.min(75, Math.max(20, parseInt(i.age, 10) || 34)), role: metier, dept: requestedBoss ? requestedBoss.dept || metier : metier,
    base: base || "", domaine, methode: short(i.methode, 300), personality: short(i.caractere, 160), past: short(i.parcours, 200), boss: boss ? boss.id : "",
    face: least(FACES[genre], hired.map(x => x.face).concat(e.man ? "n2" : [])), voice: least(VOICES[genre], hired.map(x => x.voice)) };
  return propose(e, "embauche", fiche, "Engager " + fiche.name + ", " + metier + (boss ? ", sous la responsabilité de " + first(boss) : ""), domaine + (fiche.personality ? ". " + fiche.personality : ""), i.raison);
}
function assign(e, i) {
  const to = e.people.find(x => first(x) === i.prenom && x.id !== "noemie"), t = short(i.tache, 200), bare = s => plain(s).replace(/\b(le|la|les|l|de|des|du|d|un|une|et|a)\b/g, " ").split(/\s+/).filter(Boolean);
  if (!to || !t) return { ok: false, msg: "Rien n'est noté : employé ou tâche manquant." };
  const near = (id, t) => { const w = bare(t); return work(e.game, id).map(x => ({ x, n: w.filter(y => bare(x.text).includes(y)).length / (w.length || 1) })).filter(o => o.n >= .6).sort((a, b) => b.n - a.n).map(o => o.x)[0]; };
  if (i.action !== "confier") {
    const it = near(to.id, t); if (!it) return { ok: false, msg: first(to) + " n'a pas cette tâche dans la liste." };
    dossier.remove(e.game, to.id, it);
    const trained = i.action === "terminer" ? (() => {
      const text = plain(it.text).toLowerCase(), map = [
        [/moteur|propulsion|ergol|allumage/, "propulsion"], [/reservoir|structure|etage|separation/, "structures"],
        [/orbite|trajectoire|guidage|delta.?v/, "guidage"], [/tir|lancement|pas de tir|procedure/, "operations"],
        [/satellite|instrument|charge utile|batterie/, "charge_utile"], [/antenne|reseau|radio|telecom/, "reseau"],
        [/securite|risque|fiabilite|controle/, "securite"], [/budget|cout|finance|contrat/, "finance"],
        [/recuperation|atterrissage|rentree/, "recuperation"], [/architecture|integration|systeme/, "architecture"]
      ];
      const match = map.find(([re, id]) => re.test(text) && competences.nodes(to.id).some(n => n.id === id));
      const skill = match ? match[1] : (competences.nodes(to.id).some(n => n.id === "analyse") ? "analyse" : "communication");
      return competences.award(e.game, to.id, skill, 30, "tâche terminée");
    })() : null;
    return { ok: true, msg: "Tâche " + (i.action === "terminer" ? "terminée" : "retirée") + " chez " + first(to) + " : " + it.text + (trained && trained.ok ? " — " + trained.msg : "") };
  }
  const who = e.people.find(x => near(x.id, t)); if (who) return { ok: false, msg: "Rien de changé : " + first(who) + " s'en occupe déjà (« " + near(who.id, t).text + " »). Dis-le au directeur." };
  dossier.add(e.game, to.id, "tache", t); const n = work(e.game, to.id).length;
  return { ok: true, msg: "Confié à " + first(to) + " : " + t + (n >= LOAD ? ". Il ou elle a maintenant " + n + " tâches, c'est trop : propose de répartir, ou un adjoint" : "") };
}
// Un notaire, une avocate, un banquier : quelqu'un de l'extérieur vient, fait son travail et repart. Il ne compte pas dans l'équipe,
// et le même revient si on le rappelle. Rend { msg, fiche } ; sans fiche, personne ne vient.
const visitTool = () => ({ name: VISIT, description: "Faire venir tout de suite quelqu'un de l'extérieur dont le directeur a besoin ou qu'il réclame : notaire, avocat, banquier, journaliste, médecin, architecte… Imagine un professionnel crédible, sans lui demander de détails. Il entre juste après ta réponse et repart une fois son travail fait. Ce n'est pas une embauche.", input_schema: { type: "object", properties: {
  prenom: { type: "string" }, nom: { type: "string" }, genre: { type: "string", enum: ["f", "h"] }, metier: { type: "string", description: "« notaire », « banquière »." }, methode: { type: "string", description: "Comment il travaille, à la deuxième personne : « tu relis chaque clause à voix haute »." }, caractere: { type: "string", description: "Deux ou trois traits, avec du relief." }, motif: { type: "string", description: "Ce que le directeur attend de lui, en une phrase." } }, required: ["prenom", "nom", "genre", "metier", "motif"] } });
function visit(e, i) {
  i = i || {};
  const prenom = short(i.prenom, 24).split(" ")[0], metier = short(i.metier, 60), motif = short(i.motif, 200), genre = i.genre === "h" ? "h" : "f"; if (!prenom || !metier) return { msg: "Personne n'est appelé : il manque le nom ou le métier." };
  const known = e.all.find(x => x.visitor && x.game === String(e.game || "") && plain(x.role) === plain(metier)), taken = e.all.concat(e.people).some(x => x !== known && plain(first(x)) === plain(prenom));
  if (!known && taken) return { msg: "Personne n'est appelé : quelqu'un porte déjà le prénom " + prenom + ". Choisis-en un autre et rappelle l'outil." };
  const fiche = known ? Object.assign({}, known, { motif, status: "active" }) : { id: "vis" + Date.now().toString(36), recruit: true, visitor: true, game: String(e.game || ""), status: "active", name: (prenom + " " + short(i.nom, 30)).trim(), genre, role: metier, dept: "Extérieur", domaine: metier, methode: short(i.methode, 300) || "tu écoutes la demande, tu la traduis en actes simples et tu dis franchement ce qui coince", personality: short(i.caractere, 160), motif, face: FACES[genre][0], voice: VOICES[genre][0] };
  try { e.save(fiche); } catch (x) { return { msg: "Personne n'est appelé : la fiche n'a pas pu être enregistrée." }; }
  return { fiche, msg: fiche.name + ", " + fiche.role + ", " + (known ? "que l'entreprise connaît déjà, " : "") + "arrive juste après ta réponse. Annonce-le en une phrase, sans parler à sa place." };
}
const staffOf = e => e.people.filter(x => !x.visitor);
// e : { game, people (en poste), all (toutes les fiches), cap, man (secrétaire homme), save(fiche) }
function run(name, i, e) {
  i = i || {};
  if (name === "confier") return assign(e, i);
  if (name === "proposer_embauche") return { msg: hire(e, i) };
  const x = e.people.find(y => first(y) === i.prenom && y.id !== "noemie"); if (!x) return { msg: "Rien n'est proposé : personne de ce prénom en poste." };
  if (x.id === "esteban") return { msg: "Impossible : le directeur général fondateur ne peut pas être retiré de l'organigramme." };
  const l = work(e.game, x.id);
  const all = Array.isArray(e.all) ? e.all : e.people;
  const manager = all.find(y => y.id === x.boss && y.status !== "fired" && y.id !== x.id) ||
    all.find(y => y.id === "esteban" && y.status !== "fired" && y.id !== x.id);
  const reports = all.filter(y => y.id !== x.id && y.status !== "fired" && y.boss === x.id);
  if (reports.length && !manager) return { msg: "Départ non proposé : impossible de réaffecter les personnes qui dépendent de " + first(x) + ". Corrige d'abord leur rattachement." };
  const fiche = Object.assign({}, x, { status: "fired" });
  const changes = reports.map(y => Object.assign({}, y, { boss: manager.id })).concat(fiche);
  const detail = (l.length ? l.length + " tâche(s) à redonner : " + l.map(t => t.text).join(" ; ") : "Aucune tâche en cours") +
    (reports.length ? ". " + reports.length + " personne(s) seront rattachées à " + first(manager) : "");
  return { msg: propose(e, "départ", fiche, "Se séparer de " + x.name + ", " + x.role, detail, i.raison, changes) };
}

function confirm(id, by) {
  if (!pending() || (id && id !== p.id)) return { ok: false, msg: "Cette proposition n'est plus en attente." };
  try {
    const changes = Array.isArray(p.changes) && p.changes.length ? p.changes : [p.fiche];
    const saved = p.save(changes.length === 1 ? changes[0] : changes);
    if (saved === false) throw new Error("écriture refusée");
  } catch (e) { p.status = "failed"; p.result = "Les changements de personnel n'ont pas pu être enregistrés."; note("failed"); return { ok: false, msg: p.result }; }
  p.status = "done"; p.by = by; p.at = Date.now(); p.result = p.kind === "départ" ? p.fiche.name + " ne fait plus partie de l'équipe." : p.fiche.name + " fait partie de l'équipe, au poste : " + p.fiche.role + ".";
  note("done"); return { ok: true, msg: p.result };
}
function cancel(id) {
  if (!pending() || (id && id !== p.id)) return { ok: false, msg: "Cette proposition n'est plus en attente." };
  p.status = "cancelled"; note("cancelled"); return { ok: true, msg: "Proposition annulée, l'équipe ne change pas." };
}

// Le tableau de l'équipe, pour la secrétaire seule.
function inject(e) {
  const roster = Array.isArray(e.all) ? e.all : e.people;
  const load = x => { const l = work(e.game, x.id), boss = roster.find(y => y.id === x.boss); return first(x) + ", " + x.role + (boss ? ", adjoint de " + first(boss) : "") + " : " + (l.length ? l.map(t => t.text).join(" ; ") + (l.length >= LOAD ? " (SURCHARGE, " + l.length + " tâches)" : "") : "aucune tâche en cours"); };
  const lost = e.all.filter(x => !e.people.some(y => y.id === x.id)).map(x => ({ x, l: work(e.game, x.id) })).filter(o => o.l.length);
  return "\n\n[ÉQUIPE, que tu gères pour le directeur : " + staffOf(e).length + " personnes en poste, toi comprise, " + e.cap + " au maximum. " + staffOf(e).filter(x => x.id !== "noemie").map(load).join(" | ") + "." +
    (lost.length ? " Sans titulaire, à redonner : " + lost.map(o => o.l.map(t => t.text).join(" ; ") + " (laissé par " + first(o.x) + ")").join(" | ") + "." : "") +
    " Quand il demande un travail ou un nouvel employé, regarde d'abord qui s'en occupe déjà et dis-le-lui. Répartis selon les métiers et la charge. Une équipe réduite coûte moins : une embauche ne se propose que si aucun métier présent ne convient, un adjoint que pour une surcharge. N'invente ni tâche ni surcharge.]" +
    (pending(e.game) ? "\n\n[ÉQUIPE, EN ATTENTE DE SON ACCORD : « " + p.label + " ». Rien n'est fait. S'il veut un autre profil, propose à nouveau.]" : "");
}
// Pour un adjoint et son responsable.
function rank(me, people) {
  const boss = people.find(x => x.id === me.boss), team = people.filter(x => x.boss === me.id);
  return boss || team.length ? "\n\n[HIÉRARCHIE : " + (boss ? "ton responsable est " + first(boss) + ", tu l'aides et tu le dis si tu n'es pas d'accord avec lui." : "") + (team.length ? " Tu as sous ta responsabilité : " + team.map(x => first(x) + " (" + roles.domain(x) + ")").join(", ") + "." : "") + "]" : "";
}
module.exports = { NAMES, VISIT, visitTool, visit, tools, run, pending, status, confirm, cancel, inject, rank, cap, work, CAP };
