"use strict";
/*
 L'univers de l'entreprise, par partie : ce que la conversation a fait naître (gens, lieux, habitudes, événements), qui est au courant,
 ce que chacun pense du directeur et des autres, et l'histoire en cours. L'équipe l'écrit par des marques en fin de réplique, retirées
 avant l'affichage et la voix : aucun appel à l'IA en plus. Tout est gardé ; chacun ne relit que ce qu'il sait et ce qui sert.
 Le monde de départ (ville, rivaux, presse, vie privée de chacun) est dans server/monde.js ; un joueur peut y ajouter le sien (load).
 Les vols, les pièces et la caisse n'entrent jamais ici : ils viennent des relevés.
*/
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { DATA } = require("./paths"), { first, plain, find } = require("./presence"), { useful, related } = require("./entreprise"), monde = require("./monde");
const FILE = path.join(DATA, "univers.json"), MAX = 600, MOURN = 3 * 24 * 3600 * 1000;
const MARK = /\[\s*(fait|secret|lien|histoire finie|histoire|activite|echange)\s*:\s*([^\]]*)\]/gi;
// Nombre d'échanges tranquilles avant qu'une histoire commence.
const LEVELS = { calme: { name: "Calme", wait: Infinity }, vivante: { name: "Vivante", wait: 10 }, explosive: { name: "Explosive", wait: 4 } };
// Des départs, pas des scénarios : l'IA les remplit avec la fiche de celui qui parle. hot : seulement en ambiance explosive.
const SEEDS = [
  { t: "Un passé qui remonte", s: "un épisode de ta vie d'avant te pèse aujourd'hui (divorce, dette, ancien employeur). Tu laisses échapper un signe, puis tu en dis plus s'il gagne ta confiance" },
  { t: "Une offre de la concurrence", s: "un concurrent t'a fait une belle offre. Tu hésites vraiment, et tu ne sais pas si tu dois le lui dire" },
  { t: "Une rivalité", s: "entre {avec} et toi, ça ne va plus : un mérite mal partagé, une remarque de trop. Tu finis par en parler, avec ta version", two: true },
  { t: "Une rumeur", s: "une rumeur circule dans les couloirs à propos de {avec}. Tu ne sais pas si elle est vraie, et tu te demandes qui la répand", two: true },
  { t: "Une ambition", s: "tu veux plus : un titre, des responsabilités, une place à la table des décisions. Tu prépares le terrain avant de le demander" },
  { t: "Un verre de fin de journée", s: "tu proposes un verre après le travail. L'alcool aidant, la conversation devient plus franche que prévu" },
  { t: "Une fête à organiser", s: "tu veux organiser une soirée pour l'équipe, et tout le monde n'est pas d'accord sur la façon de faire" },
  { t: "Une attirance", s: "entre {avec} et toi, il se passe quelque chose, et vous travaillez ensemble. Tu te trahis par un détail", two: true },
  { t: "Un journaliste curieux", s: "un journaliste t'a posé des questions gênantes sur l'entreprise et le directeur. Tu ne sais pas ce qu'il a déjà" },
  { t: "Une faute avouée", s: "tu as commis une faute de bureau, humaine et gênante : un message envoyé à la mauvaise personne, une confidence répétée. Tu te demandes si tu dois l'avouer" },
  { t: "Une ancienne connaissance", s: "quelqu'un de ton passé vient de te recontacter et voudrait entrer dans l'entourage de l'entreprise. Tu n'es pas sûr de ses intentions" },
  { t: "Un investisseur douteux", s: "un investisseur t'a approché avec une offre généreuse dont l'origine sent mauvais. Tu la rapportes, partagé entre tentation et prudence", hot: true },
  { t: "Une enveloppe", s: "quelqu'un t'a tendu une enveloppe pour obtenir une faveur de l'entreprise. Elle est encore dans ton tiroir", hot: true },
  { t: "Une fuite", s: "des informations internes sortent du bâtiment. Tu as un soupçon sur {avec}, sans preuve", two: true, hot: true },
  { t: "Un chantage", s: "on te menace de révéler un secret personnel si tu ne rends pas un service. Tu caches mal ta peur", hot: true },
  { t: "Une fronde", s: "avec {avec}, tu contestes la façon dont le directeur mène l'entreprise. Tu viens le lui dire en face", two: true, hot: true }
];
let db = null;
const all = () => { if (!db) { try { db = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) { db = {}; } } return db; };
const read = game => { const a = all(), k = String(game || ""); if (!Object.prototype.hasOwnProperty.call(a, k)) a[k] = {}; return Object.assign(a[k], { ambiance: LEVELS[a[k].ambiance] ? a[k].ambiance : "vivante", faits: a[k].faits || [], liens: a[k].liens || {}, vues: a[k].vues || [], calme: a[k].calme || 0, monde: a[k].monde !== false, suite: a[k].suite || {}, histoires: a[k].histoires || [], activites: a[k].activites || [], echanges: a[k].echanges || [] }); };
function write() { try { fs.writeFileSync(FILE + ".tmp", JSON.stringify(db)); fs.renameSync(FILE + ".tmp", FILE); } catch (e) { console.error("univers non enregistré : " + e.message); } }
const forget = game => { if (all()[String(game || "")]) { delete db[String(game || "")]; write(); } };
const LEFT = "resté sans suite";
const short = (t, n) => String(t || "").replace(/[\[\]*]/g, " ").replace(/\s+/g, " ").trim().slice(0, n);
const strip = t => String(t || "").replace(MARK, "").replace(/[ \t]{2,}/g, " ").trim();

// knows : les identifiants au courant ; absent, tout le monde l'est.
// fond : le nom de l'univers chargé d'où il vient, relu seulement quand on en parle.
function add(x, text, knows, fond) {
  text = short(text, 220); if (!text) return; text = text[0].toUpperCase() + text.slice(1);
  const same = x.faits.find(f => plain(f.text) === plain(text));
  if (same) { if (!knows) delete same.knows; else if (same.knows) same.knows = [...new Set(same.knows.concat(knows))]; return; }
  x.faits = x.faits.concat(Object.assign({ id: crypto.randomUUID().slice(0, 8), at: Date.now(), text }, knows ? { knows } : {}, fond ? { fond } : {})).slice(-MAX);
}
// stop : coupée par le directeur, on ne revient plus sur la vie de cette personne.
function end(x, how, stop) {
  const h = x.histoire; if (!h) return;
  if (how) add(x, h.t + " : " + how, h.knows);
  if (h.de) x.suite[h.de] = stop ? 99 : (x.suite[h.de] || 0) + (how && how !== LEFT ? 1 : 0);
  x.vues = x.vues.concat(h.t).slice(-8); x.calme = 0; delete x.histoire;
}
// c : { me, here (présents), people }. Range les marques d'une réplique.
function keep(game, c, text) {
  const x = read(game);
  for (const [, kind, raw] of String(text || "").matchAll(MARK)) {
    const k = kind.toLowerCase();
    if (k === "fait") add(x, raw);
    else if (k === "secret") add(x, raw, c.here.slice());
    else if (k === "lien") {
      const m = raw.match(/^\s*([^,:]+?)\s*[,:]\s*([+\-−])\s*\d*\s*[,:]?\s*(.*)$/); if (!m) continue;
      const to = /directeur|patron/i.test(m[1]) ? "directeur" : find(m[1], c.people)[0]; if (!to || to === c.me) continue;
      const mine = x.liens[c.me] = x.liens[c.me] || {}, was = mine[to] || { n: 0 };
      mine[to] = { n: Math.max(-5, Math.min(5, was.n + (m[2] === "+" ? 1 : -1))), why: short(m[3], 120) || was.why || "" };
    } else if (k === "activite") {
      if (c.work && c.work.code === "travail") {
        const value = short(raw, 180);
        if (value && !x.activites.some(a => a.employee === c.me && a.text === value && Date.now() - a.at < 8 * 3600000))
          x.activites = x.activites.concat({ id: crypto.randomUUID().slice(0, 8), at: Date.now(), employee: c.me, text: value, window: c.work.window || "" }).slice(-300);
      }
    } else if (k === "echange") {
      const m = raw.match(/^\s*([^,:]+?)\s*[,:]\s*(.*)$/), target = m && find(m[1], c.people)[0], value = m && short(m[2], 180);
      if (target && target !== c.me && c.work && c.work.code === "travail" && value) {
        const recent = x.echanges.find(a => a.from === c.me && a.to === target && a.text === value && Date.now() - a.at < 8 * 3600000);
        if (!recent) x.echanges = x.echanges.concat({ id: crypto.randomUUID().slice(0, 8), at: Date.now(), from: c.me, to: target, text: value }).slice(-300);
      }
    } else if (x.histoire && x.histoire.knows.includes(c.me)) {
      if (k === "histoire") x.histoire.steps = x.histoire.steps.concat(short(raw, 220)).slice(-6); else end(x, short(raw, 200));
    }
  }
  if (x.histoire) { if (x.histoire.knows.includes(c.me) && ++x.histoire.turns > 24) end(x, LEFT); } else x.calme++;
  write();
}
// « Laisse tomber cette histoire » : il coupe, sans avoir à se justifier.
function cuts(game, text) {
  const x = read(game), t = plain(text);
  if (!x.histoire || !/\b(arret\w*|stop|coup(e|ez|ons)|laiss\w+ tomber|oubli\w+|abreg\w+|fin de|assez de)\b/.test(t) || !/\b(histoires?|intrigues?|drames?)\b/.test(t)) return false;
  end(x, "", true); write(); return true;
}
// Un astronaute perdu, d'après les relevés seulement. Les pertes déjà là au premier regard sont anciennes ; un équipage retrouvé efface le deuil.
function losses(x, crew) {
  if (!Array.isArray(crew) || !crew.length) return [];
  const dead = crew.filter(k => k.state === "Dead").map(k => k.name), old = x.morts, now = {};
  for (const n of dead) now[n] = old ? (n in old ? old[n] : Date.now()) : 0;
  if (JSON.stringify(now) !== JSON.stringify(old)) { x.morts = now; write(); }
  return dead.filter(n => Date.now() - now[n] < MOURN);
}
const FEEL = n => n >= 3 ? "très proche" : n > 0 ? "plutôt bien" : n <= -3 ? "rupture" : n < 0 ? "tendu" : "neutre";
function fame(x) {
  const l = Object.values(x.liens).map(m => m.directeur && m.directeur.n).filter(n => n != null); if (!l.length) return "";
  const a = l.reduce((s, n) => s + n, 0) / l.length; return a >= 2 ? "aimé et respecté" : a > 0.3 ? "plutôt apprécié" : a <= -2 ? "craint et contesté" : a < -0.3 ? "en train de perdre la confiance de l'équipe" : "encore difficile à cerner";
}
// Une histoire commence chez celui qui parle, dans un moment calme.
function open(x, c) {
  const others = c.people.filter(p => p.id !== c.me && !p.visitor), fits = s => !x.vues.includes(s.t) && (!s.hot || x.ambiance === "explosive") && (!s.two || others.length) && (!s.avec || others.some(p => p.id === s.avec));
  const own = x.monde && ((monde.VIES[c.me] || {}).h || [])[x.suite[c.me] || 0], mine = own && fits(own) && Math.random() < 0.5 ? own : null;   // une fois sur deux, la sienne
  const l = SEEDS.concat(x.monde ? monde.DEHORS : [], x.histoires, x.histoires).filter(fits), s = mine || l[Math.floor(Math.random() * l.length)]; if (!s) { x.vues = []; return; }
  const near = others.filter(p => p.id !== "noemie"), w = s.avec ? others.find(p => p.id === s.avec) : s.two && (near.length ? near : others)[Math.floor(Math.random() * (near.length || others.length))];
  x.histoire = { t: s.t, s: s.s.replace("{avec}", w ? first(w) : ""), r: s.r || "", de: mine ? c.me : "", by: c.me, avec: w ? w.id : "", knows: [...new Set([c.me].concat(w ? w.id : [], c.here))], at: Date.now(), steps: [], turns: 0 }; write();
}
// Le passé du directeur, raconté par lui dans « Ton histoire ». Sa fortune à lui n'est pas la caisse, qui vient des relevés.
const past = x => x.patron ? "\n\n[LE DIRECTEUR, tel qu'il se raconte lui-même : « " + x.patron + " ». Tout le monde ici connaît son parcours : il colore ta façon de le voir et de lui parler, au détour d'une phrase, sans jamais le réciter ni citer un montant de toi-même. Sa fortune personnelle est à lui : ce n'est PAS la caisse de l'entreprise. S'il manque un nom, un lieu ou une raison, tu peux le lui demander un jour, une seule question, et le retenir.]" : "";
// Le monde de départ : le décor commun, ce dont on parle, et la vie privée de celui qui parle. Son secret attend la confiance et le tête-à-tête.
function around(x, c, n) {
  const v = c.people.some(p => p.id === c.me && !p.visitor) && monde.VIES[c.me], l = monde.about(monde.MONDE, plain(c.said)), done = x.suite[c.me] || 0;
  let t = "\n\n[AUTOUR DE NOUS, connu de tous : " + monde.SOCLE + (l.length ? " Ce dont il est question : " + l.map(e => e.t + " : " + e.d).join(" | ") : "") + " Ce que le directeur invente ou décide passe avant. La course avec les agences rivales n'est qu'un récit, bruits de couloir et articles : jamais un chiffre, jamais une perte pour nous.]";
  if (v) t += "\n\n[TA VIE, en plus de ta fiche. " + v.vie + " Ce que tu espères : " + v.veut + ". Ce que tu ne dis pas : " + v.cache + ". " +
    (done ? "Il en sait peut-être déjà quelque chose : fie-toi à ce qui s'est dit" : c.here.length > 1 ? "Rien de cela devant les autres" : n >= 3 ? "Tu lui fais assez confiance pour le lui dire, si le moment s'y prête" : n > 0 ? "Tu peux laisser voir un trouble, sans dire quoi" : "Garde-le : s'il insiste, tu esquives à ta manière, sans mentir sur un sujet de sécurité") + ". N'en parle que si la conversation y mène.]";
  return t;
}
// c : { me, here, people, said, crew, busy (vol en cours), start (une histoire peut commencer), cut }
function inject(game, c) {
  const x = read(game), name = id => first(c.people.find(p => p.id === id) || { name: "" }), mine = x.liens[c.me] || {}, lost = losses(x, c.crew);
  if (c.start && !c.busy && !lost.length && !x.histoire && x.calme >= LEVELS[x.ambiance].wait) open(x, c);
  const known = x.faits.filter(f => !f.knows || f.knows.includes(c.me)), l = related(known.filter(f => f.fond), c.said, f => f.text).concat(useful(known.filter(f => !f.fond), c.said, f => f.text)), h = !c.busy && !lost.length && x.histoire && x.histoire.knows.includes(c.me) ? x.histoire : null, f = fame(x);
  let t = past(x) + (x.monde ? around(x, c, (mine.directeur || { n: 0 }).n) : "") + "\n\n[LA VIE DE LA MAISON. Ce que tu en sais : " + (l.map(f => f.text + (f.knows ? " (secret, partagé avec " + (f.knows.filter(i => i !== c.me).map(name).filter(Boolean).join(", ") || "le directeur seul") + ")" : "")).join(" | ") || "rien de particulier") + ".";
  const ties = Object.entries(mine).filter(([id]) => id === "directeur" || name(id)).map(([id, v]) => (id === "directeur" ? "le directeur" : name(id)) + ", " + FEEL(v.n) + (v.why ? " (" + v.why + ")" : ""));
  if (ties.length) t += " Tes rapports : " + ties.join(" ; ") + ". Cela s'entend dans ton ton, sans le réciter.";
  const ownActivities = x.activites.filter(a => a.employee === c.me).slice(-5);
  const shared = x.echanges.filter(a => a.from === c.me || a.to === c.me).slice(-8);
  if (ownActivities.length) t += " Tes activités récemment consignées : " + ownActivities.map(a => a.text).join(" ; ") + ".";
  if (shared.length) t += " Tes échanges consignés avec les collègues : " + shared.map(a => (a.from === c.me ? name(a.to) : name(a.from)) + " : " + a.text).join(" | ") + ".";
  if (c.work && c.work.code === "travail") t += " Tu es dans tes horaires de travail (" + c.work.window + "). Tu peux prendre une initiative professionnelle crédible liée à ton métier ou à une tâche réelle, ou échanger avec un collègue si le contexte s'y prête. Si une activité est réellement jouée dans cette scène, termine par [activite : ce que tu as fait]. Si un échange réel avec un collègue a lieu, termine par [echange : prénom, sujet et résultat]. N'invente pas de résultat technique, de tâche terminée, d'XP ou de validation. Une simple intention ne se consigne pas comme activité réalisée.";
  if (f) t += " Dans les couloirs, le directeur est " + f + ".";
  t += " Quand naît une personne, un lieu, une habitude ou un événement qui comptera, termine par [fait : une phrase], ou [secret : une phrase] si cela doit rester entre vous. Si ce qui vient de se dire change tes rapports avec lui ou avec un collègue, termine par [lien : directeur ou prénom, + ou -, la raison]. Jamais pour un vol, une fusée ou la caisse. Il ne voit pas ces marques.]";
  if (lost.length) t += "\n\n[DEUIL : " + lost.join(", ") + (lost.length > 1 ? " sont morts" : " est mort") + " en mission. Toute l'équipe est sous le choc, et toi aussi, à ta manière : silence, colère, culpabilité, reproches au directeur s'il les mérite. Il y a une famille à appeler et un hommage à préparer : aide-le à le faire. N'invente ni cause ni responsable, les relevés n'en disent rien.]";
  if (c.cut) t += "\n\n[Le directeur ne veut plus entendre parler de cette affaire : elle est close. Passe à autre chose sans la mentionner.]";
  if (h) t += "\n\n[HISTOIRE EN COURS, « " + h.t + " »" + (h.by === c.me ? ", c'est la tienne : " + h.s : c.me === h.avec ? ", elle te concerne. Côté " + name(h.by) + ", qui te parle ici de toi : « " + h.s + " ». Tu as ta propre version, et tu n'es pas forcément au courant de la sienne" : ", tu en as été témoin. " + name(h.by) + " en est le centre") + "." +
    (h.steps.length ? " Jusqu'ici : " + h.steps.join(" | ") + "." : h.by === c.me ? " Elle commence : réponds d'abord à ce qu'il dit, puis glisse un premier signe, un seul." : "") +
    " Avance d'un pas au plus par réplique, et seulement s'il s'y prête. C'est lui qui choisit : rien n'est interdit, mais son choix a des suites, bonnes ou mauvaises. " + (h.r ? "Suites possibles, à ne jamais lui énumérer, et sans y mêler quelqu'un qui ne travaille pas ici : " + h.r + ". " : "") + "N'annonce ni argent reçu ni vol. " + (h.turns > 12 ? "Il est temps de la conclure. " : "") + "Quand elle avance, termine par [histoire : où on en est]. Quand elle est réglée, par [histoire finie : comment, et ce qui en reste].]";
  return t;
}
const view = game => { const x = read(game), h = x.histoire; return { ambiance: x.ambiance, monde: x.monde, autour: [["Lieux", monde.LIEUX], ["Rivaux", monde.RIVAUX], ["Presse", monde.PRESSE], ["Entourage", monde.GENS]].map(([nom, l]) => ({ nom, l: l.map(e => ({ t: e.t, d: e.d })) })), patron: x.patron || "", choix: Object.entries(LEVELS).map(([id, l]) => ({ id, name: l.name })), reputation: fame(x), histoire: h && h.steps.length ? { titre: h.t, ou: h.steps[h.steps.length - 1] } : null, faits: x.faits.slice().reverse().map(f => ({ id: f.id, at: f.at, text: f.text, secret: !!f.knows })), activites: x.activites.slice(-30).reverse(), echanges: x.echanges.slice(-30).reverse() }; };
function mood(game, id) { if (!LEVELS[id]) return false; const x = read(game); x.ambiance = id; if (id === "calme") end(x); x.calme = 0; write(); return true; }
function cut(game) { const x = read(game), on = !!x.histoire; end(x, "", true); write(); return on; }
function tell(game, text) { const x = read(game); x.patron = short(text, 1500); write(); }
function remove(game, id) { const x = read(game); x.faits = x.faits.filter(f => f.id !== id); write(); }
function world(game, on) { const x = read(game); x.monde = !!on; if (x.histoire && !on) end(x); write(); }
// Un univers écrit d'avance : { nom, patron, faits: [phrase], histoires: [{ t, s, r, two, hot }] }. Recharger remplace la version d'avant
// (même nom, ou chargée sans nom) ; ce qui est né en parlant et l'histoire déjà racontée restent.
function load(game, u) {
  const list = v => Array.isArray(v) ? v.slice(0, 60) : [], faits = list(u && u.faits).map(f => short(f, 220)).filter(Boolean);
  const histoires = list(u && u.histoires).map(h => ({ t: short((h || {}).t, 60), s: short((h || {}).s, 400), r: short((h || {}).r, 500), two: /\{avec\}/.test((h || {}).s || ""), hot: !!(h || {}).hot })).filter(h => h.t && h.s);
  if (!faits.length && !histoires.length) return { ok: false };
  const x = read(game), nom = short(u.nom, 60) || true, other = v => v && v !== true && v !== nom;
  x.faits = x.faits.filter(f => !f.fond || other(f.fond)); x.histoires = x.histoires.filter(h => other(h.fond)); if (x.histoire) end(x);
  const n = x.faits.length; for (const f of faits) add(x, f, null, nom);
  const added = histoires.filter(h => !x.histoires.some(o => o.t === h.t)); x.histoires = x.histoires.concat(added.map(h => Object.assign(h, { fond: nom }))).slice(-60);
  if (!x.patron && u.patron) x.patron = short(u.patron, 1500);
  write(); return { ok: true, faits: x.faits.length - n, histoires: added.length };
}
module.exports = { world, load, SEEDS, keep, strip, cuts, inject, view, mood, cut, tell, remove, forget };
