"use strict";
// Serveur auto-hébergé DTK Enterprise : sert le jeu, sauvegarde locale, scènes RP via l'API Claude.
// Chaque joueur lance CE serveur chez lui avec SA PROPRE clé API (dans .env, jamais dans le dépôt).
try { require("dotenv").config(); } catch (e) {}
const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));

const ROOT = path.join(__dirname, "..");
const SAVES = path.join(__dirname, "saves.json");
const USAGE = path.join(__dirname, "usage.json");
const STAFF = path.join(__dirname, "staff.json");

const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return d; } };
const wr = (f, o) => { try { fs.writeFileSync(f, JSON.stringify(o, null, 2)); } catch (e) {} };
const month = () => new Date().toISOString().slice(0, 7);

// ---- Sauvegardes (par clé) ----
app.get("/api/save", (req, res) => {
  const key = req.query.key; if (!key) return res.status(400).json({ error: "clé requise" });
  res.json({ data: (rd(SAVES, {})[key]) || null });
});
app.post("/api/save", (req, res) => {
  const { key, data } = req.body || {}; if (!key) return res.status(400).json({ error: "clé requise" });
  const db = rd(SAVES, {}); db[key] = data; wr(SAVES, db); res.json({ ok: true });
});

// ---- Personnel (base de données) ----
app.get("/api/staff", (req, res) => res.json(rd(STAFF, { people: [] })));
app.post("/api/staff/:id", (req, res) => {
  const db = rd(STAFF, { people: [] });
  const i = db.people.findIndex(p => p.id === req.params.id);
  const patch = req.body || {};
  if (i >= 0) db.people[i] = Object.assign({}, db.people[i], patch);
  else db.people.push(Object.assign({ id: req.params.id }, patch));
  db.updated = new Date().toISOString().slice(0, 10);
  wr(STAFF, db); res.json({ ok: true, people: db.people.length });
});

// ---- Budget ----
const spent = () => (rd(USAGE, {})[month()]) || 0;
const addSpent = c => { const u = rd(USAGE, {}); u[month()] = (u[month()] || 0) + c; wr(USAGE, u); };
const priceFor = u => {
  const pin = +(process.env.PRICE_IN || 0.8), pout = +(process.env.PRICE_OUT || 4);
  return ((u.input_tokens || 0) / 1e6) * pin + ((u.output_tokens || 0) / 1e6) * pout;
};
app.get("/api/usage", (req, res) => res.json({ month: month(), spent: Math.round(spent() * 100) / 100, budget: +(process.env.MONTHLY_BUDGET || 50) }));

// ---- Scène RP (proxy API Claude, prompt construit depuis la fiche) ----
function sysFor(p) {
  const fam = p.family ? [p.family.situation, p.family.enfants, p.family.autres].filter(Boolean).join(" · ") : "—";
  return `Tu es ${p.name}, ${p.role} chez DTK Enterprise (univers de fiction).
Âge : ${p.age} ans. Service : ${p.dept}. Embauché(e) le ${p.hired}${p.status === "fired" ? ", viré(e) le " + p.firedOn : ""}.
Formation : ${p.diploma} (${p.school}). Compétences : ${(p.skills || []).join(", ")}.
Famille : ${fam}.
Passé : ${p.past}
Personnalité : ${p.personality}
Rapport au directeur : ${p.relationToDirector}
Le joueur est Esteban, directeur général et fondateur (DawteK). Parle en français, reste toujours dans ton personnage, vivant et réactif ; décris brièvement l'ambiance et tes gestes quand c'est utile. Si un message commence par "HRP:", réponds hors jeu en une phrase puis reprends la scène. Ne contredis pas l'univers : l'ancienne agence est tombée, Victor Kane est le rival, le réseau DTK vise 40 satellites.`;
}
app.post("/api/rp", async (req, res) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(400).json({ error: "clé API absente (copie .env.example en .env et renseigne ANTHROPIC_API_KEY)" });
  const { character, messages } = req.body || {};
  const p = rd(STAFF, { people: [] }).people.find(x => x.id === character);
  if (!p) return res.status(400).json({ error: "personnage inconnu" });
  const budget = +(process.env.MONTHLY_BUDGET || 50);
  if (spent() >= budget) return res.status(402).json({ error: "budget mensuel atteint (" + budget + ")" });
  const msgs = (messages || []).slice(-24).map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 4000) }));
  try {
    const r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: process.env.MODEL || "claude-3-5-haiku-latest", max_tokens: +(process.env.MAX_TOKENS || 400), system: sysFor(p), messages: msgs })
    });
    const j = await r.json();
    if (j.error) return res.status(502).json({ error: j.error.message || "erreur API" });
    if (j.usage) addSpent(priceFor(j.usage));
    res.json({ reply: (j.content && j.content[0] && j.content[0].text) || "" });
  } catch (e) { res.status(502).json({ error: "appel API échoué : " + e.message }); }
});

// ---- Jeu statique (même origine : pas de CORS, pas de mixed-content) ----
app.use(express.static(ROOT));

const PORT = process.env.PORT || 8787;
app.listen(PORT, () => {
  console.log("\n  DTK Enterprise — serveur local");
  console.log("  Jeu     : http://localhost:" + PORT);
  console.log("  Sauvegardes : locales (server/saves.json)");
  console.log("  Scènes RP   : " + (process.env.ANTHROPIC_API_KEY ? "actives (clé API détectée)" : "inactives (ajoute ta clé dans server/.env)"));
  console.log("  Budget  : " + (process.env.MONTHLY_BUDGET || 50) + " / mois\n");
});
