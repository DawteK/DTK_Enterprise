"use strict";
// Journal événementiel DTK — indépendant de la mémoire conversationnelle.
// Écriture atomique, historique borné et repli sans dépendance externe.
const fs = require("fs");
const path = require("path");
const FILE = path.join(__dirname, "events.json");
const MAX_EVENTS = 500;

function read() {
  try {
    const value = JSON.parse(fs.readFileSync(FILE, "utf8"));
    return Array.isArray(value) ? value : [];
  } catch (_) { return []; }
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
  const tmp = FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(kept, null, 2), "utf8");
  fs.renameSync(tmp, FILE);
  return item;
}
function list(limit) {
  const n = Math.max(1, Math.min(100, Number(limit) || 30));
  return read().slice(-n).reverse();
}
module.exports = { record, list };
