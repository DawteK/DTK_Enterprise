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
    assert.equal(await page.locator(".startGrid").count(), 1, "l'accueil présente deux espaces clairement séparés");
    assert.equal(await page.locator(".startCareers").count(), 1, "les carrières ont leur propre panneau");
    assert.equal(await page.locator(".startSetup").count(), 1, "la préparation est isolée dans son panneau");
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
    await until("le bureau affiche les vrais fonds", async () => /123.?456/.test(await page.evaluate(() => document.body.innerText)));
    // Le nouveau HUD doit être une véritable coque applicative, sans réafficher la scène illustrative.
    assert.equal(await page.locator(".sidebar").count(), 1, "la navigation latérale existe");
    assert.equal(await page.locator("#screenTitle").innerText(), "Vue d'ensemble", "le titre initial du HUD est correct");
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector("#scene")).opacity), "0", "la scène historique n'est plus visible");
    await page.click('#nav button[data-view="mission"]');
    await page.waitForFunction(() => document.querySelector("#screenTitle").textContent === "Missions et contrats");
    assert.equal(await page.locator('#nav button[data-view="mission"]').getAttribute("aria-current"), "page");
    await page.click('#nav button[data-view="bureau"]');
    await page.waitForFunction(() => document.querySelector("#screenTitle").textContent === "Vue d'ensemble");
    await page.waitForFunction(() => document.querySelector(".stage").getBoundingClientRect().height > 200, null, { timeout: 10000 });
    assert.equal(await page.isVisible("#kspLive .fig.main"), true, "les fonds KSP sont visibles dans le tableau de bord, pas seulement dans un panneau caché");
    assert.match(await page.locator("#kspLive .fig.main").innerText(), /123.?456/, "la métrique fonds est affichée dans le HUD");
    await page.waitForTimeout(500); await page.screenshot({ path: path.join(shots, "4-bureau.png") });
    // Menu principal : ouverture accessible au clavier, fermeture Échap et retour du focus.
    await page.click("#menuBtn");
    await page.waitForFunction(() => document.querySelector("#tools").classList.contains("open"));
    assert.equal(await page.evaluate(() => document.activeElement.id), "menuBtn", "le focus reste sur le déclencheur du panneau");
    // Ne pas tabuler pendant que la transition CSS maintient encore le panneau à visibility:hidden.
    await page.waitForFunction(() => {
      const p = document.querySelector("#tools");
      return p && getComputedStyle(p).visibility === "visible" && !p.inert && p.getAttribute("aria-hidden") === "false";
    });
    await page.screenshot({ path: path.join(shots, "4-menu-ouvert.png") });
    await page.keyboard.press("Tab");
    await page.waitForFunction(() => document.activeElement.id === "t-staff");
    assert.equal(await page.evaluate(() => document.activeElement.id), "t-staff", "Tab entre dans les commandes visibles");
    await page.keyboard.press("Escape");
    assert.equal(await page.locator("#menuBtn").getAttribute("aria-expanded"), "false");
    assert.equal(await page.evaluate(() => document.activeElement.id), "menuBtn");
    assert.equal(await page.locator("#rpin").count(), 1, "Échap ferme le menu sans fermer la conversation RP");
    // Un vol en direct et les calculs natifs de chaque étage transmis par le mod DTK.
    await page.route("**/api/competences**", async r => r.fulfill({ json: {
      employees: [
        { id: "noemie", name: "Noémie Carron", role: "Secrétaire", totalXp: 125, skills: [
          { id: "analyse", name: "Analyse", desc: "Analyse des données de mission.", level: 2, xp: 25, nextXp: 50, progress: 50, prereq: [], unlocked: true },
          { id: "communication", name: "Communication", desc: "Coordination des opérations.", level: 3, xp: 65, nextXp: 100, progress: 65, prereq: [], unlocked: true }
        ] },
        { id: "helene", name: "Hélène Vasseur", role: "Directrice technique", totalXp: 340, skills: [
          { id: "expertise", name: "Expertise technique", desc: "Expertise en conception et validation.", level: 4, xp: 80, nextXp: 100, progress: 80, prereq: [], unlocked: true }
        ] }
      ]
    } }));
    await page.route("**/api/equipe/taches**", async r => r.fulfill({ json: {
      taches: {
        noemie: ["Suivi du programme de mission", "Coordination des opérations"],
        helene: ["Validation des performances du véhicule"]
      }
    } }));
    await page.route("**/api/ksp", async r => {
      const j = await (await r.fetch()).json();
      j.data.live = { available: true, vessel: "Kerbal X", situation: "orbiting", body: "Kerbin",
        altitude_m: 81234, speed_ms: 2240, apoapsis_m: 92000, periapsis_m: 78000,
        mass_t: 12.3, thrust_kN: 250, met: 125, part_count: 20 };
      j.data.vessel = { ok: true, folder: j.data.save_name, scene: "flight", name: "Kerbal X", mass: 12.3,
        stages: [{ stage: 1, vac: 3200, asl: 2800, twr: 1.4, burn: 24 }] };
      j.data.save.science = 98;
      j.data.save.reputation = 117;
      j.data.save.crew = [
        { name: "Bill Kerman", trait: "Engineer", state: "Available", experienceLevel: 1, experience: 1 },
        { name: "Bob Kerman", trait: "Scientist", state: "Assigned", experienceLevel: 2, experience: 4 },
        { name: "Jebediah Kerman", trait: "Pilot", state: "Missing", experienceLevel: 3, experience: 9 }
      ];
      await r.fulfill({ json: j });
    });
    await until("le vol en direct affiche altitude et apoapside", async () => /Kerbal X[\s\S]*81[^\n]*km.{0,3}altitude[\s\S]*Ap 92 km/.test(await page.evaluate(() => document.querySelector(".kspFlight").textContent)), 20000);
    await until("le HUD affiche les mesures détaillées", async () => {
      const t = await page.locator(".kspTelemetry").textContent().catch(() => "");
      return /Vitesse/.test(t) && /Périapside/.test(t) && /Poussée/.test(t) && /T\+125 s/.test(t);
    }, 20000);
    await until("le tableau de bord affiche le résumé de flotte KSP", async () => await page.isVisible(".kspFleetPreview"), 20000);
    await until("le HUD affiche les performances par étage", async () => {
      const t = await page.locator(".kspStage").textContent().catch(() => "");
      return /Étage 1/.test(t) && /3.{0,2}200 m\/s/.test(t) && /TWR/.test(t) && /24 s/.test(t);
    }, 20000);
    // La vue Équipage doit être un outil de gestion, pas une galerie de portraits.
    await page.click('#nav button[data-view="equipage"]');
    await page.waitForFunction(() => document.querySelector(".peopleDashboard") && document.querySelectorAll(".personCard[data-staff]").length >= 4);
    // La sélection du dernier employé consulté est conservée : revenir explicitement à Noémie avant de vérifier son dossier.
    await page.click('[data-staff="noemie"]');
    await page.waitForFunction(() => document.querySelector(".personProfile")?.innerText.includes("Coordination des opérations"));
    assert.equal(await page.locator("#screenTitle").innerText(), "Équipage et personnel");
    assert.equal(await page.locator("#people .panHead").count(), 0, "pas de second en-tête identique dans le contenu");
    assert.match(await page.locator(".personProfile").innerText(), /125 XP/);
    assert.match(await page.locator(".personProfile").innerText(), /Suivi du programme de mission/);
    await page.waitForFunction(() => {
      const imgs = [...document.querySelectorAll(".memberPortrait img,.profilePortrait img")];
      return imgs.length >= 5 && imgs.every(img => img.complete && img.naturalWidth > 0 && getComputedStyle(img).objectFit === "cover");
    });
    assert.ok(await page.locator(".profilePortrait img").evaluate(img => img.naturalWidth > 0), "le portrait du dossier employé est chargé");

    await page.screenshot({ path: path.join(shots, "10-equipage-employes.png") });
    await page.click('[data-crew-tab="kerbals"]');
    await page.waitForFunction(() => document.querySelectorAll(".kerbalCard").length === 3);
    await page.waitForFunction(() => [...document.querySelectorAll(".kerbalCard .kerbalPortrait img")].length === 3 && [...document.querySelectorAll(".kerbalCard .kerbalPortrait img")].every(img => img.complete && img.naturalWidth > 0));

    await page.click('[data-kerbal="Bob Kerman"]');
    await page.waitForFunction(() => document.querySelector(".kerbalProfile")?.innerText.includes("En mission"));
    assert.match(await page.locator(".kerbalProfile").innerText(), /Niveau d'expérience\s*2/);
    await page.click('[data-kerbal="Jebediah Kerman"]');
    await page.waitForFunction(() => document.querySelector(".kerbalProfile")?.innerText.toLowerCase().includes("disparition en mission"));
    await page.screenshot({ path: path.join(shots, "11-equipage-astronautes.png") });
    await page.click('[data-crew-tab="staff"]');
    await page.click('[data-staff="helene"]');
    await page.waitForFunction(() => document.querySelector(".personProfile")?.innerText.includes("Hélène Vasseur"));
    assert.match(await page.locator(".personProfile").innerText(), /Validation des performances du véhicule/);
    await page.click('[data-person-action="skills"]');
    await page.waitForSelector("#card .skillNode");
    assert.match(await page.locator("#card").innerText(), /Arbre de compétences/);
    await page.click('#card [data-a="close"]');
    console.log("✓ dossier équipage, compétences et roster KSP interactifs");

    await page.click('#nav button[data-view="finances"]');
    await page.waitForFunction(() => document.querySelectorAll("#money .financeMetric").length === 3);
    const financeText = await page.locator("#money .financeOverview").innerText();
    assert.match(financeText, /Fonds/i);
    assert.match(financeText, /Science/i);
    assert.match(financeText, /Réputation/i);
    assert.match(financeText, /123.?456/);
    assert.match(financeText, /98/);
    assert.match(financeText, /117/);
    console.log("✓ fonds, science et réputation visibles ensemble dans Finances");
    // L'espace équipage affiche des dossiers, des tâches et les états réels du roster KSP.
    await page.click('#nav button[data-view="equipage"]');
    await page.waitForFunction(() => document.querySelector(".peopleDashboard") && document.querySelectorAll(".personCard[data-staff]").length >= 4);
    // La sélection d'Hélène est conservée en quittant l'écran : resélectionner Noémie avant de contrôler son dossier.
    await page.click('[data-staff="noemie"]');
    await page.waitForFunction(() => document.querySelector(".personProfile")?.innerText.includes("Coordination des opérations"));
    assert.equal(await page.locator("#screenTitle").innerText(), "Équipage et personnel");
    assert.equal(await page.locator("#people .panHead").count(), 0, "pas de second en-tête identique dans le contenu");
    assert.match(await page.locator(".personProfile").innerText(), /125 XP/);
    assert.match(await page.locator(".personProfile").innerText(), /Suivi du programme de mission/);
    await page.screenshot({ path: path.join(shots, "10-equipage-employes.png") });
    await page.click('[data-crew-tab="kerbals"]');
    await page.waitForFunction(() => document.querySelectorAll(".kerbalCard").length === 3);
    await page.click('[data-kerbal="Bob Kerman"]');
    await page.waitForFunction(() => document.querySelector(".kerbalProfile")?.innerText.includes("En mission"));
    assert.match(await page.locator(".kerbalProfile").innerText(), /Niveau d'expérience\s*2/);
    await page.click('[data-kerbal="Jebediah Kerman"]');
    await page.waitForFunction(() => document.querySelector(".kerbalProfile")?.innerText.toLowerCase().includes("disparition en mission"));
    await page.screenshot({ path: path.join(shots, "11-equipage-astronautes.png") });
    await page.click('[data-crew-tab="staff"]');
    await page.click('[data-staff="helene"]');
    await page.waitForFunction(() => document.querySelector(".personProfile")?.innerText.includes("Hélène Vasseur"));
    assert.match(await page.locator(".personProfile").innerText(), /Validation des performances du véhicule/);
    await page.click('[data-person-action="skills"]');
    await page.waitForSelector("#card .skillNode");
    assert.match(await page.locator("#card").innerText(), /Arbre de compétences/);
    await page.click('#card [data-a="close"]');
    console.log("✓ dossiers d'équipage, tâches, compétences et roster KSP");
    await page.unroute("**/api/ksp");
    // Chaque portrait du dépôt doit être dans l'application et se dessiner : sinon les personnages sont invisibles.
    const noms = fs.readdirSync(path.join(root, "css", "equipe"));
    const rates = await page.evaluate(l => Promise.all(l.map(async n => { const i = new Image(); i.src = "css/equipe/" + n; try { await i.decode(); return i.naturalWidth ? "" : n; } catch (e) { return n; } })).then(r => r.filter(Boolean)), noms);
    assert.deepEqual(rates, []); assert.ok(await page.evaluate(() => document.querySelector('#seats image[href*="css/equipe/"]')));
    console.log("✓ " + noms.length + " portraits affichables");
    // Entrées et sorties, avec les portraits : on les demande à Noémie, comme le joueur.
    const dire = async t => { await page.waitForFunction(() => { const i = document.getElementById("rpin"); return i && !i.disabled; }); if (!await page.isVisible("#rpin")) await page.click('[data-a="writetoggle"]'); await page.fill("#rpin", t); await page.press("#rpin", "Enter"); };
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
    await dire("Rafael, vous pouvez sortir.");
    await until("Rafael s'en va", async () => (await places()).some(p => p.id === "rafael" && p.move), 15000);
    await page.waitForTimeout(900); await page.screenshot({ path: path.join(shots, "7-sortie.png") });
    await until("il est parti, les autres restent", () => assis(["noemie", "dimitri"]), 15000);
    await dire("Noémie, vous pouvez sortir.");
    await until("Dimitri, resté seul, prend la place de face", async () => { const p = await assis(["dimitri"]); return p && Math.abs(p[0].x - seule[0].x) < .01 && Math.abs(p[0].h - seule[0].h) < .02; }, 20000);
    await page.screenshot({ path: path.join(shots, "8-dimitri-seul.png") });
    // Une conversation ouverte peut être réduite sans perdre son historique.
    assert.equal(await page.locator('#secBox [data-a="minimize"]').count(), 1);
    await page.click('#secBox [data-a="minimize"]');
    await page.waitForFunction(() => !document.querySelector("#secBox").classList.contains("talking"));
    assert.equal(await page.locator("#secTalk").count(), 1, "l'assistant revient au format compact");
    console.log("✓ conversation réductible, état compact conservé");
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
