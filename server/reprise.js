"use strict";
/*
 Application Windows : reprendre les parties que l'ancienne version gardait dans le navigateur.
 Une application ne peut pas lire Firefox ou Chrome. Mais une page servie à la même adresse
 (http://localhost:8787), ouverte dans ce navigateur, le peut : /reprise envoie les données ici,
 et la fenêtre DTK les récupère. Rien ne quitte l'ordinateur, rien n'est effacé dans le navigateur.
 Armé seulement par l'application, et pour 15 minutes : une visite au hasard n'injecte rien.
*/
const crypto = require("crypto");
const KEY = /^dtk_/;
let until = 0, data = null, empty = false;
const armed = () => Date.now() < until;
function arm() { until = Date.now() + 15 * 60 * 1000; data = null; empty = false; }
// Données utiles seulement : des textes, sous une clé DTK.
function clean(o) {
  const out = {};
  for (const [k, v] of Object.entries(o && typeof o === "object" ? o : {})) if (KEY.test(k) && typeof v === "string") out[k] = v;
  return out;
}
const hasGames = o => ["dtk_games", "dtk_save_v4", "dtk_save_v3", "dtk_save_v2"].some(k => o[k]);

const PAGE = `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>DTK Enterprise : reprise de tes parties</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d1417;color:#f3efe6;font:18px/1.5 "Segoe UI",system-ui,sans-serif}main{max-width:34em;padding:32px}h1{font-size:28px;margin:0 0 12px}p{color:#b9cacb;margin:0}</style></head>
<body><main><h1 id="t">Reprise de tes parties…</h1><p id="p" role="status"></p></main><script>
(async function(){
  var say=function(t,p){ document.getElementById("t").textContent=t; document.getElementById("p").textContent=p; };
  try{
    var d={}; for(var i=0;i<localStorage.length;i++){ var k=localStorage.key(i); if(k.indexOf("dtk_")===0) d[k]=localStorage.getItem(k); }
    var r=await (await fetch("/api/reprise",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({data:d})})).json();
    if(r.ok) say("C'est fait.","Tes parties sont dans l'application DTK. Tu peux fermer cet onglet.");
    else if(r.empty) say("Aucune partie dans ce navigateur.","Si tu jouais avec un autre navigateur, ouvre cette adresse dedans : http://localhost:8787/reprise");
    else say("Reprise non demandée.","Dans l'application DTK, ouvre les Réglages puis clique sur « Reprendre mes parties ».");
  }catch(e){ say("L'application DTK ne répond pas.","Ouvre-la, puis recharge cette page."); }
})();
</script></body></html>`;

// Le seul script écrit dans une page : autorisé par son empreinte, rien d'autre ne s'exécute.
const CSP = "default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; script-src 'sha256-" + crypto.createHash("sha256").update(/<script>([\s\S]*)<\/script>/.exec(PAGE)[1]).digest("base64") + "'";

function receive(body) {
  if (!armed()) return { ok: false };
  const d = clean((body || {}).data);
  if (!hasGames(d)) { if (!data) empty = true; return { ok: false, empty: true }; }
  data = d; empty = false;
  return { ok: true };
}
const state = () => ({ waiting: armed() && !data, ready: !!data, empty });
function take() { const d = data; data = null; if (d) until = 0; return d; }

function routes(app) {
  if (!process.env.DTK_APP) return;
  if (process.env.DTK_REPRISE) arm();
  app.get("/reprise", (req, res) => res.set("Content-Security-Policy", CSP).type("html").send(PAGE));
  app.post("/api/reprise/start", (req, res) => { arm(); res.json({ ok: true }); });
  app.post("/api/reprise", (req, res) => res.json(receive(req.body)));
  app.get("/api/reprise", (req, res) => res.json(state()));
  app.post("/api/reprise/take", (req, res) => res.json({ data: take() }));
}
module.exports = { routes, arm, receive, state, take };
