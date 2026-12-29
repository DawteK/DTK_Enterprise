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

  // Seules de vraies balises partent : « TWR < 1,2 » doit rester entier.
  function clean(t) {
    return String(t || "")
      .replace(/<\/?[a-z][^>]*>/gi, " ")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/\s+/g, " ").trim();
  }

  // La première phrase part seule : elle s'entend pendant que la suite se prépare. Tout le texte est dit,
  // en morceaux assez longs pour garder une intonation naturelle.
  var FIRST = 24, REST = 320;
  function pieces(t) {
    var parts = t.match(/[\s\S]+?(?:[.!?…]+["»*]*(?=\s+["«*A-ZÀ-ÖØ-Þ\d])|$)/g) || [t], out = [], cur = "";
    parts.forEach(function (p) {
      p = p.trim(); if (!p) return;
      var all = cur ? cur + " " + p : p;
      if (cur && /(^|\s)(M|MM|Mme|Dr|St|n°|[A-Z])\.$/.test(cur)) { cur = all; return; }   // « M. Dupont » n'est pas une fin de phrase
      if (cur && cur.replace(/\*[^*]*\*/g, "").trim().length >= FIRST && (!out.length || all.length > REST)) { out.push(cur); cur = p; }
      else cur = all;
    });
    if (cur) out.push(cur);
    // Le serveur lit 1200 caractères à la fois : une phrase sans fin se coupe à un espace.
    return out.reduce(function (l, p) { while (p.length > 1000) { var i = p.lastIndexOf(" ", 1000); if (i < 1) i = 1000; l.push(p.slice(0, i)); p = p.slice(i).trim(); } l.push(p); return l; }, []);
  }

  var turn = 0;            // change à chaque prise de parole ou arrêt : une voix dépassée se tait
  var held = false;        // le joueur vient de parler par-dessus : on attend de savoir s'il a dit quelque chose
  function drop() {
    if (cur) { cur.onended = cur.onerror = null; try { cur.pause(); } catch (e) {} }
    if (curUrl) { try { URL.revokeObjectURL(curUrl); } catch (e) {} }
    cur = null; curUrl = null;
  }
  var talking = false;     // une réplique est en cours, silences entre deux phrases compris
  function stop() { turn++; held = talking = false; drop(); }
  function hold() { held = true; if (cur) try { cur.pause(); } catch (e) {} }
  function release() { if (!held) return; held = false; if (cur) cur.play().catch(function () { if (cur && cur.onerror) cur.onerror(); }); }

  // Rend le son, null s'il n'y a rien à dire. Un échec passager est réessayé : une phrase ne saute pas en silence.
  async function sound(text, role, live) {
    for (var i = 0; ; i++) {
      var r = null;
      try {
        r = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: text, role: role || "secretary" }) });
      } catch (e) { r = null; }
      if (!live()) return null;
      if (r && r.status === 204) return null; // un geste seul : rien à dire
      if (r && r.ok && (r.headers.get("content-type") || "").indexOf("audio") > -1) return r.blob();
      // 400 = voix désactivée ou clé manquante, 404 = pas de serveur : inutile d'insister cette session
      if (r && (r.ok || r.status === 400 || r.status === 404)) { unavailable = true; throw new Error("off"); }
      if (r && r.status === 402) throw new Error("budget");
      if (i || !r) throw new Error("panne");
    }
  }
  function play(blob, live, first) {
    return new Promise(function (done) {
      drop();
      curUrl = URL.createObjectURL(blob);
      var a = cur = new Audio(curUrl);
      a.onended = a.onerror = function () { done(); };
      if (held) { first(); return; }        // release() lancera la lecture
      a.play().then(first, function (e) {
        if (e.name === "AbortError" || !live()) return;   // mise en pause juste après le départ
        window.DTK_RAPPORT.error("lecture de la voix : " + e.name + " " + e.message); done(); // autoplay bloqué hors geste
      });
    });
  }

  // onend() est appelé quand la lecture est finie, ou tout de suite si la voix ne joue pas (désactivée,
  // pas de serveur, lecture bloquée). Il ne l'est pas si on la coupe. onstart() : au premier son.
  async function speak(text, role, onend, onstart) {
    var done = typeof onend === "function" ? onend : function () {}, t = clean(text);
    if (!enabled() || unavailable || !t) { done(); return; }
    stop();
    talking = true;
    var mine = turn, live = function () { return mine === turn; };
    var list = pieces(t), next = null, begun = false;
    var ask = function (i) { var p = i < list.length ? sound(list[i], role, live) : null; if (p) p.catch(function () {}); return p; };
    var first = function () { if (!begun) { begun = true; if (onstart) onstart(); } };
    next = ask(0);
    for (var i = 0; i < list.length; i++) {
      var after = ask(i + 1), blob = null;
      try { blob = await next; }
      catch (e) {
        if (!live()) return;
        if (e.message !== "off" && window.toast) window.toast(e.message === "budget" ? "Le budget du mois est atteint : la réponse reste écrite." : "La voix n'a pas pu tout dire. Le texte complet est à l'écran.", "bad");
        break;
      }
      if (!live()) return;
      if (blob) await play(blob, live, first);
      if (!live()) return;
      next = after;
    }
    drop(); talking = false; done();
  }

  window.DTK_TTS = { speak: speak, stop: stop, hold: hold, release: release, speaking: function () { return talking; }, pieces: pieces, enabled: enabled, setEnabled: setEnabled, unlock: unlock };
})();
