"use strict";
// Mémoire de l'univers, liens, histoires et deuil, sans serveur.
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path");
process.env.DTK_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "dtk-"));
const u = require("../univers"), { rp } = require("../immersion");
const people = [["noemie", "Natacha Roy"], ["helene", "Hélène Vasseur"], ["dimitri", "Dimitri Rohan"]].map(([id, name]) => ({ id, name }));
const c = (me, more) => Object.assign({ me, here: [me], people, said: "", start: true }, more), say = (g, me, t, more) => u.keep(g, c(me, more), t);
test("un fait est su de tous, un secret de ceux qui étaient là, et rien ne se voit", () => {
  say("a", "noemie", "Va pour le bar. [fait : un bar, Le Zénith, ouvre au rez-de-chaussée] [secret : Natacha doit de l'argent à son frère]");
  assert.match(u.inject("a", c("dimitri")), /Le Zénith/); assert.doesNotMatch(u.inject("a", c("dimitri")), /son frère/); assert.match(u.inject("a", c("noemie")), /son frère \(secret, partagé avec le directeur seul\)/);
  assert.equal(u.strip("Bien. [fait : x] [lien : directeur, +, y] [histoire finie : z]"), "Bien."); assert.doesNotMatch(u.inject("b", c("dimitri")), /Zénith/);
  for (let i = 0; i < 40; i++) say("a", "helene", "[fait : détail numéro " + i + "]");
  assert.doesNotMatch(u.inject("a", c("dimitri")), /Zénith/); assert.match(u.inject("a", c("dimitri", { said: "On va au Zénith ?" })), /Zénith/); assert.equal(u.view("a").faits.length, 42);
});
test("les liens évoluent selon ses actes et font sa réputation", () => {
  for (let i = 0; i < 3; i++) say("l", "helene", "[lien : directeur, -, il a crié sur elle]"); say("l", "helene", "[lien : Dimitri, +, il l'a défendue]");
  assert.match(u.inject("l", c("helene")), /le directeur, rupture \(il a crié sur elle\) ; Dimitri, plutôt bien/); assert.match(u.inject("l", c("dimitri")), /craint et contesté/); assert.doesNotMatch(u.inject("l", c("dimitri")), /crié/);
});
test("une histoire attend le calme, avance, se termine et laisse une trace ; un mot la coupe", () => {
  const begun = more => /HISTOIRE EN COURS/.test(u.inject("h", c("helene", more)));
  u.mood("h", "calme"); for (let i = 0; i < 30; i++) say("h", "helene", "Bien."); assert.ok(!begun());
  u.mood("h", "vivante"); for (let i = 0; i < 9; i++) say("h", "helene", "Bien."); assert.ok(!begun()); say("h", "helene", "Bien.");
  assert.ok(!begun({ busy: true }) && !begun({ start: false })); assert.ok(begun()); assert.ok(!begun({ busy: true }), "suspendue pendant un vol");
  say("h", "helene", "[histoire : elle hésite à partir]"); assert.match(u.inject("h", c("helene")), /Jusqu'ici : elle hésite/); assert.equal(u.view("h").histoire.ou, "elle hésite à partir");
  say("h", "helene", "[histoire finie : elle reste, augmentée]"); assert.ok(!begun()); assert.match(u.inject("h", c("helene")), /elle reste, augmentée/);
  u.mood("h", "explosive"); for (let i = 0; i < 4; i++) say("h", "helene", "Bien."); assert.ok(begun()); assert.ok(!u.cuts("h", "Coupe le moteur")); assert.ok(u.cuts("h", "Laisse tomber cette histoire")); assert.ok(!begun());
});
test("le passé du directeur est connu de tous, séparé de la caisse, propre à l'entreprise", () => {
  u.tell("p", "J'ai vendu des glaces [secret : x] pendant dix ans."); for (const who of ["noemie", "dimitri"]) assert.match(u.inject("p", c(who)), /vendu des glaces secret : x pendant.*PAS la caisse/);
  assert.equal(u.view("p").faits.length, 0); assert.doesNotMatch(u.inject("q", c("noemie")), /glaces/); u.tell("p", ""); assert.doesNotMatch(u.inject("p", c("noemie")), /LE DIRECTEUR/);
});
test("deuil : seulement une perte nouvelle, vue dans les relevés, et effacée si l'équipage revient", () => {
  const crew = (...d) => ["Jeb", "Val"].map(name => ({ name, state: d.includes(name) ? "Dead" : "Available" })), t = (...d) => u.inject("d", c("noemie", { crew: crew(...d) }));
  assert.doesNotMatch(t("Jeb"), /DEUIL/); assert.match(t("Jeb", "Val"), /DEUIL : Val est mort/); assert.doesNotMatch(t("Jeb"), /DEUIL/);
});
test("chaque départ d'histoire garde les mots de l'équipe", () => { for (const s of u.SEEDS) assert.equal(rp(s.t + ". " + s.s), s.t + ". " + s.s); });
