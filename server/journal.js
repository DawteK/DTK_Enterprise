"use strict";
/*
 Le journal des vols, par partie : l'histoire vraie de l'entreprise. Trois étages, tous tenus par le code :
 1. les événements, un par ligne, avec l'heure du programme (ut) et l'heure réelle (at) ;
 2. une fiche par vol : nom, numéro, équipage, contrats en cours au départ, sommet, résultat, circonstances d'une perte ;
 3. ce qui reste : premières datées par KSP, records, bilan, et les leçons que l'équipe tire avec le directeur.
 Le pont envoie des relevés (ksp-bridge/vols.py) ; ce fichier en déduit les événements. L'IA ne fait que lire, sauf les leçons.
 Si l'heure du programme recule, le joueur a annulé un vol ou rechargé : tout ce qui suit ce point s'efface, il n'a jamais eu lieu.
 Un numéro n'est donné que s'il est sûr : il manque tant que des décollages faits sans DTK n'ont pas été comptés par le joueur.
*/
const fs = require("fs"), path = require("path"), crypto = require("crypto");
const { DATA } = require("./paths"), { useful } = require("./entreprise");
const FILE = path.join(DATA, "vols.json"), DETAIL = 40, LINES = 20, MARK = /\[\s*le[çc]on\s*:\s*([^\]]*)\]/gi;
let db = null, written = 0;
const all = () => { if (!db) { try { db = JSON.parse(fs.readFileSync(FILE, "utf8")); } catch (e) { db = {}; } } return db; };
function read(game) {
  const a = all(), k = String(game || "");
  if (!Object.prototype.hasOwnProperty.call(a, k)) a[k] = { ut: null, debut: null, vols: [], lignes: [], lecons: [], premieres: [], ajouts: [], sorties: [], annules: 0 };
  return a[k];
}
function write(copy) {
  try {
    if (copy && fs.existsSync(FILE)) fs.copyFileSync(FILE, FILE + ".avant");   // avant d'effacer : une copie, au cas où
    fs.writeFileSync(FILE + ".tmp", JSON.stringify(db)); fs.renameSync(FILE + ".tmp", FILE); written = Date.now();
  } catch (e) { console.error("journal des vols non enregistré : " + e.message); }
}
const forget = game => { if (all()[String(game || "")]) { delete db[String(game || "")]; write(); } };

// ---- les mots ----
const nf = n => Math.round(n).toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " ");
const BODY = { Earth: "la Terre", Moon: "la Lune", Mun: "la Mun", Sun: "le Soleil", Kerbol: "le Soleil" };
const body = b => BODY[b] || b || "un astre inconnu", of = b => ("de " + body(b)).replace("de le ", "du ").replace(/de (?=[AEIOU])/, "d'"), to = b => ("à " + body(b)).replace("à le ", "au ");
const km = m => m < 10000 ? nf(m) + " m" : nf(m / 1000) + " km";
const span = s => s < 60 ? Math.round(s) + " s" : s < 3600 ? Math.floor(s / 60) + " min " + Math.round(s % 60) + " s" : s < 86400 ? Math.floor(s / 3600) + " h " + Math.round(s % 3600 / 60) + " min" : "";
// Heure du programme : jour et année du calendrier du jeu.
function day(x, ut) { const c = x.calendrier || { day: 21600, year: 426 }, d = Math.floor(ut / c.day), y = Math.floor(d / c.year); return (y ? "an " + (y + 1) + ", " : "") + "jour " + (d % c.year + 1); }
const real = at => new Date(at).toLocaleString("fr-CH", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const FIRST = {
  FirstLaunch: () => "Premier décollage", FirstCrewToSurvive: () => "Premier équipage revenu vivant", ReachedSpace: () => "Première arrivée dans l'espace",
  Flyby: b => "Premier survol " + of(b), Orbit: b => "Première orbite autour " + of(b), Escape: b => "Première sortie de l'attraction " + of(b), Suborbit: b => "Premier vol suborbital autour " + of(b),
  Landing: b => "Premier atterrissage sur " + body(b), Splashdown: b => "Premier amerrissage sur " + body(b), ReturnFromFlyBy: b => "Premier retour d'un survol " + of(b), ReturnFromOrbit: b => "Premier retour d'orbite " + of(b), ReturnFromSurface: b => "Premier retour du sol " + of(b),
  Rendezvous: b => "Premier rendez-vous autour " + of(b), Docking: b => "Premier amarrage autour " + of(b), Spacewalk: b => "Première sortie dans l'espace autour " + of(b), SurfaceEVA: b => "Premiers pas sur " + body(b), FlagPlant: b => "Premier drapeau planté sur " + body(b),
  StationConstruction: b => "Première station autour " + of(b), BaseConstruction: b => "Première base sur " + body(b)
};

// ---- les numéros ----
const flown = x => x.vols.filter(v => v.lance != null).sort((a, b) => a.lance - b.lance);
const known = x => !!(x.debut && x.debut.vierge) || x.ajouts.some(a => a.avant);
function number(x, v) {
  if (v.lance == null || !v.vu || !known(x) || (x.trou && x.trou.ut <= v.lance)) return null;
  return flown(x).filter(o => o.vu).indexOf(v) + 1 + x.ajouts.filter(a => a.ut <= v.lance).reduce((n, a) => n + a.n, 0);
}
function label(x, v) {
  if (v.lance == null) return "au pas de tir";
  const n = number(x, v); if (n) return "vol nº " + n;
  return v.vu ? "vol " + (flown(x).filter(o => o.vu).indexOf(v) + 1) + " depuis l'ouverture du journal" : "décollage non suivi par le journal";
}
// Le jeu compte lui-même les fusées sorties : s'il en a compté plus que le journal, il en manque.
function gap(x, launchId, quiet) {
  if (launchId == null || !x.debut) return;
  if (x.debut.id == null) x.debut.id = launchId;
  const seen = x.sorties.length + x.vols.filter(v => v.vu && v.ut0 > x.debut.ut).length, n = launchId - x.debut.id - seen - x.ajouts.filter(a => !a.avant).reduce((s, a) => s + a.sorties, 0);
  if (n <= 0) delete x.trou; else if (quiet || x.trou) x.trou = { ut: x.trou ? x.trou.ut : x.ut, n };
}
// Le joueur dit combien de décollages ont eu lieu sans le journal.
function tell(game, n) {
  const x = read(game); n = Number(n); if (!Number.isInteger(n) || n < 0 || n > 9999 || !x.debut) return false;
  if (x.trou && known(x)) { x.ajouts.push({ ut: x.trou.ut, n, sorties: x.trou.n }); delete x.trou; }
  else x.ajouts = x.ajouts.filter(a => !a.avant).concat({ avant: true, ut: x.debut.ut, n, sorties: 0 });
  write(); return true;
}

// ---- les relevés deviennent des événements ----
const line = (x, now, v, k, t) => { x.lignes.push({ ut: x.ut, at: now, v: v ? v.id : null, k, t }); x.neuf = true; };
const last = l => l.length ? l[l.length - 1][1] : 0;
// Le sommet garde sa trace par paliers de 2 %, pour rester juste après un retour en arrière.
function peak(l, ut, n) { const a = l[l.length - 1], b = l[l.length - 2]; if (a && n <= a[1]) return; if (b && n < b[1] * 1.02) l[l.length - 1] = [ut, n]; else l.push([ut, n]); }
const AIR = ["flying", "sub_orbital"], DOWN = ["landed", "splashed"];

let back = {};   // un recul ne compte que s'il est lu deux fois
function undo(x, ut) {
  const gone = x.lignes.filter(l => l.ut > ut), since = Math.min(...gone.map(l => l.at), ...x.vols.filter(v => v.ut0 > ut).map(v => v.at0), Date.now());
  x.annules += x.vols.filter(v => v.lance != null && v.lance > ut).length;
  x.lignes = x.lignes.filter(l => l.ut <= ut); x.lecons = x.lecons.filter(l => l.ut <= ut); x.premieres = x.premieres.filter(p => p.ut <= ut);
  x.ajouts = x.ajouts.filter(a => a.ut <= ut); x.sorties = x.sorties.filter(s => s <= ut); if (x.trou && x.trou.ut > ut) delete x.trou;
  x.vols = x.vols.filter(v => v.ut0 <= ut && (v.vu || v.lance <= ut));
  for (const v of x.vols) {
    if (v.lance > ut) { v.lance = null; v.contrats = []; }
    if (v.fin && v.fin.ut > ut) v.fin = null;
    if (v.espace > ut) delete v.espace;
    v.engins = v.engins.filter((e, i) => !i || e.ut0 <= ut);
    for (const e of v.engins) { if (e.fin && e.fin.ut > ut) e.fin = null; if (!e.fin) { e.sit = v.lance == null ? "pre_launch" : null; delete e.absent; } }
    v.haut = v.haut.filter(p => p[0] <= ut); v.vite = v.vite.filter(p => p[0] <= ut); delete v.relu;
  }
  delete x.gain; delete x.pilote; x.ut = ut; return since;
}

const craft = (x, d, s) => ({ s, k: d.id, name: d.name, type: d.type, sit: d.sit, body: d.body, ut0: x.ut, launch: d.launch, fin: null });
const flight = (x, d, o, now, more) => { const v = Object.assign({ id: crypto.randomUUID().slice(0, 8), name: d.name, ut0: x.ut, at0: now, lance: null, vu: false, equipage: [], contrats: [], engins: [craft(x, d, o.session)], haut: [], vite: [], fin: null }, more); x.vols.push(v); return v; };
const pairs = x => x.vols.filter(v => !v.fin).flatMap(v => v.engins.filter(e => !e.fin).map(e => ({ v, e })));

// o : un relevé du pont. c.contrats : les contrats acceptés en ce moment. Rend l'heure réelle du début de ce qui s'efface, ou 0.
function observe(game, o, c, now = Date.now()) {
  if (!o || !Number.isFinite(o.ut) || !Array.isArray(o.vessels)) return 0;
  const x = read(game), k = String(game || ""); let since = 0;
  if (x.ut != null && o.ut < x.ut - 1) {
    if (back[k] == null) { back[k] = o.ut; return 0; }
    write(true); since = undo(x, Math.min(back[k], o.ut)); x.neuf = true;
  }
  delete back[k];
  const fresh = x.session !== o.session, was = x.scene; x.ut = o.ut; x.vu = now; x.session = o.session; x.scene = o.scene;
  if (!x.debut) x.debut = { ut: o.ut, at: now, id: null, vierge: false, attend: true };
  const a = o.active || null, open = pairs(x), here = new Set();
  const byId = d => open.find(p => p.e.s === o.session && p.e.k === d.id);
  // Nouvelle liaison : les identifiants ont changé. On retrouve un engin par son nom et l'heure de son départ.
  const byLaunch = d => open.filter(p => p.e.s !== o.session && p.e.name === d.name && !here.has(p.e)).map(p => ({ p, gap: d.sit === "pre_launch" || p.e.sit === "pre_launch" ? (d.sit === p.e.sit ? 0 : p.e.sit === "pre_launch" && d.launch >= p.v.ut0 - 5 ? 1 : 99) : Math.abs(p.e.launch - d.launch) })).filter(g => g.gap < 5).sort((m, n) => m.gap - n.gap).map(g => g.p)[0];
  for (const d of o.vessels) {
    if (d.type === "eva") continue;
    let p = byId(d) || byLaunch(d);
    if (!p) {
      const parent = d.sit !== "pre_launch" && x.vols.find(v => v.lance != null && Math.abs(v.lance - d.launch) < 2), moored = x.vols.flatMap(v => v.engins.map(e => ({ v, e }))).find(q => q.e.fin && q.e.fin.how === "amarré" && q.e.name === d.name);
      if (moored && !fresh) { p = moored; p.e.fin = null; p.v.fin = null; line(x, now, p.v, "separation", d.name + " se désamarre."); }
      else if (parent) { p = { v: parent, e: craft(x, d, o.session) }; parent.engins.push(p.e); if (!fresh) line(x, now, parent, "separation", d.name + " se sépare de " + parent.name + "."); }
      else if (d.sit === "pre_launch") p = { v: flight(x, d, o, now, { vu: true }) };
      else {
        // Déjà parti quand on le découvre. S'il vient de décoller sous nos yeux, c'est un vol suivi ; sinon il reste sans numéro.
        const vu = !!a && a.id === d.id && AIR.includes(d.sit) && d.met < 600 && d.launch > x.debut.ut;
        p = { v: flight(x, d, o, now, { vu, lance: d.launch, ut0: vu ? d.launch : x.ut }) };
        if (vu) { p.v.contrats = (c.contrats || []).slice(0, 4); x.lignes.push({ ut: d.launch, at: now - d.met * 1000, v: p.v.id, k: "decollage", t: "Décollage de " + d.name + "." }); }
        x.neuf = true;
      }
      p.e = p.e || p.v.engins[0];
    }
    const { v, e } = p; here.add(e); delete e.absent;
    const old = e.sit, mine = a && a.id === d.id ? a : null, lead = v.engins[0] === e;
    Object.assign(e, { s: o.session, k: d.id, name: d.name, type: d.type });
    if (v.lance == null) {
      v.name = d.name; if (mine) v.equipage = mine.crew || [];
      if (!AIR.includes(d.sit) && d.sit !== "orbiting") { e.sit = "pre_launch"; continue; }   // posé sur ses attaches ou roulant : pas encore un vol
      v.lance = Math.min(x.ut, Math.max(v.ut0, d.launch)); e.launch = d.launch; e.sit = d.sit; e.body = d.body; v.contrats = (c.contrats || []).slice(0, 4);
      line(x, now, v, "decollage", "Décollage de " + v.name + (v.equipage.length ? ", à bord : " + v.equipage.join(", ") : ", sans équipage") + ".");
    } else if (old && old !== d.sit) {
      const near = x.lignes.filter(l => l.v === v.id).pop();
      if (d.sit === "orbiting") line(x, now, v, "orbite", d.name + " est en orbite autour " + of(d.body) + (mine ? ", entre " + km(mine.pe) + " et " + km(mine.ap) : "") + ".");
      else if (d.sit === "escaping") line(x, now, v, "evasion", d.name + " quitte l'attraction " + of(d.body) + ".");
      else if (DOWN.includes(d.sit) && !DOWN.includes(old) && !(near && near.k === "pose" && x.ut - near.ut < 60)) line(x, now, v, "pose", d.name + (d.sit === "splashed" ? " a amerri sur " : " s'est posé sur ") + body(d.body) + (mine && v.relu ? ", à " + nf(Math.abs(v.relu.vs)) + " m/s environ" : "") + ".");
      else if (AIR.includes(d.sit) && DOWN.includes(old) && !(near && near.k === "pose" && x.ut - near.ut < 30)) line(x, now, v, "decollage", d.name + " redécolle " + of(d.body) + ".");
    }
    if (old && e.body && d.body && e.body !== d.body) line(x, now, v, "astre", d.name + " entre dans l'attraction " + of(d.body) + ".");
    e.sit = d.sit; e.body = d.body;
    if (!mine || v.lance == null) continue;
    const r = v.relu, lost = r ? r.parts - mine.parts : 0;
    peak(v.haut, x.ut, mine.alt); peak(v.vite, x.ut, mine.speed);
    if (mine.air && mine.alt > mine.air && r && r.alt <= mine.air && !v.espace) { v.espace = x.ut; line(x, now, v, "espace", d.name + " passe la limite de l'espace, à " + km(mine.air) + "."); }
    if (r && r.stage != null && mine.stage != null && mine.stage < r.stage && old !== "pre_launch") line(x, now, v, "etage", lost > 0 ? "Séparation d'étage." : "Étage suivant mis en marche.");
    else if (lost > 0 && !DOWN.includes(d.sit)) line(x, now, v, "pieces", d.name + " compte " + lost + " pièce" + (lost > 1 ? "s" : "") + " de moins.");
    else if (lost > 0) line(x, now, v, "pieces", lost + " pièce" + (lost > 1 ? "s" : "") + " perdue" + (lost > 1 ? "s" : "") + " au sol.");
    if (mine.power != null) { if (mine.power < 0.1 && !v.faible) { v.faible = true; line(x, now, v, "alerte", "Électricité basse à bord de " + d.name + ", moins de 10 %."); } else if (mine.power > 0.3) delete v.faible; }
    for (const n of mine.crew || []) if (!v.equipage.includes(n)) v.equipage.push(n);
    v.relu = { ut: x.ut, alt: mine.alt, ground: mine.ground, vs: DOWN.includes(d.sit) && r ? r.vs : mine.vs, parts: mine.parts, stage: mine.stage };
  }
  // Un amarrage : le vaisseau piloté compte soudain plus de pièces, qu'il ait gardé son identité ou pris celle de l'autre.
  if (a) { const q = o.vessels.find(d => d.id === a.id); if (q && !fresh && !since && x.pilote && a.parts > x.pilote.parts) x.gain = { ut: x.ut, id: a.id, name: q.name }; x.pilote = { parts: a.parts }; } else delete x.pilote;
  // Une sortie de l'équipage : l'astronaute devient un engin à part.
  const outside = o.vessels.filter(d => d.type === "eva").map(d => d.name), before = x.dehors || [];
  if (!fresh && !since) for (const n of outside) if (!before.includes(n)) line(x, now, x.vols.find(v => v.equipage.includes(n) && !v.fin), "sortie", n + " sort du vaisseau.");
  x.dehors = outside;
  for (const { v, e } of open) if (!here.has(e)) missing(x, v, e, o, now, fresh);
  for (const v of x.vols) if (!v.fin && v.engins.every(e => e.fin)) { const m = v.engins[0].fin; v.fin = { ut: m.ut, how: m.how, why: m.why }; x.neuf = true; }
  x.vols = x.vols.filter(v => !(v.fin && v.lance == null));
  if (x.neuf || was !== o.scene || now - written > 15000) { compact(x); delete x.neuf; write(); }
  return since;
}
// Un engin a quitté les relevés : amarré, récupéré ou perdu ? On attend d'en être sûr.
function missing(x, v, e, o, now, fresh) {
  const calm = DOWN.includes(e.sit) || e.sit === "pre_launch", m = e.absent = e.absent || { ut: x.ut, n: 0, vol: o.scene === "flight" && !fresh, neuf: fresh }; m.n++;
  if (o.scene === "flight" && m.n < (calm ? 6 : 2)) return;
  const host = x.gain && Math.abs(x.gain.ut - m.ut) < 1.5 && x.gain.id !== e.k ? x.gain : null, end = (how, why, t) => { e.fin = { ut: m.ut, how, why: why || "" }; if (t) line(x, now, v, how === "perdu" ? "perte" : "fin", t); };
  if (v.lance == null) { x.sorties.push(v.ut0); return end("rentré"); }
  if (host && m.vol) return end("amarré", "à " + host.name, e.name + " s'est amarré à " + host.name + ".");
  if (m.neuf || !e.sit || (e.sit === "sub_orbital" && !m.vol)) return end("inconnu", "le journal n'a pas vu la fin", e.name + " n'est plus suivi. Le journal n'a pas vu ce qui lui est arrivé.");
  if (o.scene !== "flight" && DOWN.includes(e.sit)) return end("récupéré", "sur " + body(e.body), e.name + " a été récupéré sur " + body(e.body) + ".");
  const r = v.relu, why = r && v.engins[0] === e && x.ut - r.ut < 60 ? "dernier relevé à " + km(Math.max(0, r.ground)) + " du sol, " + (r.vs < -1 ? "en descente à " + nf(-r.vs) + " m/s" : r.vs > 1 ? "en montée à " + nf(r.vs) + " m/s" : "presque immobile") : "";
  if (m.vol || e.sit === "flying") return end("perdu", why, "Perte de " + e.name + (why ? " : " + why : "") + ".");
  end("fin", "hors service", e.name + " a été retiré du service.");
}
// Les vieux vols gardent leur fiche ; leurs lignes ne restent que pour les plus récents.
function compact(x) {
  const keep = new Set(x.vols.slice(-DETAIL).map(v => v.id)); x.vols.filter(v => !v.fin).forEach(v => keep.add(v.id));
  if (x.lignes.length > 300) x.lignes = x.lignes.filter((l, i) => l.v ? keep.has(l.v) : i > x.lignes.length - 300);
  for (const v of x.vols.slice(0, -DETAIL)) if (v.fin && v.haut.length > 1) { v.haut = v.haut.slice(-1); v.vite = v.vite.slice(-1); }
}
// Ce que la sauvegarde sait de plus : premières datées, compteur de fusées sorties, contrats finis.
function saved(game, d, now = Date.now()) {
  const s = (d && d.save) || {}; if (s.ut == null) return;
  const x = read(game), quiet = x.scene !== "flight";
  if (d.calendar) x.calendrier = d.calendar;
  if (x.ut == null || (now - (x.vu || 0) > 120000 && s.ut > x.ut)) x.ut = s.ut;
  if (!x.debut || x.debut.attend) x.debut = { ut: x.debut ? x.debut.ut : s.ut, at: now, id: x.debut ? null : s.launch_id == null ? null : s.launch_id, vierge: Array.isArray(s.firsts) && !s.firsts.some(f => f.what === "FirstLaunch" && f.ut <= (x.debut ? x.debut.ut : s.ut)) };
  if (x.debut.id == null && s.launch_id != null) x.debut.id = s.launch_id - x.sorties.length - x.vols.filter(v => v.vu && v.ut0 > x.debut.ut && v.lance != null).length;
  gap(x, s.launch_id, quiet);
  if (Array.isArray(s.firsts)) { const l = s.firsts.filter(f => FIRST[f.what] && f.ut <= x.ut + 1), n = JSON.stringify(l); if (n !== JSON.stringify(x.premieres)) { x.premieres = l; x.neuf = true; } }
  for (const e of d.ended || []) { const v = x.vols.filter(f => f.lance != null && (!f.fin || x.ut - f.fin.ut < 600)).sort((p, q) => q.lance - p.lance)[0]; line(x, now, v, e.ok ? "contrat" : "echec", (e.ok ? "Contrat rempli : « " : "Contrat manqué : « ") + e.title + " »."); }
  if (x.neuf || now - written > 60000) { delete x.neuf; write(); }
}

// ---- les fiches ----
const END = { "récupéré": "récupéré", perdu: "perdu", "amarré": "amarré", fin: "retiré du service", inconnu: "fin non observée" };
const WHERE = { orbiting: e => "en orbite autour " + of(e.body), landed: e => "posé sur " + body(e.body), splashed: e => "en mer sur " + body(e.body), escaping: e => "en route loin " + of(e.body), sub_orbital: () => "en vol suborbital", flying: () => "en vol", docked: () => "amarré" };
function sheet(x, v) {
  const e = v.engins[0], own = x.lignes.filter(l => l.v === v.id), first = x.premieres.filter(p => v.lance != null && p.ut >= v.lance - 2 && (!v.fin || p.ut <= v.fin.ut + 2) && (!p.vessel || v.engins.some(m => m.name === p.vessel) || p.vessel === v.name));
  return { id: v.id, numero: number(x, v), rang: label(x, v), nom: v.name, jour: v.lance == null ? "" : day(x, v.lance), at: v.vu ? v.at0 : null, equipage: v.equipage, objectifs: v.contrats, sommet: last(v.haut) ? km(last(v.haut)) : "", vitesse: last(v.vite) ? nf(last(v.vite)) + " m/s" : "",
    duree: v.fin && v.lance != null && v.fin.how !== "inconnu" ? span(v.fin.ut - v.lance) || nf((v.fin.ut - v.lance) / (x.calendrier || { day: 21600 }).day) + " jours" : "", etat: v.fin ? v.fin.how : v.lance == null ? "pas de tir" : "en cours", resultat: v.fin ? END[v.fin.how] + (v.fin.why && v.fin.how !== "fin" && v.fin.how !== "inconnu" ? (v.fin.how === "perdu" ? ", " : " ") + v.fin.why : "") : v.lance == null ? "au pas de tir" : (WHERE[e.sit] || (() => "en service"))(e),
    contrats: own.filter(l => l.k === "contrat" || l.k === "echec").map(l => l.t), premieres: first.map(p => FIRST[p.what](p.body)), autres: v.engins.slice(1).map(m => m.name + (m.fin ? ", " + END[m.fin.how] : "")),
    lignes: own.map(l => ({ t: l.t, at: l.at, k: l.k, met: v.lance == null ? null : Math.max(0, Math.round(l.ut - v.lance)) })) };
}
const say = f => "« " + f.nom + " », " + f.rang + (f.jour ? ", " + f.jour : "") + (f.at ? " (" + real(f.at) + ")" : "") + (f.equipage.length ? ", équipage " + f.equipage.join(", ") : f.at ? ", sans équipage" : "") + (f.objectifs.length ? ", contrats visés au départ : " + f.objectifs.join(" ; ") : "") + (f.sommet ? ", sommet relevé " + f.sommet : "") + (f.duree ? ", durée " + f.duree : "") + ", résultat : " + f.resultat + (f.contrats.length ? ". " + f.contrats.join(" ").replace(/\.$/, "") : "") + (f.premieres.length ? ". " + f.premieres.join(", ") : "");
function totals(x) {
  const l = flown(x), n = how => l.filter(v => v.fin && v.fin.how === how).length, top = k => l.filter(v => v[k].length).sort((a, b) => last(b[k]) - last(a[k]))[0], h = top("haut"), s = top("vite");
  const next = known(x) && !x.trou ? l.filter(v => v.vu).length + x.ajouts.reduce((t, a) => t + a.n, 0) : null;
  return { vols: next, suivis: l.filter(v => v.vu).length, recuperes: n("récupéré"), perdus: n("perdu"), service: l.filter(v => !v.fin).length, haut: h ? { v: km(last(h.haut)), nom: h.name, rang: label(x, h) } : null, vite: s ? { v: nf(last(s.vite)) + " m/s", nom: s.name, rang: label(x, s) } : null };
}
const firsts = x => x.premieres.map(p => { const v = x.vols.find(f => f.lance != null && p.ut >= f.lance - 2 && (!f.fin || p.ut <= f.fin.ut + 2) && (!p.vessel || p.vessel === f.name)); return { t: FIRST[p.what](p.body), jour: day(x, p.ut), nom: p.vessel || (v ? v.name : ""), rang: v ? label(x, v) : "", equipage: p.crew || [] }; });
function view(game) {
  const x = read(game), ask = !x.debut || x.debut.attend ? null : !known(x) ? { avant: true } : x.trou ? { n: x.trou.n } : null, a = x.ajouts.find(m => m.avant);
  return { ouvert: x.debut ? day(x, x.debut.ut) : "", demande: ask, avant: a ? a.n : null, bilan: totals(x), premieres: firsts(x).reverse(), lecons: x.lecons.slice().reverse(), vols: x.vols.slice().sort((p, q) => (q.lance == null ? Infinity : q.lance) - (p.lance == null ? Infinity : p.lance)).map(v => sheet(x, v)) };
}

// ---- ce que l'équipe en lit ----
const strip = t => String(t || "").replace(MARK, "").replace(/[ \t]{2,}/g, " ").trim();
function keep(game, text) {
  const x = read(game); if (x.ut == null || !flown(x).length) return; let n = 0;
  for (const [, t] of String(text || "").matchAll(MARK)) { const s = t.replace(/\s+/g, " ").trim().slice(0, 200); if (s && !x.lecons.some(l => l.t === s)) { x.lecons = x.lecons.concat({ ut: x.ut, at: Date.now(), t: s }).slice(-40); n++; } }
  if (n) write();
}
const any = game => read(game).vols.some(v => v.lance != null) || read(game).premieres.length > 0;
function inject(game, said, now = Date.now()) {
  const x = read(game); if (!x.debut) return "";
  const l = flown(x), b = totals(x), f = firsts(x), cur = l.filter(v => !v.fin && v.relu && now - x.vu < 60000 && x.scene === "flight" && x.ut - v.relu.ut < 30).pop(), pad = x.vols.find(v => v.lance == null && !v.fin), sheets = l.filter(v => v !== cur).map(v => sheet(x, v));
  const ago = at => { const m = Math.round((now - at) / 60000); return m < 1 ? "à l'instant" : m < 60 ? "il y a " + m + " min" : real(at); };
  if (!l.length && !f.length) return "\n\n[JOURNAL DES VOLS : " + (known(x) ? "aucune fusée n'a encore décollé. Il n'existe donc ni vol passé, ni rapport, ni anecdote de vol." : "ouvert " + day(x, x.debut.ut) + ", aucun décollage suivi depuis. Des vols ont pu avoir lieu avant : tu n'en connais ni le nombre ni le détail.") + (pad ? " Au pas de tir : « " + pad.name + " »." : "") + "]";
  return "\n\n[JOURNAL DES VOLS, tenu par le centre spatial. Bilan : " + (b.vols != null ? b.vols + " décollage(s) en tout, le prochain sera le vol nº " + (b.vols + 1) : b.suivis + " décollage(s) depuis l'ouverture du journal ; d'autres ont eu lieu sans lui, leur nombre n'est pas connu : ne donne aucun autre numéro que ceux écrits ici") + ", " + b.recuperes + " récupéré(s), " + b.perdus + " perdu(s), " + b.service + " en service." +
    (b.haut ? " Records du journal : " + b.haut.v + " d'altitude par « " + b.haut.nom + " »" + (b.vite ? ", " + b.vite.v + " par « " + b.vite.nom + " »" : "") + "." : "") +
    (f.length ? " Premières de l'entreprise : " + f.slice(0, 5).concat(useful(f.slice(5), said, p => p.t + " " + p.nom)).map(p => p.t + ", " + p.jour + (p.nom ? ", avec « " + p.nom + " »" : "") + (p.rang ? ", " + p.rang : "") + (p.equipage.length ? ", équipage " + p.equipage.join(", ") : "")).join(" | ") + "." : "") +
    (x.lecons.length ? " Leçons retenues : " + useful(x.lecons, said, t => t.t).map(t => t.t).join(" | ") + "." : "") +
    (sheets.length ? " Fiches, du plus ancien au plus récent" + (sheets.length > 5 ? " (les autres existent, non citées ici)" : "") + " : " + useful(sheets, said, s => s.nom + " " + s.rang + " " + s.equipage.join(" ") + " " + s.resultat).map(say).join(" | ") + "." : "") +
    (cur ? " VOL EN COURS : " + say(sheet(x, cur)) + "." : pad ? " Au pas de tir, pas encore parti : « " + pad.name + " »." : "") +
    (x.lignes.length ? " Dernières lignes : " + x.lignes.filter(t => t.k !== "contrat" && t.k !== "echec").slice(-LINES).map(t => ago(t.at) + ", " + t.t).join(" ") : "") +
    " Une anecdote de vol se tire d'ici, avec son nom, son numéro et son jour exacts ; glisses-en une quand le sujet s'y prête. Ce que le journal ne dit pas, tu ne le sais pas : ni cause, ni émotion à bord, ni détail ajoutés. " + (known(x) ? "" : "Un vol d'avant le journal n'existe pour toi que si le directeur le raconte. ") + "Un autre vol dont tu as parlé et qui n'est pas ici n'a pas eu lieu : ne l'évoque pas. Si une leçon se tire d'un vol écrit ici, termine par [leçon : une phrase], qu'il ne voit pas.]";
}
const summary = game => { const x = read(game), b = totals(x); return b.suivis + " décollage(s) suivi(s), " + b.recuperes + " récupéré(s), " + b.perdus + " perdu(s), " + x.annules + " annulé(s) par un retour en arrière, " + x.premieres.length + " première(s), numéros " + (known(x) && !x.trou ? "sûrs" : "à confirmer") + (x.vu ? ", dernier relevé il y a " + Math.round((Date.now() - x.vu) / 1000) + " s" : ", aucun relevé en direct"); };
module.exports = { observe, saved, tell, view, inject, any, keep, strip, forget, summary, number: (g, id) => number(read(g), read(g).vols.find(v => v.id === id)) };
