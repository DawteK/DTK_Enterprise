"use strict";
/*
 Clés API chiffrées par Windows (DPAPI, à travers safeStorage) : le fichier cles.bin ne se lit que depuis la
 session Windows du joueur. Copié ailleurs ou lu par un autre compte, il ne donne rien.
 Une clé trouvée en clair dans .env (version précédente, ancien dossier, ajout à la main) y est déplacée au démarrage.
*/
const fs = require("fs");
const path = require("path");
const NAMES = ["ANTHROPIC_API_KEY", "OPENAI_API_KEY", "ELEVENLABS_API_KEY"];
const LINE = new RegExp("^[ \\t]*(?:export[ \\t]+)?(" + NAMES.join("|") + ")[ \\t]*=[ \\t]*(.*?)[ \\t]*$", "gm");
const value = v => { const q = /^(["'`])(.*?)\1/.exec(v); return q ? q[2] : v.replace(/\s*#.*$/, ""); };

function vault(dir, safe) {
  const file = path.join(dir, "cles.bin"), env = path.join(dir, ".env");
  const put = (f, d) => { fs.writeFileSync(f + ".tmp", d); fs.renameSync(f + ".tmp", f); };
  const read = () => { try { return JSON.parse(safe.decryptString(fs.readFileSync(file))); } catch (e) { return {}; } };
  // Relu après écriture : une clé n'est effacée de .env que si sa copie chiffrée est lisible.
  function save(keys) {
    const all = Object.assign(read(), keys);
    put(file, safe.encryptString(JSON.stringify(all)));
    const back = read();
    if (Object.keys(all).some(k => back[k] !== all[k])) throw new Error("clés illisibles après écriture");
  }
  function migrate() {
    let txt; try { txt = fs.readFileSync(env, "utf8"); } catch (e) { return; }
    const found = {};
    for (const [, k, v] of txt.matchAll(LINE)) if (value(v)) found[k] = value(v);
    if (!Object.keys(found).length) return;
    save(found);
    put(env, txt.replace(LINE, (l, k) => k + "="));
  }
  return { read, save, migrate };
}
module.exports = { vault, NAMES };
