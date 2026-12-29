"use strict";
/*
 Ce qui vient de se passer en jeu (mise en orbite, contrat réussi…). Le pont ne l'annonce qu'une fois, et l'envoi
 suivant remplace son résumé : sans cette liste, l'équipe l'oublierait au bout de quelques secondes.
*/
const KEEP = 15 * 60 * 1000, MAX = 6;
const NEWS = /^(DIRECTEUR DE VOL — |CONTRAT VALIDÉ DANS KSP|ÉCHEC DE CONTRAT DANS KSP|COMPTE-RENDU DE L'INGÉNIEUR)/;
let list = [];
function add(summary, now = Date.now()) {
  const s = String(summary || ""); if (!NEWS.test(s)) return;
  // « DIRECTEUR DE VOL — événements  résumé habituel » : deux espaces séparent les deux.
  const text = s.replace(/^DIRECTEUR DE VOL — /, "").split("  ")[0].trim().slice(0, 400);
  if (text && !list.some(e => e.text === text && now - e.at < 60000)) list = list.concat({ at: now, text }).slice(-MAX);
}
function inject(now = Date.now()) {
  list = list.filter(e => now - e.at < KEEP);
  return list.length ? "\n\n[VIENT DE SE PASSER dans la partie, du plus ancien au plus récent : " + list.map(e => { const m = Math.round((now - e.at) / 60000); return (m ? "il y a " + m + " min" : "à l'instant") + ", " + e.text; }).join(" ") + " C'est réel : tu peux y réagir.]" : "";
}
module.exports = { add, inject, clear: () => { list = []; } };
