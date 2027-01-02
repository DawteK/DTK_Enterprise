"use strict";
/*
 Le carnet de la secrétaire : notes, comptes rendus et rappels, par partie. Elle ne peut dire « c'est noté »
 que parce que c'est écrit ici ; un rappel sonne à l'heure réelle de l'ordinateur.
*/
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { DATA } = require("./paths");
const FILE = path.join(DATA, "carnet.json"), MAX = 200;
let db = null;
const all = () => { if (!db) { try { db = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) { db = {}; } } return db; };
const items = game => { const a = all(), k = String(game || ""); return Object.prototype.hasOwnProperty.call(a, k) && Array.isArray(a[k]) ? a[k] : []; };
function write(game, l) {
  all()[String(game || "")] = l.slice(-MAX);
  fs.writeFileSync(FILE + ".tmp", JSON.stringify(db)); fs.renameSync(FILE + ".tmp", FILE);   // une erreur d'écriture remonte : rien n'est annoncé comme noté
}
const hour = t => new Date(t).toLocaleString("fr-CH", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" });
function add(game, kind, text, due) {
  const it = { id: crypto.randomUUID(), kind, text: String(text || "").trim().slice(0, 1500), at: Date.now() };
  if (due) it.due = due;
  write(game, items(game).concat(it)); return it;
}
function remove(game, id) { const l = items(game), n = l.filter(x => x.id !== id); if (n.length === l.length) return false; write(game, n); return true; }
// Rappel à donner maintenant : rendu une seule fois, même si deux pages le demandent.
function due(game) {
  const l = items(game), it = l.find(x => x.due && !x.told && x.due <= Date.now()); if (!it) return null;
  it.told = true; write(game, l); return it;
}
function when(i, now) {
  if (Number(i.dans_minutes) > 0) return now + Number(i.dans_minutes) * 60000;
  const m = String(i.heure || "").match(/^(\d{1,2})[:hH](\d{2})?$/); if (!m || +m[1] > 23 || +(m[2] || 0) > 59) return 0;
  const d = new Date(now); d.setHours(+m[1], +(m[2] || 0), 0, 0);
  const day = String(i.jour || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (day) d.setFullYear(+day[1], +day[2] - 1, +day[3]); else if (d <= now) d.setDate(d.getDate() + 1);
  return d.getTime() > now ? d.getTime() : 0;
}
const NAMES = new Set(["noter", "rappeler", "rayer"]);
function tools() {
  return [
    { name: "noter", description: "Écrire dans ton carnet : une note que le directeur te dicte, ou le compte rendu d'une réunion (décisions, qui fait quoi, points ouverts, seulement ce qui a été dit).", input_schema: { type: "object", properties: { genre: { type: "string", enum: ["note", "compte rendu"] }, texte: { type: "string" } }, required: ["genre", "texte"] } },
    { name: "rappeler", description: "Programmer un rappel ou un rendez-vous à l'heure réelle : tu préviendras le directeur de vive voix. Donne dans_minutes, OU heure (HH:MM) et au besoin jour (AAAA-MM-JJ). Sans moment donné, demande-le.", input_schema: { type: "object", properties: { texte: { type: "string" }, dans_minutes: { type: "number" }, heure: { type: "string" }, jour: { type: "string" } }, required: ["texte"] } },
    { name: "rayer", description: "Rayer une ligne du carnet par son numéro, si le directeur le demande ou si c'est fait.", input_schema: { type: "object", properties: { numero: { type: "integer" } }, required: ["numero"] } }
  ];
}
// shown : la liste telle que l'IA l'a lue, pour que les numéros désignent les bonnes lignes.
function run(game, name, i, shown) {
  i = i || {};
  const no = msg => ({ ok: false, msg }), yes = msg => ({ ok: true, msg });
  try {
    if (name === "rayer") { const it = shown[Number(i.numero) - 1]; return it && remove(game, it.id) ? yes("Rayé du carnet : " + it.text.slice(0, 80)) : no("Rien n'est rayé : ce numéro n'existe pas."); }
    if (!String(i.texte || "").trim()) return no("Rien n'est écrit : le texte manque.");
    if (name === "noter") { const it = add(game, i.genre === "compte rendu" ? "compte rendu" : "note", i.texte); return yes("C'est écrit dans le carnet : " + it.text.slice(0, 120)); }
    const t = when(i, Date.now()); if (!t) return no("Aucun rappel programmé : il me faut un moment précis, à venir.");
    add(game, "rappel", i.texte, t); return yes("Rappel programmé pour " + hour(t) + " : " + String(i.texte).slice(0, 120));
  } catch (e) { return no("Rien n'est enregistré : le carnet n'a pas pu être écrit."); }
}
const shown = game => items(game).filter(x => !x.told).slice(-15);
function inject(l) {
  return "\n\n[TON CARNET, il est " + hour(Date.now()) + " (heure réelle) : " + (l.length ? l.map((x, n) => (n + 1) + ". " + x.kind + (x.due ? " pour " + hour(x.due) : "") + " : " + x.text.replace(/\s+/g, " ").slice(0, 200)).join(" | ") : "vide") + ".]";
}
module.exports = { items, remove, due, when, tools, run, shown, inject, NAMES };
