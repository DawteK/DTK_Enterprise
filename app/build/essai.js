"use strict";
/*
 Essai complet de l'application, comme chez un joueur qui vient de l'ancienne version :
   node build/essai.js <chemin de DTK Enterprise.exe>     (sans chemin : version de développement)
 Faux KSP, fausse ancienne installation qui tourne encore, vrai navigateur à part. Aucune clé réelle.
*/
const { spawn, execFileSync } = require("child_process");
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

  const cmd = exe || require("electron"), args = (exe ? [] : [path.join(__dirname, "..")]).concat("--remote-debugging-port=9333", WIN ? [] : "--no-sandbox");
  const appli = spawn(cmd, args, { env: Object.assign({}, env, { DTK_TEST: "1", DTK_DATA_DIR: data, DTK_ANCIEN: old }), stdio: "inherit" });
  let fini = false; appli.on("exit", () => { fini = true; });
  try {
    const cdp = await until("la fenêtre s'ouvre", () => chromium.connectOverCDP("http://127.0.0.1:9333"));
    const page = await until("elle montre DTK", () => cdp.contexts()[0].pages().find(p => p.url().startsWith("http://localhost:8787")));
    page.on("pageerror", e => { console.log("ERREUR PAGE", e.message); process.exitCode = 1; });
    if (WIN) assert.notEqual(oldSrv.exitCode === null && oldSrv.signalCode === null, true, "l'ancien serveur devait s'arrêter");
    const st = await api("/api/status");
    assert.ok(st.app && st.anthropic, "clé reprise"); console.log("✓ clé reprise");
    assert.equal((await api("/api/rp/history?company=Ancienne%20SA&character=noemie")).messages.length, 1); console.log("✓ conversations reprises");
    await until("le pont embarqué lit les parties KSP", async () => { const s = await api("/api/ksp/saves"); return s.bridge && s.saves.length === 1 && s.saves[0].name === "Carrière été"; });
    await until("le mod se pose dans KSP", () => fs.existsSync(path.join(ksp, "GameData", "DTKEnterprise", "DTKEnterprise.dll")) && fs.existsSync(path.join(ksp, "GameData", "DTKContracts", "DTKEnterprise.cfg")));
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
    if (WIN && process.env.ESSAI_CKAN) {   // vrai CKAN, vrais mods, dans le faux KSP
      await page.click('[data-a="mods"]');
      await until("CKAN installe les mods de KSP", async () => { const m = await api("/api/ksp/mods"); if (m.error) { console.log(m.error); throw 0; } return m.done && !m.missing.length; }, 240000).catch(e => { console.log("✗", e.message); try { console.log(fs.readFileSync(path.join(data, "ckan.log"), "utf8").slice(-4000)); } catch (x) {} process.exitCode = 1; });
      await page.waitForSelector('[data-a="mods"]', { state: "detached", timeout: 15000 });
    }
    await page.click('[data-a="play"]');
    await page.waitForFunction(() => !document.querySelector(".ob"), null, { timeout: 30000 });
    await until("le bureau affiche les vrais fonds", async () => /123.?456/.test(await page.evaluate(() => document.body.innerText)));
    await page.waitForTimeout(1500); await page.screenshot({ path: path.join(shots, "4-bureau.png") });
    // Chaque portrait du dépôt doit être dans l'application et se dessiner : sinon les personnages sont invisibles.
    const noms = fs.readdirSync(path.join(root, "css", "equipe"));
    const rates = await page.evaluate(l => Promise.all(l.map(async n => { const i = new Image(); i.src = "css/equipe/" + n; try { await i.decode(); return i.naturalWidth ? "" : n; } catch (e) { return n; } })).then(r => r.filter(Boolean)), noms);
    assert.deepEqual(rates, []); assert.ok(await page.evaluate(() => document.querySelector('#seats image[href*="css/equipe/"]')));
    console.log("✓ " + noms.length + " portraits affichables");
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
