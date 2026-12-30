"use strict";
/*
 L'équipe travaille dans une vraie entreprise spatiale : pour elle, il n'y a ni jeu, ni partie, ni logiciel.
 Les consignes sont écrites avec ses mots. Ce qui vient du pont, du mod, du registre ou des vieilles conversations
 garde des mots techniques, utiles à l'écran et au rapport : rp() les traduit avant l'IA, et relit sa réplique après.
 Un problème reste un problème : on change les mots, jamais le sens. « HRP : » en tête d'un message sort de tout cela.
*/
const PIECE = "(?!\\s+(?:de |du |des |d['’]|haute|basse|sup[ée]rieure|inf[ée]rieure|centrale|avant|arri[èe]re|étroite|large|qui|que |où|la plus|la moins))";   // « la partie haute de la fusée »
const VRAIE = "(?:vraie |propre |nouvelle |ancienne )?", FIN = "(?![\\p{L}\\d_])", DEBUT = "(?<![\\p{L}\\d_])";
const w = (s, flags) => new RegExp(DEBUT + "(?:" + s + ")" + FIN, "giu" + (flags || ""));
const MONEY = "(?=\\s+(?:(?:un|une|des|les|le|la|du|de|cette|ces|ce)\\s+)?(?:fonds|budgets?|cr[ée]dits?|sommes?|argent|situation|avances?))";

// Du plus précis au plus général : la fin ramasse tout ce que le début n'a pas prévu.
const WORDS = [
  // l'argent : une seule monnaie, le dollar
  [/(\d)[ \u00a0\u202f]*(?:(?:en |de )?fonds(?![\p{L}])|√)/giu, "$1 $"], [/√[ \u00a0\u202f]*(\d[\d '’\u00a0\u202f]*(?:[.,]\d+)?)/g, (m, a) => a.trimEnd() + " $"], [/(?<![\p{L}])(fonds(?: :)?) (\d[\d'’\u00a0\u202f]*(?:[.,]\d+)?)(?![\d%])(?! ?\$)/giu, "$1 $2 $"],
  // les réponses du mod et du pont
  [/\bKSP est en pause parce que sa fenêtre n'est pas devant \([^)]*\)/g, "le centre spatial est à l'arrêt, plus rien n'y avance"],
  [/\bKSP ne répond pas(?: \(chargement en cours \?\))?/g, "le centre spatial ne répond pas"],
  [/\bKSP n'a pas confirmé( la manœuvre)?\. (?:À vérifier|Vérifie) dans le jeu/g, "Le centre spatial n'a pas confirmé$1. À vérifier sur place"],
  [/\bKSP a ouvert « ([^»]*) », ce n'est pas la partie choisie ici/g, "le centre spatial travaille en ce moment pour une autre entreprise, « $1 »"],
  [/\bKSP a ouvert une autre partie que celle de ce bureau/g, "le centre spatial travaille en ce moment pour une autre entreprise"],
  [/ce bureau n'est relié à aucune sauvegarde KSP/g, "ce bureau n'est relié à aucun centre spatial"],
  [/je ne peux pas vérifier quelle sauvegarde est ouverte dans KSP/g, "je ne peux pas vérifier à quel centre spatial je suis reliée"],
  [/deux sauvegardes portent le même nom interne : [^.]*/g, "deux centres spatiaux portent le même nom, la liaison doit être refaite"],
  [/une autre sauvegarde est ouverte dans KSP/g, "le centre spatial travaille en ce moment pour une autre entreprise"],
  [/(?:tu as|le directeur a) changé de partie(?: depuis la proposition)?/g, "le bureau est passé à une autre entreprise entre-temps"],
  [/aucune partie (?:chargée|ouverte)/g, "aucune activité au centre spatial"],
  [/[Cc]ette partie n'a pas de ([\p{L}]+) \(il faut le mode Carrière\)/gu, "L'entreprise ne tient pas de compte de $1"],
  [/ \(pas en mode Carrière\)/g, ""],
  [/[Ll]e lien avec KSP n'est pas démarré(?: \(relance DTK\))?/g, "la liaison avec le centre spatial est coupée"],
  [/[Ll]e lien avec KSP/g, "la liaison avec le centre spatial"],
  [/mod KSP non détecté/g, "plus de liaison avec le centre spatial"],
  [/(?:serveur kRPC injoignable dans KSP|connexion kRPC échouée)(?: ?:? ?\([^)]*\)| : [^.]*)?/g, "la télémétrie ne répond pas"],
  [/le mod kRPC (?:de|installé dans) KSP [^.]*/g, "l'équipement de télémétrie n'est pas à jour"],
  [/module python 'krpc' non installé \([^)]*\)/g, "l'équipement de télémétrie n'est pas installé"],
  [/[Ll]e jeu n'a pas répondu à la lecture du vaisseau \([^)]*\)/g, "Le vaisseau n'a pas répondu"],
  [/Aucune donnée KSP pour l'instant \([^)]*\)/g, "Aucun relevé du centre spatial pour l'instant"],
  [/Contrats lus la dernière fois que KSP était ouvert/g, "Contrats relevés à la dernière liaison"],
  [/CONTRAT VALIDÉ DANS KSP/g, "CONTRAT REMPLI"], [/ÉCHEC DE CONTRAT DANS KSP/g, "CONTRAT MANQUÉ"],
  [/appliqué dans KSP/g, "inscrit au compte de l'entreprise"],
  [/réservoirs reliés ou mod\)/g, "réservoirs reliés ou pièce modifiée)"],
  [/la carte de KSP/g, "la carte de vol"], [/hangar de KSP/g, "hangar"], [/[Tt]emps accéléré/g, "attente abrégée"],
  [/[Mm]issions? DTK/g, m => (/s DTK$/.test(m) ? "demandes d'investisseurs" : "demande d'investisseurs")],
  [/[Cc]ontrats? (?:du|de base du) jeu/g, m => (/^.ontrats/.test(m) ? "contrats" : "contrat") + " du programme principal"],
  [w("contrats de (?:la |votre )?carrière(?: ksp)?"), "contrats du programme principal"], [/carrière KSP/g, "programme principal"],
  // la partie
  [/la partie choisie(?: ici)?/g, "la nôtre"],
  [w("(?:les )?données (?:de|sur) (?:la|cette|notre|votre|sa) " + VRAIE + "partie" + PIECE), "nos relevés"],
  [w("dans (?:une|l['’]) ?autre partie"), "dans une autre entreprise"], [w("(?:une|l['’]) ?autre partie" + PIECE), "une autre entreprise"],
  [w("(notre|votre|sa|ta) " + VRAIE + "partie(?: ksp| kerbal space program)?" + PIECE), (m, a) => ({ sa: "son", ta: "ton" }[a.toLowerCase()] || a) + " entreprise"],
  [w("(dans|de|pour|sur|à) (?:la|cette) " + VRAIE + "partie" + PIECE), "$1 l'entreprise"],
  [w("la " + VRAIE + "partie(?= ksp| kerbal| en cours| actuelle|\\s*[.,;:!?)»]|\\s*$)"), "l'entreprise"], [w("cette partie(?= n['’]a pas)"), "l'entreprise"], [w("nouvelle partie"), "nouvelle entreprise"],
  // la recherche
  [w("(?:dans )?l['’]arbre (?:de recherche|technologique|des technologies)(?: du jeu| de ksp| dans ksp)?"), "auprès de notre bureau de recherche"],
  [w("(?:se )?débloquer?" + MONEY), m => m.replace(/é/g, "\u0001")], [w("débloqu[ée]e?s?" + "(?=\\s+(?:par la banque|en caisse))"), m => m.replace(/é/g, "\u0001")],
  [w("débloqu(?:é|e(?=e))(e?s?)"), (m, a) => "homologué" + a], [w("débloquez"), "faites homologuer"], [w("débloquer"), "faire homologuer"], [w("débloque(?:nt)?"), m => /nt$/.test(m) ? "font homologuer" : "fait homologuer"], [w("déblocages?"), "homologation"],
  // la technique
  [w("les sauvegardes|des sauvegardes|sauvegardes"), m => m.replace(/sauvegardes/i, "copies des registres")], [w("sauvegarde"), "copie des registres"],
  [w("mod dtk|mod ksp"), "liaison avec le centre spatial"], [w("(?:du) mod"), "de la liaison"], [w("(?:le|ce) mod"), "la liaison"], [w("un mod"), "un équipement"], [w("mods"), "équipements"], [w("mod"), "liaison"],
  [w("liaison krpc"), "télémétrie"], [w("krpc"), "télémétrie"], [w("ckan"), "la maintenance"], [/\s*\(RSS\)/g, ""], [w("rss|real solar system"), "l'échelle réelle"],
  [w("(?:du|de ce) joueur"), "du directeur"], [w("(?:au) joueur"), "au directeur"], [w("joueurs?"), "directeur"],
  [w("(?:un|une) kerbal(?! [A-Z0-9])"), "un astronaute"], [w("kerbals"), "astronautes"],
  // le jeu, sous tous ses noms ; « des vies sont en jeu » n'en est pas un
  [w("(lire|voir|vérifi\\p{L}+|regard\\p{L}+|allez|directement|faire|construi\\p{L}+|lanc\\p{L}+) en jeu"), "$1 sur place"], [w("voyez en jeu"), "voyez sur place"],
  [w("(?:(?:re)?lanc|(?:r[ée]|r)?ouvr)(e[rz]?|ir) (?:le jeu|ksp)"), (m, a) => "rétabli" + ({ e: "s", ez: "ssez" }[a] || "r") + " la liaison avec le centre spatial"],
  [w("(?:dans|sur) (?:le |votre |ton )?(?:jeu|ksp|kerbal space program)"), "au centre spatial"], [w("à (?:ksp|kerbal space program)|au jeu"), "au centre spatial"],
  [w("(?:du|de) (?:jeu|ksp|kerbal space program)(?: de base)?"), "du centre spatial"], [w("(?<!en )(?:le |ce )?(?:jeu(?! de )|ksp|kerbal space program)(?: de base)?"), "le centre spatial"]
];
const cap = (to, from, at, all) => (/^\p{Lu}[\p{Ll}'’]/u.test(from) || (at === 0 || /[.!?…]\s+$/.test(all.slice(Math.max(0, at - 3), at))) && /^\p{Lu}/u.test(from)) ? to.charAt(0).toUpperCase() + to.slice(1) : to;
function rp(text) {
  let t = String(text == null ? "" : text);
  for (const [re, to] of WORDS) t = t.replace(re, (...a) => {
    const n = a.findIndex(x => typeof x === "number"), m = a[0];
    return cap(typeof to === "function" ? to(...a) : to.replace(/\$(\d)/g, (_, k) => (+k < n && a[+k]) || ""), m, a[n], a[n + 1]);
  });
  return t.replace(/\u0001/g, "é");
}
// « HRP : », dit ou écrit : le directeur parle de l'application elle-même.
const isOut = text => /^\s*(?:h\.?\s*r\.?\s*p\b|hors[- ](?:rp|r[ôo]le|jeu)\b)/i.test(String(text || ""));
const out = state => "\n\n[HORS RÔLE : ce message commence par « HRP ». Cette fois seulement, quitte ton personnage et réponds en deux ou trois phrases, sans mise en scène, comme l'application DTK Enterprise parle à son joueur : elle est reliée à sa partie de Kerbal Space Program (KSP). « L'entreprise » est sa partie, « homologué » veut dire débloqué dans l'arbre de recherche, « le centre spatial » est le jeu. État technique : " + state + ".]";
// La conversation que l'IA relit : les paroles du directeur restent les siennes, le reste suit la règle.
const read = m => typeof m.content !== "string" ? m : Object.assign({}, m, { content: m.role === "assistant" ? rp(m.content) : m.content.split("\n").map((l, i, a) => a[0].startsWith("[") || (/^[^\s:]{1,40} : /.test(l) && !l.startsWith("Directeur : ")) ? rp(l) : l).join("\n") });
module.exports = { rp, isOut, out, read };
