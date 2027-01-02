"use strict";
// Le journal des vols, avec des relevés écrits comme ceux de ksp-bridge/vols.py. Aucun KSP ici.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path");
process.env.DTK_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
const j = require("../journal"), { rp } = require("../immersion");
const T0 = Date.now() - 3600000;
// Un faux centre spatial : l'heure avance, les vaisseaux changent, chaque appel envoie un relevé.
function sim(game, session = "s1") {
  const w = { game, session, ut: 1000, scene: "flight", l: [], act: null, contrats: [] };
  w.send = () => j.observe(game, { session: w.session, scene: w.scene, ut: w.ut, vessels: w.l.map(v => ({ id: v.id, name: v.name, type: v.type || "ship", sit: v.sit, body: v.body || "Kerbin", met: v.t0 == null ? 0 : w.ut - v.t0, launch: v.t0 == null ? w.ut : v.t0 })),
    active: w.act ? Object.assign({ id: w.act.id, alt: 70, ground: 5, speed: 0, vs: 0, ap: 0, pe: 0, air: 70000, parts: 10, stage: 3, crew: ["Jebediah Kerman"], power: 1 }, w.act.d) : null }, { contrats: w.contrats }, T0 + w.ut * 1000);
  w.at = (ut, sit, d) => { w.ut = ut; if (sit) { if (w.act.t0 == null && sit !== "pre_launch") w.act.t0 = ut - 0.5; w.act.sit = sit; } Object.assign(w.act.d, d); return w.send(); };
  w.pad = (id, name, ut) => { w.scene = "flight"; w.ut = ut; w.act = { id, name, sit: "pre_launch", d: {} }; w.l = w.l.filter(v => v.sit !== "pre_launch").concat(w.act); return w.send(); };
  w.leave = ut => { w.scene = "space_center"; w.l = w.l.filter(v => v !== w.act); w.act = null; w.ut = ut; w.send(); w.ut += 3; w.send(); };
  w.crash = ut => { w.l = w.l.filter(v => v !== w.act); w.act = null; w.ut = ut; w.send(); w.ut++; w.send(); };
  return w;
}
const save = (game, ut, launch_id, firsts = [], more) => j.saved(game, Object.assign({ save: { ut, launch_id, firsts }, calendar: { day: 21600, year: 426 } }, more), T0 + ut * 1000);
const said = (g, t) => j.inject(g, t || "", T0 + 1e7), texts = g => j.view(g).vols.flatMap(v => v.lignes.map(l => l.t));

test("un vol complet : numéro, étapes, sommet, équipage, contrat, première datée par KSP", () => {
  save("a", 900, 1); assert.match(said("a"), /aucune fusée n'a encore décollé/);
  const w = sim("a"); w.contrats = ["Atteindre 5 km"]; w.pad(1, "Puce 1", 1000); w.at(1010, "flying", { alt: 200, speed: 80, vs: 80 });
  w.at(1020, null, { alt: 5000, stage: 2, parts: 7 }); w.at(1060, "sub_orbital", { alt: 71000, speed: 900 }); w.at(1090, null, { alt: 82000 }); w.at(1300, "flying", { alt: 900, vs: -6 }); w.at(1400, "landed", { alt: 70, speed: 0, vs: 0 });
  w.leave(1420); save("a", 1425, 2, [{ what: "FirstLaunch", body: "", ut: 1010, vessel: "", crew: [] }, { what: "ReachedSpace", body: "", ut: 1060, vessel: "Puce 1", crew: ["Jebediah Kerman"] }], { ended: [{ title: "Atteindre 5 km", ok: true }] });
  const v = j.view("a").vols[0]; assert.deepEqual([v.numero, v.nom, v.resultat, v.sommet, v.jour, v.equipage[0], v.objectifs[0]], [1, "Puce 1", "récupéré sur Kerbin", "82 km", "jour 1", "Jebediah Kerman", "Atteindre 5 km"]);
  assert.deepEqual(v.lignes.map(l => l.t), ["Décollage de Puce 1, à bord : Jebediah Kerman.", "Séparation d'étage.", "Puce 1 passe la limite de l'espace, à 70 km.", "Puce 1 s'est posé sur Kerbin, à 6 m/s environ.", "Puce 1 a été récupéré sur Kerbin.", "Contrat rempli : « Atteindre 5 km »."]);
  assert.deepEqual(v.premieres, ["Premier décollage", "Première arrivée dans l'espace"]);
  const t = said("a"); assert.match(t, /le prochain sera le vol nº 2/); assert.match(t, /« Puce 1 », vol nº 1, jour 1/); assert.equal(rp(t), t, "aucun mot du jeu dans ce que lit l'équipe");
});
test("un vol annulé n'a jamais existé : retour au pas de tir, puis au hangar", () => {
  save("b", 900, 1); const w = sim("b"); w.pad(1, "Raté", 1000); w.at(1010, "flying", { alt: 300 }); w.at(1020, null, { alt: 900, vs: -90, ground: 400 }); w.crash(1022);
  assert.equal(j.view("b").vols[0].etat, "perdu"); assert.match(j.view("b").vols[0].resultat, /400 m du sol, en descente à 90 m\/s/);
  // Retour au lancement : même fusée, l'heure recule. Une seule lecture ne suffit pas à effacer.
  w.act = { id: 1, name: "Raté", sit: "pre_launch", d: {} }; w.l = [w.act]; w.ut = 1001; assert.equal(w.send(), 0); assert.equal(j.view("b").bilan.perdus, 1);
  w.ut = 1002; assert.ok(w.send() > 0); assert.equal(j.view("b").bilan.suivis, 0); assert.doesNotMatch(said("b"), /Décollage|perdu\(s\), 1/);
  w.at(1015, "flying", { alt: 200 }); assert.equal(j.view("b").vols.length, 1); assert.equal(j.view("b").vols[0].numero, 1);
  // Retour au hangar : la fusée elle-même disparaît.
  w.scene = "editor_vab"; w.l = []; w.act = null; w.ut = 950; w.send(); w.ut = 951; w.send(); assert.equal(j.view("b").vols.length, 0);
  assert.ok(fs.existsSync(path.join(process.env.DTK_DATA_DIR, "vols.json.avant"))); assert.match(j.summary("b"), /2 annulé/);
});
test("une sauvegarde rechargée en plein vol reprend ce vol à ce point, avec le bon sommet", () => {
  save("c", 900, 1); const w = sim("c"); w.pad(1, "Aube", 1000); w.at(1010, "flying", { alt: 1000 }); for (let i = 0; i < 60; i++) w.at(1011 + i, i < 40 ? "flying" : "sub_orbital", { alt: 1000 + i * 1500 });
  w.at(1100, "orbiting", { alt: 120000, ap: 125000, pe: 80000 }); w.at(1200, null, { alt: 125000 }); assert.match(texts("c").join(" "), /en orbite autour de Kerbin, entre 80 km et 125 km/);
  w.act.sit = "sub_orbital"; w.act.d.alt = 60000; w.ut = 1050; w.send(); w.ut = 1051; w.send();
  const v = j.view("c").vols[0]; assert.equal(v.etat, "en cours"); assert.equal(v.sommet, "60 km"); assert.doesNotMatch(texts("c").join(" "), /orbite autour/); assert.equal(v.numero, 1);
});
test("une carrière déjà commencée n'a pas de numéro avant la réponse du joueur ; un vol manqué se voit", () => {
  const old = [{ what: "FirstLaunch", body: "", ut: 50, vessel: "", crew: [] }]; save("d", 900, 6, old); const w = sim("d");
  w.l = [{ id: 9, name: "Vieux satellite", type: "probe", sit: "orbiting", t0: 300 }]; w.send();
  w.pad(1, "Neuf", 1000); w.at(1010, "flying", { alt: 200 }); w.at(1100, "landed"); w.leave(1110); save("d", 1115, 7, old);
  const by = n => j.view("d").vols.find(v => v.nom === n); assert.equal(by("Neuf").numero, null); assert.match(said("d"), /leur nombre n'est pas connu/); assert.doesNotMatch(said("d"), /vol nº \d/); assert.deepEqual(j.view("d").demande, { avant: true });
  assert.ok(!j.tell("d", -1)); assert.ok(j.tell("d", 4)); assert.equal(by("Neuf").numero, 5); assert.equal(by("Vieux satellite").numero, null); assert.equal(j.view("d").demande, null);
  // KSP a sorti deux fusées pendant que DTK était fermé.
  save("d", 2000, 9, old); w.pad(3, "Suivant", 3000); w.at(3010, "flying", { alt: 200 }); assert.equal(by("Neuf").numero, 5); assert.equal(by("Suivant").numero, null); assert.deepEqual(j.view("d").demande, { n: 2 });
  save("d", 3011, 10, old); assert.deepEqual(j.view("d").demande, { n: 2 }); j.tell("d", 1); assert.equal(by("Suivant").numero, 7); assert.equal(j.view("d").demande, null);
});
test("deux fusées du même nom, un amarrage, un engin détaché, une nouvelle liaison", () => {
  save("e", 900, 1); const w = sim("e"); w.pad(1, "Navette", 1000); w.at(1010, "flying"); w.at(1100, "orbiting", { ap: 90000, pe: 80000 });
  const first = w.act; w.l.push({ id: 5, name: "Relais", type: "relay", sit: "orbiting", t0: first.t0 }); w.at(1110, null, { parts: 6 });
  w.pad(2, "Navette", 2000); w.at(2010, "flying"); w.at(2100, "orbiting", { ap: 90000, pe: 80000 }); w.l = w.l.filter(v => v !== first); w.at(2200, null, { parts: 16 }); w.at(2201);
  const v = j.view("e").vols; assert.deepEqual(v.map(x => x.numero), [2, 1]); assert.match(texts("e").join(" "), /Relais se sépare de Navette/); assert.match(texts("e").join(" "), /Navette s'est amarré à Navette/);
  // KSP relancé : les identifiants repartent de un, rien ne doit être compté deux fois.
  w.session = "s2"; w.scene = "space_center"; w.act.id = 1; w.act = null; w.l.forEach((x, i) => { x.id = i + 1; }); w.ut = 2300; w.send(); w.ut = 2303; w.send(); w.ut = 2306; w.send();
  assert.equal(j.view("e").vols.length, 2); assert.equal(j.view("e").bilan.service, 2);
});
test("une sortie au pas de tir sans décollage n'est pas un vol ; une leçon se garde et s'oublie avec le vol", () => {
  save("f", 900, 1); const w = sim("f"); w.pad(1, "Hésitation", 1000); w.leave(1010); assert.equal(j.view("f").vols.length, 0); assert.match(said("f"), /aucune fusée/);
  j.keep("f", "[leçon : trop tôt]"); assert.equal(j.view("f").lecons.length, 0);
  w.pad(2, "Vraie", 1500); w.at(1510, "flying", { alt: 300 }); assert.equal(j.view("f").vols[0].numero, 1); save("f", 1520, 3); assert.equal(j.view("f").demande, null);
  j.keep("f", "Bien. [leçon : ouvrir le parachute plus haut]"); assert.equal(j.strip("Bien. [leçon : ouvrir le parachute plus haut]"), "Bien."); assert.match(said("f"), /Leçons retenues : ouvrir le parachute/);
  w.scene = "space_center"; w.l = []; w.act = null; w.ut = 1400; w.send(); w.ut = 1401; w.send(); assert.equal(j.view("f").lecons.length, 0);
});
