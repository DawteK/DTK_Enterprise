"use strict";
/*
 Qui est dans le bureau. Quand le directeur demande à quelqu'un de sortir ou de venir, ça doit arriver
 à coup sûr : les demandes claires sont reconnues ici, et l'IA signale les autres par une marque en fin
 de réplique, « [sort] » ou « [entre Prénom] », retirée avant l'affichage et la voix.
*/
const MAX = 4;
const plain = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const first = p => String(p.name || "").trim().split(/\s+/)[0];
// Le micro écrit les prénoms à l'oreille : Dimitry, Sophia, Klara… doivent rester les bonnes personnes.
const sound = w => {
  const s = String(w).toLowerCase();
  return plain(s.length > 3 ? s.replace(/e?s?$/, "") : s).replace(/ph/g, "f").replace(/y/g, "i").replace(/h/g, "").replace(/ck|c|q/g, "k").replace(/(.)\1+/g, "$1");
};
// Quelqu'un de l'extérieur s'appelle aussi par son métier : « maître », « le notaire ».
const called = (x, w) => w.length > 4 && (plain(x.role).split(" ").includes(plain(w)) || (/^ma[îi]tre$/i.test(w) && /notaire|avocat/.test(plain(x.role))));
function find(text, people) {
  const out = [];
  for (const w of String(text || "").split(/[^\p{L}]+/u)) {
    const p = w && (/^secr[ée]taire$/i.test(w) ? people.find(x => x.id === "noemie") : people.find(x => first(x) && sound(first(x)) === sound(w)) || people.find(x => x.visitor && called(x, w)));
    if (p && !out.includes(p.id)) out.push(p.id);
  }
  return out;
}

const NOT_NOW = /\b(rappel\w*|demain|plus tard|tout a l heure|ce soir|quand|lorsque|apres|avant|si|dans \d+|a \d+ ?h\w*|dans (une|un|deux|trois|cinq|dix|quinze|vingt|trente) \w+)\b/;
const NO = /\b(ne|n|pas|jamais|personne)\b/;
const THING = /\b(fusees?|lanceurs?|satellites?|missions?|vaisseaux?|sondes?|capsules?|vols?|etages?|moteurs?|tir)\b/;
const GO = "(partir|sortir|disposer|y aller|s en aller|t en aller|vous en aller|nous laisser|me laisser|retourner|rentrer|quitter)";
const LEAVE = new RegExp("\\b(" + [
  "(sors|sort|sortez|sortent)(?! (le|la|les|l|un|une|des|du|ton|votre|moi|nous) (?!bureau|piece|salle))", "(?<!je |on )(pars|partez)(?! (sur|avec|du principe|d un|de l))",
  "va t en", "allez vous en", "va y tu peux", "filez?(?= |$)(?! moi| nous)", "laissez? nous(?! (voir|faire|le|la|les|un|une))", "laissez? moi(?= seule?\\b| tranquille| travailler|$)",
  "quittez? (la piece|la salle|la reunion|le bureau|mon bureau)", "retournez? (a|au|travailler|bosser)( ton| votre)?( poste| travail| bureau| atelier)?$",
  "(peux|pouvez|pourriez|pourrais|peut|peuvent|dois|devez|doit|doivent) (tu |vous )?(maintenant |tous |toutes )*" + GO + "(?! (sur|avec|du|d un|une|la fusee))",
  "(tu |vous )+(peux|pouvez|pourrais|pourriez|dois|devez|peut|peuvent) (maintenant )*" + GO + "(?! (sur|avec|du|d un|une|la fusee))",
  "de " + GO, "(fais|faites|fait)( le| la| les)? (sortir|partir)", "raccompagn\\w*", "que \\w+( \\w+)? (sorte|parte|s en aille)", "vous etes libres?", "tu es libre"
].join("|") + ")");
const ENTER = /\b((?<!\b(m|t|s|je) )(appell?e[rz]?|appeler)(?! (la|le|un|une) )|convoqu\w+|(fais|faites|faire)( le| la| les| moi)? (venir|entrer|monter)|(va|allez|aller) (me |nous )?chercher|amen\w+|ramen\w+|invit\w+|reuni(s|ssez|r)|rassembl\w+|(veux|voudrais|aimerais|souhaite) (voir|parler|une reunion)|de (venir|passer|nous rejoindre|me rejoindre|monter|entrer|revenir)|viens|venez|revien[st]|revenez|rejoins|rejoignez|entrez|organise\w* une reunion)\b/;
const ALL = /\b(tout le monde|tous|toutes|l equipe|toute l equipe)\b/;
const DELEGATE = /\b(dis|dites|dire|demand\w+|raccompagn\w+|fais|faites|faire)\b/;
const STAY = /(sauf|excepte|a part|hormis|seule? avec|seuls avec|gard\w+)(.*)$/;

// Coupe « appelle Dimitri et laisse-nous » en deux ordres, mais pas « appelle Dimitri et Hélène ».
function orders(text) {
  const out = [];
  for (const s of String(text || "").split(/[.;!?\n]+/)) {
    let cur = "";
    for (const part of s.split(/\s*,?\s+(?:et|puis|mais)\s+/i)) {
      const p = plain(part), verb = LEAVE.test(p) || ENTER.test(p) || /\breste\w*\b/.test(p);
      if (cur && verb && (LEAVE.test(plain(cur)) || ENTER.test(plain(cur)) || /\breste\w*\b/.test(plain(cur)))) { out.push(cur); cur = part; }
      else cur = cur ? cur + " et " + part : part;
    }
    if (cur.trim()) out.push(cur);
  }
  return out;
}
// Où commence un mot-clé du texte simplifié, dans le texte d'origine : on compte les mots.
function after(text, re) {
  const p = plain(text), m = p.match(re); if (!m) return "";
  const n = p.slice(0, m.index).split(" ").filter(Boolean).length;
  return plain(text).split(" ").slice(n).join(" ");
}

// here : identifiants présents ; people : collègues en poste. Rend { out, in } sans jamais dépasser MAX personnes.
function intent(text, here, people) {
  const out = new Set(), inn = new Set(), stay = new Set();
  const ids = t => find(t, people);
  for (const o of orders(text)) {
    const p = plain(o); if (!p) continue;
    if (/\breste(z|nt)?\b/.test(p) && !NO.test(p) && !LEAVE.test(p)) {
      const named = ids(o);
      if (/\bles autres\b/.test(p)) here.filter(id => !out.has(id)).forEach(id => stay.add(id));
      else named.forEach(id => stay.add(id));
      continue;
    }
    if (NOT_NOW.test(p) || NO.test(p)) continue;
    if (LEAVE.test(p) && !(THING.test(p) && !/\b(laissez? nous|laissez? moi)\b/.test(p))) {
      const st = p.match(STAY), kept = st ? ids(st[2]) : [];
      kept.forEach(id => { stay.add(id); if (!here.includes(id)) inn.add(id); });
      const rest = st ? p.slice(0, st.index) : p;
      let who = ids(DELEGATE.test(rest) ? after(rest, DELEGATE) : rest);
      const others = /\bles autres\b/.test(rest);
      if (others) {
        // Deux constructions distinctes :
        // « Rafael, vous pouvez sortir, les autres restent » : Rafael sort.
        // « Hélène reste, les autres peuvent partir » : tout le monde sauf Hélène sort.
        const tail = rest.slice(rest.indexOf("les autres"));
        const tailOrdersLeave = LEAVE.test(tail) && !/\\b(reste|restent|restez)\\b/.test(tail);
        if (tailOrdersLeave) {
          const beforeOthers = rest.slice(0, rest.indexOf("les autres"));
          const namedStay = ids(beforeOthers);
          namedStay.forEach(id => stay.add(id));
          who = here.filter(id => !namedStay.includes(id));
        } else if (who.length) {
          here.filter(id => !who.includes(id)).forEach(id => stay.add(id));
        } else who = here.slice();
      } else if (ALL.test(rest) || kept.length) who = here.slice();
      else if (!who.length && !DELEGATE.test(rest)) {
        if (here.length === 1) who = here.slice();
        else if (/\b(sortez|partez|allez vous en|filez|vous pouvez|laissez? moi|vous etes libres?)\b/.test(rest)) who = here.slice();
      }
      who.filter(id => here.includes(id)).forEach(id => out.add(id));
      continue;
    }
    if (ENTER.test(p)) {
      let who = ids(after(p, ENTER)).filter(id => !here.includes(id));
      if (!who.length) who = ids(p).filter(id => !here.includes(id));
      if (!who.length && (ALL.test(p) || /\b(reuni|rassembl|reunion)/.test(p)) && !ids(p).some(id => !here.includes(id))) who = people.map(x => x.id).filter(id => !here.includes(id));
      who.forEach(id => inn.add(id));
    }
  }
  return fit({ out: [...out].filter(id => !stay.has(id)), in: [...inn] }, here);
}
function fit(m, here) {
  const out = m.out.filter((id, i, a) => here.includes(id) && a.indexOf(id) === i);
  const room = MAX - (here.length - out.length);
  const inn = m.in.filter((id, i, a) => !here.includes(id) && a.indexOf(id) === i);
  return { out, in: inn.slice(0, room), full: inn.slice(room) };
}
const TAG = /\[\s*(sort|sortent|entre|entrent)\b[\s:]*([^\]]*)\]/gi;
const strip = t => String(t || "").replace(TAG, "").replace(/[ \t]{2,}/g, " ").replace(/[ \t]+$/gm, "").trim();
// speaker : la personne qui parle (tête-à-tête). En réunion, c'est le prénom au début de la ligne.
function tags(text, speaker, people) {
  const m = { out: [], in: [], unknown: [] };
  for (const line of String(text || "").split(/\n+/)) for (const t of line.matchAll(TAG)) {
    const named = find(t[2], people);
    if (/^entr/i.test(t[1])) { if (named.length) m.in.push(...named); else m.unknown.push(t[2].trim()); }
    else m.out.push(...(named.length ? named : speaker ? [speaker] : find(line.split(":")[0], people)));
  }
  return m;
}
const merge = (a, b, here) => fit({ out: a.out.concat(b.out.filter(id => !a.in.includes(id))), in: a.in.concat(b.in.filter(id => !a.out.includes(id))) }, here);

const list = (ids, people) => ids.map(id => first(people.find(p => p.id === id) || { name: id })).join(", ");
function inject(m, here, people) {
  const others = people.filter(p => !here.includes(p.id)).map(first);
  let t = "\n\n[SCÈNE : dans le bureau du directeur, il y a " + (list(here, people) || "personne") + ". Collègues en poste ailleurs dans le bâtiment, qu'on peut faire venir : " + (others.join(", ") || "aucun") + ". Les entrées et sorties se voient à l'écran." +
    " S'il demande à quelqu'un de présent de partir, cette personne répond en une phrase et termine SA réplique par [sort]. S'il veut voir quelqu'un d'absent, ou accepte ta proposition de le faire venir, dis que tu l'appelles et termine par [entre Prénom]. Il ne voit pas ces marques : jamais sans demande de sa part, et jamais de venue ni de départ annoncés sans elles. Ne propose une venue que si ce collègue apporte ce que tu ne peux pas donner.";
  if (m.out.length) t += " MAINTENANT, à sa demande, " + list(m.out, people) + " " + (m.out.length > 1 ? "quittent" : "quitte") + " le bureau : on salue brièvement, sans discuter.";
  if (m.in.length) t += " MAINTENANT, à sa demande, " + list(m.in, people) + " " + (m.in.length > 1 ? "arrivent" : "arrive") + " juste après ta réponse : annonce-le en quelques mots, sans parler à sa place.";
  if (m.full.length) t += " Le bureau est plein (quatre personnes au plus) : " + list(m.full, people) + " ne peut pas entrer, dis-le.";
  return t + "]";
}

module.exports = { MAX, find, intent, tags, strip, merge, inject, plain, first };
