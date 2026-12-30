"use strict";
/* Voix de synthèse côté client. Parle UNIQUEMENT via le serveur auto-hébergé
   (/api/tts), qui utilise la clé TTS du joueur. En ligne sur GitHub Pages (sans
   serveur), tout est silencieux sans erreur. L'API Claude ne rend que du texte :
   la voix passe par un service tiers (OpenAI ou ElevenLabs), réglé dans server/.env. */
(function () {
  var unavailable = false; // serveur sans TTS : on arrête d'essayer cette session

  // Voix ACTIVE par défaut (mode vocal automatique) : coupée seulement si le joueur l'a explicitement désactivée.
  function enabled() { try { var v = localStorage.getItem("dtk_voice"); return v === null ? true : v === "1"; } catch (e) { return true; } }

  // Le navigateur ne laisse sortir le son qu'après un geste (clic ou touche) : à appeler dedans.
  function unlock() { try { audio().resume().catch(function () {}); } catch (e) {} }
  function setEnabled(b) { try { localStorage.setItem("dtk_voice", b ? "1" : "0"); } catch (e) {} if (!b) stop(); else unavailable = false; }

  // Seules de vraies balises partent : « TWR < 1,2 » doit rester entier.
  function clean(t) {
    return String(t || "")
      .replace(/<\/?[a-z][^>]*>/gi, " ")
      .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
      .replace(/\s+/g, " ").trim();
  }

  // La mise en scène entre *astérisques* est racontée, sauf si le joueur l'a coupée.
  function told() { try { return localStorage.getItem("dtk_recit") !== "0"; } catch (e) { return true; } }
  function setTold(b) { try { localStorage.setItem("dtk_recit", b ? "1" : "0"); } catch (e) {} }

  // Découpe une réplique en morceaux { text, recit, suite }. Le premier part seul : il s'entend pendant que les
  // suivants se préparent. Un geste en tête de phrase est raconté, puis joué dans la phrase qui le suit.
  var FIRST = 45, SECOND = 170, REST = 320;
  function pieces(t, tell) {
    // Un bloc entre *astérisques* reste entier, même s'il contient plusieurs phrases.
    var parts = t.match(/(?:\*[^*]*\*|[^*]|\*(?![^*]*\*))+?(?:[.!?…]+["»*]*(?=\s+["«*A-ZÀ-ÖØ-Þ\d])|$)/g) || [t], out = [], cur = "", size = 0;
    var push = function () { if (cur) { out.push({ text: cur }); size++; } cur = ""; };
    parts.forEach(function (p) {
      p = p.trim(); if (!p) return;
      if (cur && /(^|\s)(M|MM|Mme|Dr|St|n°|[A-Z])\.$/.test(cur)) { cur += " " + p; return; }   // « M. Dupont » n'est pas une fin de phrase
      var g = tell && /^\*([^*]+)\*/.exec(p);
      if (g) {
        push(); cur = p;
        (g[1].match(/[\s\S]+?(?:[.!?…]+(?=\s)|$)/g) || []).forEach(function (r) { if (r.trim()) out.push({ text: r.trim(), recit: true }); });
        return;
      }
      var all = cur ? cur + " " + p : p, bare = cur.replace(/\*[^*]*\*/g, "").trim().length;
      if (bare && (!size ? bare >= FIRST : all.length > (size === 1 ? SECOND : REST))) { push(); cur = p; }
      else cur = all;
    });
    push();
    // Le serveur lit 1200 caractères à la fois : une phrase sans fin se coupe à un espace.
    out = out.reduce(function (l, o) { var p = o.text; while (p.length > 1000) { var i = p.lastIndexOf(" ", 1000); if (i < 1) i = 1000; l.push({ text: p.slice(0, i) }); p = p.slice(i).trim(); } l.push(o.recit ? { text: p, recit: true } : { text: p }); return l; }, []);
    var said = false; out.forEach(function (o) { if (!o.recit) { if (said) o.suite = true; said = true; } });
    return out;
  }

  /* Lecture : les morceaux sont posés bout à bout sur la même ligne de temps, débarrassés du silence que
     la synthèse laisse au début et à la fin. Entre deux phrases, on n'entend que la respiration choisie ici. */
  var BREATH = 0.2, AFTER_TOLD = 0.32, LOW = 0.72;   // secondes, secondes, volume du récit
  var ctx = null, playing = [];
  function audio() { if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)(); return ctx; }
  function bounds(b) {
    var x = b.getChannelData(0), w = Math.round(b.sampleRate * 0.005), n = Math.floor(x.length / w), i, first = -1, last = 0;
    for (i = 0; i < n; i++) { var m = 0; for (var k = i * w; k < (i + 1) * w; k++) { var v = Math.abs(x[k]); if (v > m) m = v; } if (m > 0.012) { if (first < 0) first = i; last = i; } }
    if (first < 0) return { from: 0, long: 0 };
    var from = Math.max(0, first * 0.005 - 0.03), to = Math.min(b.duration, last * 0.005 + 0.08);
    return { from: from, long: to - from };
  }
  function drop() { playing.forEach(function (s) { s.onended = null; try { s.stop(); } catch (e) {} s.disconnect(); }); playing = []; }

  var turn = 0;            // change à chaque prise de parole ou arrêt : une voix dépassée se tait
  var held = false;        // le joueur vient de parler par-dessus : on attend de savoir s'il a dit quelque chose
  var talking = false;     // une réplique est en cours, silences entre deux phrases compris
  function stop() { turn++; talking = false; drop(); release(); }
  function hold() { if (!talking) return; held = true; if (ctx) ctx.suspend(); }
  function release() { if (!held) return; held = false; if (ctx) ctx.resume(); }

  // Rend le son, null s'il n'y a rien à dire. Un échec passager est réessayé : une phrase ne saute pas en silence.
  var pace = 14;           // millisecondes de préparation par caractère, ajusté au fil des répliques
  async function sound(o, role, gender) {
    for (var i = 0; ; i++) {
      var r = null, t0 = Date.now();
      try {
        r = await fetch("/api/tts", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: o.text, role: role || "secretary", recit: o.recit, suite: o.suite, genre: gender }) });
      } catch (e) { r = null; }
      if (r && r.status === 204) return null; // un geste seul : rien à dire
      if (r && r.ok && (r.headers.get("content-type") || "").indexOf("audio") > -1) {
        var data = await r.arrayBuffer(); pace = pace * 0.7 + Math.max(2, (Date.now() - t0 - 600) / o.text.length) * 0.3;
        return audio().decodeAudioData(data);
      }
      // 400 = voix désactivée ou clé manquante, 404 = pas de serveur : inutile d'insister cette session
      if (r && (r.ok || r.status === 400 || r.status === 404)) { unavailable = true; throw new Error("off"); }
      if (r && r.status === 402) throw new Error("budget");
      if (i || !r) throw new Error("panne");
    }
  }
  // Un morceau demandé d'avance (la réplique suivante, en réunion) n'est ni redemandé ni payé deux fois.
  var early = null;
  function fetchPiece(o, role, gender) {
    var q = { at: Date.now(), size: o.text.length, ready: false };
    q.sound = sound(o, role, gender); q.sound.then(function () { q.ready = true; }, function () { q.ready = true; });
    return q;
  }
  function prepare(text, role, gender) {
    var t = clean(text); if (!enabled() || unavailable || !t) return;
    var list = pieces(t, told()); early = { key: role + "|" + t, list: list, asked: list.slice(0, 2).map(function (o) { return fetchPiece(o, role, gender); }) };
  }
  var nap = function (ms) { return new Promise(function (r) { setTimeout(r, ms); }); };

  // onend() est appelé quand la lecture est finie, ou tout de suite si la voix ne joue pas (désactivée,
  // pas de serveur, lecture bloquée). Il ne l'est pas si on la coupe. onstart() : au premier son.
  async function speak(text, role, onend, onstart, gender) {
    var done = typeof onend === "function" ? onend : function () {}, t = clean(text);
    if (!enabled() || unavailable || !t) { done(); return; }
    stop();
    talking = true;
    var mine = turn, live = function () { return mine === turn; }, begun = false, end = 0, holes = [], last = null;
    var kept = early && early.key === role + "|" + t ? early : null; early = null;
    var list = kept ? kept.list : pieces(t, told()), asked = kept ? kept.asked : [];
    var ask = function (n) { while (asked.length < Math.min(n, list.length)) asked.push(fetchPiece(list[asked.length], role, gender)); };
    var c = audio(); if (c.state !== "running") { c.resume().catch(function () {}); for (var k = 0; k < 10 && c.state !== "running"; k++) await nap(50); if (!live()) return; }
    if (c.state !== "running" && !held) { window.DTK_RAPPORT.error("lecture de la voix : son bloqué par le navigateur"); talking = false; done(); return; }
    for (var i = 0; i < list.length; i++) {
      ask(i + 3);
      var b = null;
      try { b = await asked[i].sound; }
      catch (e) {
        if (!live()) return;
        if (e.message !== "off" && window.toast) window.toast(e.message === "budget" ? "Le budget du mois est atteint : la réponse reste écrite." : "La voix n'a pas pu tout dire. Le texte complet est à l'écran.", "bad");
        break;
      }
      if (!live()) return;
      var cut = b ? bounds(b) : { long: 0 }; if (!cut.long) continue;
      // Mieux vaut partir un rien plus tard que laisser un trou après la première phrase.
      if (!begun && asked[i + 1] && !asked[i + 1].ready) {
        var late = asked[i + 1].at + 600 + pace * asked[i + 1].size - Date.now() - cut.long * 1000, till = Date.now() + Math.min(700, late);
        while (Date.now() < till && !asked[i + 1].ready) { await nap(40); if (!live()) return; }
      }
      var gap = !begun ? 0 : !list[i - 1].recit !== !list[i].recit ? AFTER_TOLD : BREATH, at = Math.max(c.currentTime + 0.02, end + gap);
      if (begun) holes.push(Math.round((at - end) * 1000));
      var s = c.createBufferSource(), g = c.createGain(); s.buffer = b; g.gain.value = list[i].recit ? LOW : 1;
      s.connect(g).connect(c.destination); s.start(at, cut.from, cut.long); end = at + cut.long; playing.push(s); last = s;
      if (!begun) { begun = true; if (onstart) onstart(); }
    }
    if (last && end > c.currentTime) await new Promise(function (r) { last.onended = r; });
    if (!live()) return;
    if (holes.length) fetch("/api/rapport/page", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ silence: Math.max.apply(null, holes) }) }).catch(function () {});
    drop(); talking = false; done();
  }

  window.DTK_TTS = { speak: speak, stop: stop, prepare: prepare, told: told, setTold: setTold, hold: hold, release: release, speaking: function () { return talking; }, pieces: pieces, enabled: enabled, setEnabled: setEnabled, unlock: unlock };
})();
