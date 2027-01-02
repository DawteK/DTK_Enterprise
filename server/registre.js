"use strict";
/*
 Le registre des actions, par partie : ce qui a été proposé, validé, refusé, réussi, échoué ou resté sans réponse.
 L'IA ne l'écrit jamais. Chaque ligne vient du code qui agit (mod.js, fly.js, carnet, écran), avec le résultat reçu.
 C'est la mémoire sûre de l'équipe : la conversation, elle, peut avoir annoncé une chose et le jeu en avoir fait une autre.
*/
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { DATA } = require("./paths");
const FILE = path.join(DATA, "registre.json"), MAX = 300;
const STATE = {
  pending: "PROPOSÉ, attend l'accord du directeur, rien n'est fait",
  applying: "validé, en cours", confirmed: "validé, en cours", running: "validé, en cours",
  done: "RÉUSSI", failed: "ÉCHOUÉ", unknown: "PAS CONFIRMÉ, on ignore si c'est fait : à vérifier",
  cancelled: "REFUSÉ OU ANNULÉ, rien n'est fait", expired: "SANS RÉPONSE, proposition expirée, rien n'est fait", replaced: "remplacé par une autre proposition, rien n'est fait"
};
let db = null, current = "";
function all() {
  if (db) return db;
  try { db = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) { db = {}; }
  // DTK a été fermé au milieu : une proposition ne vaut plus, une action partie reste sans confirmation.
  for (const l of Object.values(db)) for (const x of l) {
    if (x.status === "pending") x.status = "expired";
    else if (["applying", "confirmed", "running"].includes(x.status)) x.status = "unknown";
  }
  return db;
}
const items = game => { const a = all(), k = String(game || ""); return Object.prototype.hasOwnProperty.call(a, k) ? a[k] : []; };
function write() {
  const tmp = FILE + ".tmp";
  try {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(db));
    fs.renameSync(tmp, FILE);
    return true;
  } catch (e) {
    console.error("registre des actions non enregistré : " + e.message);
    try { fs.rmSync(tmp, { force: true }); } catch (_) {}
    return false;
  }
}
const open = game => { current = String(game || ""); };   // la partie de ce bureau : une action lancée d'un bouton s'y inscrit
const short = (t, n) => String(t || "").replace(/\[/g, "(").replace(/\]/g, ")").replace(/\s+/g, " ").trim().slice(0, n);
// Même id : la ligne est mise à jour, dans la partie où l'action est née.
function put(e) {
  const id = e.id || crypto.randomUUID(), a = all();
  let it = Object.values(a).flat().find(x => x.id === id);
  if (!it) {
    it = { id, at: Date.now(), kind: e.kind };
    a[current] = items(current).concat(it).slice(-MAX);
  }
  Object.assign(it, { label: short(e.label, 240), reason: short(e.reason, 160), status: e.status, result: short(e.result, 300), end: Date.now() });
  write(); return id;
}
// La page dit si une action d'écran a vraiment eu lieu ; elle ne peut toucher à rien d'autre.
function screen(id, ok, result) {
  const it = Object.values(all()).flat().find(x => x.id === id && x.kind === "écran" && x.status === "running"); if (!it) return false;
  Object.assign(it, { status: ok ? "done" : "failed", result: short(result, 300), end: Date.now() }); write(); return true;
}
// Retour en arrière au centre spatial : les manœuvres lancées depuis n'ont pas eu lieu.
function undo(game, since) { const a = all(), k = String(game || ""); if (!items(k).some(x => x.kind === "vol" && x.at >= since)) return; a[k] = items(k).filter(x => x.kind !== "vol" || x.at < since); write(); }
function forget(game) { if (all()[String(game || "")]) { delete db[String(game || "")]; write(); } }

const day = t => new Date(t).toLocaleString("fr-CH", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const line = x => day(x.at) + ", " + x.label + (x.reason ? " (motif : " + x.reason + ")" : "") + " : " + STATE[x.status] + (x.result ? ". " + x.result : "");
const GAME = x => x.kind === "ksp" || x.kind === "vol" || x.kind === "équipe";
// La secrétaire connaît tout ; les autres, ce qui touche à la partie et à l'équipe. Les actions dans le jeu gardent leur place face aux petites choses.
function inject(game, full) {
  const l = items(game), big = l.filter(GAME).slice(full ? -12 : -5), seen = full ? l.filter(x => big.includes(x) || !GAME(x)).filter((x, i, a) => GAME(x) || a.length - i <= 20) : big;
  if (!seen.length) return full ? "\n\n[REGISTRE DES ACTIONS : aucune action enregistrée pour l'instant.]" : "";
  const older = full ? l.length - seen.length : 0;
  return "\n\n[REGISTRE DES ACTIONS de l'entreprise, tenu d'après les confirmations du centre spatial et du bureau, de la plus ancienne à la plus récente" + (older ? " (" + older + " plus anciennes ne sont pas citées)" : "") + " : " + seen.map(line).join(" | ") +
    " | FIN. C'est ta mémoire sûre : elle prime sur la conversation. Seul RÉUSSI veut dire réussi ; PAS CONFIRMÉ n'est ni réussi ni échoué. Si on te parle d'une action absente d'ici, dis que tu n'en as pas la trace. Les relevés du moment priment sur les totaux écrits ici : le directeur a pu dépenser depuis. N'en parle que si c'est utile.]";
}
module.exports = { open, put, screen, items, undo, forget, inject };
