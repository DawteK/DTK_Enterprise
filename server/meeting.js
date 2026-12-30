"use strict";
/*
 Réunion : plusieurs membres de l'équipe autour du directeur, dans UN seul appel à l'IA.
 Chacun répond avec son caractère et ils peuvent se répondre entre eux. Le texte rendu est
 une ligne par réplique, « Prénom : … », que la page découpe pour l'affichage et les voix.
*/
const MAX = 4;
const { first } = require("./presence"), { STAGE } = require("./dialogue");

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

function system(team, ctx, deep, job) {
  const company = String(ctx.company || "DTK Enterprise").slice(0, 60), director = String(ctx.director || "le directeur").slice(0, 40);
  return `Tu écris une réunion dans le bureau de ${director}, directeur de ${company}, une entreprise spatiale qu'il dirige à travers sa vraie partie Kerbal Space Program.
Personnes présentes, et elles seules :
${team.map(p => `- ${first(p)} (${p.name}), ${p.role || "membre de l'équipe"}.${p.personality ? " Caractère : " + p.personality : ""}${job ? " Son métier : " + job(p) + "." : ""}`).join("\n")}
Règles :
- Réponds UNIQUEMENT par des répliques, une par ligne, au format exact « Prénom : texte ». Aucune ligne sans prénom, aucun titre, aucune liste.
- ${deep ? "Question de fond : de 2 à 5 répliques, deux à quatre phrases chacune. Chaque spécialiste concerné donne son avis, ses raisons et les chiffres de son service ; ils confrontent leurs avis, et la dernière réplique dit ce que l'équipe recommande et par quoi commencer." : "De 1 à 4 répliques, une phrase chacune, deux au plus."} La première répond à ce que le directeur vient de dire. Seuls ceux qui ont quelque chose d'utile à dire parlent.
- Ils se répondent vraiment entre eux : chaque réplique part de la précédente et apporte du nouveau, un avis, un désaccord ou une précision de leur métier.
- Si le directeur s'adresse à une personne précise, c'est elle qui répond, et souvent elle seule.
- Chacun parle depuis son métier et avec les données de son service ; hors de son domaine, il laisse répondre le collègue concerné.
- Écris comme on parle : phrases courtes, émotion du moment, pas de symbole ni d'abréviation.
${STAGE}
- En réunion, la mise en scène se place juste après « Prénom : » et raconte cette personne ; une ou deux au plus dans toute ta réponse.
- Tout le monde vouvoie le directeur. Entre collègues, ils se parlent comme ils veulent.
- N'écris jamais à la place du directeur.
- Le calcul de fusée sert à tous. Les autres outils sont ceux de la secrétaire, si elle est là : elle confirme elle-même. Pour piloter, le directeur demande en tête-à-tête à l'équipe de vol.
- Un message qui commence par "HRP:" est hors-jeu : une seule personne y répond, en une phrase.`;
}

// Chaque ligne gardée commence par le prénom de quelqu'un de présent ; une ligne sans prénom prolonge la précédente.
// everyone : quelqu'un qui n'est pas dans la pièce ne parle pas ; sa ligne est jetée, pas prêtée à un autre.
function clean(text, team, everyone) {
  const names = team.map(first), away = (everyone || []).map(first).filter(n => !names.includes(n)), out = [];
  let skip = false;
  for (const raw of String(text || "").split(/\n+/)) {
    const line = raw.replace(/\*\*/g, "").trim();
    if (!line) continue;
    const m = line.match(/^[-–•]?\s*([^:]{1,40}?)\s*:\s*(.+)$/);
    const who = m && names.find(n => m[1].trim().split(/\s+/)[0].toLowerCase() === n.toLowerCase());
    if (m && !who && away.some(n => m[1].trim().split(/\s+/)[0].toLowerCase() === n.toLowerCase())) { skip = true; continue; }
    if (who) skip = false; else if (skip) continue;
    if (who) out.push(who + " : " + m[2].trim());
    else if (out.length) out[out.length - 1] += " " + line;
    else out.push(names[0] + " : " + line);
  }
  return out.join("\n") || names[0] + " : Bien, monsieur le directeur.";
}

module.exports = { pick, system, clean, MAX };
