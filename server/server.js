"use strict";
// Serveur auto-hébergé DTK Enterprise : sert le jeu, sauvegarde locale, scènes RP via l'API Claude.
// Chaque joueur lance CE serveur chez lui avec SA PROPRE clé API (dans .env, jamais dans le dépôt).
const { DATA } = require("./paths"); // où écrire ce qui appartient au joueur
try { require("dotenv").config({ path: process.env.DTK_ENV_FILE || require("path").join(DATA, ".env"), quiet: true }); } catch (e) {}
const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
// Le serveur ne répond qu'à la page locale : pas d'en-tête CORS (un autre site ne peut rien lire),
// et l'hôte demandé doit être la machine elle-même.
app.use((req, res, next) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || "") ? next() : res.status(403).end());
// Seule la page du jeu peut AGIR (POST) : sans ça, n'importe quel site ouvert dans le navigateur
// pourrait valider une action KSP. Le pont Python n'envoie pas d'en-tête Origin : il passe.
app.use("/api", (req, res, next) => {
  const o = req.headers.origin;
  if (req.method === "GET" || !o || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o)) return next();
  res.status(403).json({ error: "origine refusée" });
});
app.use("/api/reprise", express.json({ limit: "50mb" })); // toutes les conversations d'un navigateur
app.use(express.json({ limit: "2mb" }));

const ROOT = path.join(__dirname, "..");
const SAVES = path.join(DATA, "saves.json");
const USAGE = path.join(DATA, "usage.json");
const STAFF = path.join(__dirname, "staff.json");
const STAFF_LOCAL = path.join(DATA, "staff.local.json"); // changements de la partie en cours (hors dépôt)
const meeting = require("./meeting"); // réunion : plusieurs voix en un appel
const store = require("./store"); // mémoire des personnages (SQLite si dispo, sinon JSON)
const STORE_BACKEND = store.init();
const setup = require("./setup"); // clés, GitHub, choix de la partie KSP
const modDiag = require("./moddiag"); // pourquoi le mod ne répond pas
const kspMod = require("./mod"); // écriture dans KSP via le mod natif (proposer -> valider -> appliquer)
const fly = require("./fly"); // pilotage MechJeb (proposer -> valider -> le pont exécute -> compte-rendu)
const voice = require("./voice"); // voix et micro OpenAI
const reprise = require("./reprise"); // application Windows : reprendre les parties gardées par le navigateur
const modInstall = require("./modinstall"); // application Windows : le mod DTK se pose tout seul dans KSP
fly.setBlocked(() => !setup.bridgeOn() ? "le lien avec KSP n'est pas démarré (relance DTK)" : kspLink().open ? "KSP a ouvert une autre partie que celle de ce bureau" : kspLink().unlinked || kspLink().missing ? "ce bureau n'est relié à aucune sauvegarde KSP" : "");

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

reprise.routes(app);
modInstall.start(() => setup.saves().root);

// ---- Personnel (base de données) ----
// staff.json = fiches de départ (dépôt) ; staff.local.json = ce que la partie en cours y change.
function staff() {
  const db = rd(STAFF, { people: [] }), local = rd(STAFF_LOCAL, {});
  const people = db.people.map(p => Object.assign({}, p, local[p.id]));
  for (const id of Object.keys(local)) if (!db.people.some(p => p.id === id)) people.push(Object.assign({ id }, local[id]));
  return { people };
}
app.get("/api/staff", (req, res) => res.json(staff()));
app.post("/api/staff/:id", (req, res) => {
  const local = rd(STAFF_LOCAL, {}), id = req.params.id;
  local[id] = Object.assign({}, local[id], req.body, { id });
  wr(STAFF_LOCAL, local); res.json({ ok: true, people: staff().people.length });
});

// ---- Mise en route (clés, GitHub) et choix de la partie ----
app.post("/api/setup/key", async (req, res) => res.json(await setup.setKey((req.body || {}).name, (req.body || {}).key)));
app.post("/api/github/start", async (req, res) => res.json(await setup.githubStart()));
app.post("/api/github/poll", async (req, res) => res.json(await setup.githubPoll()));
app.get("/api/ksp/saves", (req, res) => res.json(setup.saves()));
app.post("/api/ksp/saves", (req, res) => { setup.setBridge(req.body); kspMod.expect(setup.expected()); res.json({ ok: true }); });
app.post("/api/ksp/root", (req, res) => { setup.setChoice({ root: String((req.body || {}).root || "").trim().replace(/^"|"$/g, "") }); res.json({ ok: true }); });
app.post("/api/ksp/mods", (req, res) => { modInstall.installMods(setup.saves().root); res.json({ ok: true }); });
app.get("/api/ksp/mods", (req, res) => res.json(Object.assign({ missing: modInstall.missing(setup.saves().root) }, modInstall.job())));
app.post("/api/ksp/fresh", (req, res) => res.json({ ok: setup.fresh((req.body || {}).save) }));
app.post("/api/ksp/renamed", (req, res) => { const b = req.body || {}; res.json({ ok: setup.renamed(b.from, b.to) }); });
// Le joueur entre dans une partie : le serveur, le pont et l'équipe suivent celle-là.
app.post("/api/game/enter", (req, res) => {
  const b = req.body || {}, save = String(b.save || ""), prev = setup.choice();
  if (save && !setup.okName(save)) return res.status(400).json({ error: "partie KSP invalide" });
  const newSave = save !== prev.save;
  if (newSave || !save) kspState = null;
  if (newSave || String(b.game || "") !== prev.game) { kspMod.cancel(); fly.reset(); }
  const old = rd(STAFF_LOCAL, {}), local = {};
  if (!newSave) for (const id of Object.keys(old)) if (old[id].kerbal) local[id] = old[id];
  for (const p of Array.isArray(b.people) ? b.people : []) if (p && p.id) local[p.id] = p;
  wr(STAFF_LOCAL, local);
  setup.setChoice({ save, game: String(b.game || "") });
  kspMod.expect(setup.expected());
  res.json({ ok: true });
});
// Une autre partie est-elle ouverte dans le jeu que celle de ce bureau ?
const kspLink = () => setup.link(kspMod.wrongSave(), !!(kspState && Date.now() - kspState.at < 120000 && kspState.data && kspState.data.live && kspState.data.live.available), kspMod.status().connected);
kspMod.expect(setup.expected()); // dès le démarrage : aucune écriture sans savoir dans quelle partie

// ---- Budget ----
const spent = () => (rd(USAGE, {})[month()]) || 0;
const addSpent = c => { const u = rd(USAGE, {}); u[month()] = (u[month()] || 0) + c; wr(USAGE, u); };
// L'ancien modèle par défaut n'existe plus : une configuration qui le cite encore doit marcher quand même.
const modelId = () => { const m = process.env.MODEL || ""; return !m || m === "claude-3-5-haiku-latest" ? "claude-haiku-5-5" : m; };
const priceFor = u => {
  const pin = +(process.env.PRICE_IN || 0.1), pout = +(process.env.PRICE_OUT || 0.5);
  return ((u.input_tokens || 0) / 1e6) * pin + ((u.output_tokens || 0) / 1e6) * pout;
};
app.get("/api/usage", (req, res) => res.json({ month: month(), spent: Math.round(spent() * 100) / 100, budget: +(process.env.MONTHLY_BUDGET || 50) }));
// État de mise en route : chaque condition que le site affiche en checklist (passe au vert seule).
app.get("/api/status", async (req, res) => {
  await kspMod.refresh();
  const mod = kspMod.status();
  const tp = (process.env.TTS_PROVIDER || "none").toLowerCase();
  const tts = tp === "openai" ? !!process.env.OPENAI_API_KEY : (tp === "elevenlabs" ? !!process.env.ELEVENLABS_API_KEY : false);
  const kspFresh = !!(kspState && kspState.at && (Date.now() - kspState.at < 120000) && kspState.data && Object.keys(kspState.data).length);
  res.json({
    server: true,
    anthropic: !!process.env.ANTHROPIC_API_KEY,
    model: modelId(),
    openai: !!process.env.OPENAI_API_KEY,
    tts, ttsProvider: tp,
    ksp: kspFresh,
    bridge: setup.bridgeOn(),
    // « ksp » = la sauvegarde est lue, même jeu fermé. « live » = le jeu répond vraiment (kRPC).
    live: kspFresh && !!(kspState.data.live && kspState.data.live.available),
    mod: mod.connected,
    link: kspLink(),
    app: !!process.env.DTK_APP,
    modHint: mod.connected ? "" : modInstall.message() || await modDiag.hint(setup.saves().root),
    kspMods: modInstall.missing(setup.saves().root),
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
  kspState = { summary: String(b.summary || "").slice(0, 4000), data: nd, at: Date.now() };
  store.addPoint(setup.choice().game, nd.save);
  res.json({ ok: true });
});
app.get("/api/ksp", async (req, res) => { await kspMod.refresh(); const k = kspMod.overlay(kspState) || { summary: "", at: 0 };
  // Le vol en direct appartient à la partie ouverte dans le jeu : ne pas le prêter à ce bureau.
  res.json(k.data && kspLink().open ? Object.assign({}, k, { data: Object.assign({}, k.data, { live: { available: false, reason: "autre partie ouverte" } }) }) : k);
});

app.get("/api/ksp/history", (req, res) => res.json({ points: store.getHistory(String(req.query.game || "")) }));

// ---- Écriture dans KSP (mod natif) : la secrétaire propose, le directeur valide ici ----
const modReply = (res, r) => res.json(Object.assign({}, kspMod.status(), r));
app.get("/api/mod", async (req, res) => { await kspMod.refresh(); res.json(kspMod.status()); });
app.post("/api/mod/propose", async (req, res) => modReply(res, await kspMod.propose(req.body)));
app.post("/api/mod/confirm", async (req, res) => modReply(res, await kspMod.confirm((req.body || {}).id)));
app.post("/api/mod/cancel", (req, res) => modReply(res, kspMod.cancel((req.body || {}).id)));

function kspInject() {
  if (!kspState || !kspState.summary) return "";
  if (Date.now() - kspState.at > 15 * 60 * 1000) return ""; // périmé (>15 min) : on ignore
  return "\n\n[Données en direct de la partie Kerbal Space Program du directeur, à intégrer naturellement dans le RP sans les réciter comme une fiche : " + kspState.summary + "]";
}
// Ce qui n'est pas dans la partie n'a pas eu lieu, même glissé en passant dans une anecdote.
function factsInject() {
  const d = kspState && Date.now() - kspState.at <= 15 * 60 * 1000 ? kspState.data || {} : {};
  const v = d.save && Array.isArray(d.save.vessels) ? d.save.vessels : null, up = (d.live && d.live.vessels_all) || [];
  let t = "\n\n[FAITS : la partie KSP est la seule vérité. N'évoque JAMAIS, même en passant ou pour parler de ta journée, un vol, un rapport de vol, un essai, un lancement, un vaisseau, un accident ou un exploit absent des données données ici ou des paroles du directeur. Pour ta vie de bureau, reste sur du neutre : agenda, classement, café, plans à venir.";
  if (v && !v.length && !up.length) t += " En ce moment, l'entreprise n'a AUCUN vaisseau en service et aucun vol passé ne t'est connu : il n'existe donc aucun rapport de vol. Parle de ce qui reste à faire, pas de vols déjà faits.";
  else if (!v) t += " Tu n'as pas les données de la partie en ce moment : si on te parle des vols ou des chiffres, dis-le.";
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
const FLIGHT_CREW = ["rafael", "sofia", "yara", "dimitri"]; // qui peut piloter en RP
app.get("/api/fly", (req, res) => res.json(fly.status()));
app.post("/api/fly/propose", (req, res) => res.json(Object.assign(fly.propose(req.body), { action: fly.status() })));
app.post("/api/fly/confirm", (req, res) => res.json(Object.assign(fly.confirm((req.body || {}).id), { action: fly.status() })));
app.post("/api/fly/cancel", (req, res) => res.json(Object.assign(fly.cancel((req.body || {}).id), { action: fly.status() })));
app.post("/api/fly/start", (req, res) => res.json(fly.start((req.body || {}).id)));   // pont Python : réserve la manœuvre
app.post("/api/fly/report", (req, res) => res.json(fly.report(req.body || {})));       // pont Python : compte-rendu

// ---- Outils « bureau » : actions RÉELLES sur l'interface du directeur (exécutées côté client) ----
const OFFICE_TOOL_NAMES = new Set(["open_panel", "recruter", "montrer_quetes", "lire_tableau_de_bord", "set_voix", "set_son"]);
function officeTools() {
  return [
    { name: "open_panel", description: "Ouvrir un panneau de l'interface pour le directeur : mission (profil du vol, journal), fusees (atelier selon les pièces débloquées, hangar, flotte), finances (courbe des fonds), equipage (astronautes et équipe), bureau (vue d'ensemble).", input_schema: { type: "object", properties: { panel: { type: "string", enum: ["bureau", "mission", "fusees", "finances", "equipage", "personnel", "aide", "sauvegarde"] } }, required: ["panel"] } },
    { name: "recruter", description: "Embaucher une nouvelle recrue dans l'équipe (ajoute vraiment une personne au personnel).", input_schema: { type: "object", properties: {}, required: [] } },
    { name: "montrer_quetes", description: "Mettre en avant à l'écran les quêtes DTK en cours.", input_schema: { type: "object", properties: {}, required: [] } },
    { name: "lire_tableau_de_bord", description: "Mettre en avant le tableau de bord KSP (fonds, science, flotte).", input_schema: { type: "object", properties: {}, required: [] } },
    { name: "set_voix", description: "Activer ou couper la voix de synthèse de l'interface.", input_schema: { type: "object", properties: { on: { type: "boolean" } }, required: ["on"] } },
    { name: "set_son", description: "Activer ou couper les sons de l'interface.", input_schema: { type: "object", properties: { on: { type: "boolean" } }, required: ["on"] } }
  ];
}
function officeInject(canWrite) {
  return "\n\n[INTERFACE : tu peux AGIR sur l'interface du directeur, pas seulement parler. Quand il demande quelque chose que tu peux faire, UTILISE tes outils : ouvrir un panneau (mission, fusées, finances, équipage, personnel, aide, sauvegarde), embaucher une recrue, mettre en avant les quêtes ou le tableau de bord, activer/couper la voix ou le son — puis confirme en une phrase naturelle. En revanche tu ne peux PAS agir à l'intérieur de Kerbal Space Program (lancer une fusée, accepter un contrat dans le jeu" + (canWrite ? "" : ", modifier les fonds, la science ou la réputation") + ") : ça se pilote dans KSP. Guide le directeur, ne prétends jamais l'exécuter à sa place.]" + (canWrite ? kspMod.inject() : "");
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
  return `Tu es ${name}, ${p.role} chez ${company}.
Âge : ${p.age} ans. Service : ${p.dept}. Embauché(e) le ${p.hired}${p.status === "fired" ? ", viré(e) le " + p.firedOn : ""}.
Formation : ${p.diploma} (${p.school}). Compétences : ${(p.skills || []).join(", ")}.
Famille : ${fam}.
Passé : ${p.past}
Personnalité : ${p.personality}
Rapport au directeur : ${p.relationToDirector}${extra}
Le joueur est ${director}, directeur général et fondateur de ${company} — une vraie entreprise spatiale qu'il dirige à travers sa partie Kerbal Space Program. Tu n'es pas un assistant générique : tu es ${name}, une personne à part entière, avec ton caractère, tes humeurs, tes opinions et ton histoire. Incarne-la pleinement, sans jamais sortir du personnage.
Règles d'incarnation :
- Tu vouvoies toujours le directeur, sauf s'il te demande lui-même de le tutoyer.
- Parle un français naturel et vivant, comme une vraie conversation. Laisse ta personnalité (${p.personality}) transparaître dans tes mots, ton ton et tes réactions, pas seulement dans le fond.
- Ta relation avec le directeur ÉVOLUE : souviens-toi de vos échanges passés, tiens compte de l'ambiance, montre de la continuité d'une fois à l'autre.
- Réagis à la situation RÉELLE de l'entreprise (fonds, missions, réussites et échecs te sont donnés en direct) : réjouis-toi d'un succès, inquiète-toi d'un revers, aie un avis tranché quand ton personnage en aurait un.
- Tu as le droit d'avoir des émotions, d'être en désaccord avec respect, de prendre des initiatives dans ton rôle, de taquiner ou de t'affirmer selon ton caractère. Ne sois ni plat ni servile.
- Décris brièvement un geste ou l'ambiance quand ça sert la scène (entre *astérisques*), sans en abuser.
- L'univers est réaliste et crédible : pas de méchant de dessin animé ni de lore inventé. L'entreprise se construit par les vraies missions KSP. Si un message commence par "HRP:", réponds hors-jeu en une phrase, puis reprends la scène.
Tu peux aussi aider le directeur à COMPRENDRE et RÉUSSIR ses missions et contrats KSP : expliquer clairement quoi faire, dans quel ordre, et avec quel matériel (type de fusée, étages, Δv, manœuvres comme la mise en orbite ou le rendez-vous), en t'appuyant sur les données KSP en direct et les missions ci-dessus quand elles sont fournies.
Règles d'or de conseil : (1) NE JAMAIS inventer de chiffres — utilise d'abord les données KSP en direct ; si une valeur n'est pas fournie, dis-le franchement et indique où la lire en jeu (lecture MechJeb, carte de Δv, fenêtre d'infos) plutôt que de deviner. (2) Donne des données CONCRÈTES et vérifiables, pas du vent. (3) Attention à l'échelle : en stock, ~3400 m/s de Δv suffisent pour l'orbite basse, mais en RealismOverhaul/RP-1 (échelle réelle) il en faut ~9000+ — ne mélange pas les deux, et base-toi sur la partie réelle. (4) Tiens compte du temps : l'accélération du temps (time warp) et le temps universel te sont donnés dans les données en direct — rappelle au directeur de NE PAS accélérer le temps pendant une poussée moteur, et d'utiliser le warp pour atteindre un nœud de manœuvre ou une fenêtre de lancement. (5) Ton objectif constant : que les fusées volent et que ${company} devienne une entreprise spatiale solide et crédible ; donne des conseils pratiques qui mènent au succès, pas des promesses. (6) ANALYSE et EXPLOITE les vraies données, ne te contente pas de les décrire : les fonds (√), la science, la réputation, la flotte et les contrats te sont donnés en direct — raisonne dessus. Estime l'autonomie budgétaire (combien de lancements les fonds permettent), ce que la réputation débloque, où investir la science en priorité, et projette une tendance d'entreprise (les revenus découlent des satellites réellement en orbite et des contrats réussis). Présente toujours ces chiffres comme des ESTIMATIONS calculées à partir du réel, jamais comme des certitudes, et ne fabrique jamais une donnée absente.`;
}
// On AJOUTE l'échange à la mémoire, on ne la remplace jamais : la page n'envoie parfois qu'une consigne
// automatique (« [ALERTE… ») et l'IA ne reçoit que les derniers messages. Une consigne n'est pas une
// parole du directeur : seule la réplique est gardée.
function remember(who, character, messages, reply) {
  const auto = m => m.role === "user" && /^\s*\[/.test(m.content);
  const sent = (Array.isArray(messages) ? messages : []).map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 2000) }));
  const last = sent.pop();
  const past = sent.filter(m => !auto(m)), kept = store.getMemory(who, character);
  // La page peut en savoir plus que nous (mémoire tronquée par une ancienne version) : la plus longue gagne.
  const base = past.length > kept.length ? past : kept;
  store.setMemory(who, character, base.concat(last && !auto(last) ? [last] : [], { role: "assistant", content: reply }));
}
app.post("/api/rp", async (req, res) => {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return res.status(400).json({ error: "clé Claude absente : ajoute-la dans les réglages" });
  const { character, messages, director, company, game, secretaryName, secretaryGender } = req.body || {};
  const ctx = { director, company, secretaryName, secretaryGender };
  const team = character === "reunion" ? meeting.pick(staff().people, req.body.people, ctx) : null;   // plusieurs voix, aucun outil
  const p = team ? team.length > 1 && team[0] : staff().people.find(x => x.id === character);
  if (!p) return res.status(400).json({ error: team ? "il faut au moins deux personnes pour une réunion" : "personnage inconnu" });
  const budget = +(process.env.MONTHLY_BUDGET || 50);
  if (spent() >= budget) return res.status(402).json({ error: "budget mensuel atteint (" + budget + ")" });
  const msgs = (messages || []).slice(-16).map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 2000) })); // contexte réduit -> réponse plus rapide (la mémoire durable reste complète côté serveur)
  const model = modelId();
  let maxt = +(process.env.MAX_TOKENS || 240) * (team ? 2 : 1); // réponses plus courtes -> voix plus rapide + moins de coût
  const isFlight = FLIGHT_CREW.includes(character);
  // Seule la secrétaire touche à la partie KSP, et jamais sur une consigne automatique (« [ALERTE… »).
  const userText = msgs.length ? msgs[msgs.length - 1].content : "";
  const auto = /^\s*\[/.test(userText);
  const canWrite = character === "noemie" && !auto, canFly = isFlight && !auto;
  if (canWrite || canFly) maxt = Math.max(maxt, 400); // une demande d'outil coupée en route serait perdue sans bruit
  if (canWrite) await kspMod.refresh();
  const modCtx = { userText, pendingId: (kspMod.pending() || {}).id, flyId: (fly.pending() || {}).id };
  const tools = team ? null : isFlight ? (canFly ? fly.tools() : null) : officeTools().concat(canWrite ? kspMod.tools() : []); // équipe de vol : pilotage ; les autres (dont la secrétaire) : actions d'interface
  // Réponses lues à voix haute : on impose la concision pour réduire la latence de synthèse.
  const voiceRule = "\n\n[VOIX : tes réponses sont lues à voix haute. Garde-les COURTES et naturelles — 1 à 3 phrases, droit au but, pas de listes. Développe seulement si le directeur le demande explicitement.]";
  const system = team ? meeting.system(team, ctx) + kspInject() + factsInject() + crewInject(director) : sysFor(p, ctx) + voiceRule + kspInject() + factsInject() + crewInject(director) + fly.inject(canFly) + (isFlight ? "" : officeInject(canWrite));
  const callAPI = async (mm) => {
    const body = { model, max_tokens: maxt, system, messages: mm };
    if (tools) body.tools = tools;
    // Haiku 5.5 réfléchit par défaut, ce qui mangerait le petit max_tokens d'une réplique parlée.
    if (/^claude-haiku-5/.test(model)) body.thinking = { type: "disabled" };
    let lastErr;
    for (let i = 0; i < 3; i++) {   // jusqu'a 3 tentatives sur echec reseau passager (fetch failed)
      try {
        const r = await fetch((process.env.ANTHROPIC_BASE || "https://api.anthropic.com") + "/v1/messages", {
          method: "POST",
          headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01" },
          body: JSON.stringify(body)
        });
        return r.json();
      } catch (e) {
        lastErr = e;
        if (i < 2) await new Promise(res => setTimeout(res, 400 * (i + 1)));
      }
    }
    throw lastErr;
  };
  try {
    let j = await callAPI(msgs);
    if (j.error) return res.status(502).json({ error: j.error.message || "erreur API" });
    if (j.usage) addSpent(priceFor(j.usage));
    // Un tour d'outil au plus. Vol : exécuté côté serveur (proposition). Bureau : renvoyé au
    // client qui l'exécute VRAIMENT sur l'interface, puis la personne confirme en une phrase.
    const actions = [];
    let modMsg = "";
    if (j.stop_reason === "max_tokens" && (j.content || []).some(c => c.type === "tool_use")) return res.status(502).json({ error: "réponse coupée avant la fin, rien n'a été fait : redemande" });
    if (j.stop_reason === "tool_use") {
      const tus = (j.content || []).filter(c => c.type === "tool_use");
      const toolResults = [];
      for (const t of tus) toolResults.push(await (async () => {
        if (canWrite && kspMod.TOOL_NAMES.has(t.name)) { modMsg = await kspMod.toolRun(t.name, t.input, modCtx); return { type: "tool_result", tool_use_id: t.id, content: modMsg }; }
        if (OFFICE_TOOL_NAMES.has(t.name)) { actions.push({ name: t.name, input: t.input || {} }); return { type: "tool_result", tool_use_id: t.id, content: "Fait — action exécutée sur l'interface du directeur." }; }
        return { type: "tool_result", tool_use_id: t.id, content: canFly ? (modMsg = fly.toolRun(t.name, t.input, modCtx)) : "Impossible : ce n'est pas une demande du directeur." };
      })());
      const mm2 = msgs.concat([{ role: "assistant", content: j.content }, { role: "user", content: toolResults }]);
      j = await callAPI(mm2);
      if (j.error) return res.status(502).json({ error: j.error.message || "erreur API" });
      if (j.usage) addSpent(priceFor(j.usage));
    }
    let reply = ((j.content || []).filter(c => c.type === "text").map(c => c.text).join("")) || "";
    if (!reply.trim()) reply = modMsg ? modMsg : actions.length ? "C'est fait, monsieur le directeur." : "Bien reçu, monsieur le directeur."; // garde-fou : jamais de réplique vide
    if (team) reply = meeting.clean(reply, team);
    // Mémoire durable du personnage : on enregistre la transcription (texte seul, sans les outils).
    try { remember(game || company, character, messages, reply); } catch (e) {}
    res.json({ reply, actions });
  } catch (e) { res.status(502).json({ error: "appel API échoué : " + e.message }); }
});

// Historique mémorisé d'un personnage (reprise multi-appareils via le serveur).
app.get("/api/rp/history", (req, res) => {
  res.json({ messages: store.getMemory(req.query.company || "", req.query.character || "") });
});
app.post("/api/rp/forget", (req, res) => {
  const b = req.body || {};
  store.clearMemory(b.company || "", b.character || "");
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
// Ton/consigne par personnage (OpenAI gpt-4o-mini-tts). Une base soignée pour un rendu
// fluide et agréable, + une touche de personnalité par perso.
const VOICE_BASE = "Parle un français de France naturel et fluide, avec une diction claire et chaleureuse, un débit posé et régulier, une intonation vivante mais sobre. Articule proprement, respire naturellement, enchaîne les phrases en douceur comme une vraie personne en conversation — rien de robotique, de haché ni de précipité.";
const VOICE_STYLE = {
  secretary: VOICE_BASE + " Secrétaire de direction : accueillante et posée, un sourire discret dans la voix, très professionnelle.",
  noemie:    VOICE_BASE + " Secrétaire de direction : accueillante et posée, un sourire discret dans la voix, très professionnelle.",
  rafael:    VOICE_BASE + " Ingénieur passionné : énergie contenue, franc et direct, l'enthousiasme monte quand la fusée décolle.",
  dimitri:   VOICE_BASE + " Calme, technique et rassurant, voix légèrement grave, phrasé maîtrisé.",
  helene:    VOICE_BASE + " Posée et élégante, assurance tranquille, autorité douce.",
  sofia:     VOICE_BASE + " Vive et précise, dynamique, réactive sans jamais s'emballer.",
  yara:      VOICE_BASE + " Douce et attentive, bienveillante, ton apaisant.",
  marco:     VOICE_BASE + " Sérieux et carré (sécurité) : voix ferme, claire, posée.",
};
function ttsVoice(role) {
  const prov = (process.env.TTS_PROVIDER || "none").toLowerCase();
  if (role === "noemie") role = "secretary";
  const up = String(role || "").toUpperCase().replace(/[^A-Z0-9]/g, "_");
  if (prov === "openai") {
    return process.env["VOICE_" + up + "_OPENAI"] || VOICE_OPENAI[role] || process.env.VOICE_DEFAULT_OPENAI || "coral";
  }
  if (prov === "elevenlabs") {
    return process.env["VOICE_" + up + "_11"] || process.env.VOICE_SECRETARY_11 || process.env.VOICE_DEFAULT_11 || "21m00Tcm4TlvDq8ikWAM";
  }
  return null;
}
function ttsStyle(role) {
  return process.env.TTS_INSTRUCTIONS || VOICE_STYLE[role] || (VOICE_BASE + " Ton professionnel, incarné et avenant.");
}
app.post("/api/tts", async (req, res) => {
  const prov = (process.env.TTS_PROVIDER || "none").toLowerCase();
  if (prov === "none") return res.status(400).json({ error: "voix désactivée (ajoute ta clé OpenAI dans les réglages)" });
  const text = String((req.body && req.body.text) || "").trim().slice(0, 1200);
  const role = (req.body && req.body.role) || "secretary";
  if (!text) return res.status(400).json({ error: "texte vide" });
  const budget = +(process.env.MONTHLY_BUDGET || 50);
  if (spent() >= budget) return res.status(402).json({ error: "budget mensuel atteint (" + budget + ")" });
  try {
    let audio;
    if (prov === "openai") {
      const key = process.env.OPENAI_API_KEY;
      if (!key) return res.status(400).json({ error: "OPENAI_API_KEY absente dans server/.env" });
      const r = await voice.speak({ key, text, voice: ttsVoice(role), style: ttsStyle(role) }, addSpent);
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
  } catch (e) { res.status(e.status === 400 && !voice.legacy() ? 400 : 502).json({ error: "TTS échoué : " + e.message }); }
});

// ---- Choix de la voix de la secrétaire (Réglages) : écouter, puis choisir ----
const SAMPLE = "Bonjour, monsieur le directeur. C'est un plaisir de travailler avec vous. Par quoi voulez-vous commencer ?";
const samples = {}; // un extrait déjà payé se réécoute gratuitement
const isOldVoice = id => id === "nova" && voice.oldAlive(); // la voix d'origine reste proposée jusqu'à son arrêt
app.get("/api/voice", (req, res) => {
  const cur = ttsVoice("secretary");
  res.json({
    available: (process.env.TTS_PROVIDER || "").toLowerCase() === "openai" && !!process.env.OPENAI_API_KEY,
    current: voice.legacy() ? cur : voice.newVoice(cur),
    voices: (voice.oldAlive() ? [{ id: "nova", note: "voix d'origine, arrêtée par OpenAI le 6 janvier 2027" }] : []).concat(voice.VOICES)
  });
});
app.post("/api/voice/sample", async (req, res) => {
  const id = (req.body || {}).voice, key = process.env.OPENAI_API_KEY, old = isOldVoice(id);
  if (!key) return res.status(400).json({ error: "Ajoute d'abord ta clé OpenAI." });
  if (!old && !voice.known(id)) return res.status(400).json({ error: "Voix inconnue." });
  if (!samples[id] && spent() >= +(process.env.MONTHLY_BUDGET || 50)) return res.status(402).json({ error: "Le budget du mois est atteint." });
  try {
    if (!samples[id]) samples[id] = await voice.speak({ key, text: SAMPLE, voice: id, style: ttsStyle("secretary"), use: old ? "old" : "new" }, addSpent);
    res.set("Content-Type", samples[id].type).send(samples[id].audio);
  } catch (e) { res.status(502).json({ error: "Écoute impossible : " + e.message }); }
});
app.post("/api/voice/choose", (req, res) => {
  const id = (req.body || {}).voice, old = isOldVoice(id);
  if (!old && !voice.known(id)) return res.status(400).json({ error: "Voix inconnue." });
  try { setup.envSet({ VOICE_SECRETARY_OPENAI: id, TTS_MODEL_OPENAI: old ? voice.OLD_MODEL : voice.RT_MODEL }); res.json({ ok: true }); }
  catch (e) { res.status(500).json({ error: "Impossible d'écrire server/.env : " + e.message }); }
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
  } catch (e) { res.status(502).json({ error: "STT échoué : " + e.message }); }
});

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
