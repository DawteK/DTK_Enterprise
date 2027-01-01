"use strict";
/*
 Essai complet de l'application, comme chez un joueur qui vient de l'ancienne version :
   node build/essai.js <chemin de DTK Enterprise.exe>     (sans chemin : version de développement)
 Faux KSP, fausse ancienne installation qui tourne encore, vrai navigateur à part. Aucune clé réelle.
*/
const { spawn, execFile, execFileSync } = require("child_process");
const assert = require("assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { chromium } = require("playwright-core");

const WIN = process.platform === "win32", exe = process.argv[2], shots = path.resolve(process.env.CAPTURES || "captures");
const put = (f, t) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, t); };
const until = async (what, f, ms = 60000) => { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch (e) {} if (v) { console.log("✓", what); return v; } if (Date.now() > end) throw new Error("jamais arrivé : " + what); await new Promise(r => setTimeout(r, 300)); } };
const api = p => fetch("http://127.0.0.1:8787" + p).then(r => r.json());
const ps = c => execFileSync("powershell", ["-NoProfile", "-Command", c], { encoding: "utf8" });

(async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "essai é ")), ksp = path.join(base, "Kerbal Space Program"), old = path.join(base, "DTK_Enterprise"), data = path.join(base, "donnees");
  fs.mkdirSync(shots, { recursive: true });
  fs.mkdirSync(path.join(ksp, "GameData", "Squad"), { recursive: true });
  put(path.join(ksp, "saves", "Carrière été", "persistent.sfs"), "GAME\n{\n\tversion = 1.12.5\n\tTitle = Carrière été (CAREER)\n\tMode = CAREER\n\tSCENARIO\n\t{\n\t\tname = Funding\n\t\tfunds = 123456\n\t}\n\tFLIGHTSTATE\n\t{\n\t\tversion = 1.12.5\n\t\tUT = 100\n\t}\n}\n");
  put(path.join(ksp, "buildID64.txt"), "build id = 03190\n"); put(path.join(ksp, "readme.txt"), "Version 1.12.5\n"); put(path.join(ksp, "KSP_x64.exe"), "");
  // L'ancienne version : ses fichiers, et son serveur encore en marche.
  const root = path.join(__dirname, "..", "..");
  for (const d of ["server", "css", "js", "ksp-bridge"]) fs.cpSync(path.join(root, d), path.join(old, d), { recursive: true });
  fs.copyFileSync(path.join(root, "index.html"), path.join(old, "index.html"));
  put(path.join(old, "server", ".env"), "ANTHROPIC_API_KEY=fausse-cle-pour-essai-000000\nMODEL=claude-haiku-5-5\n");
  put(path.join(old, "server", "ksp_choice.json"), JSON.stringify({ root: ksp, save: "", game: "" }));
  put(path.join(old, "server", "rpmem.json"), JSON.stringify({ "Ancienne SA\u0000noemie": { messages: [{ role: "user", content: "tu te souviens ?" }], updated: 1 } }));
  const env = Object.assign({}, process.env); delete env.DTK_DATA_DIR;
  const oldSrv = spawn(process.execPath, ["server.js"], { cwd: path.join(old, "server"), env, stdio: "ignore" });
  await until("l'ancienne version tourne", async () => (await api("/api/status")).server);
  if (!WIN) { oldSrv.kill(); await new Promise(r => setTimeout(r, 500)); }

  // Fausse IA : elle répond poliment, le serveur reconnaît seul les demandes d'entrée et de sortie.
  const ia = require("http").createServer((q, r) => { q.resume(); q.on("end", () => { r.setHeader("content-type", "application/json"); r.end(JSON.stringify({ content: [{ type: "text", text: "Très bien, monsieur le directeur." }], stop_reason: "end_turn", usage: { input_tokens: 1, output_tokens: 1 } })); }); });
  await new Promise(r => ia.listen(0, "127.0.0.1", r));

  const depot = path.join(base, "rapports.git"); execFileSync("git", ["init", "-q", "--bare", depot]);   // tient la place du dépôt privé des rapports
  const cmd = exe || require("electron"), args = (exe ? [] : [path.join(__dirname, "..")]).concat("--remote-debugging-port=9333", WIN ? [] : ["--no-sandbox", "--user-data-dir=" + path.join(base, "profil")]);
  const appli = spawn(cmd, args, { env: Object.assign({}, env, { DTK_TEST: "1", DTK_DATA_DIR: data, DTK_ANCIEN: old, DTK_RAPPORT_GIT: depot, ANTHROPIC_BASE: "http://127.0.0.1:" + ia.address().port }), stdio: "inherit" });
  let fini = false; appli.on("exit", () => { fini = true; });
  try {
    const cdp = await until("la fenêtre s'ouvre", () => chromium.connectOverCDP("http://127.0.0.1:9333"));
    const page = await until("elle montre DTK", () => cdp.contexts()[0].pages().find(p => p.url().startsWith("http://localhost:8787")));
    page.on("pageerror", e => { console.log("ERREUR PAGE", e.message); process.exitCode = 1; });
    if (WIN) assert.notEqual(oldSrv.exitCode === null && oldSrv.signalCode === null, true, "l'ancien serveur devait s'arrêter");
    page.on("console", m => { if (/Content.Security.Policy/i.test(m.text())) { console.log("BLOQUÉ PAR LA PAGE", m.text()); process.exitCode = 1; } });
    const st = await api("/api/status");
    assert.ok(st.app && st.anthropic, "clé reprise"); console.log("✓ clé reprise");
    assert.equal((await api("/api/rp/history?company=Ancienne%20SA&character=noemie")).messages.length, 1); console.log("✓ conversations reprises");
    if (WIN) {   // la clé reprise en clair est passée dans le fichier chiffré par Windows
      assert.ok(st.vault, "coffre des clés actif");
      assert.ok(!fs.readFileSync(path.join(data, ".env"), "utf8").includes("fausse-cle"), "clé restée en clair");
      assert.ok(fs.existsSync(path.join(data, "cles.bin")) && !fs.readFileSync(path.join(data, "cles.bin")).includes("fausse-cle"), "clé non chiffrée");
      const vol = await fetch("http://127.0.0.1:8787/api/ksp/saves", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      assert.equal(vol.status, 403, "un programme inconnu ne doit pas se faire passer pour le pont");
      const cle = "nouvelle-cle-pour-essai-111111";   // collée dans les Réglages : essayée, puis chiffrée
      const r = await page.evaluate(k => fetch("/api/setup/key", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "anthropic", key: k }) }).then(x => x.json()), cle);
      assert.deepEqual(r, { ok: true, checked: true });
      assert.ok(!fs.readFileSync(path.join(data, ".env"), "utf8").includes(cle));
      console.log("✓ clé chiffrée, envois inconnus refusés");
    }
    await until("le pont embarqué lit les parties KSP", async () => { const s = await api("/api/ksp/saves"); return s.bridge && s.saves.length === 1 && s.saves[0].name === "Carrière été"; });
    await until("le mod se pose dans KSP", () => fs.existsSync(path.join(ksp, "GameData", "DTKEnterprise", "DTKEnterprise.dll")) && fs.existsSync(path.join(ksp, "GameData", "DTKContracts", "DTKEnterprise.cfg")) && fs.existsSync(path.join(ksp, "GameData", "DTKContracts", "DTK.png")));
    await page.click('[data-a="adulte"]'); await page.waitForSelector("text=Préparation"); console.log("✓ 18 ans et plus, confirmé une fois");
    await page.screenshot({ path: path.join(shots, "1-avant-reprise.png") });

    // Le navigateur du joueur, avec ses parties.
    const nav = await chromium.launch(WIN ? { channel: "msedge" } : { executablePath: "/usr/bin/google-chrome", args: ["--no-sandbox"] });
    const np = await nav.newPage();
    await np.addInitScript(() => { localStorage.setItem("dtk_games", JSON.stringify({ v: 5, deleted: {}, games: { gx: { id: "gx", mem: "Ancienne SA", company: "Ancienne SA", director: "Test", secretary: { name: "Noémie", gender: "f" }, ksp: "Carrière été", updated: 5, log: [], staff: [] } } })); localStorage.setItem("dtk_rp:Ancienne SA:noemie", '[{"role":"assistant","content":"Bonjour"}]'); });
    await np.goto("http://localhost:8787/reprise");
    await np.waitForSelector("text=C'est fait."); console.log("✓ le navigateur donne ses parties");
    await np.screenshot({ path: path.join(shots, "2-navigateur.png") }); await nav.close();
    await page.waitForSelector("text=Ancienne SA", { timeout: 15000 }); console.log("✓ la partie apparaît dans l'application");
    assert.equal(await page.evaluate(() => localStorage.getItem("dtk_rp:Ancienne SA:noemie")), '[{"role":"assistant","content":"Bonjour"}]');
    await page.screenshot({ path: path.join(shots, "3-apres-reprise.png") });
    if (WIN && process.env.ESSAI_CKAN) {   // un seul clic : vrai CKAN, vrais mods, puis lancement du faux jeu
      put(path.join(base, "jeu.cs"), 'class P { static void Main() { string k = ""; foreach (object n in System.Environment.GetEnvironmentVariables().Keys) k += n + " "; System.IO.File.WriteAllText("ouvert.txt", System.IO.Directory.GetCurrentDirectory() + "|" + k); System.Threading.Thread.Sleep(120000); } }');
      ps(`Add-Type -OutputType WindowsApplication -OutputAssembly '${path.join(ksp, "faux.exe")}' -TypeDefinition (Get-Content -Raw '${path.join(base, "jeu.cs")}')`);
      fs.renameSync(path.join(ksp, "faux.exe"), path.join(ksp, "KSP_x64.exe"));
      await page.click('[data-a="launch"]');
      await until("CKAN installe les mods, puis KSP s'ouvre", async () => { const g = (await api("/api/status")).game; if (g.error) { console.log(g.error); throw 0; } return g.running && !g.needs.length; }, 240000).catch(e => { console.log("✗", e.message); try { console.log(fs.readFileSync(path.join(data, "ckan.log"), "utf8").slice(-4000)); } catch (x) {} process.exitCode = 1; });
      const [dir, vars] = fs.readFileSync(path.join(ksp, "ouvert.txt"), "utf8").split("|");
      assert.equal(fs.realpathSync.native(dir), fs.realpathSync.native(ksp), "KSP démarre dans son dossier");
      assert.ok(!/_API_KEY|DTK_/.test(vars), "KSP ne reçoit aucune clé"); assert.match(vars, /SystemRoot/i);
      await page.waitForSelector("text=KSP est ouvert", { timeout: 15000 });
      await page.screenshot({ path: path.join(shots, "3b-ksp-ouvert.png") });
      ps("Stop-Process -Name KSP_x64 -Force");
      await until("DTK voit KSP se fermer", async () => !(await api("/api/status")).game.running);
      // La bibliothèque kRPC de l'application ne parle qu'au mod kRPC de la même version.
      const vk = ps("Get-ChildItem '" + path.join(ksp, "GameData", "kRPC").replace(/'/g, "''") + "' -Filter KRPC*.dll | ForEach-Object { $_.Name + ' ' + $_.VersionInfo.FileVersion }"); console.log(vk);
      const lib = /^krpc==(\d+\.\d+)/m.exec(fs.readFileSync(path.join(__dirname, "python-libs.txt"), "utf8"))[1];
      assert.ok(new RegExp("^KRPC\\.dll " + lib.replace(".", "\\.") + "\\.", "mi").test(vk), "le mod kRPC de CKAN n'est pas en " + lib);
    }
    await page.click('[data-a="play"]');
    await page.waitForFunction(() => !document.querySelector(".ob"), null, { timeout: 30000 });
    // Coque du centre de contrôle : navigation, espace central, assistant et données réelles KSP.
    assert.equal(await page.locator("#sidebar").count(), 1, "navigation latérale présente");
    assert.equal(await page.locator("#workspace").count(), 1, "espace de travail central présent");
    assert.equal(await page.locator("#inspector").count(), 1, "panneau Noémie présent");
    assert.equal(await page.locator("#nav button[data-view]").count(), 8, "huit modules de travail exposés");
    await until("le panneau Noémie est rendu", async () => await page.locator("#assistantPortrait img").count() === 1);
    await until("le statut, la carrière et les ressources KSP sont visibles dans l'en-tête", async () =>
      /123.?456/.test(await page.locator("#shellFunds").textContent()) &&
      (await page.locator("#shellCareer").textContent()).trim().length > 0 &&
      await page.locator("#kspStatusPill").getAttribute("data-state") !== "offline");
    await page.click("#layoutToggle");
    await page.click('[data-layout="analysis"]');
    assert.equal(await page.evaluate(() => getComputedStyle(document.getElementById("app")).getPropertyValue("--dtk-inspector-w").trim()), "410px");
    await page.click("#layoutToggle");
    await page.click('[data-toggle-panel="inspector"]');
    assert.ok(await page.locator("#app").evaluate(el => el.classList.contains("inspector-hidden")), "le panneau Noémie peut être masqué");
    assert.equal(await page.locator("#inspector").isVisible(), false, "le panneau masqué ne reste pas visible hors de sa colonne");
    await page.click('[data-toggle-panel="sidebar"]');
    assert.equal(await page.locator("#sidebar").isVisible(), false, "la navigation peut être réellement masquée");
    await page.click("#layoutReset");
    assert.ok(!(await page.locator("#app").evaluate(el => el.classList.contains("inspector-hidden"))), "la disposition peut être restaurée");
    assert.equal(await page.locator("#inspector").isVisible(), true, "le panneau Noémie réapparaît après restauration");
    assert.equal(await page.locator("#sidebar").isVisible(), true, "la navigation réapparaît après restauration");
    // Redimensionnement accessible au clavier : le séparateur modifie et mémorise la largeur.
    const initialSidebarWidth = await page.evaluate(() => parseInt(getComputedStyle(document.getElementById("app")).getPropertyValue("--dtk-sidebar-w"), 10));
    await page.locator('[data-resize="sidebar"]').focus();
    await page.keyboard.press("ArrowRight");
    assert.equal(await page.locator('[data-resize="sidebar"]').getAttribute("aria-valuenow"), String(initialSidebarWidth + 12));
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("dtk_console_layout_v1")).sidebarWidth), initialSidebarWidth + 12);
    await page.click("#layoutToggle");
    await page.click("#layoutReset");
    // Tous les espaces métier doivent être accessibles et garder leur vrai contenu.
    const moduleViews = [
      ["mission", "Missions"],
      ["fusees", "Véhicules"],
      ["equipage", "Personnel"],
      ["reseau", "Données et réseau"],
      ["finances", "Finances"],
      ["diagnostics", "Centre de diagnostic"],
      ["knowledge", "Connaissances KSP"]
    ];
    for (const [view, title] of moduleViews) {
      await page.click('#nav button[data-view="' + view + '"]');
      await page.waitForFunction(expected => document.getElementById("viewHeading")?.textContent === expected, title);
      assert.ok(await page.locator("#v-" + view).isVisible(), "vue visible : " + view);
      if (view === "equipage") {
        await until("l'organigramme réel se charge", async () =>
          await page.locator('#organizationTree .org-person[data-person-id="esteban"]').count() === 1);
        assert.equal(await page.locator("#organizationTree").getAttribute("data-state"), "PASS",
          "toute l'équipe active doit être rattachée à la direction");
        assert.equal(await page.locator("#organizationTree .org-person").count(), 14,
          "les quatorze profils actifs initiaux doivent apparaître dans l'organigramme");
      }
      await page.screenshot({ path: path.join(shots, "ui-" + view + ".png") });
    }
    // Le centre de diagnostic doit être utilisable dans le vrai EXE, sans modifier la carrière synthétique.
    await page.click('#nav button[data-view="diagnostics"]');
    assert.equal(await page.locator("#v-knowledge").isVisible(), false,
      "le module Connaissances doit être masqué quand le diagnostic est ouvert");
    await page.click("#diagnosticRun");
    await page.waitForFunction(() => {
      const summary = document.getElementById("diagnosticSummary");
      return summary && /contrôles terminés/.test(summary.textContent) && !document.getElementById("diagnosticRun").disabled;
    }, null, { timeout: 30000 });
    assert.equal(await page.locator('#diagnosticResults [data-check="api"][data-status="PASS"]').count(), 1, "API locale validée dans le centre de diagnostic");
    const kspDiagnosticSnapshot = await page.evaluate(async () => {
      const response = await fetch("/api/diagnostics/ksp", { cache: "no-store" });
      if (!response.ok) throw new Error("API diagnostic KSP HTTP " + response.status);
      return response.json();
    });
    assert.equal(kspDiagnosticSnapshot.testMode, true, "l'API diagnostic détecte le mode de test isolé");
    assert.equal(kspDiagnosticSnapshot.bridgeConnected, true, "l'API diagnostic détecte le pont Python synthétique");
    assert.ok(Object.values(kspDiagnosticSnapshot).every(value => typeof value === "boolean" || value === null), "l'API KSP n'expose que des indicateurs, jamais de chemin ni de nom de sauvegarde");
    assert.equal(await page.locator('#diagnosticResults [data-check="staff"][data-status="PASS"]').count(), 1, "registre du personnel validé dans le centre de diagnostic");
    assert.equal(await page.locator('#diagnosticResults [data-check="knowledge"][data-status="PASS"]').count(), 1, "registre durable des connaissances validé");
    assert.ok(await page.locator('#diagnosticResults [data-status="PASS"]').count() >= 5, "plusieurs contrôles locaux doivent réussir");
    await page.screenshot({ path: path.join(shots, "ui-diagnostics.png") });
    await page.click('#nav button[data-view="knowledge"]');
    await page.waitForFunction(() => document.getElementById("viewHeading").textContent === "Connaissances KSP");
    assert.ok(await page.locator("#v-knowledge").isVisible(), "le registre technique dispose de son propre module");
    await page.waitForFunction(() => /Registre chargé/.test(document.getElementById("knowledgeNotice")?.textContent || ""),
      null, { timeout: 15000 });

    // Le vrai EXE doit permettre de proposer, approuver et conserver un fait technique.
    await page.locator("#knowledgeStatement").fill("Dans le profil synthétique de test, un fait n'est partagé qu'après validation explicite.");
    await page.locator("#knowledgeCategory").selectOption("general");
    await page.locator("#knowledgeSourceType").selectOption("essai");
    await page.locator("#knowledgeSource").fill("app/build/essai.js — scénario d'acceptation synthétique");
    await page.locator("#knowledgeSubmit").click();
    await page.waitForFunction(() =>
      document.querySelector('#knowledgeList .knowledge-item[data-status="pending"]') !== null,
      null, { timeout: 15000 });
    const pendingKnowledge = page.locator('#knowledgeList .knowledge-item[data-status="pending"]').first();
    const knowledgeId = await pendingKnowledge.getAttribute("data-item-id");
    assert.ok(knowledgeId, "l'interface expose l'identifiant de la proposition");
    await pendingKnowledge.locator('button[data-decision="validate"]').click();
    await page.waitForFunction(() =>
      document.querySelector('#knowledgeList .knowledge-item[data-status="verified"]') !== null,
      null, { timeout: 15000 });
    const verifiedKnowledge = await page.evaluate(async () => {
      const response = await fetch("/api/knowledge", { cache: "no-store" });
      if (!response.ok) throw new Error("API connaissance HTTP " + response.status);
      return response.json();
    });
    assert.equal(verifiedKnowledge.stats.verified, 1, "le fait validé est durablement conservé");
    assert.equal(verifiedKnowledge.items.find(item => item.id === knowledgeId).status, "verified");
    const isolatedKnowledge = await page.evaluate(async () => {
      const response = await fetch("/api/knowledge?game=diagnostic-other-career", { cache: "no-store" });
      if (!response.ok) throw new Error("API carrière isolée HTTP " + response.status);
      return response.json();
    });
    assert.equal(isolatedKnowledge.items.length, 0, "le fait synthétique n'apparaît pas dans une autre carrière");
    await page.screenshot({ path: path.join(shots, "ui-knowledge.png") });
    await page.click('#nav button[data-view="bureau"]');
    await page.waitForFunction(() => document.getElementById("viewHeading").textContent === "Tableau de bord");
    await until("le bureau affiche les vrais fonds", async () => /123.?456/.test(await page.evaluate(() => document.body.innerText)));
    await page.waitForTimeout(1500); await page.screenshot({ path: path.join(shots, "4-bureau.png") });
    await page.screenshot({ path: path.join(shots, "ui-tableau-de-bord.png") });
    // Sur largeur intermédiaire, Noémie devient un tiroir accessible et refermable.
    await page.setViewportSize({ width: 1000, height: 800 });
    await page.click("#inspectorToggle");
    await page.waitForFunction(() => document.getElementById("app").classList.contains("inspector-open"));
    assert.equal(await page.locator("#inspectorToggle").getAttribute("aria-expanded"), "true");
    await page.click("#inspectorBackdrop");
    await page.waitForFunction(() => !document.getElementById("app").classList.contains("inspector-open"));
    assert.equal(await page.locator("#inspectorToggle").getAttribute("aria-expanded"), "false");
    // Écran étroit : la navigation reste accessible et la fenêtre ne déborde pas horizontalement.
    await page.setViewportSize({ width: 760, height: 820 });
    assert.ok(await page.locator("#nav").isVisible(), "navigation disponible en format étroit");
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 2), "pas de débordement horizontal de la fenêtre");
    await page.setViewportSize({ width: 1440, height: 900 });
    // Menu principal : ouverture accessible au clavier, fermeture Échap et retour du focus.
    await page.click("#menuBtn");
    await page.waitForFunction(() => document.querySelector("#tools").classList.contains("open"));
    assert.equal(await page.evaluate(() => document.activeElement.id), "menuBtn", "le focus reste sur le déclencheur du panneau");
    await page.keyboard.press("Tab");
    await page.waitForFunction(() => { const e = document.activeElement, p = document.querySelector("#tools"); return !!(e && p && p.contains(e) && e !== document.querySelector("#menuBtn") && e.getClientRects().length && getComputedStyle(e).visibility !== "hidden"); }, null, { timeout: 5000 });
    assert.ok(await page.evaluate(() => { const e = document.activeElement; return !!(e && document.querySelector("#tools").contains(e)); }), "Tab entre dans une commande visible du panneau");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#menuBtn").getAttribute("aria-expanded"), "false");
    assert.equal(await page.evaluate(() => document.activeElement.id), "menuBtn");
    // Un vol en direct et les calculs natifs de chaque étage transmis par le mod DTK.
    await page.route("**/api/ksp", async r => {
      const j = await (await r.fetch()).json();
      j.data.live = { available: true, vessel: "Kerbal X", situation: "orbiting", body: "Kerbin",
        altitude_m: 81234, speed_ms: 2240, apoapsis_m: 92000, periapsis_m: 78000,
        mass_t: 12.3, thrust_kN: 250, met: 125, part_count: 20 };
      j.data.vessel = { ok: true, folder: j.data.save_name, scene: "flight", name: "Kerbal X", mass: 12.3,
        stages: [{ stage: 1, vac: 3200, asl: 2800, twr: 1.4, burn: 24 }] };
      await r.fulfill({ json: j });
    });
    await until("le vol en direct affiche altitude et apoapside", async () => /Kerbal X[\s\S]*81[^\n]*km.{0,3}altitude[\s\S]*Ap 92 km/.test(await page.evaluate(() => document.querySelector(".kspFlight").textContent)), 20000);
    await until("le HUD affiche les mesures détaillées", async () => {
      const t = await page.locator(".kspTelemetry").textContent().catch(() => "");
      return /Vitesse/.test(t) && /Périapside/.test(t) && /Poussée/.test(t) && /T\+125 s/.test(t);
    }, 20000);
    await until("le HUD affiche les performances par étage", async () => {
      const t = await page.locator(".kspStage").textContent().catch(() => "");
      return /Étage 1/.test(t) && /3.{0,2}200 m\/s/.test(t) && /TWR/.test(t) && /24 s/.test(t);
    }, 20000);
    await page.unroute("**/api/ksp");
    // Chaque portrait du dépôt doit être dans l'application et se dessiner : sinon les personnages sont invisibles.
    const noms = fs.readdirSync(path.join(root, "css", "equipe"));
    const rates = await page.evaluate(l => Promise.all(l.map(async n => { const i = new Image(); i.src = "css/equipe/" + n; try { await i.decode(); return i.naturalWidth ? "" : n; } catch (e) { return n; } })).then(r => r.filter(Boolean)), noms);
    assert.deepEqual(rates, []); assert.ok(await page.evaluate(() => document.querySelector('#seats image[href*="css/equipe/"]')));
    console.log("✓ " + noms.length + " portraits affichables");
    // Entrées et sorties, avec les portraits : on les demande à Noémie, comme le joueur.
    const dire = async t => { const toggle = page.locator('[data-a="writetoggle"]'); if (!(await toggle.count())) { const open = page.locator("#secTalk"); if (await open.count()) await open.click(); } await page.waitForSelector('[data-a="writetoggle"]', { timeout: 10000 }); if (!await page.isVisible("#rpin")) await toggle.click(); await page.waitForFunction(() => { const i = document.getElementById("rpin"); return i && !i.disabled && !i.closest("[hidden]"); }); await page.fill("#rpin", t); await page.press("#rpin", "Enter"); };
    // En largeur intermédiaire, le panneau assistant est un tiroir : l'ouvrir avant d'appeler Noémie.
    if (await page.evaluate(() => window.matchMedia("(max-width: 1100px)").matches)) {
      await page.click("#inspectorToggle");
      await page.waitForFunction(() => document.getElementById("app").classList.contains("inspector-open"));
      assert.ok(await page.evaluate(() => {
        const status = document.getElementById("kspStatusPill").getBoundingClientRect();
        const panel = document.getElementById("inspector").getBoundingClientRect();
        return status.bottom <= panel.top + 1;
      }), "le tiroir Noémie ne masque pas le bandeau KSP");
    }
    // Qui est assis, où (milieu, en part de la largeur), et le portrait est-il celui de la bonne personne ?
    const places = () => page.evaluate(() => [...document.querySelectorAll("#seats .seat")].map(s => { const i = s.querySelector("image"), b = i.getBoundingClientRect(); return { id: s.dataset.id, move: /enter|leaving|rise/.test(s.getAttribute("class")), img: i.getAttribute("href"), x: (b.left + b.width / 2) / innerWidth, h: b.height / innerHeight, bas: b.bottom / innerHeight }; }));
    const assis = async ids => { const p = await places(); return p.length === ids.length && p.every(q => ids.includes(q.id) && !q.move && q.img === "css/equipe/" + q.id + ".webp" && q.x > .4 && q.x < 1 && q.h > .3) && p; };
    const seule = await until("Noémie est à son bureau", () => assis(["noemie"]), 10000);
    await dire("Appelle Rafael et Dimitri.");
    await until("Rafael et Dimitri marchent vers le bureau", async () => (await places()).filter(p => p.move).length === 2, 15000);
    await page.waitForTimeout(700); await page.screenshot({ path: path.join(shots, "5-entree.png") });
    const trois = await until("ils sont en place", () => assis(["noemie", "rafael", "dimitri"]), 15000);
    assert.equal(new Set(trois.map(p => Math.round(p.x * 20))).size, 3, "chacun à sa place");
    await page.waitForTimeout(300); await page.screenshot({ path: path.join(shots, "6-reunion.png") });
    const rpTrace = [];
    page.on("request", r => { if (r.url().includes("/api/rp")) rpTrace.push({ kind: "request", body: r.postData() }); });
    page.on("response", async r => { if (r.url().includes("/api/rp")) { let body = ""; try { body = await r.text(); } catch (e) {} rpTrace.push({ kind: "response", status: r.status(), body }); } });
    await dire("Rafael, vous pouvez sortir.");
    await page.waitForTimeout(700);
    console.log("TRACE RP sortie Rafael :", JSON.stringify(rpTrace.slice(-6)));
    await until("Rafael s'en va", async () => (await places()).some(p => p.id === "rafael" && p.move), 15000);
    await page.waitForTimeout(900); await page.screenshot({ path: path.join(shots, "7-sortie.png") });
    await until("il est parti, les autres restent", () => assis(["noemie", "dimitri"]), 15000);
    await dire("Noémie, vous pouvez sortir.");
    await until("Dimitri, resté seul, prend la place de face", async () => { const p = await assis(["dimitri"]); return p && Math.abs(p[0].x - seule[0].x) < .01 && Math.abs(p[0].h - seule[0].h) < .02; }, 20000);
    await page.screenshot({ path: path.join(shots, "8-dimitri-seul.png") });
    // Le rapport de dépannage : lisible en entier, rien de privé, et envoyé seulement après un clic.
    await page.evaluate(() => document.getElementById("t-rapport").click());
    await page.waitForSelector("dialog.maj .rapTxt", { timeout: 20000 });
    const rap = await page.textContent("dialog.maj .rapTxt"); console.log(rap);
    for (const r of [/DTK : \d+\.\d+\.\d+/, /Pont démarré : oui, 1 partie/, /Micro : /, /kRPC\) : non \((?!.*argument)/, /Dernières erreurs/]) assert.match(rap, r);
    for (const x of ["Carrière été", "Ancienne SA", "cle-pour-essai", "essai é", "Rafael"]) assert.ok(!rap.includes(x), "privé dans le rapport : " + x);
    await page.screenshot({ path: path.join(shots, "9-rapport.png") });
    assert.equal(execFileSync("git", ["--git-dir", depot, "branch"], { encoding: "utf8" }), "", "rien ne part sans accord");
    let consoles = Promise.resolve("");
    if (WIN) consoles = new Promise(r => execFile("powershell", ["-NoProfile", "-Command", "function v { Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.ProcessName -match '^(git|conhost|cmd|sh|bash|WindowsTerminal|OpenConsole)' } }; $avant=@(v | ForEach-Object { $_.Id.ToString() + $_.MainWindowHandle }); $f=(Get-Date).AddSeconds(15); while((Get-Date) -lt $f){ v | Where-Object { $avant -notcontains ($_.Id.ToString() + $_.MainWindowHandle) } | ForEach-Object { $_.ProcessName + ' | ' + $_.MainWindowTitle }; Start-Sleep -Milliseconds 40 }"], { encoding: "utf8", windowsHide: true }, (e, out) => r([...new Set(out.trim().split(/\r?\n/))].join("\n"))));   // celles du Windows d'essai, déjà là, ne comptent pas
    if (WIN) await page.waitForTimeout(3000);
    await page.click('dialog.maj [data-rap="on"]');
    await page.waitForSelector("text=Envoi automatique activé", { timeout: 60000 });
    const br = execFileSync("git", ["--git-dir", depot, "branch", "--format=%(refname:short)"], { encoding: "utf8" }).trim(); assert.match(br, /^pc-[0-9a-f]{6}$/);
    assert.match(execFileSync("git", ["--git-dir", depot, "show", br + ":rapport.md"], { encoding: "utf8" }), /^# Rapport DTK Enterprise/);
    assert.equal(await consoles, "", "une console s'est montrée pendant l'envoi");
    await page.click('dialog.maj [data-rap="off"]'); await page.waitForSelector("text=Envoi automatique : coupé");
    await page.click('dialog.maj [data-rap="close"]'); console.log("✓ rapport lisible, envoyé après un clic, sans console");
    if (WIN) {   // fenêtre réduite, comme derrière KSP : les minuteurs du micro ne doivent pas ralentir
      ps("Add-Type -Name W -Namespace N -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n);'; Get-Process | Where-Object { $_.ProcessName -eq 'DTK Enterprise' -and $_.MainWindowHandle -ne 0 } | ForEach-Object { [N.W]::ShowWindow($_.MainWindowHandle, 6) }");
      await page.waitForTimeout(1000);
      const tours = await page.evaluate(() => new Promise(r => { let n = 0; const i = setInterval(() => n++, 130); setTimeout(() => { clearInterval(i); r(n); }, 6000); }));
      assert.ok(tours > 35, "minuteurs ralentis en arrière-plan : " + tours); console.log("✓ fenêtre réduite, rythme gardé (" + tours + " tours en 6 s)");
      ps("Add-Type -Name W -Namespace N -MemberDefinition '[DllImport(\"user32.dll\")] public static extern bool ShowWindow(IntPtr h, int n);'; Get-Process | Where-Object { $_.ProcessName -eq 'DTK Enterprise' } | ForEach-Object { [N.W]::ShowWindow($_.MainWindowHandle, 9) }");
    }
    const micro = await page.evaluate(() => navigator.permissions.query({ name: "microphone" }).then(p => p.state)); console.log("  micro :", micro);
    if (WIN) {
      const titles = ps("Get-Process | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { $_.ProcessName + ' | ' + $_.MainWindowTitle }"); console.log("Fenêtres visibles :\n" + titles);
      assert.ok(!/^(python|conhost|cmd|node)\b.*(DTK|python)/im.test(titles), "une console est visible");
    }
    await page.close().catch(() => {});   // comme la croix de la fenêtre
    await until("l'application se ferme", () => fini, 15000);
    await new Promise(r => setTimeout(r, 1500));
    if (WIN) assert.equal(ps("(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match 'pycache_prefix' -and $_.Name -match '^python' } | Measure-Object).Count").trim(), "0", "le pont devait s'arrêter");
    await assert.rejects(api("/api/status")); console.log("✓ plus rien ne tourne après la fermeture");
    if (process.exitCode) throw new Error("erreurs dans la page");
    console.log("ESSAI RÉUSSI");
  } catch (e) {
    process.exitCode = 1; console.error(e);
    for (const n of ["serveur", "pont"]) try { console.log("--- " + n + "\n" + fs.readFileSync(path.join(data, "journaux", n + ".log"), "utf8").slice(-3000)); } catch (x) {}
    if (!fini) appli.kill();
  }
  if (oldSrv.exitCode === null) oldSrv.kill();
  process.exit();
})();
