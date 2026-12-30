"use strict";
// Le découpage de la voix et l'oreille du micro, sans navigateur.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const win = {}; for (const f of ["tts", "micro"]) vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../../js", f + ".js"), "utf8"), { window: win, localStorage: { getItem: () => null }, Audio: function () {}, URL });
const speech = require("../speech"), voice = require("../voice");
const flat = t => t.replace(/\s+/g, " ").trim();

test("voix : la première phrase part seule, et rien ne se perd", () => {
  const P = t => win.DTK_TTS.pieces(t, false).map(o => o.text);
  for (const t of ["Bonjour.", "Oui ! Il vous reste 3.5 millions, M. Dupont. Le contrat finit demain. Je m'en occupe ?", "*sourit* Très bien. « On y va », disait-il. Et après… on verra", "mot ".repeat(700), "a".repeat(2500), "Une phrase assez longue pour partir seule. " + "Encore une phrase utile. ".repeat(60)]) {
    const l = P(flat(t)); assert.equal([...l].join("").replace(/\s/g, ""), t.replace(/\s/g, "")); assert.ok(l.every(p => p.length <= 1000));
  }
  assert.deepEqual([...P("Il vous reste encore vingt-cinq mille en fonds ce matin. C'est assez. On y va ?")], ["Il vous reste encore vingt-cinq mille en fonds ce matin.", "C'est assez. On y va ?"]);
  assert.equal(P("Je vous présente demain matin, si vous voulez bien, M. Dupont. Il est ingénieur.")[0], "Je vous présente demain matin, si vous voulez bien, M. Dupont.");
});
test("voix : la mise en scène est racontée, puis jouée dans la phrase qui suit", () => {
  const P = (t, on = true) => JSON.parse(JSON.stringify(win.DTK_TTS.pieces(t, on)));
  assert.deepEqual(P("*Sourit, un peu surprise.* Bonjour monsieur, je vais très bien, merci. Je m'appelle Noémie. *baisse la voix* Et vous ?"), [
    { text: "Sourit, un peu surprise.", recit: true }, { text: "*Sourit, un peu surprise.* Bonjour monsieur, je vais très bien, merci. Je m'appelle Noémie." },
    { text: "baisse la voix", recit: true }, { text: "*baisse la voix* Et vous ?", suite: true }]);
  assert.deepEqual(P("*Dimitri entre. Il pose son casque.* Bonjour ! *Il rit.* On y va."), [{ text: "Dimitri entre.", recit: true }, { text: "Il pose son casque.", recit: true }, { text: "*Dimitri entre. Il pose son casque.* Bonjour !" }, { text: "Il rit.", recit: true }, { text: "*Il rit.* On y va.", suite: true }]);
  for (const o of P("*Dimitri entre. Il pose son casque lentement sur la table.* Bonjour !", false)) assert.equal(speech.prepare(o.text).text, "Bonjour !");   // récit coupé : aucun geste lu comme une réplique
  assert.ok(P("*sourit* Oui.", false).every(o => !o.recit)); assert.ok(P("Ce n'est *pas* prêt.").every(o => !o.recit));
  assert.equal(speech.stage("Sourit, un peu surprise, les joues qui chauffent", true), "Elle sourit, un peu surprise, les joues qui chauffent.");
  assert.equal(speech.stage("se redresse", false), "Il se redresse.");
  for (const t of ["Un sourire discret.", "Noémie vient à votre rencontre.", "En riant.", "Elle rit."]) assert.equal(speech.stage(t, true), t);
});
test("voix : les symboles se disent, une lecture qui saute des mots se voit", () => {
  assert.equal(speech.prepare("Il faut un TWR > 1.2 et ≤ 80 % → on valide").text, "Il faut un rapport poussée-poids supérieur à 1,2 et au plus 80 pour cent, puis on valide");
  const t = "Le contrat finit demain soir, il manque un parachute, et je prépare la liste des pièces.";
  assert.equal(voice.fidelity(t, t), 1);
  assert.ok(voice.fidelity(t, "Le contrat finit demain soir, il manque un parachute.") < .85);
  assert.ok(voice.fidelity(t, "Bien sûr, avec plaisir, que puis-je faire pour vous aujourd'hui ?") < .6);
});
test("micro : un bruit constant devient du silence, une voix se détache", () => {
  const run = (levels, strict) => { const d = win.DTK_MICRO.detector(strict); let r, t = 0; for (const l of levels) r = d.feed(l, t += 40); return r; };
  const many = (n, v) => Array(n).fill(v);
  assert.equal(run(many(100, 2)).spoke, false);
  const talk = many(100, 2).concat(many(25, 15), many(12, 2)); assert.equal(run(talk).spoke, true); assert.ok(run(talk).quiet >= 400);
  const motor = many(100, 15).concat(many(25, 60), many(12, 15)); assert.ok(run(motor).quiet >= 400);
  assert.equal(run(many(100, 2).concat(many(120, 15))).spoke, false);   // un moteur qui s'allume
  assert.equal(run(many(100, 2).concat(many(4, 30), many(20, 2)), true).spoke, false);   // un claquement ne coupe pas la voix
  assert.equal(run(many(100, 2).concat(many(12, 30)), true).spoke, true);
});
test("micro : une phrase en suspens attend la suite", () => {
  const U = win.DTK_MICRO.unfinished;
  for (const t of ["Je voudrais que", "Il faut aussi,", "On prend le…", "Et puis donc."]) assert.equal(U(t), true, t);
  for (const t of ["Combien nous reste-t-il ?", "Oui.", "Lance la fusée", "Ouvre les finances."]) assert.equal(U(t), false, t);
});
