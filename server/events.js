"use strict";
// Journal événementiel DTK — indépendant de la mémoire conversationnelle.
// Écriture atomique, historique borné et repli sans dépendance externe.
const fs = require("fs");
const path = require("path");
const FILE = path.join(__dirname, "events.json");
const MAX_EVENTS = 500;

function read() {
  let raw;
  try { raw = fs.readFileSync(FILE, "utf8"); }
  catch (error) {
    if (error && error.code === "ENOENT") return [];
    throw error;
  }
  let value;
  try { value = JSON.parse(raw); }
  catch (error) { throw new Error("Journal événements JSON invalide : " + error.message); }
  if (!Array.isArray(value)) throw new Error("Structure invalide dans events.json");
  return value;
}
function record(event) {
  const events = read();
  const item = {
    id: Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8),
    at: new Date().toISOString(),
    type: String(event.type || "info").slice(0, 32),
    source: String(event.source || "dtk").slice(0, 32),
    title: String(event.title || "Événement").slice(0, 120),
    detail: String(event.detail || "").slice(0, 500)
  };
  events.push(item);
  const kept = events.slice(-MAX_EVENTS);
  const tmp = FILE + "." + process.pid + "." + Math.random().toString(36).slice(2) + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(kept, null, 2), "utf8");
  fs.renameSync(tmp, FILE);
  return item;
}
function list(limit) {
  const n = Math.max(1, Math.min(100, Number(limit) || 30));
  return read().slice(-n).reverse();
}
module.exports = { record, list };
