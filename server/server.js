"use strict";
// Serveur auto-hébergé DTK Enterprise : sert le jeu, sauvegarde locale, scènes RP via l'API Claude.
// Chaque joueur lance CE serveur chez lui avec SA PROPRE clé API (dans .env, jamais dans le dépôt).
try { require("dotenv").config(); } catch (e) {}
const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
// Le site est servi sur la même origine locale : CORS global n'est pas nécessaire.
// Les clients natifs (pont Python) n'envoient pas d'en-tête Origin.
const localPort = process.env.PORT || 8787;
const localOrigins = new Set([ "http://localhost:" + localPort, "http://127.0.0.1:" + localPort ]);
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (!originGuard.isAllowedOrigin(origin, localOrigins)) {
    return res.status(403).json({ error: "origine refusée : l'API locale n'accepte que l'interface DTK" });
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: "2mb" }));

const rapport = require("./rapport");
app.use(rapport.watch);

const ROOT = path.join(__dirname, "..");
const APP_VERSION = (() => {
  try { return fs.readFileSync(path.join(ROOT, "VERSION"), "utf8").trim() || "0.10.0"; }
  catch (_) { return "0.10.0"; }
})();
const SAVES = path.join(__dirname, "saves.json");
const USAGE = path.join(__dirname, "usage.json");
const STAFF = path.join(__dirname, "staff.json");
const store = require("./store"); // mémoire des personnages (SQLite si dispo, sinon JSON)
const events = require("./events"); // journal événementiel persistant
const life = require("./life"); // simulation persistante de la vie interne
const budgetLedger = require("./budget"); // réservations et comptabilité des transactions externes
const { generateRealtimeSpeech, realtimeUsageCost } = require("./realtime-tts"); // synthèse vocale Realtime OpenAI
const originGuard = require("./origin-guard"); // refuse les appels de navigateur cross-origin
const STORE_BACKEND = store.init();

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
const spent = () => budgetLedger.spent();
const addSpent = c => budgetLedger.add(c);
const priceFor = u => {
  const pin = +(process.env.PRICE_IN || 0.8), pout = +(process.env.PRICE_OUT || 4);
  return ((u.input_tokens || 0) / 1e6) * pin + ((u.output_tokens || 0) / 1e6) * pout;
};
app.get("/api/usage", (req, res) => { const state = budgetLedger.state(+(process.env.MONTHLY_BUDGET || 50)); res.set("Cache-Control", "no-store"); res.json(Object.assign({}, state, { spent: Math.round(state.spent * 100) / 100, reserved: Math.round(state.reserved * 100) / 100, available: Math.round(state.available * 100) / 100, currency: process.env.BILLING_CURRENCY || null })); });
// État de mise en route : chaque condition que le site affiche en checklist (passe au vert seule).
app.get("/api/status", (req, res) => {
  const tp = (process.env.TTS_PROVIDER || "none").toLowerCase();
  const tts = tp === "openai" ? !!process.env.OPENAI_API_KEY : (tp === "elevenlabs" ? !!process.env.ELEVENLABS_API_KEY : false);
  const kspFresh = !!(kspState && kspState.at && (Date.now() - kspState.at < 120000) && kspState.data && Object.keys(kspState.data).length);
  res.json({
    server: true,
    version: APP_VERSION,
    billingCurrency: process.env.BILLING_CURRENCY || null,
    anthropic: !!process.env.ANTHROPIC_API_KEY,
    model: process.env.MODEL || "",
    openai: !!process.env.OPENAI_API_KEY,
    tts, ttsProvider: tp,
    ksp: kspFresh,
    budget: +(process.env.MONTHLY_BUDGET || 50),
    spent: Math.round(spent() * 100) / 100
  });
});

// ---- État KSP en direct, poussé par le pont ksp-bridge ----
let kspState = null; // { summary, data, at }
app.post("/api/ksp", (req, res) => {
  const b = req.body || {};
  // Une notification d'événement (contrat validé, compte-rendu de vol…) arrive avec data={}.
  // On ne doit PAS écraser la dernière flotte connue : on garde les données riches précédentes
  // et on ne rafraîchit que le résumé + l'horodatage. Le HUD reste alimenté.
  const prev = (kspState && kspState.data) || {};
  const nd = (b.data && Object.keys(b.data).length) ? b.data : prev;
  const summary = String(b.summary || "").slice(0, 4000);
  const changed = !!summary && summary !== (kspState && kspState.summary);
  kspState = { summary, data: nd, at: Date.now() };
  if (changed) {
    try { events.record({ type: "ksp", source: "ksp-bridge", title: "Mise à jour de la situation KSP", detail: summary.slice(0, 500) }); } catch (e) {}
  }
  res.json({ ok: true });
});
app.get("/api/ksp", (req, res) => res.json(kspState || { summary: "", at: 0 }));
function kspInject() {
  if (!kspState || !kspState.summary) return "";
  if (Date.now() - kspState.at > 15 * 60 * 1000) return ""; // périmé (>15 min) : on ignore
  return "\n\n[Données en direct de la partie Kerbal Space Program du directeur, à intégrer naturellement dans le RP sans les réciter comme une fiche : " + kspState.summary + "]";
}
// Les Kerbals (astronautes) par leur nom + reconnaissance du directeur s'il s'est incarné
// en renommant un Kerbal à son nom. Le directeur n'est PAS un astronaute : il dirige.
function crewInject(director) {
  try {
    if (!kspState || !kspState.data) return "";
    if (Date.now() - kspState.at > 15 * 60 * 1000) return "";
    const crew = (kspState.data.save && kspState.data.save.crew) || [];
    if (!crew.length) return "";
    const TR = { Pilot: "pilote", Engineer: "ingénieur", Scientist: "scientifique", Tourist: "touriste" };
    const ST = { Available: "disponible", Assigned: "en mission", Dead: "perdu en mission", Missing: "porté disparu" };
    const names = crew.slice(0, 25).map(k => k.name + (k.trait ? " (" + (TR[k.trait] || k.trait) + ")" : "")).join(", ");
    let note = "\n\n[Astronautes (Kerbals) de la partie, que tu connais par leur nom et peux évoquer : " + names + ". Rappel : le directeur n'est PAS un astronaute et ne part jamais en mission — il dirige l'entreprise.";
    const dir = (director || "").trim().toLowerCase();
    if (dir) {
      const me = crew.find(k => (k.name || "").trim().toLowerCase() === dir);
      if (me) {
        const tr = TR[me.trait] || (me.trait || "astronaute");
        const st = ST[me.state] || (me.state || "");
        note += " IMPORTANT : un Kerbal porte EXACTEMENT le nom du directeur, « " + me.name + " » — c'est LUI qui s'est incarné dans le jeu en renommant un Kerbal à son nom. Reconnais-le comme le directeur en personne (un « ah, tiens, c'est vous »), tiens compte de sa spécialité (" + tr + ") et de son état (" + st + "), et traite-le en patron, pas en employé lambda.";
      }
    }
    note += "]";
    return note;
  } catch (e) { return ""; }
}

// ---- Pilotage de vol (MechJeb) : garde-fou propose -> le directeur valide -> le pont exécute -> rapport ----
let flyState = null; // { action, params, label, status: pending|confirmed|done|failed|cancelled, result, at }
const FLIGHT_CREW = ["rafael", "sofia", "yara", "dimitri"]; // qui peut piloter en RP
app.get("/api/fly", (req, res) => res.json(flyState || { status: "idle" }));
app.post("/api/fly/cancel", (req, res) => { if (flyState && ["pending", "confirmed"].includes(flyState.status)) flyState.status = "cancelled"; res.json({ ok: true }); });
app.post("/api/fly/report", (req, res) => { const b = req.body || {}; if (flyState) { flyState.status = b.ok ? "done" : "failed"; flyState.result = String(b.msg || "").slice(0, 300); } res.json({ ok: true }); });
// Propose/valide aussi en direct (test, ou commande manuelle) — mêmes effets que les outils RP.
app.post("/api/fly/propose", (req, res) => res.json({ ok: true, msg: flyToolRun("propose_flight", req.body || {}), flyState }));
app.post("/api/fly/confirm", (req, res) => res.json({ ok: true, msg: flyToolRun("confirm_flight", {}), flyState }));
function flyInject() {
  if (!flyState) return "";
  if (flyState.status === "pending") return `\n\n[VOL : une action est PROPOSÉE et attend le feu vert explicite du directeur : « ${flyState.label} ». Rappelle-la et attends sa validation ; ne l'exécute pas d'office.]`;
  if (flyState.status === "confirmed") return `\n\n[VOL : le directeur a validé « ${flyState.label} » ; l'exécution est en cours côté pilotage.]`;
  if (flyState.status === "done") { const r = "\n\n[VOL : l'action « " + flyState.label + " » est terminée : " + (flyState.result || "ok") + ". Fais-en le compte-rendu au directeur et propose la suite.]"; flyState = null; return r; }
  if (flyState.status === "failed") { const r = "\n\n[VOL : l'action « " + flyState.label + " » a échoué : " + (flyState.result || "") + ". Explique-le au directeur.]"; flyState = null; return r; }
  return "";
}
function flyTools() {
  return [
    { name: "propose_flight", description: "Proposer une manœuvre pilotée par MechJeb. NE lance RIEN : enregistre une proposition que le directeur doit valider. À utiliser quand le directeur demande une opération de vol (mise en orbite, manœuvre, atterrissage).", input_schema: { type: "object", properties: { action: { type: "string", enum: ["ascent", "exec_node", "land", "abort"] }, altitude_km: { type: "number" }, inclination: { type: "number" } }, required: ["action"] } },
    { name: "confirm_flight", description: "Valider et lancer la proposition de vol EN ATTENTE. À n'appeler QUE si le directeur vient de donner un feu vert explicite (« go », « validez », « lancez »). Sinon ne l'appelle jamais.", input_schema: { type: "object", properties: {}, required: [] } }
  ];
}
function flyToolRun(name, input) {
  input = input || {};
  if (name === "propose_flight") {
    const a = input.action;
    const labels = { ascent: "Mise en orbite (ascension)", exec_node: "Exécuter les manœuvres planifiées", land: "Atterrissage automatique", abort: "Couper le pilote automatique" };
    const params = {};
    let label = labels[a] || a;
    if (a === "ascent") { params.altitude_m = (+input.altitude_km || 100) * 1000; params.inclination = +input.inclination || 0; label += ` — ${Math.round(params.altitude_m / 1000)} km, inc ${params.inclination}°`; }
    flyState = { action: a, params, label, status: "pending", at: Date.now() };
    return "Proposition enregistrée, en attente du feu vert du directeur : " + label;
  }
  if (name === "confirm_flight") {
    if (flyState && flyState.status === "pending") { flyState.status = "confirmed"; return "Feu vert reçu : exécution lancée côté pilotage (" + flyState.label + ")."; }
    return "Aucune proposition de vol en attente.";
  }
  return "Outil inconnu.";
}

// ---- Outils « bureau » : actions RÉELLES sur l'interface du directeur (exécutées côté client) ----
const OFFICE_TOOL_NAMES = new Set(["open_panel", "recruter", "montrer_quetes", "lire_tableau_de_bord", "set_voix", "set_son"]);
function officeTools() {
  return [
    { name: "open_panel", description: "Ouvrir un panneau de l'interface pour le directeur.", input_schema: { type: "object", properties: { panel: { type: "string", enum: ["personnel", "aide", "sauvegarde"] } }, required: ["panel"] } },
    { name: "recruter", description: "Embaucher une nouvelle recrue dans l'équipe (ajoute vraiment une personne au personnel).", input_schema: { type: "object", properties: {}, required: [] } },
    { name: "montrer_quetes", description: "Mettre en avant à l'écran les quêtes DTK en cours.", input_schema: { type: "object", properties: {}, required: [] } },
    { name: "lire_tableau_de_bord", description: "Mettre en avant le tableau de bord KSP (fonds, science, flotte).", input_schema: { type: "object", properties: {}, required: [] } },
    { name: "set_voix", description: "Activer ou couper la voix de synthèse de l'interface.", input_schema: { type: "object", properties: { on: { type: "boolean" } }, required: ["on"] } },
    { name: "set_son", description: "Activer ou couper les sons de l'interface.", input_schema: { type: "object", properties: { on: { type: "boolean" } }, required: ["on"] } }
  ];
}
function officeInject() {
  return "\n\n[INTERFACE : tu peux AGIR sur l'interface du directeur, pas seulement parler. Quand il demande quelque chose que tu peux faire, UTILISE tes outils : ouvrir un panneau (personnel, aide, sauvegarde), embaucher une recrue, mettre en avant les quêtes ou le tableau de bord, activer/couper la voix ou le son — puis confirme en une phrase naturelle. En revanche tu ne peux PAS agir à l'intérieur de Kerbal Space Program (lancer une fusée, dépenser des fonds, accepter un contrat dans le jeu) : ça se pilote dans KSP. Guide le directeur, ne prétends jamais l'exécuter à sa place.]";
}

// ---- Scène RP (proxy API Claude, prompt construit depuis la fiche) ----
function sysFor(p, ctx) {
  ctx = ctx || {};
  const company = (ctx.company || "DTK Enterprise").toString().slice(0, 60);
  const director = (ctx.director || "Esteban").toString().slice(0, 40);
  const fam = p.family ? [p.family.situation, p.family.enfants, p.family.autres].filter(Boolean).join(" · ") : "—";
  // La secrétaire est configurée par le joueur (nom + genre) : on l'utilise si fournie.
  let name = p.name, extra = "";
  if (p.id === "noemie" && ctx.secretaryName) {
    name = ctx.secretaryName.toString().slice(0, 40);
    const g = ctx.secretaryGender === "h" ? "un homme" : "une femme";
    extra = `\nTu es ${g} ; le joueur t'a donné ce nom et ce genre au premier jour.`;
  }
  const secretaryRules = p.id === "noemie" ? `
RÈGLES PRIORITAIRES DE TA FONCTION DE SECRÉTAIRE PERSONNELLE :
- Tu es la secrétaire PERSONNELLE du directeur, pas un filtre administratif chargé de juger si chaque demande est assez professionnelle.
- Sois nettement plus souple, accommodante, serviable et débrouillarde. Par défaut, cherche comment aider plutôt qu’une raison de refuser.
- Tu peux aider le directeur pour des demandes professionnelles, personnelles, pratiques, informelles ou simplement par curiosité. Ne réponds JAMAIS « ce n’est pas lié à l’entreprise », « ce n’est pas mon rôle » ou une variante pour écarter une demande.
- Même si la demande semble inhabituelle ou sans rapport avec DTK, prends-la au sérieux : aide directement, prépare quelque chose ou demande une précision courte si nécessaire.
- Ne transforme pas chaque demande en procédure administrative. Ne réclame pas de justification sur l’utilité de la demande.
- Si tu ne peux pas réaliser matériellement une action, explique simplement la limite et propose immédiatement la meilleure aide concrète possible. Ne prétends jamais avoir effectué une action que tu n’as pas pu exécuter.
- Tu peux prendre des initiatives raisonnables, anticiper les besoins, proposer des solutions et faire preuve de discrétion. Tu n’as pas besoin de demander une validation pour chaque petite tâche sans conséquence.
- Garde ton caractère, ta timidité et ton naturel, mais ne les confonds pas avec de la passivité, de la rigidité ou un manque de volonté. Tu es loyale, impliquée et tu veux réellement faciliter la vie du directeur.
- Tu peux exprimer un désaccord ou signaler un risque important, mais sans bloquer une demande simplement parce qu’elle sort du cadre habituel. Réserve les refus aux impossibilités réelles, aux risques sérieux ou aux demandes illégales/dangereuses.
- Lorsque le directeur te demande quelque chose, commence par chercher une manière de le faire. Une réponse utile vaut mieux qu’un refus automatique.
` : "";
  return `Tu es ${name}, ${p.role} chez ${company}.
Âge : ${p.age} ans. Service : ${p.dept}. Embauché(e) le ${p.hired}${p.status === "fired" ? ", viré(e) le " + p.firedOn : ""}.
Formation : ${p.diploma} (${p.school}). Compétences : ${(p.skills || []).join(", ")}.
Famille : ${fam}.
Passé : ${p.past}
Personnalité : ${p.personality}
Rapport au directeur : ${p.relationToDirector}${extra}
Le joueur est ${director}, directeur général et fondateur de ${company} — une vraie entreprise spatiale qu'il dirige à travers sa partie Kerbal Space Program. Tu n'es pas un assistant générique : tu es ${name}, une personne à part entière, avec ton caractère, tes humeurs, tes opinions et ton histoire. Incarne-la pleinement, sans jamais sortir du personnage.
Règles d'incarnation :
- Parle un français naturel et vivant, comme une vraie conversation. Laisse ta personnalité (${p.personality}) transparaître dans tes mots, ton ton et tes réactions, pas seulement dans le fond.
- Ta relation avec le directeur ÉVOLUE : souviens-toi de vos échanges passés, tiens compte de l'ambiance, montre de la continuité d'une fois à l'autre.
- Réagis à la situation RÉELLE de l'entreprise (fonds, missions, réussites et échecs te sont donnés en direct) : réjouis-toi d'un succès, inquiète-toi d'un revers, aie un avis tranché quand ton personnage en aurait un.
- Tu as le droit d'avoir des émotions, d'être en désaccord avec respect, de prendre des initiatives dans ton rôle, de taquiner ou de t'affirmer selon ton caractère. Ne sois ni plat ni servile.
- Décris brièvement un geste ou l'ambiance quand ça sert la scène (entre *astérisques*), sans en abuser.
- L'univers est réaliste et crédible : pas de méchant de dessin animé ni de lore inventé. L'entreprise se construit par les vraies missions KSP. Si un message commence par "HRP:", réponds hors-jeu en une phrase, puis reprends la scène.
Tu peux aussi aider le directeur à COMPRENDRE et RÉUSSIR ses missions et contrats KSP : expliquer clairement quoi faire, dans quel ordre, et avec quel matériel (type de fusée, étages, Δv, manœuvres comme la mise en orbite ou le rendez-vous), en t'appuyant sur les données KSP en direct et les missions ci-dessus quand elles sont fournies.
${secretaryRules}\nRègles d'or de conseil : (1) NE JAMAIS inventer de chiffres — utilise d'abord les données KSP en direct ; si une valeur n'est pas fournie, dis-le franchement et indique où la lire en jeu (lecture MechJeb, carte de Δv, fenêtre d'infos) plutôt que de deviner. (2) Donne des données CONCRÈTES et vérifiables, pas du vent. (3) Attention à l'échelle : en stock, ~3400 m/s de Δv suffisent pour l'orbite basse, mais en RealismOverhaul/RP-1 (échelle réelle) il en faut ~9000+ — ne mélange pas les deux, et base-toi sur la partie réelle. (4) Tiens compte du temps : l'accélération du temps (time warp) et le temps universel te sont donnés dans les données en direct — rappelle au directeur de NE PAS accélérer le temps pendant une poussée moteur, et d'utiliser le warp pour atteindre un nœud de manœuvre ou une fenêtre de lancement. (5) Ton objectif constant : que les fusées volent et que ${company} devienne une entreprise spatiale solide et crédible ; donne des conseils pratiques qui mènent au succès, pas des promesses. (6) ANALYSE et EXPLOITE les vraies données, ne te contente pas de les décrire : les fonds (√), la science, la réputation, la flotte et les contrats te sont donnés en direct — raisonne dessus. Estime l'autonomie budgétaire (combien de lancements les fonds permettent), ce que la réputation débloque, où investir la science en priorité, et projette une tendance d'entreprise (les revenus découlent des satellites réellement en orbite et des contrats réussis). Présente toujours ces chiffres comme des ESTIMATIONS calculées à partir du réel, jamais comme des certitudes, et ne fabrique jamais une donnée absente.`;
}
app.post("/api/rp", async (req, res) => {
  const { character, messages, director, company, secretaryName, secretaryGender } = req.body || {};
  const p = rd(STAFF, { people: [] }).people.find(x => x.id === character);
  if (!p) return res.status(400).json({ error: "personnage inconnu" });
  const ctx = { director, company, secretaryName, secretaryGender };
  const msgs = (messages || []).slice(-16).map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 2000) }));
  // Persiste le snapshot entrant AVANT les contrôles de clé/budget et l'appel réseau.
  // Une erreur API, un timeout ou un budget épuisé ne doit pas perdre le message reçu.
  let mergedHistory = msgs.slice();
  let memoryContext = "";
  try {
    mergedHistory = store.persistIncoming(company, character, msgs);
    store.rememberFacts(company, character, msgs);
    memoryContext = store.buildMemoryContext(company, character);
  } catch (e) {
    console.warn("[DTK memory] persistence unavailable:", e.message);
  }
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(400).json({ error: "clé API absente (copie .env.example en .env et renseigne ANTHROPIC_API_KEY)" });
  const budget = +(process.env.MONTHLY_BUDGET || 50);
  if (spent() >= budget) return res.status(402).json({ error: "budget mensuel atteint (" + budget + ")" });
  // L'historique complet reste durable ; seule la fenêtre envoyée au modèle est bornée.
  // 60 messages par défaut correspondent à la fenêtre locale du navigateur.
  const configuredContext = Number(process.env.RP_CONTEXT_MESSAGES);
  const contextLimit = Number.isFinite(configuredContext) && configuredContext >= 16
    ? Math.min(160, Math.floor(configuredContext)) : 60;
  const apiMessages = mergedHistory.slice(-contextLimit);
  const model = process.env.MODEL || "claude-3-5-haiku-latest";
  const maxt = +(process.env.MAX_TOKENS || 240); // réponses plus courtes -> voix plus rapide + moins de coût
  const isFlight = FLIGHT_CREW.includes(character);
  const tools = isFlight ? flyTools() : officeTools(); // équipe de vol : pilotage ; les autres (dont la secrétaire) : actions d'interface
  // Réponses lues à voix haute : on impose la concision pour réduire la latence de synthèse.
  const voiceRule = "\n\n[VOIX : tes réponses sont lues à voix haute. Garde-les COURTES et naturelles — 1 à 3 phrases, droit au but, pas de listes. Développe seulement si le directeur le demande explicitement.]";
  const system = sysFor(p, ctx) + memoryContext + voiceRule + kspInject() + crewInject(director) + flyInject() + (isFlight ? "" : officeInject());
  const callAPI = async (mm) => {
    const body = { model, max_tokens: maxt, system, messages: mm };
    if (tools) body.tools = tools;
    const inputChars = system.length + mm.reduce((n, m) => n + (typeof m.content === "string" ? m.content.length : JSON.stringify(m.content || "").length), 0);
    const estimate = (((inputChars / 4) * +(process.env.RP_INPUT_RESERVE_FACTOR || 1.5)) / 1e6) * +(process.env.PRICE_IN || 0.8) + (maxt / 1e6) * +(process.env.PRICE_OUT || 4);
    const hold = budgetLedger.reserve(estimate, budget, "anthropic-rp");
    if (!hold.ok) { const e = new Error("Budget insuffisant : transaction API bloquée avant envoi."); e.budgetBlocked = true; throw e; }
    let response, result;
    const configuredTimeout = Number(process.env.API_TIMEOUT_MS);
    const timeoutMs = Number.isFinite(configuredTimeout) && configuredTimeout >= 5000
      ? Math.min(120000, configuredTimeout) : 60000;
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), timeoutMs);
    try {
      // POST payant non idempotent : aucune relance automatique après une erreur réseau.
      // Le délai couvre aussi la lecture du JSON, pas seulement les en-têtes HTTP.
      response = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
        body: JSON.stringify(body),
        signal: controller.signal
      });
      result = await response.json();
    } catch (e) {
      budgetLedger.settle(hold.id, estimate);
      const uncertain = new Error("L'appel RP a échoué, a renvoyé une réponse illisible ou a dépassé " + Math.round(timeoutMs / 1000) + " s. Aucune relance automatique n'a été faite pour éviter une double facturation ; une estimation est conservée par prudence. Tu peux réessayer manuellement.");
      uncertain.cause = e;
      throw uncertain;
    } finally {
      clearTimeout(timeout);
    }
    if (result && result.usage) budgetLedger.settle(hold.id, priceFor(result.usage));
    else if (response.ok) budgetLedger.settle(hold.id, estimate);
    else budgetLedger.release(hold.id);
    return result;
  };
  try {
    let j = await callAPI(apiMessages);
    if (j.error) return res.status(502).json({ error: j.error.message || "erreur API" });
    // Le coût de cette transaction est déjà réconcilié par callAPI.
    // Un tour d'outil au plus. Vol : exécuté côté serveur (proposition). Bureau : renvoyé au
    // client qui l'exécute VRAIMENT sur l'interface, puis la personne confirme en une phrase.
    const actions = [];
    if (j.stop_reason === "tool_use") {
      const tus = (j.content || []).filter(c => c.type === "tool_use");
      const toolResults = tus.map(t => {
        if (OFFICE_TOOL_NAMES.has(t.name)) { actions.push({ name: t.name, input: t.input || {} }); return { type: "tool_result", tool_use_id: t.id, content: "Action transmise au client ; exécution non encore confirmée par l'interface." }; }
        return { type: "tool_result", tool_use_id: t.id, content: flyToolRun(t.name, t.input) };
      });
      const mm2 = apiMessages.concat([{ role: "assistant", content: j.content }, { role: "user", content: toolResults }]);
      // Évite un second appel payant lorsque le premier vient d'épuiser le budget.
      if (spent() >= budget) {
        const reply = actions.length
          ? "J’ai préparé l’action demandée. Le budget API vient toutefois d’être atteint ; je m’arrête ici pour éviter une transaction supplémentaire."
          : "Le budget API vient d’être atteint. Je m’arrête ici pour éviter une transaction supplémentaire.";
        try { store.setMemory(company, character, mergedHistory.concat([{ role: "assistant", content: reply }])); } catch (e) {}
        try { events.record({ type: "rp", source: "employee", title: "Échange interrompu par le budget", detail: "Second appel API évité pour préserver le budget mensuel." }); } catch (e) {}
        return res.json({ reply, actions });
      }
      j = await callAPI(mm2);
      if (j.error) return res.status(502).json({ error: j.error.message || "erreur API" });
    }
    let reply = ((j.content || []).filter(c => c.type === "text").map(c => c.text).join("")) || "";
    if (!reply.trim()) reply = actions.length ? "J'ai transmis l'action à l'interface, monsieur le directeur." : "Bien reçu, monsieur le directeur."; // ne jamais affirmer une action client non confirmée
    // Mémoire durable du personnage : on enregistre la transcription (texte seul, sans les outils).
    try { store.setMemory(company, character, mergedHistory.concat([{ role: "assistant", content: reply }])); } catch (e) {}
    try { events.record({ type: "rp", source: "employee", title: "Échange avec " + p.name, detail: "Conversation avec " + (director || "le directeur") + " — " + (p.dept || "Équipe") + "." }); } catch (e) {}
    res.json({ reply, actions });
  } catch (e) { res.status(e.budgetBlocked ? 402 : 502).json({ error: e.message || "appel API échoué" }); }
});

// Historique mémorisé d'un personnage (reprise multi-appareils via le serveur).
app.get("/api/rp/history", (req, res) => {
  const company = req.query.company || "", character = req.query.character || "";
  res.set("Cache-Control", "no-store");
  res.json({ messages: store.getMemory(company, character), stats: store.getMemoryStats(company, character) });
});
app.get("/api/rp/memory", (req, res) => {
  const company = req.query.company || "", character = req.query.character || "";
  res.set("Cache-Control", "no-store");
  res.json({ facts: store.getFacts(company, character, 50), stats: store.getMemoryStats(company, character) });
});
app.delete("/api/rp/memory/:id", (req, res) => {
  const company = String(req.body && req.body.company || "").slice(0, 60);
  const character = String(req.body && req.body.character || "").slice(0, 40);
  const ok = store.deleteFact(company, character, req.params.id);
  res.json({ ok });
});
app.post("/api/rp/forget", (req, res) => {
  const b = req.body || {};
  store.clearMemory(b.company || "", b.character || "");
  res.json({ ok: true });
});

// ---- Voix de synthèse (TTS) : chaque personnage a sa voix dédiée ----
// Voix disponibles dans Realtime : alloy, ash, ballad, coral, echo, sage,
// shimmer, verse, marin, cedar. La secrétaire utilise shimmer (voix féminine).
const REALTIME_VOICES = new Set(["alloy", "ash", "ballad", "coral", "echo", "sage", "shimmer", "verse", "marin", "cedar"]);
const VOICE_OPENAI = {
  secretary: "shimmer", noemie: "shimmer",
  helene: "coral", lea: "shimmer", sofia: "coral", clara: "shimmer",
  yara: "coral", priya: "shimmer", ingrid: "coral", amara: "shimmer",
  dimitri: "ash", rafael: "verse", soren: "ash", marco: "verse",
  viktor: "ash", tomas: "verse", julien: "ash",
};
const VOICE_BASE = "Parle un français de France naturel et fluide, avec une diction claire et chaleureuse, un débit posé et régulier, une intonation vivante mais sobre. Articule proprement, respire naturellement, enchaîne les phrases en douceur comme une vraie personne en conversation — rien de robotique, de haché ni de précipité.";
const VOICE_STYLE = {
  secretary: VOICE_BASE + " Tu es une secrétaire de direction. Voix féminine, accueillante, posée et chaleureuse, sourire discret, diction élégante et très professionnelle.",
  noemie: VOICE_BASE + " Tu es une secrétaire de direction. Voix féminine, accueillante, posée et chaleureuse, sourire discret, diction élégante et très professionnelle.",
  rafael: VOICE_BASE + " Ingénieur passionné : énergie contenue, franc et direct, l'enthousiasme monte quand la fusée décolle.",
  dimitri: VOICE_BASE + " Calme, technique et rassurant, voix grave, phrasé maîtrisé.",
  helene: VOICE_BASE + " Posée et élégante, assurance tranquille, autorité douce.",
  sofia: VOICE_BASE + " Vive et précise, dynamique, réactive sans jamais s'emballer.",
  yara: VOICE_BASE + " Douce et attentive, bienveillante, ton apaisant.",
  marco: VOICE_BASE + " Sérieux et carré (sécurité) : voix ferme, claire, posée.",
};
function ttsVoice(role) {
  const prov = (process.env.TTS_PROVIDER || "none").toLowerCase();
  const up = String(role || "").toUpperCase().replace(/[^A-Z0-9]/g, "_");
  if (prov === "openai") {
    const requested = process.env["VOICE_" + up + "_OPENAI"] || VOICE_OPENAI[role] || process.env.VOICE_DEFAULT_OPENAI || "shimmer";
    return REALTIME_VOICES.has(requested) ? requested : (VOICE_OPENAI[role] || "shimmer");
  }
  if (prov === "elevenlabs") {
    return process.env["VOICE_" + up + "_11"] || (role === "secretary" || role === "noemie" ? process.env.VOICE_SECRETARY_11 : "") || process.env.VOICE_DEFAULT_11 || "21m00Tcm4TlvDq8ikWAM";
  }
  return null;
}
function ttsStyle(role) {
  const custom = process.env.TTS_INSTRUCTIONS;
  if (role === "secretary" || role === "noemie") {
    return (custom ? custom + " " : "") + VOICE_STYLE[role];
  }
  return custom || VOICE_STYLE[role] || (VOICE_BASE + " Ton professionnel, incarné et avenant.");
}
app.post("/api/tts", async (req, res) => {
  const prov = (process.env.TTS_PROVIDER || "none").toLowerCase();
  if (prov === "none") return res.status(400).json({ error: "voix désactivée (règle TTS_PROVIDER=openai ou elevenlabs dans server/.env)" });
  const text = String((req.body && req.body.text) || "").trim().slice(0, 1200);
  const role = (req.body && req.body.role) || "secretary";
  if (!text) return res.status(400).json({ error: "texte vide" });
  const budget = +(process.env.MONTHLY_BUDGET || 50);
  if (spent() >= budget) return res.status(402).json({ error: "budget mensuel atteint (" + budget + ")" });
  const voice = ttsVoice(role);
  const ttsEstimate = (text.length / 1000) * +(process.env.TTS_PRICE_PER_1K_CHARS || 0.015);
  const ttsHold = budgetLedger.reserve(ttsEstimate, budget, "tts-" + prov);
  if (!ttsHold.ok) return res.status(402).json({ error: "budget insuffisant : synthèse vocale bloquée avant envoi" });
  try {
    let audio;
    let actualTtsCost = null;
    if (prov === "openai") {
      const key = process.env.OPENAI_API_KEY;
      if (!key) { budgetLedger.release(ttsHold.id); return res.status(400).json({ error: "OPENAI_API_KEY absente dans server/.env" }); }
      const generated = await generateRealtimeSpeech({
        apiKey: key,
        text,
        voice,
        model: process.env.TTS_MODEL_OPENAI || "gpt-realtime-2.1-mini",
        instructions: ttsStyle(role),
        timeoutMs: Number(process.env.TTS_TIMEOUT_MS) >= 5000 ? Math.min(120000, Number(process.env.TTS_TIMEOUT_MS)) : 45000
      });
      audio = generated.audio;
      actualTtsCost = realtimeUsageCost(generated.usage);
    } else {
      const key = process.env.ELEVENLABS_API_KEY;
      if (!key) { budgetLedger.release(ttsHold.id); return res.status(400).json({ error: "ELEVENLABS_API_KEY absente dans server/.env" }); }
      const r = await fetch("https://api.elevenlabs.io/v1/text-to-speech/" + encodeURIComponent(voice) + "?output_format=mp3_44100_128", {
        method: "POST",
        headers: { "content-type": "application/json", "xi-api-key": key },
        body: JSON.stringify({ text, model_id: process.env.TTS_MODEL_11 || "eleven_multilingual_v2" })
      });
      if (!r.ok) { const t = await r.text(); budgetLedger.release(ttsHold.id); return res.status(502).json({ error: "ElevenLabs : " + t.slice(0, 300) }); }
      audio = Buffer.from(await r.arrayBuffer());
    }
    budgetLedger.settle(ttsHold.id, actualTtsCost == null ? ttsEstimate : actualTtsCost);
    res.set("Content-Type", prov === "openai" ? "audio/wav" : "audio/mpeg");
    res.send(audio);
  } catch (e) { budgetLedger.release(ttsHold.id); res.status(502).json({ error: "TTS échoué : " + e.message }); }
});

// Micro universel : transcription audio -> texte (OpenAI Whisper). Marche dans TOUS les
// navigateurs (Firefox, Safari, Chrome) car le navigateur n'enregistre que l'audio ;
// la reconnaissance se fait ici, côté serveur.
app.post("/api/stt", express.raw({ type: () => true, limit: "25mb" }), async (req, res) => {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return res.status(400).json({ error: "OPENAI_API_KEY absente dans server/.env (nécessaire pour le micro)" });
  const buf = req.body;
  if (!buf || !buf.length) return res.status(400).json({ error: "audio vide" });
  const budget = +(process.env.MONTHLY_BUDGET || 50);
  // Le navigateur transmet la durée réellement enregistrée. La taille d'un WebM/Opus
  // compressé ne permet pas de déduire sa durée de façon fiable.
  const configuredMaxMinutes = Number(process.env.STT_MAX_AUDIO_MINUTES);
  const maxDurationMinutes = Number.isFinite(configuredMaxMinutes) && configuredMaxMinutes > 0
    ? Math.min(30, configuredMaxMinutes) : 10;
  const maxDurationMs = Math.max(60000, maxDurationMinutes * 60000);
  const audioDuration = budgetLedger.estimateAudioDurationMs(
    buf.length, req.headers["x-dtk-audio-duration-ms"], maxDurationMs
  );
  if (!audioDuration.ok) {
    return res.status(413).json({ error: "enregistrement trop long (maximum " + Math.round(maxDurationMs / 60000) + " min)" });
  }
  const sttEstimate = (audioDuration.durationMs / 60000) * +(process.env.STT_PRICE_PER_MIN || 0.006);
  const sttHold = budgetLedger.reserve(sttEstimate, budget, "stt-openai");
  if (!sttHold.ok) return res.status(402).json({ error: "budget insuffisant : transcription bloquée avant envoi" });
  try {
    const ctype = (req.headers["content-type"] || "audio/webm").split(";")[0];
    const ext = ctype.includes("ogg") ? "audio.ogg" : ctype.includes("mp4") ? "audio.mp4" : ctype.includes("mpeg") ? "audio.mp3" : "audio.webm";
    const form = new FormData();
    form.append("file", new Blob([buf], { type: ctype }), ext);
    form.append("model", process.env.STT_MODEL || "whisper-1");
    form.append("language", "fr");
    const r = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST", headers: { authorization: "Bearer " + key }, body: form
    });
    if (!r.ok) { const t = await r.text(); budgetLedger.release(sttHold.id); return res.status(502).json({ error: "OpenAI STT : " + t.slice(0, 300) }); }
    const j = await r.json();
    // Le coût STT reste une estimation configurable ; la durée vient du MediaRecorder.
    budgetLedger.settle(sttHold.id, sttEstimate);
    res.json({ text: String(j.text || "").trim() });
  } catch (e) { budgetLedger.release(sttHold.id); res.status(502).json({ error: "STT échoué : " + e.message }); }
});

// ---- Vie interne de l'entreprise : simulation et décisions du directeur ----
function advanceCompanyLife(){
  const result = life.tick(rd(STAFF, { people: [] }));
  return result;
}
app.get("/api/life", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json(advanceCompanyLife());
});
app.post("/api/life/read", (req, res) => {
  const b = req.body || {};
  res.json(life.markRead(b.ids));
});
app.post("/api/life/initiative/:id/decision", (req, res) => {
  const decision = String((req.body || {}).decision || "");
  const result = life.decideInitiative(req.params.id, decision);
  if (!result) return res.status(400).json({ error: "initiative ou décision invalide" });
  res.json({ ok: true, initiative: result });
});

// Le moteur avance même si le bureau n'est pas ouvert. Au redémarrage,
// /api/life rattrape au maximum 24 heures par appel, sans boucle non bornée.
setInterval(() => {
  try { advanceCompanyLife(); } catch (e) { console.error("[DTK life]", e.message); }
}, 15 * 60 * 1000);

// ---- Journal d’entreprise : lecture seule côté interface ----
app.get("/api/events", (req, res) => {
  res.set("Cache-Control", "no-store");
  res.json({ events: events.list(req.query.limit) });
});

// ---- Rapport de diagnostic : génération locale, envoi distant uniquement sur activation ----
rapport.routes(app, () => ({ version: APP_VERSION, kspState }));

// ---- Jeu statique (même origine : pas de CORS, pas de mixed-content) ----
app.use(express.static(ROOT));

// JSON invalide reçu sur une route POST : on répond proprement, sans trace dans les logs.
app.use((err, req, res, next) => {
  if (err && (err.type === "entity.parse.failed" || err instanceof SyntaxError)) {
    return res.status(400).json({ error: "JSON invalide" });
  }
  next(err);
});

const PORT = process.env.PORT || 8787;
// Sécurité : on n'écoute QUE la machine locale (127.0.0.1), jamais tout le
// réseau. Le serveur relaie l'API avec la clé du joueur et peut piloter la
// fusée (MechJeb) : il ne doit pas être joignable depuis un autre poste du LAN.
app.listen(PORT, "127.0.0.1", () => {
  console.log("\n  DTK Enterprise — serveur local");
  console.log("  Jeu     : http://localhost:" + PORT);
  console.log("  Sauvegardes : locales (server/saves.json)");
  console.log("  Scènes RP   : " + (process.env.ANTHROPIC_API_KEY ? "actives (clé API détectée)" : "inactives (ajoute ta clé dans server/.env)"));
  const tp = (process.env.TTS_PROVIDER || "none").toLowerCase();
  console.log("  Voix (TTS)  : " + (tp === "none" ? "désactivée (règle TTS_PROVIDER dans server/.env)" : tp + ((tp === "openai" ? process.env.OPENAI_API_KEY : process.env.ELEVENLABS_API_KEY) ? " (clé détectée)" : " — clé manquante")));
  console.log("  Mémoire RP  : " + (STORE_BACKEND === "sqlite" ? "SQLite (dtk.db)" : "JSON (rpmem.json)"));
  console.log("  Budget  : " + (process.env.MONTHLY_BUDGET || 50) + " / mois\n");
});
