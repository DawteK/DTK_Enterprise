"use strict";
/* Sauvegarde liée au compte GitHub, sans serveur et gratuite.
   Le joueur colle un jeton perso (scope "gist" uniquement), stocké seulement
   dans SON navigateur. Sa partie est écrite dans un Gist PRIVÉ sur son compte,
   et il la retrouve sur n'importe quel appareil en se reconnectant avec le même
   jeton. Aucune clé ne transite par le dépôt ni par qui que ce soit d'autre. */
(function () {
  var API = "https://api.github.com";
  var FNAME = "dtk-enterprise-save.json";
  var LS_TOK = "dtk_gh_token", LS_LOGIN = "dtk_gh_login", LS_GIST = "dtk_gh_gist";

  function get(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }
  function set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }
  function token() { return get(LS_TOK); }
  function login() { return get(LS_LOGIN); }
  function gistId() { return get(LS_GIST); }

  function hdr() {
    return {
      "Authorization": "Bearer " + token(),
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json"
    };
  }

  // Retrouve un gist de sauvegarde existant sur le compte (reprise multi-appareils)
  async function findGist() {
      var r = await fetch(API + "/gists?per_page=100", { headers: hdr() });
      if (!r.ok) throw new Error("GitHub " + r.status); // ne pas confondre « rien » et « illisible »
      var list = await r.json();
      for (var i = 0; i < list.length; i++) {
        if (list[i] && list[i].files && list[i].files[FNAME]) return list[i].id;
      }
    return "";
  }

  async function connect(tok) {
    tok = (tok || "").trim();
    if (!tok) return { error: "Colle ton jeton GitHub." };
    try {
      var r = await fetch(API + "/user", {
        headers: { "Authorization": "Bearer " + tok, "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }
      });
      if (r.status === 401) return { error: "Jeton refusé (vérifie-le et le scope « gist »)." };
      if (!r.ok) return { error: "GitHub a répondu " + r.status + "." };
      var u = await r.json();
      set(LS_TOK, tok); set(LS_LOGIN, u.login || "compte");
      var g = await findGist(); if (g) set(LS_GIST, g);
      return { ok: true, login: u.login };
    } catch (e) { return { error: "Connexion impossible (réseau ou CORS)." }; }
  }

  function disconnect() { set(LS_TOK, null); set(LS_LOGIN, null); set(LS_GIST, null); }

  async function push(obj) {
    if (!token()) return { error: "Connecte-toi d'abord." };
    var body = { description: "DTK Enterprise — sauvegarde", public: false, files: {} };
    body.files[FNAME] = { content: JSON.stringify(obj) };
    try {
      var id = gistId(), r;
      if (id) {
        r = await fetch(API + "/gists/" + id, { method: "PATCH", headers: hdr(), body: JSON.stringify(body) });
        if (r.status === 404) { set(LS_GIST, null); id = ""; } // gist supprimé : on recrée
      }
      if (!id) {
        r = await fetch(API + "/gists", { method: "POST", headers: hdr(), body: JSON.stringify(body) });
      }
      if (!r.ok) return { error: "Échec sauvegarde (" + r.status + ")." };
      var j = await r.json(); if (j && j.id) set(LS_GIST, j.id);
      return { ok: true };
    } catch (e) { return { error: "Sauvegarde impossible (réseau)." }; }
  }

  async function pull() {
    if (!token()) return { error: "Connecte-toi d'abord." };
    try {
      var id = gistId();
      if (!id) { id = await findGist(); if (id) set(LS_GIST, id); }
      if (!id) return { none: true, error: "Aucune sauvegarde trouvée sur ce compte." };
      var r = await fetch(API + "/gists/" + id, { headers: hdr(), cache: "no-store" });
      if (r.status === 404) { set(LS_GIST, null); return { none: true, error: "Sauvegarde supprimée sur GitHub." }; }
      if (r.status === 401) return { error: "GitHub ne te reconnaît plus. Déconnecte-toi, puis reconnecte-toi." };
      if (!r.ok) return { error: "Chargement échoué (" + r.status + ")." };
      var j = await r.json();
      var f = j && j.files && j.files[FNAME];
      if (!f || !f.content) return { none: true, error: "Sauvegarde vide." };
      return { ok: true, data: JSON.parse(f.content) };
    } catch (e) { return { error: "Chargement impossible (réseau)." }; }
  }

  window.DTK_CLOUD = { connect: connect, disconnect: disconnect, push: push, pull: pull, token: token, login: login, gistId: gistId };
})();
