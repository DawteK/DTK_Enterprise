"use strict";
/*
 Mémoire des personnages (RP) — stockage durable et solide.
 Utilise SQLite intégré à Node (node:sqlite, aucune dépendance à installer) quand il
 est disponible ; sinon, repli transparent sur un fichier JSON. Dans les deux cas,
 si un ancien fichier rpmem.json existe, il est repris sans perte au démarrage.

 Clé : (entreprise, personnage). On stocke la transcription (liste de messages
 {role, content}) et la date de mise à jour.
*/
const fs = require("fs");
const path = require("path");

const DIR = __dirname;
const DB_PATH = path.join(DIR, "dtk.db");
const JSON_PATH = path.join(DIR, "rpmem.json");

let mode = "json";   // "sqlite" ou "json"
let db = null;       // handle SQLite
let jsonCache = null; // { "company\u0000char": {messages, updated} }

function _loadJson() {
  if (jsonCache) return jsonCache;
  try {
    jsonCache = JSON.parse(fs.readFileSync(JSON_PATH, "utf8"));
  } catch (e) {
    jsonCache = {};
  }
  return jsonCache;
}
function _saveJson() {
  try { fs.writeFileSync(JSON_PATH, JSON.stringify(jsonCache || {})); } catch (e) {}
}
const _k = (company, character) => String(company || "") + "\u0000" + String(character || "");

function init() {
  try {
    const { DatabaseSync } = require("node:sqlite");
    db = new DatabaseSync(DB_PATH);
    db.exec("CREATE TABLE IF NOT EXISTS rpmem (company TEXT, character TEXT, messages TEXT, updated INTEGER, PRIMARY KEY(company, character))");
    mode = "sqlite";
    // Reprise sans perte d'un ancien rpmem.json, une seule fois.
    if (fs.existsSync(JSON_PATH)) {
      const old = _loadJson();
      const has = db.prepare("SELECT COUNT(*) n FROM rpmem").get().n;
      if (!has) {
        const ins = db.prepare("INSERT OR REPLACE INTO rpmem(company,character,messages,updated) VALUES(?,?,?,?)");
        for (const key of Object.keys(old)) {
          const [company, character] = key.split("\u0000");
          const v = old[key] || {};
          ins.run(company || "", character || "", JSON.stringify(v.messages || []), v.updated || Date.now());
        }
      }
      try { fs.renameSync(JSON_PATH, JSON_PATH + ".migrated"); } catch (e) {}
    }
  } catch (e) {
    mode = "json";           // node:sqlite indisponible : repli JSON
    _loadJson();
  }
  return mode;
}

function getMemory(company, character) {
  if (mode === "sqlite") {
    const row = db.prepare("SELECT messages FROM rpmem WHERE company=? AND character=?").get(String(company || ""), String(character || ""));
    if (!row) return [];
    try { return JSON.parse(row.messages) || []; } catch (e) { return []; }
  }
  const c = _loadJson();
  return (c[_k(company, character)] || {}).messages || [];
}

function setMemory(company, character, messages) {
  const trimmed = (messages || []).slice(-80); // borne : on garde les 80 derniers tours
  const now = Date.now();
  if (mode === "sqlite") {
    db.prepare("INSERT OR REPLACE INTO rpmem(company,character,messages,updated) VALUES(?,?,?,?)")
      .run(String(company || ""), String(character || ""), JSON.stringify(trimmed), now);
    return;
  }
  const c = _loadJson();
  c[_k(company, character)] = { messages: trimmed, updated: now };
  _saveJson();
}

function clearMemory(company, character) {
  if (mode === "sqlite") {
    db.prepare("DELETE FROM rpmem WHERE company=? AND character=?").run(String(company || ""), String(character || ""));
    return;
  }
  const c = _loadJson();
  delete c[_k(company, character)];
  _saveJson();
}

module.exports = { init, getMemory, setMemory, clearMemory, backend: () => mode };
