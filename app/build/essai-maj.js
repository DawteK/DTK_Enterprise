"use strict";
/*
 Essai d'une vraie mise à jour, sous Windows : l'application installée trouve la version 99.0.0 (dossier dist-essai,
 servi par cet ordinateur, ou « github » et la version attendue pour la vraie page publique), l'installe en un clic, se rouvre seule et garde tout.
   node build/essai-maj.js <chemin de DTK Enterprise.exe> <dist-essai | github 0.5.1>
*/
const { spawn, execFileSync } = require("child_process");
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const { chromium } = require("playwright-core");
const [exe, dist, cible = "99.0.0"] = process.argv.slice(2), PUBLIC = dist === "github", shots = path.resolve(process.env.CAPTURES || "captures"), data = path.join(process.env.APPDATA, "DTK Enterprise", "donnees");
const pause = ms => new Promise(r => setTimeout(r, ms));
const until = async (what, f, ms = 60000) => { const end = Date.now() + ms; for (;;) { let v; try { v = await f(); } catch (e) {} if (v) { console.log("✓", what); return v; } if (Date.now() > end) throw new Error("jamais arrivé : " + what); await pause(400); } };
const version = () => fetch("http://127.0.0.1:8787/api/maj", { signal: AbortSignal.timeout(2000) }).then(r => r.json()).then(j => j.version);
const fermer = async () => { try { execFileSync("taskkill", ["/F", "/T", "/IM", "DTK Enterprise.exe"], { stdio: "ignore" }); } catch (e) {} await pause(2500); };
const lancer = async (feed, port) => {
  spawn(exe, ["--remote-debugging-port=" + port], { env: Object.assign({}, process.env, PUBLIC ? {} : { DTK_TEST: "1", DTK_MAJ_URL: feed }), stdio: "ignore", detached: true }).unref();
  const cdp = await until("DTK s'ouvre", () => chromium.connectOverCDP("http://127.0.0.1:" + port));
  return until("la page est là", () => cdp.contexts()[0].pages().find(p => p.url().startsWith("http://localhost:8787")));
};
(async () => {
  const srv = http.createServer((q, r) => { const f = path.join(dist, path.basename(decodeURIComponent(q.url.split("?")[0]))); if (!fs.existsSync(f)) { r.statusCode = 404; return r.end(); } r.setHeader("content-length", fs.statSync(f).size); fs.createReadStream(f).pipe(r); });
  await new Promise(r => srv.listen(0, "127.0.0.1", r));
  const feed = "http://127.0.0.1:" + srv.address().port + "/";
  try {
    await fermer(); fs.mkdirSync(data, { recursive: true }); fs.writeFileSync(path.join(data, ".env"), "MODEL=temoin\n");
    let page = await lancer(feed, 9334); const avant = await version(); console.log("  version", avant);
    await page.evaluate(() => localStorage.setItem("dtk_temoin", "garde"));
    await page.waitForSelector(".majNote", { timeout: 30000 }); console.log("✓ l'accueil annonce la mise à jour");
    await page.screenshot({ path: path.join(shots, "maj-1-accueil.png") });
    await page.click('.majNote [data-maj="voir"]'); await page.waitForSelector('dialog.maj [data-maj="installer"]');
    const texte = await page.innerText("dialog.maj"); assert.ok(texte.includes(cible), texte); assert.match(texte, /Ce qui change/i); // le CSS affiche ce titre en capitales assert.ok(!/<|\*\*|undefined/.test(texte), texte);
    await page.screenshot({ path: path.join(shots, "maj-2-fenetre.png") }); console.log(texte);
    await page.click('dialog.maj [data-maj="installer"]');
    await until("la version " + cible + " s'est installée et rouverte toute seule", async () => (await version()) === cible, 240000);
    await fermer();
    page = await lancer("", 9335); if (!PUBLIC) assert.equal(await version().catch(() => ""), "", "sans adresse d'essai, aucune recherche pendant un essai");
    assert.equal(await page.evaluate(() => localStorage.getItem("dtk_temoin")), "garde"); assert.equal(fs.readFileSync(path.join(data, ".env"), "utf8").trim(), "MODEL=temoin");
    assert.match(await page.evaluate(() => fetch("/api/ksp/saves").then(r => r.text())), /bridge/); console.log("✓ parties et clés gardées");
    console.log("MISE À JOUR RÉUSSIE");
  } catch (e) {
    process.exitCode = 1; console.error(e);
    for (const n of ["maj", "serveur"]) try { console.log("--- " + n + "\n" + fs.readFileSync(path.join(data, "journaux", n + ".log"), "utf8").slice(-3000)); } catch (x) {}
  }
  await fermer(); process.exit();
})();
