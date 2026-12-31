"use strict";
/*
 Le dossier personnel de chaque employé, par partie : les avis qu'il a donnés et ce que le directeur lui a confié.
 Lui seul le lit. Il le tient par des marques en fin de réplique, « [confié : …] », « [avis : …] », « [retiens : …] » et « [fini : 2] », retirées
 avant l'affichage et la voix : pas d'appel en plus, donc ni attente ni coût. La secrétaire a son carnet, et voit les tâches de tous (equipe.js).
*/
const fs = require("fs"), path = require("path");
const { DATA } = require("./paths");
const FILE = path.join(DATA, "dossiers.json"), MAX = { avis: 6, tache: 12, souvenir: 20 }, MARK = /\[\s*(confi[ée]|avis|fini|retiens)(?![a-zà-ÿ])[\s:]*([^\]]*)\]/gi;
let db = null;
const all = () => { if (!db) { try { db = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) { db = {}; } } return db; };
const key = (game, id) => String(game || "") + "\u0000" + id;
const items = (game, id) => all()[key(game, id)] || [];
function write() {
  const tmp = FILE + ".tmp";
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, FILE);
    return true;
  } catch (e) {
    console.error("dossiers non enregistrés : " + e.message);
    try { fs.rmSync(tmp, { force: true }); } catch (_) {}
    return false;
  }
}
const strip = t => String(t || "").replace(MARK, "").replace(/[ \t]{2,}/g, " ").trim();

// Range les marques d'une réplique. Les numéros sont ceux que la personne avait sous les yeux.
function keep(game, id, text) {
  const marks = [...String(text || "").matchAll(MARK)]; if (!marks.length) return;
  const seen = items(game, id), done = marks.filter(m => /fini/i.test(m[1])).map(m => seen[parseInt(m[2], 10) - 1]), add = marks.filter(m => !/fini/i.test(m[1]));
  put(game, id, seen.filter(x => !done.includes(x)));
  for (const m of add) module.exports.add(game, id, /avis/i.test(m[1]) ? "avis" : /retiens/i.test(m[1]) ? "souvenir" : "tache", m[2]);
}
function put(game, id, l) { all()[key(game, id)] = l; write(); }
function add(game, id, kind, t) {
  const text = String(t).replace(/\s+/g, " ").trim().slice(0, 200), l = items(game, id); if (!text || l.some(x => x.text === text)) return;
  const next = l.concat({ at: Date.now(), kind, text }), old = next.filter(x => x.kind === kind).slice(0, -MAX[kind]); put(game, id, next.filter(x => !old.includes(x)));
}
const remove = (game, id, it) => put(game, id, items(game, id).filter(x => x !== it));
// Oublier une conversation efface ses avis, pas le travail confié ; sans id, toute la partie disparaît.
function forget(game, id) { if (id) return items(game, id).length && put(game, id, items(game, id).filter(x => x.kind === "tache")); for (const k of Object.keys(all())) if (k.startsWith(key(game, ""))) delete db[k]; write(); }
// clerk : la secrétaire, dont les tâches sont dans son carnet.
const KEEP = { avis: ", ton avis : ", tache: ", tâche confiée : ", souvenir: ", tu retiens : " };
function inject(game, id, clerk) {
  const l = items(game, id);
  return "\n\n[TON DOSSIER, que toi seul tiens : " + (l.map((x, i) => (i + 1) + ". " + new Date(x.at).toLocaleDateString("fr-CH", { day: "2-digit", month: "2-digit" }) + KEEP[x.kind] + x.text).join(" | ") || "vide") +
    ". Sers-t'en quand le sujet s'y prête, sans le réciter ; tiens-toi à tes avis, ou dis ce qui t'a fait changer. Quand il t'apprend une chose qui comptera encore dans un mois, sur lui, sur vous ou sur ses projets, termine par [retiens : une phrase courte]. Si tu prends position sur un choix qui compte, termine par [avis : une phrase courte]. " +
    (clerk ? "Quand un point ne vaut plus, termine par [fini : son numéro]. Il ne voit pas ces marques.]"
      : "S'il te confie un travail, termine par [confié : une phrase courte]. Quand un point est réglé, termine par [fini : son numéro]. Il ne voit pas ces marques. Tu n'avances pas entre deux conversations : n'annonce aucun progrès que les relevés ou un calcul ne montrent pas.]");
}
module.exports = { items, add, remove, keep, strip, forget, inject };
