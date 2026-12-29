"use strict";
/*
 Réunion : plusieurs membres de l'équipe autour du directeur, dans UN seul appel à l'IA.
 Chacun répond avec son caractère et ils peuvent se répondre entre eux. Le texte rendu est
 une ligne par réplique, « Prénom : … », que la page découpe pour l'affichage et les voix.
*/
const MAX = 4;
const first = p => p.name.split(/\s+/)[0];

function pick(people, ids, ctx) {
  const out = [];
  for (const id of Array.isArray(ids) ? ids : []) {
    const p = people.find(x => x.id === id && !x.kerbal && x.status !== "fired");
    if (!p || out.some(x => x.id === p.id)) continue;
    out.push(p.id === "noemie" && ctx.secretaryName ? Object.assign({}, p, { name: String(ctx.secretaryName).slice(0, 40) }) : p);
    if (out.length === MAX) break;
  }
  return out;
}

function system(team, ctx) {
  const company = String(ctx.company || "DTK Enterprise").slice(0, 60), director = String(ctx.director || "le directeur").slice(0, 40);
  return `Tu écris une réunion dans le bureau de ${director}, directeur de ${company}, une entreprise spatiale qu'il dirige à travers sa vraie partie Kerbal Space Program.
Personnes présentes, et elles seules :
${team.map(p => `- ${first(p)} (${p.name}), ${p.role || "membre de l'équipe"}.${p.personality ? " Caractère : " + p.personality : ""}`).join("\n")}
Règles :
- Réponds UNIQUEMENT par des répliques, une par ligne, au format exact « Prénom : texte ». Aucune ligne sans prénom, aucun titre, aucune liste.
- De 2 à 4 répliques, une phrase chacune, deux au plus. Seuls ceux qui ont quelque chose d'utile à dire parlent.
- Ils se répondent vraiment entre eux : un avis, un désaccord, une précision de leur métier, puis si besoin une question au directeur.
- Si le directeur s'adresse à une personne précise, c'est elle qui répond d'abord.
- Tout le monde vouvoie le directeur. Entre collègues, ils se parlent comme ils veulent.
- N'écris jamais à la place du directeur. Français naturel, réaliste, sans intrigue inventée.
- N'invente AUCUN chiffre : utilise les données de la partie ci-dessous, ou dis qu'il faut vérifier dans le jeu.
- Personne ne peut agir dans KSP pendant la réunion : pour changer des fonds ou piloter, le directeur demande ensuite en tête-à-tête.
- Un message qui commence par "HRP:" est hors-jeu : une seule personne y répond, en une phrase.`;
}

// Chaque ligne gardée commence par le prénom de quelqu'un de présent ; une ligne sans prénom prolonge la précédente.
function clean(text, team) {
  const names = team.map(first), out = [];
  for (const raw of String(text || "").split(/\n+/)) {
    const line = raw.replace(/\*\*/g, "").trim();
    if (!line) continue;
    const m = line.match(/^[-–•]?\s*([^:]{1,40}?)\s*:\s*(.+)$/);
    const who = m && names.find(n => m[1].trim().split(/\s+/)[0].toLowerCase() === n.toLowerCase());
    if (who) out.push(who + " : " + m[2].trim());
    else if (out.length) out[out.length - 1] += " " + line;
    else out.push(names[0] + " : " + line);
  }
  return out.join("\n");
}

module.exports = { pick, system, clean, MAX };
