"use strict";
/* Voix de synthèse côté client. Parle UNIQUEMENT via le serveur auto-hébergé
   (/api/tts), qui utilise la clé TTS du joueur. En ligne sur GitHub Pages (sans
   serveur), tout est silencieux sans erreur. L'API Claude ne rend que du texte :
   la voix passe par un service tiers (OpenAI ou ElevenLabs), réglé dans server/.env. */
(function () {
  var cur = null;        // Audio en cours
  var curUrl = null;     // objectURL à révoquer
  var unavailable = false; // serveur sans TTS : on arrête d'essayer cette session

  // Voix ACTIVE par défaut (mode vocal automatique) : coupée seulement si le joueur l'a explicitement désactivée.
  function enabled() { try { var v = localStorage.getItem("dtk_voice"); return v === null ? true : v === "1"; } catch (e) { return true; } }

  // Déblocage de l'autoplay : à appeler DANS un geste utilisateur (clic/touche). On joue un
  // court silence (WAV valide de 0 échantillon) pour que la lecture audio soit autorisée ensuite.
  var _unlocked = false;
  function unlock() {
    if (_unlocked) return; _unlocked = true;
    try {
      var a = new Audio("data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=");
      a.volume = 0; var p = a.play(); if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }
  function setEnabled(b) { try { localStorage.setItem("dtk_voice", b ? "1" : "0"); } catch (e) {} if (!b) stop(); else unavailable = false; }

  function clean(t) {
    return String(t || "")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/\s+/g, " ").trim();
  }

  function stop() {
    if (cur) { try { cur.pause(); } catch (e) {} }
    if (curUrl) { try { URL.revokeObjectURL(curUrl); } catch (e) {} }
    cur = null; curUrl = null;
  }

  // onend() est appelé quand la lecture est finie — ou tout de suite si la voix
  // ne joue pas (désactivée, pas de serveur, lecture bloquée). Sert au mode mains libres.
  async function speak(text, role, onend) {
    var done = typeof onend === "function" ? onend : function () {};
    if (!enabled() || unavailable) { done(); return; }
    var t = clean(text);
    if (!t) { done(); return; }
    try {
      var r = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: t, role: role || "secretary" })
      });
      if (!r.ok) {
        // 400 = voix désactivée / clé manquante, 404 = pas de serveur : on se tait proprement
        if (r.status === 400 || r.status === 404) unavailable = true;
        done(); return;
      }
      if (r.status === 204) { done(); return; } // un geste seul : rien à dire
      var ct = r.headers.get("content-type") || "";
      if (ct.indexOf("audio") === -1) { unavailable = true; done(); return; }
      var blob = await r.blob();
      stop();
      curUrl = URL.createObjectURL(blob);
      cur = new Audio(curUrl);
      var fired = false, fire = function () { if (fired) return; fired = true; done(); };
      cur.onended = fire; cur.onerror = fire;
      cur.play().then(function () {}).catch(function (e) { window.DTK_RAPPORT.error("lecture de la voix : " + e.name + " " + e.message); fire(); }); // autoplay bloqué hors geste
    } catch (e) {
      unavailable = true; // pas de serveur (GitHub Pages) : silencieux
      done();
    }
  }

  window.DTK_TTS = { speak: speak, stop: stop, enabled: enabled, setEnabled: setEnabled, unlock: unlock };
})();
