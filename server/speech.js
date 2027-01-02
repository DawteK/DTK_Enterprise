"use strict";
/*
 Du texte écrit au texte DIT. Les gestes entre *astérisques* deviennent une indication de jeu pour la voix ;
 la page demande aussi leur récit à part (stage), à la troisième personne. Unités, sigles et nombres sont écrits comme on les prononce.
*/
const VERB = /^(se |s'|me |m')?(sourit|rit|soupire|rougit|hésite|toussote|acquiesce|grimace|réfléchit|souris|ris|soupire|rougis|sourire|rire|soupir|silence|pause)$/i;
function split(text) {
  const cues = [];
  const said = String(text || "").replace(/\*\*/g, "").replace(/\*([^*\n]+)\*/g, (all, g, at, src) => {
    const before = src.slice(0, at).replace(/\*[^*\n]+\*/g, "").trim();
    // « ce n'est *pas* prêt » : un mot appuyé au milieu d'une phrase se dit. Le retirer changerait le sens.
    if (before && !/[.!?…:;,»)–—-]$/.test(before) && g.trim().split(/\s+/).length <= 3 && !VERB.test(g.trim())) return g;
    cues.push(g.trim()); return " ";
  }).replace(/\*/g, "");
  return { said, cues };
}
const UNITS = [[/m\/s²|m\/s2/, "mètres par seconde carrée"], [/m\/s/, "mètres par seconde"], [/km\/h/, "kilomètres heure"], [/km\/s/, "kilomètres par seconde"], [/kN/, "kilonewtons"], [/km/, "kilomètres"], [/kg/, "kilos"], [/m/, "mètres"], [/t/, "tonnes"], [/s/, "secondes"], [/min/, "minutes"], [/°/, "degrés"]];
function oral(t) {
  let s = " " + t + " ";
  s = s.replace(/(\d)[\s\u00a0\u202f'’](?=\d{3}(?!\d))/g, "$1");                       // 25’000 et 25 000 : un seul nombre
  s = s.replace(/[√$]\s*(\d+(?:[.,]\d+)?)/g, "$1 dollars").replace(/(\d)\s*[√$]/g, "$1 dollars").replace(/[√$]/g, "dollars");
  s = s.replace(/(\d)\.(\d)/g, "$1,$2");
  s = s.replace(/\bT\s*\+\s*(?=\d)/g, "T plus ").replace(/\bT\s*[-−–]\s*(?=\d)/g, "T moins ");
  for (const [u, w] of UNITS) s = s.replace(new RegExp("(\\d)[\\s\\u00a0\\u202f]*" + u.source + "(?![\\p{L}\\d/²])", "gu"), "$1 " + w);
  s = s.replace(/(^|[^\p{L}])m\/s(?![\p{L}²])/gu, "$1mètres par seconde").replace(/(^|[^\p{L}])kN(?!\p{L})/gu, "$1kilonewtons");
  s = s.replace(/(Δ|delta)[\s-]?v(?!\p{L})/giu, "delta V").replace(/(^|[^\p{L}])dV(?!\p{L})/gu, "$1delta V");
  s = s.replace(/\bTWR\b/g, "rapport poussée-poids").replace(/\bIsp\b/gi, "impulsion spécifique").replace(/\bgo\s*\/\s*no[\s-]?go\b/gi, "go, no go").replace(/\bno-go\b/gi, "no go");
  s = s.replace(/\b([A-Z]{2,3})-([A-Z]{0,2})(\d+)\b/g, (m, a, b, n) => (a + b).split("").join(" ") + " " + n);   // LV-T45, RT-5
  s = s.replace(/\s*(?:≤|<=)\s*/g, " au plus ").replace(/\s*(?:≥|>=)\s*/g, " au moins ").replace(/\s*<\s*(?=\d)/g, " inférieur à ").replace(/\s*>\s*(?=\d)/g, " supérieur à ").replace(/\s*[→➜]\s*/g, ", puis ").replace(/\s=\s/g, " égale ").replace(/\s&\s/g, " et ").replace(/(\d)\s*%/g, "$1 pour cent");
  s = s.replace(/[≈~]\s*(?=\d)/g, "environ ").replace(/[×x]\s?(?=\d)/g, "fois ").replace(/(^|\s)[-−](?=\d)/g, "$1moins ").replace(/(^|\s)\+\s?(?=\d)/g, "$1plus ");
  s = s.replace(/^\s*[-•–]\s+/gm, "").replace(/\s+[—–]\s+/g, ", ").replace(/\s*\(([^)]*)\)/g, ", $1,").replace(/[\p{Extended_Pictographic}\u200d\ufe0f#_`]/gu, "").replace(/\.{3}/g, "…");
  return s.replace(/\s+/g, " ").replace(/\s+([,.…])/g, "$1").replace(/,\s*([,.!?;:])/g, "$1").trim();
}
const prepare = text => { const { said, cues } = split(text); return { text: oral(said), cues }; };

// Noms propres de KSP : la consigne ne part que si le mot est dans la réplique.
const NAMES = [["Mun", "moune"], ["Kerbin", "keur-bine"], ["Minmus", "mine-musse"], ["Kerman", "keur-mane"], ["Kerbals?", "keur-bal"], ["Jebediah", "djé-bé-daï-a"], ["MechJeb", "mèk-djèb"], ["delta V", "delta vé"]];
const BASE = "Français de France, comme une vraie personne qui parle à quelqu'un dans la même pièce, jamais comme une lecture. Varie l'intonation, le rythme et l'intensité selon le sens : appuie le mot qui compte, laisse retomber la fin d'une affirmation, fais monter une vraie question, prends une très courte pause avant l'information importante. Fais entendre l'émotion de la phrase (sourire, fierté, inquiétude, agacement) sans surjouer. Prononce chaque mot jusqu'au bout, avec les liaisons naturelles de la langue parlée. Dis un nombre et son unité d'un seul trait. Débit de conversation, ni lent ni précipité. ";
// Le jeu de chacun suit sa fiche du personnel : mêmes voix, caractère audible.
const STYLE = {
  noemie: "Secrétaire de direction : accueillante et posée, un sourire discret dans la voix, très professionnelle.",
  helene: "Directrice technique : calme chirurgical, franche, assurance tranquille ; quand elle dit non, c'est net et sans dureté.",
  dimitri: "Chef propulsion : voix grave et chaude, volcanique, le rire facile ; il s'emballe dès qu'on parle moteurs, puis redevient précis.",
  rafael: "Chef récupération : énergie contenue, franc et direct, un peu nerveux ; l'enthousiasme monte quand tout revient entier.",
  clara: "Cheffe structures : précise et mesurée, pèse ses mots, une pointe d'ironie sèche devant un raccourci.",
  lea: "Directrice financière : nette et vive, à l'aise avec les chiffres, qu'elle détache clairement ; franche sans être froide.",
  sofia: "Directrice des lancements : calme et carrée, voix qui ne presse jamais, autorité de quelqu'un qui a tout vu.",
  yara: "Dynamique de vol : vive, esprit rapide, phrases qui filent ; un plaisir audible devant une belle trajectoire.",
  soren: "Chef satellites : rêveur et doux, un peu lent, émerveillement sincère quand il parle de ses engins.",
  priya: "Cheffe réseau sol : imperturbable, voix égale et claire comme sur une boucle radio, humour pince-sans-rire.",
  ingrid: "Qualité et sécurité : ferme et posée, chaque mot compte ; plus grave quand un équipage est en jeu.",
  amara: "Contrôle de mission : autorité tranquille, voix chaude que tout le monde suit, phrases courtes et sûres.",
  marco: "Sécurité informatique : jeune, décontracté, direct, parle peu et sans détour."
};
// character : le caractère d'une recrue, qui n'a pas de ligne dans STYLE.
function style(role, p, character) {
  const known = [];
  for (const [n, how] of NAMES) if (new RegExp("(^|[^\\p{L}])" + n + "(?!\\p{L})", "u").test(p.text)) known.push(n.replace("s?", "") + " se dit « " + how + " »");
  return BASE + (STYLE[role === "secretary" ? "noemie" : role] || "Collègue de bureau : " + (character || "naturel, avenant, sûr de son métier") + ".") +
    (p.cues.length ? " Jeu pour cette réplique, à faire entendre sans jamais le dire : " + p.cues.join(" ; ").slice(0, 300) + "." : "") +
    (known.length ? " Prononciation : " + known.join(", ") + "." : "");
}
// Mise en scène racontée : « Sourit, un peu surprise » se dit « Elle sourit, un peu surprise. »
const ACTS = /^(?:(?:se|s'|ne|n'|vous|lui|y) ?)*(sourit|rit|soupire|rougit|hésite|toussote|tousse|acquiesce|grimace|réfléchit|hoche|hausse|lève|baisse|penche|incline|secoue|tend|prend|pose|repose|ouvre|ferme|referme|feuillette|consulte|regarde|jette|fixe|observe|vérifie|note|griffonne|écrit|tapote|tape|ajuste|remet|replace|range|sort|entre|avance|approche|recule|redresse|assied|assoit|lisse|croise|décroise|plisse|fronce|cligne|marque|respire|inspire|expire|souffle|murmure|chuchote|rigole|éclate|retient|glisse|tourne|retourne|détourne|serre|frappe|applaudit|montre|désigne|pointe|arrive|vient|va|reste|semble|paraît|a|est|fait|reprend|continue|attend|écoute|salue|pince|mord|passe|frotte|gratte|raccroche|décroche|pivote|adosse|appuie|relit|parcourt|saisit|attrape|dépose|apporte|rassemble|sursaute|frissonne|rayonne|esquisse|laisse|garde|perd|cherche|compte|relève|boit|avale|adresse|adoucit|détend|raidit|racle|éclaircit)(?![\p{L}'’])/iu;
function stage(text, woman) {
  let t = String(text || "").replace(/[*]/g, "").replace(/’/g, "'").trim().replace(/^[\s,.;:–—-]+/, "");
  if (ACTS.test(t)) t = (woman ? "Elle " : "Il ") + t[0].toLowerCase() + t.slice(1);
  t = oral(t); if (!t) return "";
  return t[0].toUpperCase() + t.slice(1) + (/[.!?…]$/.test(t) ? "" : ".");
}
const TELL = "Récit d'une mise en scène, comme dans un livre audio : dite à mi-voix, douce et complice, vivante d'un bout à l'autre, un peu plus basse et plus feutrée qu'une réplique. Tu racontes ce que fait le personnage, tu ne joues pas sa réplique. Français de France, débit de conversation, sans traîner ni marquer les virgules, même si la phrase est longue, sans silence au début ni à la fin.";
const FOLLOW = " Cette phrase continue une réplique déjà commencée : enchaîne dans le même élan, même énergie et même hauteur de voix, sans reprendre un ton d'ouverture.";
module.exports = { prepare, style, stage, TELL, FOLLOW };
