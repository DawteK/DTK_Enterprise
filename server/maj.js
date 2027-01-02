"use strict";
// Application Windows : la page parle au programme principal (app/maj.js) à travers le serveur local.
let state = null;
const port = process.parentPort;
if (port) port.on("message", e => { if (e.data && e.data.maj) state = e.data.maj; });
function routes(app) {
  app.get("/api/maj", (req, res) => res.json(state || { version: "" }));
  app.post("/api/maj", (req, res) => {
    const a = (req.body || {}).action, ok = !!port && ["chercher", "installer"].includes(a);
    if (ok) port.postMessage({ maj: a });
    res.json({ ok });
  });
}
module.exports = { routes };
