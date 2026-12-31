"use strict";
/*
 Le dossier personnel de chaque employé, par partie : les avis qu'il a donnés et ce que le directeur lui a confié.
 Lui seul le lit. Il le tient par des marques en fin de réplique, « [confié : …] », « [avis : …] », « [retiens : …] » et « [fini : 2] », retirées
 avant l'affichage et la voix : pas d'appel en plus, donc ni attente ni coût. La secrétaire a son carnet, et voit les tâches de tous (equipe.js).
*/
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { DATA } = require("./paths");
const FILE = path.join(DATA, "dossiers.json"), MAX = { avis: 6, tache: 12, souvenir: 20 }, MARK = /\[\s*(confi[ée]|avis|fini|retiens)(?![a-zà-ÿ])[\s:]*([^\]]*)\]/gi;
let db = null;
const all = () => { if (!db) { try { db = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) { db = {}; } } return db; };
const key = (game, id) => String(game || "") + "\u0000" + id;
const items = (game, id) => all()[key(game, id)] || [];
function write() { try { fs.writeFileSync(FILE + ".tmp", JSON.stringify(db)); fs.renameSync(FILE + ".tmp", FILE); } catch (e) { console.error("dossiers non enregistrés : " + e.message); } }
const strip = t => String(t || "").replace(MARK, "").replace(/[ \t]{2,}/g, " ").trim();

// Les marques [fini : n] soumettent un résultat ; elles ne valident jamais le travail.
function keep(game, id, text) {
  const raw = String(text || ""), marks = [...raw.matchAll(MARK)]; if (!marks.length) return;
  for (const m of marks.filter(x => /fini/i.test(x[1]))) submit(game, id, parseInt(m[2], 10), strip(raw.slice(0, m.index)));
  for (const m of marks.filter(x => !/fini/i.test(x[1]))) add(game, id, /avis/i.test(m[1]) ? "avis" : /retiens/i.test(m[1]) ? "souvenir" : "tache", m[2]);
}
function submit(game, id, index, summary) {
  const l = items(game, id), it = l[index - 1];
  if (!it || it.kind !== "tache" || it.status === "validated" || it.status === "submitted") return false;
  if (!it.id) it.id = crypto.randomUUID(); // migration douce des anciennes tâches déjà enregistrées
  it.status = "submitted"; it.submittedAt = Date.now(); it.result = String(summary || "").trim().slice(0, 500);
  put(game, id, l); return true;
}
function validate(game, id, taskId, reviewer, approved, note) {
  const l = items(game, id), it = l.find(x => x.kind === "tache" && x.id === taskId);
  if (!it || it.status !== "submitted") return { ok: false, msg: "Cette tâche n'a pas de résultat soumis à vérifier." };
  it.status = approved ? "validated" : "in_progress"; it.reviewedAt = Date.now(); it.reviewedBy = String(reviewer || "directeur");
  it.review = String(note || "").trim().slice(0, 500); put(game, id, l);
  return { ok: true, task: it, msg: approved ? "Travail validé." : "Travail refusé : retour à l'employé pour correction." };
}
function put(game, id, l) { all()[key(game, id)] = l; write(); }
function add(game, id, kind, t) {
  const text = String(t).replace(/\s+/g, " ").trim().slice(0, 200), l = items(game, id); if (!text || l.some(x => x.text === text)) return;
  const next = l.concat({ id: crypto.randomUUID(), at: Date.now(), kind, text, ...(kind === "tache" ? { status: "assigned" } : {}) }), old = next.filter(x => x.kind === kind).slice(0, -MAX[kind]); put(game, id, next.filter(x => !old.includes(x)));
}
const remove = (game, id, it) => put(game, id, items(game, id).filter(x => x !== it));
// Oublier une conversation efface ses avis, pas le travail confié ; sans id, toute la partie disparaît.
function forget(game, id) { if (id) return items(game, id).length && put(game, id, items(game, id).filter(x => x.kind === "tache")); for (const k of Object.keys(all())) if (k.startsWith(key(game, ""))) delete db[k]; write(); }
// clerk : la secrétaire, dont les tâches sont dans son carnet.
const KEEP = { avis: ", ton avis : ", tache: ", tâche confiée : ", souvenir: ", tu retiens : " };
function inject(game, id, clerk) {
  const l = items(game, id);
  return "\n\n[TON DOSSIER, que toi seul tiens : " + (l.map((x, i) => (i + 1) + ". " + new Date(x.at).toLocaleDateString("fr-CH", { day: "2-digit", month: "2-digit" }) + KEEP[x.kind] + x.text + (x.kind === "tache" && x.status === "submitted" ? " [résultat soumis, en attente de vérification]" : x.kind === "tache" && x.status === "validated" ? " [travail validé]" : x.kind === "tache" && x.status === "in_progress" ? " [correction demandée]" : "")).join(" | ") || "vide") +
    ". Sers-t'en quand le sujet s'y prête, sans le réciter ; tiens-toi à tes avis, ou dis ce qui t'a fait changer. Quand il t'apprend une chose qui comptera encore dans un mois, sur lui, sur vous ou sur ses projets, termine par [retiens : une phrase courte]. Si tu prends position sur un choix qui compte, termine par [avis : une phrase courte]. " +
    (clerk ? "Quand un employé t'a remis un résultat, tu peux le soumettre au directeur avec [fini : son numéro] ; cela ne vaut jamais validation. Il ne voit pas ces marques.]"
      : "S'il te confie un travail, termine par [confié : une phrase courte]. Quand tu as un résultat à remettre, termine par [fini : son numéro] et donne un compte rendu concret juste avant. Cette marque soumet ton résultat ; elle ne valide pas le travail et ne donne aucun XP. Tu n'avances pas entre deux conversations : n'annonce aucun progrès que les relevés ou un calcul ne montrent pas.]");
}
module.exports = { items, add, remove, keep, submit, validate, strip, forget, inject };
