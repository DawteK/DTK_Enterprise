"use strict";
/*
 DTK Télécom : l'habillage du réseau. Le pont calcule (ksp-bridge/commnet.py) : relais, liaisons, couverture et temps de couverture
 de chaque case de 10°. Ici, des villes se connectent et des abonnés arrivent, toujours d'après ce calcul.
 C'est du récit : les abonnés ne changent ni la caisse, ni la réputation, et personne n'est puni quand la couverture baisse.
*/
// Habitants, puis latitude et longitude sur Kerbin et sur la Terre. Port-Selve est la ville du centre spatial (monde.js).
const VILLES = [
  ["Port-Selve", 9000, [-0.1, -74.6], [28.6, -80.6]], ["Cap-Orsel", 140000, [20.7, -146.4], [36, -119]], ["Haute-Brume", 310000, [38, -95], [50, -97]],
  ["Mirevent", 85000, [-12, 33.7], [-12, -60]], ["Sablonde", 520000, [5, 100], [24, 45]], ["Roquemire", 460000, [-35, -30], [-30, -64]],
  ["Tournelune", 380000, [-20, 140], [-25, 134]], ["Vieux-Phare", 750000, [30, 20], [48, 8]], ["Hautes-Dunes", 900000, [10, -10], [28, 78]],
  ["Port-Austral", 64000, [-62, 60], [-54, -69]], ["Grand-Givre", 12000, [72, -90], [69, 88]], ["Dernier-Quai", 4000, [-80, 0], [-80, 40]]
];
const INTERNET = 90, PART = .6;   // l'internet demande une couverture presque continue ; au mieux, six habitants sur dix s'abonnent
const nf = n => Math.round(n).toLocaleString("fr-FR").replace(/[\u202f\u00a0]/g, " "), pc = n => (n > 0 && n < 1 ? "moins de 1" : nf(n)) + " %";
const cell = (cells, [lat, lon]) => cells[Math.min(17, Math.floor((90 - lat) / 10)) * 36 + Math.min(35, Math.floor((lon + 180) / 10))] || 0;
const names = l => l.slice(0, 6).map(c => "« " + c.name + " »").join(", ") + (l.length > 6 ? " et " + (l.length - 6) + " autres" : "");

// Moyenne d'une bande de latitude, en rangées de 10° depuis le nord, pondérée par la surface.
function band(cells, from, to) {
  let sum = 0, all = 0;
  for (let i = from; i < to; i++) { const w = Math.cos((85 - i * 10) * Math.PI / 180); for (let j = 0; j < 36; j++) { sum += cells[i * 36 + j] * w; all += w; } }
  return sum / all;
}
// Le prochain pas utile, tiré du calcul. Jamais une obligation.
function next(n, relays) {
  const near = n.craft.filter(c => c.lat != null), folded = near.filter(c => c.folded), simple = near.filter(c => c.read && !c.relay), cut = near.filter(c => c.relay && !c.folded && c.link === false);
  if (!n.on) return "Le réseau de communication est désactivé dans la difficulté de cette partie : il n'y a rien à relier.";
  if (cut.length) return names(cut) + (cut.length > 1 ? " sont des relais sans liaison" : " est un relais sans liaison") + " avec le sol : un relais de plus sur le chemin rétablirait le contact.";
  if (!relays.length) {
    if (folded.length) return "L'antenne relais de " + names(folded.slice(0, 1)) + " est repliée : une fois déployée, le réseau démarre.";
    return (simple.length ? names(simple.slice(0, 1)) + " tourne déjà, mais son antenne ne relaie pas les autres. " : "") +
      (n.ready.length ? "Un premier satellite en orbite avec l'antenne « " + n.ready[0] + " », déjà disponible, ouvrirait le réseau."
        : n.stock ? "Aucune antenne relais n'est encore disponible : la recherche en apportera une." : "Un premier satellite en orbite avec une antenne relais ouvrirait le réseau.");
  }
  if (!n.day) return "";
  const c = n.day.cells, north = band(c, 0, 3), south = band(c, 15, 18), rest = band(c, 3, 15), low = Math.min(north, south);
  if (n.day.avg >= 98) return "Toute la planète est couverte. Le réseau peut maintenant s'étendre vers d'autres astres.";
  if (low < rest - 10) return "Il reste un trou au-dessus " + (Math.abs(north - south) < 10 ? "des deux pôles" : "du pôle " + (north < south ? "nord" : "sud")) + ". Un relais en orbite polaire le comblerait en partie.";
  return "Un relais de plus, sur une orbite haute et décalé des autres, allongerait le temps de couverture.";
}
function view(n) {
  if (!n) return null;
  const relays = n.craft.filter(c => c.serves), cells = n.day && n.day.cells;
  const towns = VILLES.map(([name, people, kerbin, earth]) => { const at = n.earth ? earth : kerbin, time = cells ? cell(cells, at) : 0;
    return { name, lat: at[0], lon: at[1], time, service: time >= INTERNET ? "Internet" : time > 0 ? "Téléphone" : "", clients: Math.round(people * PART * time / 100) }; });
  return { towns, clients: towns.reduce((t, v) => t + v.clients, 0), linked: towns.filter(v => v.time > 0).length, relays: relays.length, day: n.day ? n.day.avg : null, next: next(n, relays) };
}
// Ce que lisent la secrétaire et la responsable des liaisons, avec leurs mots.
function line(d) {
  const n = d && d.network, t = d && d.telecom; if (!n || !t) return "";
  if (!n.on) return "";
  const on = n.craft.filter(c => c.link === true), off = n.craft.filter(c => c.link === false);
  return "réseau de communication : " + [t.relays ? t.relays + " relais en service : " + names(n.craft.filter(c => c.serves)) : "aucun relais en service",
    "couverture de la planète " + pc(n.cover) + " en ce moment" + (t.day != null ? ", " + pc(t.day) + " en moyenne sur une journée" : ""),
    on.length && "reliés au sol : " + on.slice(0, 6).map(c => "« " + c.name + " »" + (c.via.length ? " en passant par " + c.via.join(" puis ") : "")).join(", ") + (on.length > 6 ? " et " + (on.length - 6) + " autres" : ""),
    off.length && "sans liaison : " + names(off), n.source !== "jeu" && n.craft.length && "état des liaisons pas relevé en ce moment",
    "DTK Télécom, notre service au public : " + t.linked + " ville(s) reliée(s) sur " + t.towns.length + ", " + nf(t.clients) + " abonnés, sans aucun effet sur la caisse",
    t.next && "piste, jamais une obligation : " + t.next].filter(Boolean).join(" ; ");
}
module.exports = { view, line };
