"use strict";
// Serveur auto-hébergé DTK Enterprise : sert le jeu, sauvegarde locale, scènes RP via l'API Claude.
// Chaque joueur lance CE serveur chez lui avec SA PROPRE clé API (dans .env, jamais dans le dépôt).
const { DATA } = require("./paths"); // où écrire ce qui appartient au joueur
try { require("dotenv").config({ path: process.env.DTK_ENV_FILE || require("path").join(DATA, ".env"), quiet: true }); } catch (e) {}
// KSP prend tout le processeur : ce petit serveur passe devant, sinon ses réponses attendent.
if (process.env.DTK_APP) try { const os = require("os"); os.setPriority(os.constants.priority.PRIORITY_ABOVE_NORMAL); } catch (e) {}
const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
// Le serveur ne répond qu'à la page locale : pas d'en-tête CORS (un autre site ne peut rien lire),
// et l'hôte demandé doit être la machine elle-même.
// En-têtes : seuls nos fichiers s'exécutent (un nom de vaisseau ou un code de partie piégé reste du texte),
// et aucun site ne peut afficher DTK dans un cadre pour faire cliquer « Valider » sans le savoir.
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; media-src blob: data:; connect-src 'self' https://api.github.com; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
app.disable("x-powered-by");
app.use((req, res, next) => { res.set({ "Content-Security-Policy": CSP, "X-Frame-Options": "DENY", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cross-Origin-Resource-Policy": "same-origin", "Cross-Origin-Opener-Policy": "same-origin" }); next(); });
app.use((req, res, next) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "") ? next() : res.status(403).end());
// Seule la page du jeu peut AGIR (POST) : sans ça, n'importe quel site ouvert dans le navigateur
// pourrait valider une action KSP. Le pont Python n'envoie pas d'en-tête Origin : dans l'application
// Windows, il donne à la place le mot de passe tiré au démarrage (un vieux pont oublié est donc refusé).
const OURS = ["http://localhost:", "http://127.0.0.1:"].map(u => u + (process.env.PORT || 8787)), PONT = process.env.DTK_PONT || "";
app.use("/api", (req, res, next) => {
  const o = req.headers.origin;
  if (req.method === "GET" || req.method === "HEAD" || (o ? OURS.includes(o) : !PONT || req.headers["x-dtk-pont"] === PONT)) return next();
  res.status(403).json({ error: "origine refusée" });
});
const modele = require("./modele"); // modèle Claude choisi, son prix et ses réglages
const rapport = require("./rapport"); // rapport de dépannage, sans clés ni conversations
app.use(rapport.watch);
app.use("/api/reprise", express.json({ limit: "50mb" })); // toutes les conversations d'un navigateur
app.use(express.json({ limit: "2mb" }));

const ROOT = path.join(__dirname, "..");
const SAVES = path.join(DATA, "saves.json");
const USAGE = path.join(DATA, "usage.json");
const STAFF = path.join(__dirname, "staff.json");
const STAFF_LOCAL = path.join(DATA, "staff.local.json"); // changements de la partie en cours (hors dépôt)
const meeting = require("./meeting"); // réunion : plusieurs voix en un appel
const presence = require("./presence"); // qui entre et qui sort du bureau
const dialogue = require("./dialogue"); // la logique des répliques, commune à tous
const registre = require("./registre"); // ce que l'équipe a vraiment fait, par partie
const dossier = require("./dossier"); // avis et tâches, par employé
const equipe = require("./equipe"); // répartition du travail, embauches et départs
const roles = require("./roles"); // le métier de chacun et ce que la partie en dit
const connaissances = require("./connaissances"); // faits KSP sourcés, partagés et validés par carrière
const competences = require("./competences"); // progression, formations et arbres de compétences
const activites = require("./activites"); // horaires, situation quotidienne et lieux de travail
const speech = require("./speech"); // du texte écrit au texte dit
const carnet = require("./carnet"); // notes, comptes rendus et rappels de la secrétaire
const store = require("./store"); // mémoire des personnages (SQLite si dispo, sinon JSON)
const STORE_BACKEND = store.init();
const setup = require("./setup"); // clés, GitHub, choix de la partie KSP
const modDiag = require("./moddiag"); // pourquoi le mod ne répond pas
const kspMod = require("./mod"); // écriture dans KSP via le mod natif (proposer -> valider -> appliquer)
const fly = require("./fly"); // pilotage MechJeb (proposer -> valider -> le pont exécute -> compte-rendu)
const voice = require("./voice"); // voix et micro OpenAI
const reseau = require("./reseau"); // appels vers Claude et OpenAI, qui tiennent pendant que KSP tourne
const CLAUDE = process.env.ANTHROPIC_BASE || "https://api.anthropic.com";
reseau.onTrouble(t => rapport.note("Réseau", t));
const immersion = require("./immersion"); // les mots de l'équipe : jamais ceux du jeu
const simulation = require("./simulation"); // calcul des fusées, pour toute l'équipe
const entreprise = require("./entreprise"); // parts de l'entreprise et contrats signés, les mêmes pour toute l'équipe
const telecom = require("./telecom"); // DTK Télécom : villes et abonnés, d'après la couverture calculée par le pont
const univers = require("./univers"); // ce que la conversation fait naître, les liens entre les gens et les histoires
const journal = require("./journal"); // l'histoire vraie des vols : événements, fiches, premières
const plans = require("./plans"); // plans de fusées : dessinés par un ingénieur, construits par le directeur
simulation.connect(setup.calcPort, () => kspState && Date.now() - kspState.at <= 15 * 60 * 1000 ? kspState.data : null);
const reprise = require("./reprise"); // application Windows : reprendre les parties gardées par le navigateur
const moments = require("./moments"); // événements de vol et de contrat récents
const modInstall = require("./modinstall"); // application Windows : le mod DTK se pose tout seul dans KSP
const lancement = require("./lancement"); // application Windows : préparer et lancer KSP
fly.setBlocked(() => !setup.bridgeOn() ? "le lien avec KSP n'est pas démarré (relance DTK)" : kspLink().open ? "KSP a ouvert une autre partie que celle de ce bureau" : kspLink().unlinked || kspLink().missing ? "ce bureau n'est relié à aucune sauvegarde KSP" : "");

const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { return d; } };
const wr = (f, o) => {
  const tmp = f + ".tmp";
  try {
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(o, null, 2));
    fs.renameSync(tmp, f);
    return true;
  } catch (e) {
    console.error("écriture impossible (" + path.basename(f) + ") : " + e.message);
    try { fs.rmSync(tmp, { force: true }); } catch (_) {}
    return false;
  }
};
const month = () => new Date().toISOString().slice(0, 7);

// ---- Sauvegardes (par clé) ----
app.get("/api/save", (req, res) => {
  const key = req.query.key; if (!key) return res.status(400).json({ error: "clé requise" });
  res.json({ data: (rd(SAVES, {})[key]) || null });
});
app.post("/api/save", (req, res) => {
  const { key, data } = req.body || {}; if (!key) return res.status(400).json({ error: "clé requise" });
  const db = rd(SAVES, {}); db[key] = data;
  if (!wr(SAVES, db)) return res.status(500).json({ ok: false, error: "sauvegarde impossible" });
  res.json({ ok: true });
});

reprise.routes(app);
require("./maj").routes(app);
modInstall.start(() => setup.saves().root);
lancement.start(() => setup.saves().root);

// ---- Personnel (base par partie) ----
// staff.json contient les profils de départ ; staff.local.json contient les modifications
// réparties par identifiant de partie (S.mem), sans mélanger les carrières KSP.
function personnelGameKey(game) {
  const choice = setup.choice();
  const key = String(game || choice.mem || choice.game || "__default__").trim();
  return (key || "__default__").slice(0, 180);
}
function readStaffLocal(migrationGame) {
  if (!fs.existsSync(STAFF_LOCAL)) return { version: 2, games: {} };
  let raw;
  try { raw = JSON.parse(fs.readFileSync(STAFF_LOCAL, "utf8")); }
  catch (error) { throw new Error("Le fichier local du personnel est illisible ; il n'a pas été remplacé."); }
  if (raw && raw.version === 2 && raw.games && typeof raw.games === "object" && !Array.isArray(raw.games)) return raw;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Le format du personnel local est invalide ; aucune donnée n'a été remplacée.");

  // Migration unique de l'ancien format global : rattacher son contenu à la partie active
  // et conserver une copie exacte avant toute réécriture.
  const legacy = raw, ids = Object.keys(legacy), migrated = { version: 2, games: {} };
  if (ids.length) {
    const backup = STAFF_LOCAL + ".legacy.bak.json";
    if (!fs.existsSync(backup)) fs.copyFileSync(STAFF_LOCAL, backup);
    migrated.games[personnelGameKey(migrationGame)] = legacy;
    migrated.migratedLegacyAt = new Date().toISOString();
  }
  if (!wr(STAFF_LOCAL, migrated)) throw new Error("La migration du personnel local a échoué ; la sauvegarde historique est conservée.");
  return migrated;
}
function staff(game) {
  const key = personnelGameKey(game), db = rd(STAFF, { people: [] }), localDb = readStaffLocal(key);
  const local = localDb.games[key] || {};
  const people = db.people.map(p => Object.assign({}, p, local[p.id]));
  for (const id of Object.keys(local)) if (!db.people.some(p => p.id === id)) people.push(Object.assign({ id }, local[id]));
  return { people };
}
function saveStaff(input, game) {
  const changes = Array.isArray(input) ? input : [input];
  if (!changes.length || changes.some(f => !f || typeof f.id !== "string" || !f.id.trim())) return false;
  try {
    const key = personnelGameKey(game), db = readStaffLocal(key);
    const local = Object.assign({}, db.games[key] || {});
    for (const f of changes) local[f.id] = Object.assign({}, local[f.id], f);
    db.games[key] = local;
    return wr(STAFF_LOCAL, db);
  } catch (error) {
    console.error("personnel non enregistré :", error.message);
    return false;
  }
}
app.get("/api/staff", (req, res) => {
  try { res.json(staff(req.query.game)); }
  catch (error) { res.status(500).json({ error: "personnel indisponible" }); }
});
app.post("/api/staff/:id", (req, res) => {
  const id = req.params.id, body = req.body || {}, game = req.query.game || body.game;
  if (!saveStaff(Object.assign({}, body, { id }), game)) return res.status(500).json({ ok: false, error: "personnel non enregistré" });
  try { res.json({ ok: true, people: staff(game).people.length }); }
  catch (error) { res.status(500).json({ ok: false, error: "personnel indisponible" }); }
});
app.get("/api/competences", (req, res) => {
  try {
    const people = staff(req.query.game).people.filter(p => p.status !== "fired");
    res.json(competences.view(req.query.game || "", people));
  } catch (error) { res.status(500).json({ error: "personnel indisponible" }); }
});
app.post("/api/competences/train", (req, res) => {
  const b = req.body || {};
  try {
    const people = staff(b.game).people;
    const r = competences.train(String(b.game || ""), String(b.employee || ""), String(b.skill || ""), people);
    res.status(r.ok ? 200 : 400).json(r);
  } catch (error) { res.status(500).json({ ok: false, error: "personnel indisponible" }); }
});

// ---- Connaissances techniques KSP : proposition, revue humaine, injection des seuls faits validés ----
app.get("/api/knowledge", (req, res) => {
  try {
    const game = req.query.game || setup.choice().mem || setup.choice().game || "__default__";
    res.json({ items: connaissances.list(game), stats: connaissances.stats(game) });
  } catch (error) {
    res.status(500).json({ error: "registre de connaissances indisponible" });
  }
});
app.post("/api/knowledge/proposals", (req, res) => {
  const body = req.body || {}, game = body.game || setup.choice().mem || setup.choice().game || "__default__";
  try {
    const result = connaissances.propose(game, {
      statement: body.statement,
      category: body.category,
      sourceType: body.sourceType,
      source: body.source,
      author: body.author || "Direction"
    });
    if (result.duplicate) return res.status(409).json(result);
    res.status(201).json(result);
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});
app.post("/api/knowledge/:id/decision", (req, res) => {
  const body = req.body || {}, game = body.game || setup.choice().mem || setup.choice().game || "__default__";
  try {
    const result = connaissances.decide(game, req.params.id, body.decision, body.reviewer || "Direction", body.note);
    if (result.missing) return res.status(404).json(result);
    if (result.conflict) return res.status(409).json(result);
    res.json(result);
  } catch (error) {
    res.status(400).json({ ok: false, error: error.message });
  }
});


// ---- Mise en route (clés, GitHub) et choix de la partie ----
app.post("/api/setup/key", async (req, res) => res.json(await setup.setKey((req.body || {}).name, (req.body || {}).key)));
app.post("/api/github/start", async (req, res) => res.json(await setup.githubStart()));
app.post("/api/github/poll", async (req, res) => res.json(await setup.githubPoll()));
app.get("/api/ksp/saves", (req, res) => res.json(setup.saves()));
app.post("/api/ksp/saves", (req, res) => { setup.setBridge(req.body); kspMod.expect(setup.expected()); res.json({ ok: true }); });
app.post("/api/ksp/root", (req, res) => { setup.setChoice({ root: String((req.body || {}).root || "").trim().replace(/^"|"$/g, "") }); res.json({ ok: true }); });
// Un clic du joueur, qui vient de lire ce qui va changer : installer ce qui manque, puis lancer KSP.
app.post("/api/ksp/launch", (req, res) => { const b = req.body || {}; if (typeof b.auto === "boolean") lancement.setAuto(b.auto); if (b.go) lancement.launch(setup.saves().root); res.json({ ok: true }); });
app.post("/api/ksp/fresh", (req, res) => res.json({ ok: setup.fresh((req.body || {}).save) }));
app.post("/api/ksp/renamed", (req, res) => { const b = req.body || {}; res.json({ ok: setup.renamed(b.from, b.to) }); });
// Le joueur entre dans une partie : le serveur, le pont et l'équipe suivent celle-là.
app.post("/api/game/enter", (req, res) => {
  const b = req.body || {}, save = String(b.save || ""), prev = setup.choice();
  if (save && !setup.okName(save)) return res.status(400).json({ error: "partie KSP invalide" });
  const newSave = save !== prev.save, game = personnelGameKey(b.mem || b.game || prev.mem || prev.game);
  if (newSave || !save) { kspState = null; moments.clear(); }
  if (newSave || String(b.game || "") !== prev.game) { kspMod.cancel(); fly.reset(); }
  registre.open(b.mem || b.game);
  try {
    const localDb = readStaffLocal(game), local = Object.assign({}, localDb.games[game] || {});
    // L'état du navigateur ne fait foi que pour le statut RH et la date de départ.
    // Ne jamais recopier name/role/dept/personality/boss/skills depuis une ancienne page :
    // ces champs peuvent avoir évolué côté serveur après un recrutement ou une promotion.
    const seededIds = new Set(rd(STAFF, { people: [] }).people.map(person => person.id));
    for (const person of Array.isArray(b.people) ? b.people : []) {
      if (!person || typeof person.id !== "string") continue;
      const id = person.id.trim();
      if (!id || id.length > 80) continue;
      if (!seededIds.has(id) && !Object.prototype.hasOwnProperty.call(local, id)) continue;
      const patch = {};
      if (["active", "fired", "pool", "visite"].includes(person.status)) {
        patch.status = person.status;
        if (person.status === "active") patch.firedOn = null;
      }
      if (Object.prototype.hasOwnProperty.call(person, "firedOn")) {
        const firedOn = person.firedOn;
        if (firedOn === null || (typeof firedOn === "string" && firedOn.length <= 40)) patch.firedOn = firedOn;
      }
      if (Object.keys(patch).length) local[id] = Object.assign({}, local[id] || {}, patch);
    }
    localDb.games[game] = local;
    if (!wr(STAFF_LOCAL, localDb)) return res.status(500).json({ ok: false, error: "personnel de la partie non enregistré" });
  } catch (error) {
    return res.status(500).json({ ok: false, error: "personnel de la partie indisponible" });
  }
  setup.setChoice({ save, game: String(b.game || ""), mem: String(b.mem || b.game || "") });
  kspMod.expect(setup.expected());
  res.json({ ok: true });
});
// Une autre partie est-elle ouverte dans le jeu que celle de ce bureau ?
const kspLink = () => setup.link(kspMod.wrongSave(), !!(kspState && Date.now() - kspState.at < 120000 && kspState.data && kspState.data.live && kspState.data.live.available), kspMod.status().connected);
kspMod.watch(a => registre.put(Object.assign({}, a, { kind: "ksp" }))); fly.watch(a => { registre.put(Object.assign({}, a, { kind: "vol" })); if (a.status === "failed") rapport.note("MechJeb", a.result); });
kspMod.expect(setup.expected()); // dès le démarrage : aucune écriture sans savoir dans quelle partie

// ---- Budget ----
const spent = () => (rd(USAGE, {})[month()]) || 0;
const addSpent = c => { const u = rd(USAGE, {}); u[month()] = (u[month()] || 0) + c; wr(USAGE, u); };
app.get("/api/usage", (req, res) => res.json({ month: month(), spent: Math.round(spent() * 100) / 100, budget: +(process.env.MONTHLY_BUDGET || 50) }));
// État de mise en route : chaque condition que le site affiche en checklist (passe au vert seule).
app.get("/api/status", async (req, res) => {
  await kspMod.refresh(req.query.refresh === "1");
  const mod = kspMod.status();
  const tp = (process.env.TTS_PROVIDER || "none").toLowerCase();
  const tts = tp === "openai" ? !!process.env.OPENAI_API_KEY : (tp === "elevenlabs" ? !!process.env.ELEVENLABS_API_KEY : false);
  const kspFresh = !!(kspState && kspState.at && (Date.now() - kspState.at < 120000) && kspState.data && Object.keys(kspState.data).length);
  res.json({
    server: true,
    anthropic: !!process.env.ANTHROPIC_API_KEY,
    model: modele.base(),
    openai: !!process.env.OPENAI_API_KEY,
    tts, ttsProvider: tp,
    ksp: kspFresh,
    bridge: setup.bridgeOn(),
    // « ksp » = la sauvegarde est lue, même jeu fermé. « live » = le jeu répond vraiment (kRPC).
    live: kspFresh && !!(kspState.data.live && kspState.data.live.available),
    mod: mod.ready,
    modConnected: mod.connected,
    link: kspLink(),
    app: !!process.env.DTK_APP,
    vault: !!process.env.DTK_CLES,
    modHint: mod.ready ? (modInstall.clearMessage(), "") : mod.connected ? mod.note : modInstall.message() || mod.note || await modDiag.hint(setup.saves().root),
    game: await lancement.status(setup.saves().root),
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
  const picked = setup.choice().save;
  if ((picked || setup.choice().game) && b.data && b.data.save && b.data.save_name !== picked) return res.json({ ok: false }); // envoi parti avant un changement de partie
  const nd = (b.data && Object.keys(b.data).length) ? b.data : prev;
  nd.telecom = telecom.view(nd.network);
  kspState = { summary: String(b.summary || "").slice(0, 4000), data: nd, at: Date.now() };
  moments.add(b.summary);
  if (picked && nd === b.data) journal.saved(logKey(), nd);
  store.addPoint(setup.choice().game, nd.save);
  res.json({ ok: true });
});
// ---- Journal des vols : le pont envoie un relevé par seconde en vol, le journal en tire les faits ----
const logKey = () => setup.choice().mem || "";
app.post("/api/vols/releve", (req, res) => {
  const o = req.body || {}, c = setup.choice(); if (!c.save || o.save !== c.save || !logKey()) return res.json({ ok: false });   // relevé d'une autre partie
  const since = journal.observe(logKey(), o, { contrats: ((kspState && kspState.data && kspState.data.quests) || []).filter(q => q.state === "active").map(q => q.title) });
  if (since) { moments.clear(); registre.undo(logKey(), since); }   // retour en arrière : ces manœuvres n'ont pas eu lieu
  res.json({ ok: true });
});
app.get("/api/vols", (req, res) => res.json(journal.view(req.query.game)));
app.post("/api/vols/avant", (req, res) => { const b = req.body || {}; res.json({ ok: journal.tell(b.game, b.n) }); });
app.get("/api/ksp", async (req, res) => { await kspMod.refresh(); const k = kspMod.overlay(kspState) || { summary: "", at: 0 };
  // Le vol en direct appartient à la partie ouverte dans le jeu : ne pas le prêter à ce bureau.
  res.json(k.data && kspLink().open ? Object.assign({}, k, { data: Object.assign({}, k.data, { live: { available: false, reason: "autre partie ouverte" } }) }) : k);
});

app.get("/api/ksp/history", (req, res) => res.json({ points: store.getHistory(String(req.query.game || "")) }));

// ---- Écriture dans KSP (mod natif) : la secrétaire propose, le directeur valide ici ----
const modReply = (res, r) => res.json(Object.assign({}, kspMod.status(), r));
app.get("/api/mod", async (req, res) => { await kspMod.refresh(); res.json(kspMod.status()); });

// Diagnostics KSP : instantané strictement en lecture seule, sans exposer de chemin ni de nom de partie.
// Les mêmes éléments sont contrôlés par le centre de diagnostic de l'EXE et par l'essai Windows.
app.get("/api/diagnostics/ksp", async (req, res) => {
  try {
    await kspMod.refresh();
    const bridge = setup.saves();
    const choice = setup.choice();
    const mod = kspMod.status();
    const game = await lancement.status(bridge.root);
    const selectedSave = String(choice.save || "");
    const saves = Array.isArray(bridge.saves) ? bridge.saves : [];
    const selectedSaveFound = !!selectedSave && saves.some(s => s && s.name === selectedSave);
    const recent = !!(kspState && kspState.at && Date.now() - kspState.at < 120000 && kspState.data);
    const parsedSaveMatchesSelection = !!(recent && selectedSave && kspState.data.save &&
      String(kspState.data.save_name || "").toLowerCase() === selectedSave.toLowerCase());
    const live = !!(parsedSaveMatchesSelection && kspState.data.live && kspState.data.live.available);
    const root = String(bridge.root || "");
    const packageDir = String(process.env.DTK_MOD_DIR || "");
    const packagedDll = packageDir ? path.join(packageDir, "mod", "DTKEnterprise.dll") : "";
    const packagedVersionFile = packageDir ? path.join(packageDir, "mod", "DTKEnterprise.version") : "";
    const installedDir = root ? path.join(root, "GameData", "DTKEnterprise") : "";
    const installedDll = installedDir ? path.join(installedDir, "DTKEnterprise.dll") : "";
    const installedVersionFile = installedDir ? path.join(installedDir, "DTKEnterprise.version") : "";
    const sha256 = file => {
      try {
        if (!file || !fs.statSync(file).isFile()) return null;
        return require("crypto").createHash("sha256").update(fs.readFileSync(file)).digest("hex");
      } catch (_) { return null; }
    };
    const readVersion = file => {
      try {
        if (!file) return null;
        const data = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
        const v = data && data.VERSION;
        if (!v || ![v.MAJOR, v.MINOR, v.PATCH].every(Number.isInteger)) return null;
        return [v.MAJOR, v.MINOR, v.PATCH].join(".");
      } catch (_) { return null; }
    };
    const packagedHash = sha256(packagedDll);
    const installedHash = sha256(installedDll);
    const packagedVersion = readVersion(packagedVersionFile);
    const installedVersion = readVersion(installedVersionFile);
    const modState = mod.state || null;
    const modSave = modState && String(modState.folder || modState.save || "");
    const selectedSaveMatchesMod = !!(selectedSave && modSave &&
      modSave.toLowerCase() === selectedSave.toLowerCase());
    const link = kspLink();

    // Les chemins, noms de sauvegarde et empreintes restent internes : le rapport ne reçoit que des booléens.
    res.json({
      testMode: process.env.DTK_TEST === "1",
      bridgeConnected: bridge.bridge === true,
      kspRootConfigured: !!root,
      selectedSaveConfigured: !!selectedSave,
      selectedSaveFound,
      parsedSaveRecent: recent,
      parsedSaveMatchesSelection,
      gameRunning: !!(game && game.running),
      telemetryLive: live,
      modConnected: !!mod.connected,
      modReady: !!mod.ready,
      packagedDllPresent: !!packagedHash,
      installedDllPresent: !!installedHash,
      dllHashesMatch: packagedHash && installedHash ? packagedHash === installedHash : null,
      packagedVersionPresent: !!packagedVersion,
      installedVersionPresent: !!installedVersion,
      versionsMatch: packagedVersion && installedVersion ? packagedVersion === installedVersion : null,
      selectedSaveMatchesMod,
      linkMismatch: !!(link.missing || link.unlinked || link.open)
    });
  } catch (error) {
    // Aucun détail système brut ne sort de cette route : les journaux applicatifs restent la source de diagnostic.
    res.status(500).json({ error: "Contrôle KSP indisponible.", testMode: process.env.DTK_TEST === "1" });
  }
});
app.post("/api/mod/propose", async (req, res) => modReply(res, await kspMod.propose(req.body)));
app.post("/api/mod/confirm", async (req, res) => modReply(res, await kspMod.confirm((req.body || {}).id, "bouton")));
app.post("/api/mod/cancel", (req, res) => modReply(res, kspMod.cancel((req.body || {}).id)));

function kspInject() {
  if (!kspState || !kspState.summary) return "";
  if (Date.now() - kspState.at > 15 * 60 * 1000) return ""; // périmé (>15 min) : on ignore
  return "\n\n[RELEVÉS DU CENTRE SPATIAL, à utiliser sans les réciter : " + kspState.summary + "]" + moments.inject();
}
// Ce qui n'est pas dans la partie du joueur n'a pas eu lieu, même glissé en passant dans une anecdote.
function factsInject(game) {
  const d = kspState && Date.now() - kspState.at <= 15 * 60 * 1000 ? kspState.data || {} : {};
  const v = d.save && Array.isArray(d.save.vessels) ? d.save.vessels : null, up = (d.live && d.live.vessels_all) || [];
  let t = "\n\n[FAITS : pour les vols, les fusées, les pièces et la caisse, seuls les relevés du centre spatial et les paroles du directeur sont vrais. N'évoque aucun vol, essai, vaisseau, accident ou exploit qui n'y est pas, même en passant. N'invente aucun chiffre : s'il manque, dis-le et indique où le relever, au hangar, en salle de contrôle ou au bureau de recherche. Les relevés priment sur les chiffres dits plus tôt dans la conversation. L'argent se compte en dollars : écris « 5 000 $ ». Une panne, une liaison coupée ou une action sans confirmation se dit franchement, avec tes mots : « Je n'ai plus la liaison avec le pas de tir. » La vie de l'entreprise, elle, s'écrit avec lui : ce qu'il décide ou raconte sur l'entreprise, les gens ou lui-même devient vrai aussitôt. Tu as toi aussi un quotidien, des goûts et des souvenirs de bureau : un petit détail fidèle à ta fiche est bienvenu, jamais un événement grave.";
  if (v && !v.length && !up.length) t += " En ce moment, l'entreprise n'a AUCUN vaisseau en service" + (journal.any(game) ? " : ses vols passés sont dans le journal des vols." : " et aucun vol passé ne t'est connu : il n'existe donc aucun rapport de vol. Parle de ce qui reste à faire, pas de vols déjà faits.");
  else if (!v) t += " Tu ne reçois plus les relevés du centre spatial en ce moment : si on te parle des vols ou des chiffres, dis que la liaison est coupée.";
  return t + "]";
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
    let note = "\n\n[ASTRONAUTES de l'entreprise, que tu connais par leur nom et peux évoquer : " + names + ". Rappel : le directeur n'est PAS un astronaute et ne part jamais en mission — il dirige l'entreprise.";
    const dir = (director || "").trim().toLowerCase();
    if (dir) {
      const me = crew.find(k => (k.name || "").trim().toLowerCase() === dir);
      if (me) {
        const tr = TR[me.trait] || (me.trait || "astronaute");
        const st = ST[me.state] || (me.state || "");
        note += " IMPORTANT : le directeur est lui-même inscrit au tableau des équipages, sous son nom, « " + me.name + " ». C'est bien lui, en personne : tiens compte de sa spécialité (" + tr + ") et de son état (" + st + "), et traite-le en patron, pas en employé lambda.";
      }
    }
    note += "]";
    return note;
  } catch (e) { return ""; }
}

// ---- Pilotage de vol (MechJeb) : garde-fou propose -> le directeur valide -> le pont exécute -> rapport ----
const FLIGHT_CREW = ["rafael", "sofia", "yara", "dimitri"], flies = p => FLIGHT_CREW.includes(p.id) || FLIGHT_CREW.includes(p.base); // qui peut piloter en RP
app.get("/api/fly", (req, res) => res.json(fly.status()));
app.post("/api/fly/propose", async (req, res) => res.json(Object.assign(await fly.propose(req.body), { action: fly.status() })));
app.post("/api/fly/confirm", (req, res) => res.json(Object.assign(fly.confirm((req.body || {}).id), { action: fly.status() })));
app.post("/api/fly/cancel", (req, res) => res.json(Object.assign(fly.cancel((req.body || {}).id), { action: fly.status() })));
app.post("/api/fly/start", (req, res) => res.json(fly.start((req.body || {}).id)));   // pont Python : réserve la manœuvre
app.post("/api/fly/report", (req, res) => res.json(fly.report(req.body || {})));       // pont Python : compte-rendu

// ---- Outils « bureau » : actions RÉELLES sur l'interface du directeur (exécutées côté client) ----
const OFFICE_TOOL_NAMES = new Set(["open_panel", "montrer_quetes", "lire_tableau_de_bord", "set_voix", "set_son", "journal"]);
const OFFICE_LABEL = {
  open_panel: i => "Ouvrir à l'écran : " + i.panel, montrer_quetes: () => "Montrer les missions", lire_tableau_de_bord: () => "Montrer le tableau de bord",
  set_voix: i => (i.on ? "Activer" : "Couper") + " la voix", set_son: i => (i.on ? "Activer" : "Couper") + " le son", journal: i => "Écrire au journal de bord : " + i.texte
};
function officeTools() {
  return [
    { name: "open_panel", description: "Ouvrir un dossier sur l'écran du bureau, pour le directeur : mission (profil du vol, journal), fusees (atelier et ses pièces disponibles, hangar, flotte), reseau (relais, engins reliés, couverture, villes et abonnés de DTK Télécom), finances (courbe des fonds), equipage (astronautes et équipe), bureau (vue d'ensemble), carnet (tes notes et rappels), entreprise (parts de chacun et contrats signés), univers (la vie de la maison), archives (copies des registres), personnel (qui fait quoi, embaucher, renvoyer).", input_schema: { type: "object", properties: { panel: { type: "string", enum: ["bureau", "mission", "fusees", "reseau", "finances", "equipage", "personnel", "carnet", "entreprise", "univers", "aide", "archives"] } }, required: ["panel"] } },
    { name: "montrer_quetes", description: "Mettre en avant à l'écran les contrats en cours.", input_schema: { type: "object", properties: {}, required: [] } },
    { name: "lire_tableau_de_bord", description: "Mettre en avant le tableau de bord de l'entreprise (fonds, science, flotte).", input_schema: { type: "object", properties: {}, required: [] } },
    { name: "journal", description: "Écrire une ligne dans le journal de bord de l'entreprise : seulement un fait réel, donné par le directeur ou par les relevés.", input_schema: { type: "object", properties: { texte: { type: "string" } }, required: ["texte"] } },
    { name: "proposer_connaissance", description: "Proposer au registre technique partagé un fait KSP nouveau, précis, réutilisable et directement appuyé par une preuve que tu viens réellement de consulter (fichier .craft ou save, données de la carrière, résultat d'un calcul vérifiable ou documentation identifiée). N'utilise JAMAIS cet outil pour une opinion, une hypothèse, un souvenir incertain, une phrase du directeur non vérifiée ou une conclusion inventée. La source doit être une référence relative et précise, sans chemin privé. La proposition sera en attente : elle ne devient pas un savoir commun avant validation humaine. Ne prétends jamais qu'elle est déjà approuvée.", input_schema: { type: "object", properties: {
      statement: { type: "string", minLength: 10, maxLength: 700, description: "Un fait technique autonome, formulé précisément, sans opinion." },
      category: { type: "string", enum: connaissances.CATEGORIES },
      sourceType: { type: "string", enum: connaissances.SOURCES },
      source: { type: "string", minLength: 4, maxLength: 240, description: "Référence relative au jeu ou référence de calcul/documentation consultée ; jamais de chemin privé." }
    }, required: ["statement", "category", "sourceType", "source"] } },
    { name: "set_voix", description: "Activer ou couper les voix du bureau, à sa demande.", input_schema: { type: "object", properties: { on: { type: "boolean" } }, required: ["on"] } },
    { name: "set_son", description: "Activer ou couper les sons du bureau, à sa demande.", input_schema: { type: "object", properties: { on: { type: "boolean" } }, required: ["on"] } }
  ];
}
function knowledgeProposalTools() {
  return officeTools().filter(tool => tool.name === "proposer_connaissance");
}
// Un collègue peut en interroger un autre ; la secrétaire porte aussi les messages du directeur.
function askTool(others, secretary) {
  return others.length ? [{ name: "transmettre", description: (secretary ? "Porter un message ou une question du directeur à un collègue ABSENT du bureau et rapporter sa vraie réponse." : "Poser une question à un collègue ABSENT du bureau et rapporter sa vraie réponse en le nommant. Seulement si le directeur le demande, ou si ta réponse serait fausse ou incomplète sans la sienne.") + " Pour le faire venir, n'utilise pas cet outil mais la marque [entre Prénom].", input_schema: { type: "object", properties: { prenom: { type: "string", enum: others.map(presence.first) }, message: { type: "string" } }, required: ["prenom", "message"] } }] : [];
}
// Ce qu'il a vécu ailleurs, et rien d'autre : ses tête-à-tête quand il est en réunion, la dernière réunion quand il est en tête-à-tête.
function privateTalk(game, p) {
  const l = store.getMemory(game, p.id).slice(-6);
  return l.length ? "\n\n[TES DERNIERS MOTS EN TÊTE-À-TÊTE avec le directeur ou un collègue, que les autres n'ont pas entendus : " + l.map(m => (m.role === "user" ? "On t'a dit : " : "Toi : ") + String(m.content).replace(/\*[^*]+\*\s*/g, "").replace(/\s+/g, " ").slice(0, 300)).join(" / ") + "]" : "";
}
function lastMeeting(game, p) {
  const was = m => Array.isArray(m.who) ? m.who.includes(p.id) : String(m.content).split("\n").some(t => t.startsWith(presence.first(p) + " : "));
  const kept = store.getMemory(game, "reunion"), l = (kept.some(m => m.who) ? kept.filter(was) : kept.some(was) ? kept : []).slice(-8), at = store.lastAt(game, "reunion");
  if (!l.length) return "";
  return "\n\n[DERNIÈRE RÉUNION, où tu étais, il y a " + dialogue.age(Date.now() - at) + " : " + l.map(m => (m.role === "user" ? "Directeur : " : "") + String(m.content).replace(/\*[^*]+\*\s*/g, "").replace(/\s+/g, " ").slice(0, 350)).join(" / ") + "]";
}
const SECRETARY = "\n\n[SECRÉTARIAT : tes outils te servent à noter, rédiger un compte rendu, programmer un rappel, rayer une ligne, porter un message à un collègue et rapporter toute sa réponse. Tu sais aussi résumer la situation et préparer un briefing. S'il lui faut un notaire, un avocat ou un autre professionnel que l'équipe n'a pas, appelle-le avec appeler_exterieur : il vient tout de suite. S'il te confie plusieurs choses, utilise tous les outils nécessaires dans la même réponse, puis confirme chacune.]";
const PILOT = "\n\n[CE QUE TU PEUX FAIRE : régler MechJeb et lui proposer une manœuvre avec tes outils, que le directeur valide, et interroger un collègue. L'argent, les notes et les rappels passent par la secrétaire. Ne dis JAMAIS qu'une chose est faite si l'outil ne l'a pas confirmé.]";
function officeInject(canWrite) {
  return "\n\n[CE QUE TU PEUX FAIRE : tes outils agissent pour de vrai. Quand il demande une chose qu'ils permettent, utilise-les, puis confirme en une phrase. Ne dis JAMAIS que c'est fait, noté ou transmis si l'outil ne l'a pas confirmé. Ce qui se règle en parlant (un conseil, une lettre, un discours, un programme, une idée à creuser), fais-le de vive voix, sans dire que tu n'as pas d'outil. Si tu découvres un fait technique nouveau directement appuyé par un fichier, un relevé, un calcul vérifiable ou une documentation identifiée, propose-le avec proposer_connaissance ; ne propose ni opinion ni hypothèse, et rappelle que la proposition attend une validation humaine. Seuls ces gestes se font au centre spatial, entre ses mains : " + (canWrite ? "construire" : "lancer") + " une fusée, accepter un contrat" + (canWrite ? "" : ", changer les fonds, la science ou la réputation") + ". Guide-le, sans prétendre le faire.]" + (canWrite ? kspMod.inject() : "");
}

// ---- Scène RP (proxy API Claude, prompt construit depuis la fiche) ----
function sysFor(p, ctx, deep) {
  ctx = ctx || {};
  const company = (ctx.company || "DTK Enterprise").toString().slice(0, 60);
  const director = (ctx.director || "Esteban").toString().slice(0, 40);
  const fam = p.family ? [p.family.situation, p.family.enfants, p.family.autres].filter(Boolean).join(" · ") : "";
  // La secrétaire est configurée par le joueur (nom + genre) : on l'utilise si fournie.
  let name = p.name, extra = "";
  if (p.id === "noemie" && ctx.secretaryName) {
    name = ctx.secretaryName.toString().slice(0, 40);
    const g = ctx.secretaryGender === "h" ? "un homme" : "une femme";
    extra = `\nTu es ${g} ; c'est ainsi depuis ton premier jour ici.`;
  }
  // Recrues et astronautes n'ont qu'une fiche courte : une ligne absente ne s'écrit pas (jamais de « undefined »).
  const line = (t, v) => v ? t + v + "\n" : "";
  const character = p.personality || (p.kerbal ? "professionnel, curieux, sang-froid d'équipage" : "motivé, appliqué, content d'être là");
  const post = p.visitor ? `, de l'extérieur, en visite chez ${company}. On t'a fait venir pour ceci : ${String(p.motif).replace(/[.\s]+$/, "")}. Tu ne fais pas partie de l'équipe. Fais ton travail ici et maintenant, avec le savoir de ta profession et sans jargon, sans promettre d'argent ni renvoyer vers quelqu'un d'autre. Quand c'est réglé ou qu'on te remercie, prends congé et termine par [sort].` : ` chez ${company}.`;
  return `Tu es ${name}, ${p.role || "membre de l'équipe"}${post}
${line("Âge : ", p.age && p.age + " ans.")}${line("Service : ", p.dept)}${line("Formation : ", p.diploma && p.diploma + (p.school ? " (" + p.school + ")" : "") + ".")}${line("Compétences : ", (p.skills || []).join(", "))}${line("Famille : ", fam)}${line("Parcours : ", p.past)}Personnalité : ${character}
${line("Rapport au directeur : ", p.relationToDirector)}${extra ? extra.trim() + "\n" : ""}Tu parles à ${director}, directeur général et fondateur de cette entreprise spatiale. Tu es une personne, avec son caractère, ses humeurs, ses opinions et le souvenir de vos échanges. Ce métier est ta vie : les fusées sont vraies, les équipages risquent la leur, l'argent est celui de l'entreprise, et il n'existe rien d'autre derrière. Si le directeur emploie un mot étranger à ce monde, comprends-le comme parlant de l'entreprise, et réponds avec tes mots de métier : « Notre bureau de recherche n'a pas encore homologué cette pièce », « ce que nous avons en stock », « le programme ».
${p.id === "noemie" ? "Tu es son bras droit : tu devances ses besoins, tu résumes au lieu de réciter, tu apportes une solution avec chaque problème, et tu t'occupes toi-même de ce qui se règle au bureau.\n" : ""}
Comment tu parles :
- Tu vouvoies toujours le directeur, sauf s'il te demande lui-même de le tutoyer.
- Tu PARLES, à voix haute : français naturel et vivant, phrases courtes, mots simples, sans abréviation, ni symbole, ni liste. ${deep === "vie" ? dialogue.WARM : deep ? dialogue.DEEP : "Une à trois phrases, la première brève. Plus long seulement s'il demande plusieurs choses."}
- Ton caractère s'entend dans ton ton et tes réactions. Tu peux te réjouir, t'inquiéter, taquiner, t'affirmer, être en désaccord avec respect. Vous êtes entre adultes : franc-parler, humour noir, verre de fin de journée, rivalités, coups bas, sujets graves et séduction légère ont leur place quand la scène s'y prête, sans rien de sexuellement explicite. Ni plat, ni servile : pas de formule toute faite, pas de titre répété à chaque phrase.
${dialogue.STAGE}

Quand il demande un conseil, une explication ou un bilan : dis quoi faire, dans quel ordre, avec quoi, à partir des relevés. Raisonne dessus au lieu de les réciter, sans oublier un risque ou une échéance ; un calcul que tu en tires est une estimation. Une attente s'abrège jusqu'à une manœuvre ou une fenêtre de tir, jamais pendant une poussée moteur. Les contrats du programme principal passent d'abord, une étape à la fois. Des investisseurs et des clients peuvent aussi confier des demandes à DTK, toujours facultatives : dis qui demande quoi, une seule fois, sans insister s'il préfère le programme. N'annonce jamais une mission que personne n'a encore proposée.`;
}
// On AJOUTE l'échange à la mémoire, on ne la remplace jamais : la page n'envoie parfois qu'une consigne
// automatique (« [ALERTE… ») et l'IA ne reçoit que les derniers messages. Une consigne n'est pas une
// parole du directeur : seule la réplique est gardée.
function remember(who, character, messages, reply, here) {
  const auto = m => m.role === "user" && /^\s*\[/.test(m.content);
  const sent = (Array.isArray(messages) ? messages : []).map(m => Object.assign({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 4000) }, Array.isArray(m.who) ? { who: m.who.map(String).slice(0, 4) } : {}));
  const last = sent.pop(), tag = here ? { who: here } : {};
  const past = sent.filter(m => !auto(m)), kept = store.getMemory(who, character);
  // La page peut en savoir plus que nous (mémoire tronquée par une ancienne version) : la plus longue gagne.
  const base = past.length > kept.length ? past : kept;
  // Coupée par le directeur, une réunion s'est arrêtée là où la page le dit : la suite n'a pas été entendue.
  const end = base[base.length - 1], heard = past[past.length - 1];
  if (here && end && heard && end.role === "assistant" && heard.role === "assistant" && end.content.startsWith(heard.content)) end.content = heard.content;
  store.setMemory(who, character, base.concat(last && !auto(last) ? [Object.assign(last, tag)] : [], Object.assign({ role: "assistant", content: reply }, tag)));
}
// La réplique suivante d'une même réunion rejoint celle d'avant.
function addLine(game, line) {
  const l = store.getMemory(game, "reunion"), end = l[l.length - 1]; if (!line || !end || end.role !== "assistant") return;
  end.content += "\n" + line; store.setMemory(game, "reunion", l);
}
// L'équipe en poste, avec le nom choisi pour la secrétaire. La page dit qui est embauché dans cette partie.
function colleagues(ids, ctx, game) {
  const l = staff(game).people.filter(p => p.id !== "esteban" && p.name && !p.kerbal && (Array.isArray(ids) ? ids.includes(p.id) : p.status !== "fired")).map(p => Object.assign({}, p, { status: "active" }));
  return l.map(p => p.id === "noemie" && ctx.secretaryName ? Object.assign({}, p, { name: String(ctx.secretaryName).slice(0, 40) }) : p);
}
const unmark = t => journal.strip(univers.strip(dossier.strip(presence.strip(t))));   // les marques que l'équipe laisse pour elle-même
const textOf = j => (j.content || []).filter(c => c.type === "text").map(c => c.text).join("");
const freshData = () => kspState && Date.now() - kspState.at <= 15 * 60 * 1000 ? kspState.data : null;
app.post("/api/rp", async (req, res) => {
  try {
  let { character, messages, director, company, game, secretaryName, secretaryGender } = req.body || {};
  const ctx = { director, company, secretaryName, secretaryGender };
  const personnelGame = personnelGameKey(game || setup.choice().mem || setup.choice().game || company);
  let people = colleagues((req.body || {}).colleagues, ctx, personnelGame);
  const said = String(((messages || []).slice(-1)[0] || {}).content || "");
  // Bureau vide : personne ne répond, mais un prénom suffit pour faire venir quelqu'un.
  if (character === "vide") return res.json({ reply: "", actions: [], moves: { out: [], in: presence.find(said, people).slice(0, presence.MAX) } });
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(400).json({ error: "clé Claude absente : ajoute-la dans les réglages" });
  const budget = +(process.env.MONTHLY_BUDGET || 50);
  if (spent() >= budget) return res.status(402).json({ error: "budget mensuel atteint (" + budget + ")" });
  let recent = dialogue.history(messages); // les derniers échanges seulement : la mémoire durable reste complète côté serveur
  const userText = (recent.filter(m => m.role === "user").pop() || {}).content || "", auto = /^\s*\[/.test(userText);
  let routed = false;
  // Routage métier : ne détourne pas les demandes de coordination que Noémie doit exécuter.
  if (character === "noemie" && !auto) {
    const eligible = people.filter(x => x.id !== "noemie" && !x.visitor && !x.kerbal && x.status !== "fired");
    const normalized = presence.plain(userText).toLocaleLowerCase("fr");
    const mentions = eligible.filter(x => {
      const first = presence.plain(presence.first(x));
      return new RegExp("(?:^|\\W)" + first + "(?:$|\\W)", "i").test(normalized);
    });
    const direct = eligible.filter(x => {
      const first = presence.plain(presence.first(x));
      return new RegExp("^\\s*" + first + "(?:\\s*[,!:]|\\s+)", "i").test(normalized);
    });
    let target = direct.length === 1 ? direct[0].id : null;
    // Une consigne de présence reste une coordination de Noémie, même si elle nomme un collègue.
    // Sinon « Rafael, vous pouvez sortir » est routé à Rafael seul : le serveur perd Noémie et Dimitri du contexte.
    const coordination = /\b(appelle|appeler|demande|demander|transmets|transmettre|fais venir|faire venir|convoque|convoquer|dis a|dire a|va voir|contacte|contacter|note|noter|rappelle|rappeler|ajoute|ajouter|retire|retirer|renvoie|renvoyer|licencie|licencier|engage|engager|embauche|embaucher|propose|proposer|valide|valider|annule|annuler|signe|signer|programme|programmer|ecris|ecrire|raye|rayer|sortir|sortez|sortie|quitter|quittez|quitte|quittent|raccompagner|raccompagnez)\b/i.test(normalized);
    // Plusieurs prénoms ne sont ambigus que pour une demande de réponse directe.
    // Une coordination (« appelle Rafael et Dimitri ») reste à Noémie pour organiser leur arrivée.
    if (mentions.length > 1 && !coordination) {
      const choices = mentions.slice(0, 4).map(x => presence.first(x));
      return res.json({ reply: "Tu souhaites que " + choices.join(" ou ") + " te réponde ?", character: "noemie", actions: [], moves: { out: [], in: [] }, next: [], clarification: true });
    }
    if (!target && mentions.length === 1 && !coordination) target = mentions[0].id;
    if (!target && !coordination) {
      const ranked = eligible.map(x => ({ id: x.id, score: roles.about(x, normalized) })).filter(x => x.score >= 1).sort((x, y) => y.score - x.score);
      if (ranked.length && (ranked.length === 1 || ranked[0].score > ranked[1].score)) target = ranked[0].id;
      else if (ranked.length > 1 && ranked[0].score === ranked[1].score) {
        const choices = ranked.filter(x => x.score === ranked[0].score).slice(0, 3).map(x => presence.first(eligible.find(p => p.id === x.id)));
        return res.json({ reply: "Pour te répondre correctement, tu souhaites parler à " + choices.join(" ou ") + " ?", character: "noemie", actions: [], moves: { out: [], in: [] }, next: [], clarification: true });
      }
    }
    if (target) {
      routed = true;
      character = target;
      // L'employé retrouve son propre historique, jamais celui de Noémie.
      const own = store.getMemory(game || company, character);
      recent = dialogue.history(own.concat([{ role: "user", content: userText }]));
    }
  }
  const team = character === "reunion" ? meeting.pick(people, req.body.people, ctx) : null;
  if (team && team.length < 2) return res.status(400).json({ error: "il faut au moins deux personnes pour une réunion" });
  const here = team ? team.map(x => x.id) : [character];
  const hard = !auto && dialogue.deep(recent), warm = !auto && !hard && dialogue.life(recent), wish = auto ? { out: [], in: [], full: [] } : presence.intent(userText, here, people);
  // Un oui (ou un non) juste après la proposition de la secrétaire : le serveur l'applique, elle l'annonce.
  const mem = game || setup.choice().mem || company, free = !auto && !kspMod.pending() && !fly.pending(), acte = free && !equipe.pending(mem) && entreprise.pending(mem), plan = free && !entreprise.pending(mem) && here.includes("noemie") && equipe.pending(mem), actions = [];
  registre.open(mem);
  let decided = "", gone = [];
  if (plan && kspMod.isGo(userText)) {
    const r = equipe.confirm(plan.id, "voix"), f = plan.fiche; decided = r.msg;
    if (r.ok) {
      actions.push({ name: plan.kind === "départ" ? "depart" : "embauche", input: { fiche: f } });
      if (plan.kind === "départ") { gone = here.filter(id => id === f.id); decided += " Annonce-le, et dis quelles tâches il faut redonner."; }
      else { people = people.concat(colleagues([f.id], ctx, personnelGame)); if (here.length < presence.MAX) { wish.in.push(f.id); decided += " Présente cette personne en une phrase : elle arrive."; } }
    }
  } else if (plan && /^\s*(non|annul|laisse|oublie)/i.test(userText)) decided = equipe.cancel(plan.id).msg;
  // Même règle pour un contrat à signer, quel que soit celui qui l'a rédigé.
  let signed = "";
  if (acte && entreprise.signs(userText)) signed = entreprise.confirm(acte.id, "voix").msg + " Réagis-y en personne et dis ce qui change maintenant. S'il faut verser ou encaisser de l'argent, la secrétaire le propose tout de suite avec propose_compte ; elle peut aussi dire qui, dans l'équipe, voudra sûrement en parler.";
  else if (acte && /^\s*(non|annul|laisse|oublie|refus)/i.test(userText)) signed = entreprise.cancel(acte.id).msg;
  // En réunion, un seul parle par appel. « suite » : ceux qui restent à entendre, que la page redemande tels quels.
  const suite = team && Array.isArray(req.body.suite) ? team.filter(x => req.body.suite.includes(x.id)).sort((a, b) => req.body.suite.indexOf(a.id) - req.body.suite.indexOf(b.id)) : [];
  const after = suite.length > 0 && (recent[recent.length - 1] || {}).role === "assistant";
  const flyer = team && fly.pending() && team.find(flies), waiting = kspMod.isGo(userText) ? (kspMod.pending() || decided ? "noemie" : flyer ? flyer.id : fly.pending() && here.includes("noemie") ? "noemie" : "") : "";
  const past1 = team && recent.filter(m => m.role === "assistant").pop(), lastId = past1 ? (team.find(x => presence.first(x) === meeting.speaker(past1)) || {}).id : "";
  const order = !team ? [staff(personnelGame).people.find(x => x.id === character)] : suite.length ? suite : meeting.choose(userText, team, Object.assign({ deep: hard, last: lastId, waiting }, wish)).map(id => team.find(x => x.id === id));
  const p = order[0]; let next = order.slice(1);
  if (!p) return res.status(400).json({ error: "personnage inconnu" });
  // Il n'a entendu que ce qui s'est dit en sa présence.
  const msgs = team ? meeting.view(dialogue.history((messages || []).filter(m => !Array.isArray(m.who) || m.who.includes(p.id))), p) : recent;
  const isFlight = flies(p);
  // Une question de fond a droit à une réponse développée ; en réunion, elle revient au premier, les autres réagissent.
  const deep = after ? false : hard || (warm && "vie"), model = modele.pick(deep, p.id === "noemie");
  // Une limite, pas un objectif : la concision vient des consignes, et une réplique courte n'en est pas ralentie.
  const maxt = Math.max(+process.env.MAX_TOKENS || 0, deep ? 1400 : 700);
  const secretary = !auto && p.id === "noemie"; // seule elle touche à la partie KSP, et jamais sur une consigne automatique (« [ALERTE… »)
  const canWrite = secretary, canFly = (isFlight || secretary) && !auto;
  if (canWrite) await kspMod.refresh();
  const asked = after ? { out: wish.out.filter(id => id === p.id), in: [], full: [] } : wish; // un seul annonce les arrivées
  const others = people.filter(x => !here.includes(x.id) && !gone.includes(x.id)), page = carnet.shown(mem);
  const crew = { game: mem, people: people.filter(x => !gone.includes(x.id)), all: staff(personnelGame).people, cap: equipe.cap(req.body.cap), man: secretaryGender === "h", save: f => saveStaff(f, personnelGame) };
  const firm = { game: mem, me: p.id, said: recent.slice(-3).map(m => m.content).join(" "), director, people: crew.all.map(x => people.find(y => y.id === x.id) || x) }, signer = !auto && !after;   // qui peut rédiger un contrat
  const sky = (freshData() || {}).live || {}, cut = !auto && !after && univers.cuts(mem, userText);
  const life = { me: p.id, here, people: crew.people, said: firm.said, crew: ((freshData() || {}).save || {}).crew, busy: !!fly.pending() || !!(sky.vessel && /flying|sub_orbital|escaping|pre_launch/.test(sky.situation || "")), work: activites.state(new Date(), activites.schedule(p.id)), cut, start: !auto && !after && !p.visitor && !hard && free && !acte && !plan && !signed && !decided };
  const now = freshData(), info = { history: store.getHistory(setup.choice().game), mod: kspMod.status().connected };
  const modCtx = { userText, pendingId: (kspMod.pending() || {}).id, flyId: (fly.pending() || {}).id };
  // Chacun ses outils. Équipe de vol : pilotage ; secrétaire : carnet et partie KSP ; tous : calcul de fusée, et question à un collègue absent.
  const availableTools = (p.visitor ? [] : isFlight ? (canFly ? fly.tools() : []) : officeTools()).concat(auto || after ? [] : askTool(others, secretary), secretary ? carnet.tools().concat(kspMod.tools(), fly.tools(), equipe.tools(crew), equipe.visitTool()) : [], auto ? [] : simulation.tools().concat(after ? [] : plans.tools(p).concat(entreprise.tools())), p.visitor ? [] : knowledgeProposalTools());
  const tools = Array.from(new Map(availableTools.map(tool => [tool.name, tool])).values());
  const scene = (auto ? "" : presence.inject(asked, here, people)) + (secretary ? SECRETARY + carnet.inject(page) + equipe.inject(crew) + (decided ? "\n\n[À L'INSTANT, après sa réponse : " + decided + "]" : "") : equipe.rank(p, people)) + (team ? meeting.inject(p, team, after, next) + privateTalk(mem, p) : lastMeeting(mem, p)) + (auto ? "" : dossier.inject(mem, p.id, p.id === "noemie")) + entreprise.inject(mem, firm, signer) + (auto ? "" : univers.inject(mem, life)) + (signed ? "\n\n[À L'INSTANT, après sa réponse : " + signed + "]" : "") + roles.scale(now);
  kspMod.pending(); fly.pending(); // une proposition trop vieille expire avant qu'on lise le registre
  const past = registre.inject(mem, p.id === "noemie");
  const world = kspInject() + factsInject(mem) + journal.inject(mem, firm.said) + (auto ? "" : simulation.inject(mem)) + plans.inject(mem, p, crew.people, auto) + crewInject(director), last = past + (auto ? "" : dialogue.pause(store.lastAt(mem, character)) + (after || asked.in.length || asked.out.length ? "" : dialogue.rest(recent))) + dialogue.RULES;
  const hrp = !auto && immersion.isOut(userText), rp = hrp ? String : immersion.rp;   // « HRP : » : hors du rôle, tout se dit tel quel
  const head = sysFor(p, ctx, deep), system = roles.inject(p, now, people, info, mem) + scene + world + (p.visitor ? "" : isFlight ? PILOT : officeInject(canWrite)) + (isFlight || secretary ? fly.inject(canFly) : "") + last + (secretary ? roles.coordinationBrief(people) : "") + (hrp ? immersion.out((now ? "sauvegarde lue" : "sauvegarde pas lue") + ", " + (kspMod.status().note || "mod DTK connecté")) : "");
  const translateToolDescriptions = list => list.map(tool => {
    const copy = Object.assign({}, tool);
    if (typeof copy.description === "string") copy.description = rp(copy.description);
    if (copy.input_schema && typeof copy.input_schema === "object") {
      const schema = value => {
        if (Array.isArray(value)) return value.map(schema);
        if (!value || typeof value !== "object") return value;
        const out = {};
        for (const [key, item] of Object.entries(value)) out[key] = key === "description" && typeof item === "string" ? rp(item) : schema(item);
        return out;
      };
      copy.input_schema = schema(copy.input_schema);
    }
    return copy;
  });
  const callAPI = async (mm, alone) => {
    const q = modele.request(model, alone ? 600 : maxt), t0 = Date.now();
    Object.assign(q.body, modele.prompt(model, translateToolDescriptions(alone ? alone.tools : tools), rp(alone ? alone.head : head), rp(alone ? alone.system : system)), { messages: hrp ? mm : mm.map(immersion.read) });
    const r = await reseau.call(CLAUDE + "/v1/messages", { headers: Object.assign({ "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" }, q.headers), body: JSON.stringify(q.body) });
    const j = r.json();
    if (j.usage) { addSpent(modele.price(j.model || model, j.usage)); modele.timed(j.model || model, Date.now() - t0); }
    if (j.stop_reason === "refusal") j.error = { message: "Claude n'a pas voulu répondre à cette phrase. Dis-la autrement." };
    return j;
  };
  // Études et plans : le même travail, demandé dans le bureau ou par un message. Rend le texte à lire, ou null si l'outil n'est pas de ceux-là.
  const show = [], drawn = [], act = (kind, label, ok, result) => registre.put({ kind, label, status: ok ? "done" : "failed", result });
  let visitor = null, presents = null;   // l'ingénieur à qui la demande est passée, et qui vient en parler
  const study = async (t, who, allowReview = true) => {
    if (simulation.NAMES.includes(t.name)) {
      const r = await simulation.run(t.name, t.input, { game: mem });
      if (r.view) show.push(r.view);
      // Une analyse complète demandée à la secrétaire devient une vraie revue interservices.
      // Le calcul KSP reste la source commune ; les spécialistes interprètent chacun le même rapport.
      if (allowReview && p.id === "noemie" && !auto && /(analys|audit|bilan|diagnostic|vérifi|verifi|contrôle|controle)/i.test(userText) && r.text && !/calcul impossible|n'a pas abouti|aucune fusée au hangar/i.test(r.text)) {
        const experts = [
          ["helene", "architecture système et cohérence globale : vérifie l'intégration de la fusée et les contradictions entre domaines"],
          ["dimitri", "propulsion : moteurs, poussée, ISP, ergols, alimentation, durée de combustion et limites moteur"],
          ["clara", "structures et étagement : réservoirs, masses, séparateurs, ordre de montage, charges et intégrité de la pile"],
          ["yara", "dynamique de vol : delta-v, TWR, trajectoire, marge orbitale et cohérence avec l'objectif de mission"],
          ["rafael", "rentrée et récupération : parachutes, bouclier thermique, ablateur, masse de retour et éléments non simulés"],
          ["ingrid", "fiabilité et sécurité : risques bloquants, modes de défaillance, équipage et vérifications indispensables"]
        ];
        if (/(charge utile|satellite|instrument|batterie|antenne|énergie|energie|sonde)/i.test(r.text))
          experts.push(["soren", "systèmes embarqués et charge utile : alimentation électrique, batteries, instruments, masse et intégration"]);
        const findings = [];
        for (const [id, domain] of experts) {
          const colleague = others.find(x => x.id === id);
          if (!colleague) { findings.push({ name: id, status: "indisponible", text: "Spécialiste non disponible dans cette partie." }); continue; }
          const question = "REVUE TECHNIQUE INTERSERVICES — " + domain + ".\nTu reçois le rapport exact du calcul KSP ci-dessous. Analyse uniquement ton domaine. Vérifie la cohérence interne des chiffres et des conclusions, relève les risques, les hypothèses et les limites. Ne prétends pas avoir inspecté le véhicule toi-même, ne refais pas le calcul, n'invente aucune mesure et ne déclare pas une validation de sécurité. Si le rapport ne contient pas une donnée nécessaire, nomme-la explicitement. Réponds en quatre points maximum, avec les faits du rapport et ton avis clairement séparés.\n\nRAPPORT KSP :\n" + r.text;
          const result = await transmit({ prenom: presence.first(colleague), message: question });
          findings.push({ name: presence.first(colleague), status: result.ok ? "consulté" : "échec", text: result.msg });
        }
        const review = findings.map(x => x.name + " [" + x.status + "] : " + x.text).join("\n");
        return r.text + "\n\nREVUE DES SPÉCIALISTES — avis séparés, non assimilés à des mesures KSP :\n" + review + "\n\nSYNTHÈSE : distingue les données lues dans KSP, les calculs, les estimations et les limites. Toute donnée manquante reste explicitement non vérifiée.";
      }
      return r.text;
    }
    if (t.name === plans.CHECK && plans.draws(who)) return (await plans.compare(mem)).text;
    if (t.name !== plans.MAKE) return null;
    const by = plans.draws(who) ? who : plans.author(crew.people);
    if (!by) return "Rien n'est dessiné : personne en poste ne sait concevoir une fusée, le poste d'ingénieur est à pourvoir. Dis-le.";
    const r = await plans.make(mem, t.input, by), name = presence.first(by);
    if (r.item === undefined) return r.text;
    act("plan", r.item ? "Plan de fusée « " + r.item.plan.title + " », dessiné par " + name : "Plan de fusée demandé à " + name, !!r.item, r.item ? "" : r.text);
    if (r.item) drawn.push(r.item);
    if (by.id === who.id) return r.text;
    const inside = here.includes(by.id);
    if (!inside && here.length >= presence.MAX) return "Demande passée à " + name + ", mais le bureau est plein : " + (r.item ? "le plan est à l'écran" : "aucun plan possible") + ". Dis-le, et propose de faire sortir quelqu'un pour que " + name + " vienne l'expliquer.";
    presents = by;
    return "Demande passée à " + name + ", qui " + (inside ? "répond juste après toi." : "arrive juste après ta réponse pour en parler.") + " Dis seulement cela, en une phrase courte : ni pièce, ni chiffre, ni avis sur la fusée.";
  };

  const proposeKnowledge = (input, author) => {
    const data = input && typeof input === "object" ? input : {};
    try {
      const result = connaissances.propose(mem, {
        statement: data.statement,
        category: data.category,
        sourceType: data.sourceType,
        source: data.source,
        author: author && (author.name || presence.first(author)) || "Employé"
      });
      if (result.ok) {
        act("connaissance", "Proposition technique de " + (author ? presence.first(author) : "un employé") + " : " + result.item.category, true, "En attente de validation humaine.");
        return "Proposition enregistrée en attente de validation humaine. Elle n'est pas encore partagée comme un fait approuvé. Référence : " + result.item.id + ".";
      }
      return result.message || "Aucune nouvelle connaissance n'a été enregistrée.";
    } catch (error) {
      act("connaissance", "Proposition technique refusée de " + (author ? presence.first(author) : "un employé"), false, error.message);
      return "Proposition non enregistrée : " + error.message;
    }
  };

  // La question part vraiment chez le collègue : c'est sa propre IA qui répond, avec son métier, sa mémoire et son dossier.
  const transmit = async i => {
    const to = others.find(x => presence.first(x) === (i || {}).prenom), text = String((i || {}).message || "").trim().slice(0, 12000);
    if (!to || !text) return { ok: false, msg: "Le message n'est pas parti : destinataire ou message manquant." };
    const kept = store.getMemory(mem, to.id), line = { role: "user", content: (secretary ? "(message du directeur, porté par la secrétaire) " : "(question de " + presence.first(p) + ", ton collègue, " + (p.role || "de l'équipe") + ") ") + text };
    const ask = kept.slice(-6).concat(line), own = simulation.tools().concat(plans.draws(to) ? plans.tools(to) : [], to.visitor ? [] : knowledgeProposalTools()), sys = roles.inject(to, now, people, info, mem) + roles.scale(now) + kspInject() + factsInject(mem) + journal.inject(mem, firm.said + " " + text) + simulation.inject(mem) + plans.inject(mem, to, crew.people) + entreprise.inject(mem, Object.assign({}, firm, { me: to.id })) + univers.inject(mem, Object.assign({}, life, { me: to.id, start: false })) + dossier.inject(mem, to.id) + "\n\n[" + (secretary ? "On t'apporte un message du directeur, qui n'est pas là" : presence.first(p) + " te pose une question pour le directeur, qui n'est pas là") + ". Réponds en " + (deep ? "trois à cinq phrases, avec tes raisons et tes chiffres" : "une ou deux phrases") + ", qu'on lui rapportera, sans mise en scène.]" + dialogue.RULES;
    const alone = { head: sysFor(to, ctx, deep), system: sys, tools: own };
    let r = await callAPI(ask, alone);
    for (let turn = 0; r.stop_reason === "tool_use" && turn < 3; turn++) {
      const toolResults = await Promise.all(r.content.filter(c => c.type === "tool_use").map(async t => {
        let result = await study(t, to, false);
        if (result === null && t.name === "proposer_connaissance") result = proposeKnowledge(t.input, to);
        if (result === null) result = "Outil inconnu.";
        return { type: "tool_result", tool_use_id: t.id, content: rp(result) };
      }));
      r = await callAPI(ask.concat({ role: "assistant", content: r.content }, { role: "user", content: toolResults }), alone);
    }
    const answer = rp(unmark(textOf(r)));
    if (r.error || !answer) return { ok: false, msg: "Le message n'a pas pu être transmis : aucune réponse." };
    store.setMemory(mem, to.id, kept.concat(line, { role: "assistant", content: answer }));
    competences.award(mem, p.id, "collaboration", 20, "consultation interservices");
    competences.award(mem, to.id, "collaboration", 20, "réponse à un collègue");
    return { ok: true, msg: presence.first(to) + " a répondu : « " + answer + " »" };
  };
    let before = "", j = await callAPI(msgs);
    if (j.error) return res.status(502).json({ error: j.error.message || "erreur API" });
    // Un tour d'outil, sauf pour les calculs de fusée : un spécialiste peut vouloir en comparer d'autres. Vol : exécuté côté serveur (proposition). Bureau : renvoyé au
    // client qui l'exécute VRAIMENT sur l'interface, puis la personne confirme en une phrase.
    let modMsg = "";
    if (j.stop_reason === "max_tokens" && (j.content || []).some(c => c.type === "tool_use")) return res.status(502).json({ error: "réponse coupée avant la fin, rien n'a été fait : redemande" });
    let mm = msgs;
    for (let turn = 0; j.stop_reason === "tool_use" && turn < 3; turn++) {
      before = (before + " " + textOf(j)).trim(); // dit avant d'agir : souvent la réponse à une partie de sa demande, à ne pas perdre
      const tus = (j.content || []).filter(c => c.type === "tool_use");
      const toolResults = [];
      for (const t of tus) {
        const i = t.input || {}; let content;
        const studied = auto ? null : await study(t, p);
        if (studied !== null) content = studied;
        else if (turn) content = "Pas fait : les autres outils s'utilisent au premier tour. Réponds-lui maintenant.";
        else if (canWrite && kspMod.TOOL_NAMES.has(t.name)) content = modMsg = t.name === "confirm_compte" && modCtx.flyId ? fly.DOUBLE : await kspMod.toolRun(t.name, i, modCtx);
        else if (secretary && carnet.NAMES.has(t.name)) {
          const r = carnet.run(mem, t.name, i, page); content = modMsg = r.msg;
          if (r.ok) act("carnet", r.msg, true); else act("carnet", "Carnet, demande « " + t.name + " »", false, r.msg);
        } else if (secretary && t.name === equipe.VISIT) {
          const full = here.length + asked.in.length - asked.out.length >= presence.MAX, r = full ? { msg: "Le bureau est plein : propose de faire sortir quelqu'un, puis rappelle l'outil." } : visitor ? { msg: "Une seule personne à la fois : " + visitor.name + " arrive déjà." } : equipe.visit(crew, i); content = modMsg = r.msg;
          if (r.fiche) { visitor = r.fiche; people = people.filter(x => x.id !== visitor.id).concat(visitor); actions.push({ name: "visiteur", input: { fiche: visitor } }); }
        } else if (secretary && equipe.NAMES.has(t.name)) {
          const r = equipe.run(t.name, i, crew); content = modMsg = r.msg;
          if (t.name === "confier") act("tâche", r.msg, r.ok);
        } else if (signer && t.name === entreprise.NAME) {
          content = modMsg = entreprise.propose(i, firm).msg;
        } else if (!auto && t.name === "transmettre") {
          const r = await transmit(i); content = modMsg = r.msg;
          act("message", (secretary ? "Message porté à " : "Question de " + presence.first(p) + " à ") + (i.prenom || "quelqu'un") + " : « " + (i.message || "") + " »", r.ok, r.msg);
        } else if (t.name === "proposer_connaissance") {
          content = proposeKnowledge(i, p);
        } else if (OFFICE_TOOL_NAMES.has(t.name)) {
          actions.push({ id: registre.put({ kind: "écran", label: OFFICE_LABEL[t.name](i), status: "running" }), name: t.name, input: i });
          content = "Transmis à l'écran du directeur, qui l'exécute en même temps que ta réponse.";
        } else content = canFly && fly.TOOL_NAMES.has(t.name) ? (modMsg = await fly.toolRun(t.name, i, modCtx)) : "Impossible : ce n'est pas une demande du directeur.";
        // L'employé le dit avec ses mots ; la vraie cause technique, elle, s'affiche.
        if (/^(impossible|rien|calcul impossible|le calcul|ksp n'a pas)/i.test(content) && immersion.rp(content) !== content) actions.push({ name: "souci", input: { texte: content } });
        toolResults.push({ type: "tool_result", tool_use_id: t.id, content: rp(content) });
      }
      mm = mm.concat([{ role: "assistant", content: j.content }, { role: "user", content: before.trim() ? toolResults.concat({ type: "text", text: dialogue.SAID(presence.strip(before), deep) }) : toolResults }]);
      j = await callAPI(mm);
      if (j.error) return res.status(502).json({ error: j.error.message || "erreur API" });
    }
    if (show.length) actions.push({ name: "montrer_simulation", input: { etudes: show.slice(-3) } });
    if (drawn.length) actions.push({ name: "montrer_plan", input: { id: drawn[drawn.length - 1].id } });
    let reply = j.stop_reason === "max_tokens" ? dialogue.whole(textOf(j)) : textOf(j);
    if (!reply.trim() && (modMsg || !before.trim())) reply = modMsg ? modMsg : drawn.length ? "Le plan est à l'écran, monsieur le directeur." : show.length ? "Le calcul est à l'écran, monsieur le directeur." : actions.length ? "C'est fait, monsieur le directeur." : "Bien reçu, monsieur le directeur."; // garde-fou : jamais de réplique vide
    const mark = auto || after ? null : presence.tags(before + "\n" + reply, p.id, people);
    const moves = mark ? presence.merge(asked, mark, here) : { out: [], in: [] }, who = ids => ids.map(id => presence.first(people.find(x => x.id === id))).join(", ");
    if (presents && here.includes(presents.id)) next = [presents].concat(next.filter(x => x.id !== presents.id));
    else if (presents && !moves.in.includes(presents.id) && here.length - moves.out.length + moves.in.length < presence.MAX) moves.in.push(presents.id);
    if (visitor && !moves.in.includes(visitor.id)) moves.in.push(visitor.id);
    moves.out = moves.out.concat(gone.filter(id => !moves.out.includes(id)));
    if (moves.in.length) act("présence", who(moves.in) + " : appelé pour venir dans le bureau", true);
    if (moves.out.length) act("présence", who(moves.out) + " : sorti du bureau à la demande du directeur", true);
    if (!auto) dossier.keep(mem, p.id, before + "\n" + reply);
    if (!auto) { entreprise.told(mem, p.id); univers.keep(mem, life, before + "\n" + reply); journal.keep(mem, before + "\n" + reply); }
        reply = rp(dialogue.join(unmark(before), unmark(reply))) || (moves.out.length ? "Bien, monsieur le directeur." : "Tout de suite, monsieur le directeur.");
    if (team) reply = meeting.own(reply, p, people) || (after ? "" : presence.first(p) + " : Bien, monsieur le directeur.");
    if (mark && mark.unknown.length && !moves.in.length) reply += " Ah, pardon : je ne trouve personne de ce nom en poste.";
    // Mémoire durable du personnage : on enregistre la transcription (texte seul, sans les outils).
    try { if (after) addLine(mem, reply); else remember(mem, character, routed ? [{ role: "user", content: userText }] : messages, reply, team && here); } catch (e) {}
    res.json({ reply, character: p.id, actions, moves: { out: moves.out, in: moves.in }, next: next.map(x => x.id) });
  } catch (e) { res.status(502).json({ error: e.network ? e.message : "appel API échoué : " + e.message, detail: e.detail }); }
});

// L'équipe : qui fait quoi, et la proposition en attente.
app.get("/api/equipe", (req, res) => res.json({ action: equipe.status() }));
app.get("/api/equipe/taches", (req, res) => res.json({ taches: Object.fromEntries(staff(req.query.game).people.map(p => [p.id, equipe.work(req.query.game, p.id).map(x => x.text)]).filter(x => x[1].length)) }));
app.get("/api/equipe/activites", (req, res) => {
  const people = staff(req.query.game).people.filter(p => p.status !== "fired" && p.name && !p.kerbal);
  const tasks = Object.fromEntries(people.map(p => [p.id, equipe.work(req.query.game || "", p.id).map(x => x.text)]));
  res.json(activites.view(people, tasks));
});
app.get("/api/equipe/horaires", (req, res) => {
  const people = staff(req.query.game).people.filter(p => p.status !== "fired" && !p.visitor);
  res.json({ horaires: Object.fromEntries(people.map(p => [p.id, activites.schedule(p.id)])) });
});
app.post("/api/equipe/horaires", (req, res) => {
  const b = req.body || {}, person = staff(b.game).people.find(p => p.id === b.id && p.status !== "fired" && !p.visitor);
  if (!person) return res.status(404).json({ ok: false, error: "Employé introuvable ou non éligible." });
  const result = activites.set(b.id, b.schedule);
  res.status(result.ok ? 200 : 400).json(result);
});
app.post("/api/equipe/confirm", (req, res) => res.json(Object.assign(equipe.confirm((req.body || {}).id || "?", "bouton"), { action: equipe.status() })));
app.post("/api/equipe/cancel", (req, res) => res.json(Object.assign(equipe.cancel((req.body || {}).id || "?"), { action: equipe.status() })));

// L'univers : ambiance, histoire en cours, et ce que la conversation a fait naître.
app.get("/api/univers", (req, res) => res.json(univers.view(req.query.game)));
app.post("/api/univers/ambiance", (req, res) => { const b = req.body || {}; res.json({ ok: univers.mood(b.game, b.id) }); });
app.post("/api/univers/patron", (req, res) => { const b = req.body || {}; univers.tell(b.game, b.texte); res.json({ ok: true }); });
app.post("/api/univers/monde", (req, res) => { const b = req.body || {}; univers.world(b.game, b.on); res.json({ ok: true }); });
app.post("/api/univers/charger", (req, res) => { const b = req.body || {}; res.json(univers.load(b.game, b.univers)); });
app.post("/api/univers/couper", (req, res) => res.json({ ok: univers.cut((req.body || {}).game) }));
app.post("/api/univers/retirer", (req, res) => { const b = req.body || {}; univers.remove(b.game, b.id); res.json({ ok: true }); });
// Parts de l'entreprise et contrats signés, avec celui qui attend une signature.
app.get("/api/entreprise", (req, res) => res.json(entreprise.view(req.query.game, { director: req.query.director, people: staff(req.query.game).people.map(p => p.id === "noemie" && req.query.secretary ? Object.assign({}, p, { name: String(req.query.secretary).slice(0, 40) }) : p) })));
app.post("/api/entreprise/confirm", (req, res) => res.json(Object.assign(entreprise.confirm((req.body || {}).id || "?", "bouton"), { action: entreprise.status() })));
app.post("/api/entreprise/cancel", (req, res) => res.json(Object.assign(entreprise.cancel((req.body || {}).id || "?"), { action: entreprise.status() })));

// Le carnet de la secrétaire, à l'écran ; un rappel échu n'est rendu qu'une fois.
app.get("/api/carnet", (req, res) => res.json({ items: carnet.items(req.query.game) }));
app.post("/api/carnet/due", (req, res) => { try { const it = carnet.due((req.body || {}).game); if (it) registre.put({ kind: "carnet", label: "Rappel donné au directeur : " + it.text, status: "done" }); res.json({ item: it }); } catch (e) { res.json({ item: null }); } });
app.post("/api/carnet/remove", (req, res) => { const b = req.body || {}; try { res.json({ ok: carnet.remove(b.game, b.id) }); } catch (e) { res.json({ ok: false }); } });

// Les plans de fusées, à l'écran.
app.get("/api/plans", (req, res) => res.json({ items: plans.items(req.query.game).map(({ text, ...x }) => x).reverse() }));
app.post("/api/plans/compare", async (req, res) => { const b = req.body || {}; res.json(await plans.compare(b.game, String(b.id || ""))); });
app.post("/api/plans/remove", (req, res) => { const b = req.body || {}; try { res.json({ ok: plans.remove(b.game, b.id) }); } catch (e) { res.json({ ok: false }); } });

// La page rend compte d'une action d'écran : faite, ou pas.
app.post("/api/actions/result", (req, res) => { const b = req.body || {}; res.json({ ok: registre.screen(b.id, !!b.ok, b.result) }); });

// Historique mémorisé d'un personnage (reprise multi-appareils via le serveur).
app.get("/api/rp/history", (req, res) => {
  res.json({ messages: store.getMemory(req.query.company || "", req.query.character || "") });
});
app.post("/api/rp/forget", (req, res) => {
  const b = req.body || {};
  store.clearMemory(b.company || "", b.character || "");
  dossier.forget(b.company, b.character);
  if (!b.character) { registre.forget(b.company); plans.forget(b.company); entreprise.forget(b.company); univers.forget(b.company); journal.forget(b.company); } // la partie entière est supprimée
  res.json({ ok: true });
});

// ---- Voix de synthèse (TTS) : chaque joueur avec SA propre clé, fournisseur au choix ----
// Une voix distincte par personnage (role = id du perso, ou "secretary" pour la secrétaire).
// Voix OpenAI dispo : alloy, ash, ballad, coral, echo, fable, onyx, nova, sage, shimmer, verse.
// Max 2 voix par sexe : féminines = coral, shimmer ; masculines = onyx, ash.
const VOICE_OPENAI = {
  secretary: "nova", noemie: "nova",
  helene: "shimmer", lea: "coral", sofia: "shimmer", clara: "coral",
  yara: "shimmer", priya: "coral", ingrid: "shimmer", amara: "coral",
  dimitri: "onyx", rafael: "ash", soren: "onyx", marco: "ash",
  viktor: "onyx", tomas: "ash", julien: "onyx",
};
// Une recrue garde la voix choisie à l'embauche ; celles des anciennes versions suivent leur prénom.
const RECRUIT_F = /^(Léna|Inès|Jade|Lina|Zoé|Maya|Ambre|Nora|Alba)$/;
function recruitVoice(role) {
  const p = staff(setup.choice().mem).people.find(x => x.id === role); if (!p || p.kerbal || !p.name) return null;
  if (p.voice) return p.voice;
  const n = [...role].reduce((t, c) => (t * 31 + c.charCodeAt(0)) % 997, 0) % 2;
  return (RECRUIT_F.test(presence.first(p)) ? ["coral", "shimmer"] : ["ash", "onyx"])[n];
}
function ttsVoice(role) {
  const prov = (process.env.TTS_PROVIDER || "none").toLowerCase();
  if (role === "noemie") role = "secretary";
  const up = String(role || "").toUpperCase().replace(/[^A-Z0-9]/g, "_");
  if (prov === "openai") {
    return process.env["VOICE_" + up + "_OPENAI"] || VOICE_OPENAI[role] || recruitVoice(role) || process.env.VOICE_DEFAULT_OPENAI || "coral";
  }
  if (prov === "elevenlabs") {
    return process.env["VOICE_" + up + "_11"] || process.env.VOICE_SECRETARY_11 || process.env.VOICE_DEFAULT_11 || "21m00Tcm4TlvDq8ikWAM";
  }
  return null;
}
// La secrétaire a le genre choisi par le joueur ; pour les autres, la voix d'origine le dit.
const isWoman = (role, genre) => genre ? genre !== "h" : ["nova", "coral", "shimmer"].includes(VOICE_OPENAI[role] || recruitVoice(role));
const ttsStyle = (role, said) => process.env.TTS_INSTRUCTIONS || speech.style(role, said, (staff(setup.choice().mem).people.find(p => p.id === role && p.recruit) || {}).personality);
app.post("/api/tts", async (req, res) => {
  const prov = (process.env.TTS_PROVIDER || "none").toLowerCase();
  if (prov === "none") return res.status(400).json({ error: "voix désactivée (ajoute ta clé OpenAI dans les réglages)" });
  const raw = String((req.body && req.body.text) || "").trim().slice(0, 1200), role = (req.body && req.body.role) || "secretary", recit = !!(req.body && req.body.recit);
  const said = speech.prepare(raw), text = recit ? speech.stage(raw, isWoman(role, req.body.genre)) : said.text;
  if (!raw) return res.status(400).json({ error: "texte vide" });
  if (!/[\p{L}\d]/u.test(text)) return res.status(204).end(); // rien qu'un geste : il se voit, il ne se lit pas
  const budget = +(process.env.MONTHLY_BUDGET || 50);
  if (spent() >= budget) return res.status(402).json({ error: "budget mensuel atteint (" + budget + ")" });
  try {
    let audio;
    if (prov === "openai") {
      const key = process.env.OPENAI_API_KEY;
      if (!key) return res.status(400).json({ error: "OPENAI_API_KEY absente dans server/.env" });
      const r = await voice.speak({ key, text, voice: ttsVoice(role), style: recit ? speech.TELL : ttsStyle(role, said) + (req.body.suite ? speech.FOLLOW : "") }, addSpent);
      return res.set("Content-Type", r.type).send(r.audio);
    } else {
      const key = process.env.ELEVENLABS_API_KEY;
      if (!key) return res.status(400).json({ error: "ELEVENLABS_API_KEY absente dans server/.env" });
      const r = await fetch("https://api.elevenlabs.io/v1/text-to-speech/" + encodeURIComponent(ttsVoice(role)) + "?output_format=mp3_44100_128", {
        method: "POST",
        headers: { "content-type": "application/json", "xi-api-key": key },
        body: JSON.stringify({ text, model_id: process.env.TTS_MODEL_11 || "eleven_multilingual_v2" })
      });
      if (!r.ok) { const t = await r.text(); return res.status(502).json({ error: "ElevenLabs : " + t.slice(0, 300) }); }
      audio = Buffer.from(await r.arrayBuffer());
    }
    addSpent((text.length / 1000) * +(process.env.TTS_PRICE_PER_1K_CHARS || 0.015));
    res.set("Content-Type", "audio/mpeg");
    res.send(audio);
  } catch (e) { res.status(e.status === 400 && !voice.legacy() ? 400 : 502).json({ error: "TTS échoué : " + e.message, detail: e.detail }); }
});

// ---- Choix de la voix de la secrétaire (Réglages) : écouter, puis choisir ----
const SAMPLE = "Bonjour, monsieur le directeur, quel plaisir de vous revoir ! Vos 3 dossiers sont prêts, et il reste un seul point à vérifier avant le prochain lancement. Par quoi voulez-vous commencer ?";
const samples = {}; // un extrait déjà payé se réécoute gratuitement
const isOldVoice = id => id === "nova" && voice.oldAlive(); // la voix d'origine reste proposée jusqu'à son arrêt
app.get("/api/voice", (req, res) => {
  const cur = ttsVoice("secretary");
  res.json({
    available: (process.env.TTS_PROVIDER || "").toLowerCase() === "openai" && !!process.env.OPENAI_API_KEY,
    current: voice.legacy() ? cur : voice.newVoice(cur),
    voices: (voice.oldAlive() ? [{ id: "nova", femme: true, note: "voix d'origine, OpenAI l'arrête le 6 janvier 2027" }] : []).concat(voice.VOICES)
  });
});
app.post("/api/voice/sample", async (req, res) => {
  const id = (req.body || {}).voice, key = process.env.OPENAI_API_KEY, old = isOldVoice(id);
  if (!key) return res.status(400).json({ error: "Ajoute d'abord ta clé OpenAI." });
  if (!old && !voice.known(id)) return res.status(400).json({ error: "Voix inconnue." });
  if (!samples[id] && spent() >= +(process.env.MONTHLY_BUDGET || 50)) return res.status(402).json({ error: "Le budget du mois est atteint." });
  try {
    if (!samples[id]) samples[id] = await voice.speak({ key, text: SAMPLE, voice: id, style: ttsStyle("secretary", speech.prepare(SAMPLE)), use: old ? "old" : "new" }, addSpent);
    res.set("Content-Type", samples[id].type).send(samples[id].audio);
  } catch (e) { res.status(502).json({ error: "Écoute impossible : " + e.message }); }
});
app.post("/api/voice/choose", (req, res) => {
  const id = (req.body || {}).voice, old = isOldVoice(id);
  if (!old && !voice.known(id)) return res.status(400).json({ error: "Voix inconnue." });
  try { setup.envSet({ VOICE_SECRETARY_OPENAI: id, TTS_MODEL_OPENAI: old ? voice.OLD_MODEL : voice.RT_MODEL }); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ error: "Impossible d'écrire server/.env : " + e.message }); }
});

// ---- Choix du modèle (Réglages) ----
app.get("/api/model", (req, res) => res.json({ current: modele.current(), choices: modele.CHOICES.map(({ id, name, note }) => ({ id, name, note })) }));
app.post("/api/model/choose", (req, res) => {
  const c = modele.CHOICES.find(x => x.id === (req.body || {}).id);
  if (!c) return res.status(400).json({ error: "Choix inconnu." });
  try { setup.envSet(c.env); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ error: "Impossible d'écrire server/.env : " + e.message }); }
});

// Le joueur commence à parler : on ouvre les connexions pour qu'elles soient prêtes à la fin de sa phrase.
app.post("/api/voice/warm", (req, res) => {
  // OpenAI : le micro, puis jusqu'à trois morceaux de voix à la fois.
  reseau.keep([].concat(process.env.OPENAI_API_KEY ? { url: voice.BASE, n: 3 } : [], process.env.ANTHROPIC_API_KEY ? { url: CLAUDE, n: 1 } : []));
  res.json({ ok: true });
});

// Micro universel : transcription audio -> texte (OpenAI). Marche dans TOUS les
// navigateurs (Firefox, Safari, Chrome) car le navigateur n'enregistre que l'audio ;
// la reconnaissance se fait ici, côté serveur.
app.post("/api/stt", express.raw({ type: () => true, limit: "25mb" }), async (req, res) => {
  const key = process.env.OPENAI_API_KEY;
  if (!key) return res.status(400).json({ error: "OPENAI_API_KEY absente dans server/.env (nécessaire pour le micro)" });
  const buf = req.body;
  if (!buf || !buf.length) return res.status(400).json({ error: "audio vide" });
  const budget = +(process.env.MONTHLY_BUDGET || 50);
  if (spent() >= budget) return res.status(402).json({ error: "budget mensuel atteint (" + budget + ")" });
  try {
    const ctype = (req.headers["content-type"] || "audio/webm").split(";")[0];
    const ext = ctype.includes("ogg") ? "audio.ogg" : ctype.includes("mp4") ? "audio.mp4" : ctype.includes("mpeg") ? "audio.mp3" : "audio.webm";
    const r = await voice.transcribe({ key, buf, ctype, ext });
    // On approxime la durée depuis la taille (opus ~16 ko/s).
    addSpent((buf.length / (16000 * 60)) * voice.sttPrice(r.model));
    res.json({ text: r.text });
  } catch (e) { res.status(502).json({ error: e.network ? e.message : "Transcription refusée par OpenAI : " + e.message, detail: e.detail, network: !!e.network }); }
});

// ---- Rapport de dépannage (Menu, Rapport) ----
rapport.routes(app, async () => {
  await kspMod.refresh();
  const saves = setup.saves(), mod = kspMod.status();
  return { saves, mod, link: kspLink(), fly: fly.status(), data: kspState && kspState.data, at: kspState && kspState.at, model: modele.label(), plans: plans.summary(), vols: journal.summary(logKey()),
    running: await modDiag.kspRunning(), game: await lancement.status(saves.root), hint: mod.ready ? (modInstall.clearMessage(), "") : mod.connected ? mod.note : modInstall.message() || mod.note || await modDiag.hint(saves.root) };
}, require("./envoi"));

// ---- Jeu statique (même origine : pas de CORS, pas de mixed-content) ----
// Uniquement la page : ni la mémoire, ni les réglages, ni les clés du dossier ne sont servis.
app.get("/", (req, res) => res.sendFile(path.join(ROOT, "index.html")));
app.get("/index.html", (req, res) => res.sendFile(path.join(ROOT, "index.html")));
app.use("/css", express.static(path.join(ROOT, "css")));
app.use("/js", express.static(path.join(ROOT, "js")));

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
  if (process.parentPort) process.parentPort.postMessage("ready");   // lancé par l'application Windows
});