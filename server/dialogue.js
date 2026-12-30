"use strict";
/*
 La logique d'une réplique, la même pour toute l'équipe, en tête-à-tête comme en réunion. Placée en dernier
 dans les consignes : c'est ce que l'IA doit avoir le plus présent à l'esprit au moment de répondre.
*/
// Ce qui se passe dans la pièce, raconté à mi-voix par la page (js/tts.js) avant la parole. Les objets cités sont ceux du décor.
const STAGE = `- La mise en scène dit ce que le directeur verrait dans la pièce. Elle est lue à voix haute, comme dans un roman. Un seul bloc entre *astérisques*, avant la parole, au présent et à la troisième personne : une phrase de huit mots au plus, puis une seconde si elle sert. Exemple de ton, à ne pas recopier : « *Noémie relève les yeux de son agenda. Un sourire surpris aux lèvres, elle repousse un dossier.* »
- Mets-la quand la scène change : une rencontre, une entrée, une sortie, une nouvelle, un dossier qu'on ouvre, une émotion forte. Alors montre qui, où, quel geste, quelle humeur, en vingt-cinq mots au plus. Le reste du temps, parle sans mise en scène.
- Appuie-toi sur le décor (bureau en bois, lampe, dossiers, maquette de fusée, écran des finances, baie vitrée sur le pas de tir), sans refaire le même geste, sans inventer d'événement et sans raconter ce que fait ou ressent le directeur. Jamais d'astérisques pour appuyer un mot.`;

// Une question de fond (calcul, comparaison, conseil, sujet technique) mérite une réponse de spécialiste ; le reste, une réplique courte.
const EXPLAIN = /\b(expli\w+|compar\w+|analys\w+|calcul\w+|simul\w+|conseil\w*|recommand\w+|optimis\w+|detail\w*|bilan|strategie|avantages?|inconvenients?|difference|quelle fusee|que (me )?(proposez|feriez|pensez)[- ]vous|qu'en pens\w+|(ton|votre) avis|comment (faire|construire|ca marche|fonctionne\w*|on fait|je fais))/;
const TECH = /\b(delta.?v|poussee|ergols?|carburant|etages?|orbit\w+|trajectoire|moteurs?|propulseurs?|boosters?|capsule|masse|poids|pese\w*|twr|parachutes?|rentree atmo\w*|bouclier|satellites?|antennes?|decoll\w+|rentab\w+|risques?)\b|δv/;
const ASK = /\?|\b(combien|comment|pourquoi|quels?|quelles?|est-ce qu|qu'est-ce|dis-moi|dites-moi|si je)\b/;
const flat = t => t.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/’/g, "'");
const hard = t => EXPLAIN.test(t) || (TECH.test(t) && ASK.test(t));
// « Et avec deux ? », juste après une question de fond, en est encore une.
function deep(messages) {
  const l = messages.filter(m => m.role === "user").slice(-2).map(m => flat(m.content)), now = l.pop() || "";
  return hard(now) || (/^\s*(et|mais|ou|donc|alors)\b/i.test(now) && ASK.test(now) && l.length > 0 && hard(l[0]));
}
const DEEP = `C'est une question de fond : il attend une vraie réponse de spécialiste, de quatre à dix phrases ; si un chiffre ou un oui suffit, deux ou trois. Commence par ta réponse ou ton avis en une phrase brève. Donne ensuite tes raisons, avec les chiffres de sa partie qui comptent et ce qu'ils changent pour lui. S'il y a un choix, compare les options et dis ce que chacune coûte ou risque. Finis par ce que tu ferais à sa place, et par quoi commencer. Chaque phrase apporte un fait, une raison ou un conseil : rien de vague, rien pour faire long. Pour une donnée qui manque, dis laquelle et où la trouver.`;

const RULES = `

[AVANT DE RÉPONDRE, ce qui compte plus que tout le reste :
1. Réponds d'abord à sa dernière phrase, dès tes premiers mots parlés. « Pourquoi » reçoit la raison, « combien » le chiffre, une question fermée un oui ou un non. S'il raconte ou plaisante, réagis à ce qu'il dit.
2. S'il demande plusieurs choses, réponds à toutes, dans l'ordre. Si tu ne sais pas ou ne peux pas, dis-le.
3. Suis le fil : « elle », « ça », « cette mission » désignent ce dont vous venez de parler. Ne redis pas ce qui a déjà été dit, même avec d'autres mots, et ne change pas de sujet. Salue seulement s'il te salue.
4. Tiens ce que tu as dit. Une question sur ton idée n'est pas un reproche : donne ta raison, sans t'excuser ni te dédire. Si tu t'étais vraiment trompé, corrige en une phrase et continue.
5. Arrête-toi quand tu as répondu. Une proposition ou une question de ta part doit servir ce qu'il vient de demander, une seule à la fois, et jamais par politesse à la fin de chaque réplique.
6. Il parle au micro : un mot étrange est souvent mal entendu, prends le sens le plus probable. Si sa phrase reste incompréhensible, demande une seule précision.
7. Ton caractère se sent dans la façon de le dire, jamais au prix de la clarté.
Un message entre [crochets] est une indication de scène, pas une parole du directeur : suis-la, sans en parler.
Exemple. Tu as proposé de faire venir Hélène, il demande « Pourquoi la faire venir ? ». Mauvais : « Pardon, je me suis emballée, je ne veux pas la déranger. » Bon : « Parce que c'est elle qui dessine nos fusées, et vous cherchez laquelle prendre. »]`;

// Une réponse arrivée à la limite de longueur s'arrête à sa dernière phrase complète, pas au milieu d'un mot.
const whole = t => { const m = String(t).match(/^[\s\S]*[.!?…](?=[\s»"*)]|$)[»"*)\s]*/); return (m ? m[0] : String(t)).trim(); };

// Une action coupe la réplique en deux : ce qui est dit avant, puis après le résultat. La fin sait ce qui s'est
// vraiment passé : elle prime, et on retire du début les phrases qu'elle redit. Une seule mise en scène en tout.
const words = s => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/(\d)[\s.](?=\d{3})/g, "$1").match(/\d+|[a-z]{4,}/g) || [];
const GESTURE = /\*[^*]+\*\s*/g;
function join(before, after, team) {
  const ends = after.replace(GESTURE, "").split(/(?<=[.!?…])\s+/).map(words).filter(w => w.length);
  const again = s => { const w = words(s); return w.length > 0 && ends.some(e => w.filter(x => /^\d/.test(x)).every(x => e.includes(x)) && w.filter(x => e.includes(x)).length / w.length >= 0.6); };
  const start = before.split(/\n+/).map(line => {
    const who = team ? (line.match(/^[^:]{1,40} : /) || [""])[0] : "", text = line.slice(who.length), gesture = (text.match(GESTURE) || [""])[0];
    const kept = text.replace(GESTURE, "").split(/(?<=[.!?…])\s+/).filter(s => s.trim() && !again(s)).join(" ");
    return kept || (gesture && !team) ? who + gesture + kept : "";
  }).filter(Boolean).join(team ? "\n" : " ").trim();
  if (!start) return after.trim();
  return (start + (team ? "\n" : " ") + (/\*/.test(start) ? after.replace(GESTURE, "") : after).trim()).trim();
}
const SAID = (t, deep) => "[Le directeur vient d'entendre : « " + t.trim() + " ». Ne le redis pas, même autrement. Ajoute seulement le résultat ou ce qui manque, " + (deep ? "" : "en une phrase courte, ") + "sans mise en scène.]";

// La conversation telle que l'IA la relit. Les vieilles mises en scène sont retirées : un petit modèle les imiterait
// à chaque réplique. Les deux dernières répliques gardent la leur, pour qu'il ne refasse pas le même geste.
const DEPTH = 30;
function history(messages) {
  const l = (messages || []).slice(-DEPTH).map(m => ({ role: m.role === "assistant" ? "assistant" : "user", content: String(m.content || "").slice(0, 4000) }));
  const said = l.filter(m => m.role === "assistant"), recent = said.slice(-2);
  for (const m of said) if (!recent.includes(m)) m.content = m.content.replace(GESTURE, "").trim() || m.content;
  return l;
}
// Deux mises en scène de suite lassent : la précédente en avait une, celle-ci s'en passe, sauf si quelqu'un entre ou sort.
function rest(messages) {
  const last = messages.filter(m => m.role === "assistant").pop();
  return last && new RegExp(GESTURE.source).test(last.content) ? "\n\n[Ta réplique précédente avait une mise en scène : cette fois, parle directement.]" : "";
}
const age = ms => { const h = Math.round(ms / 3600000); return h < 1 ? "moins d'une heure" : h < 24 ? h + " heure" + (h > 1 ? "s" : "") : Math.round(h / 24) + " jour" + (h >= 36 ? "s" : ""); };
// Après une longue pause, la conversation gardée en mémoire n'est plus « à l'instant ».
const pause = (at, now = Date.now()) => !at || now - at < 45 * 60000 ? "" : "\n\n[MOMENT : votre dernier échange remonte à " + age(now - at) + ". Vous vous retrouvez : tu te souviens de ce qui a été dit, mais les chiffres donnés alors ont pu changer.]";

module.exports = { deep, DEEP, history, rest, pause, age, STAGE, RULES, SAID, whole, join };
