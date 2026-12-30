"use strict";
/*
 Pourquoi le mod DTK ne répond-il pas ? On regarde ce que le joueur devrait sinon vérifier à la main :
 DLL installée, KSP ouvert, et ce que KSP.log dit du mod. Lecture seule.
*/
const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");

const run = (cmd, args) => new Promise(r => execFile(cmd, args, { windowsHide: true, timeout: 4000 }, (e, out) => r({ code: e ? e.code : 0, out: String(out || "") })));
// true / false, ou null si on ne peut pas savoir.
async function kspRunning() {
  if (process.platform === "win32") {
    const r = await run("tasklist", ["/FI", "IMAGENAME eq KSP_x64.exe", "/FO", "CSV", "/NH"]);
    return r.code === 0 ? /KSP_x64\.exe/i.test(r.out) : null;
  }
  const r = await run("pgrep", ["-f", "KSP\\.x86_64|KSP\\.app"]);
  return r.code === 0 ? true : r.code === 1 ? false : null;
}

// KSP.log peut peser des dizaines de Mo : on ne lit que ce qui s'est ajouté depuis la dernière fois.
let log = null;
const fresh = file => ({ file, pos: 0, rest: "", loaded: false, started: false, error: "", errors: [], facts: [] });
// Une lecture à la fois : le diagnostic et le rapport partagent la même position dans le fichier.
let turn = Promise.resolve();
const scan = file => turn = turn.then(() => read(file));
async function read(file) {
  let fh;
  try {
    fh = await fs.promises.open(file, "r");
    const size = (await fh.stat()).size;
    if (!log || log.file !== file || size < log.pos) log = fresh(file);
    const buf = Buffer.alloc(1 << 20);
    while (log.pos < size) {
      const { bytesRead } = await fh.read(buf, 0, buf.length, log.pos);
      if (!bytesRead) break;
      log.pos += bytesRead;
      const lines = (log.rest + buf.toString("latin1", 0, bytesRead)).split("\n");
      log.rest = lines.pop().slice(-4000);
      for (const l of lines) {
        // Pour le rapport : ce que KSP reproche au mod ou aux missions DTK, sans ses simples conseils.
        // « IsNotVessel … 'vessel' » est une fausse alerte de Contract Configurator, qui lit bien ce champ : elle noyait les vraies.
        if (/DTK/.test(l) && !/recommended|IsNotVessel.*'vessel' found/.test(l) && /\[(ERR|EXC|WRN)|exception|\berror\b/i.test(l)) { const x = Buffer.from(l.trim(), "latin1").toString("utf8").slice(0, 300); if (!log.errors.includes(x)) log.errors = log.errors.concat(x).slice(-8); }
        if (!l.includes("DTKEnterprise")) continue;
        // « DTKContracts/DTKEnterprise » (les contrats) ne prouve pas que la DLL est chargée.
        if (/DTKEnterprise\.dll|Load\(Assembly\): DTKEnterprise|\[DTKEnterprise\]/.test(l)) log.loaded = true;
        if (/\[DTKEnterprise\] serveur local/.test(l)) { log.started = true; log.error = ""; }
        // Pour le rapport : ce que le mod a réellement fait dans le jeu.
        const did = /\[DTKEnterprise\] (Real Solar System : .*|\d+ missions DTK .*|demande DTK .*|.*(?:inchang|laiss).*)/.exec(l);
        if (did) log.facts = log.facts.concat(Buffer.from(did[1].trim(), "latin1").toString("utf8").slice(0, 200)).slice(-4);
        const m = /\[DTKEnterprise\] impossible de d\S+ le serveur local : (.*)/.exec(l);
        if (m) log.error = Buffer.from(m[1].trim(), "latin1").toString("utf8").slice(0, 200);
      }
    }
    return log;
  } catch (e) { return null; }
  finally { if (fh) await fh.close(); }
}

async function diagnose(root, running = kspRunning) {
  if (!root) return "Le dossier de KSP n'est pas encore connu.";
  if (!fs.existsSync(path.join(root, "GameData", "DTKEnterprise", "DTKEnterprise.dll")))
    return "Le mod n'est pas installé : ferme KSP, puis relance " + (process.env.DTK_APP ? "DTK." : "play.bat.");
  if (await running() === false) { log = null; return "KSP n'est pas ouvert : lance-le et charge ta partie."; }
  const l = await scan(path.join(root, "KSP.log"));
  if (!l) return "Le mod est installé mais ne répond pas : redémarre KSP.";
  if (l.error) return "Le mod est chargé mais n'a pas pu ouvrir le port 8900 : " + l.error;
  if (l.started) return "Le mod tourne dans KSP mais ne répond pas : un antivirus, un VPN ou un pare-feu bloque peut-être le port 8900.";
  if (l.loaded) return "KSP a trouvé le mod : attends l'arrivée au menu principal.";
  return "KSP est ouvert mais n'a pas chargé le mod. S'il est encore en chargement, attends le menu principal ; sinon ferme KSP et relance-le.";
}

// Appelé à chaque sondage de la page : une vérification toutes les 8 s suffit.
let last = { at: 0, root: "", text: "" }, busy = null;
function hint(root) {
  if (!busy && (Date.now() - last.at > 8000 || last.root !== root))
    busy = diagnose(root).catch(() => "").then(text => { last = { at: Date.now(), root, text }; busy = null; });
  return busy && !last.text ? busy.then(() => last.text) : Promise.resolve(last.text);
}
module.exports = { scan, diagnose, hint, kspRunning };
