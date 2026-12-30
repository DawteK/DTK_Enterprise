"use strict";
/*
 Quel modèle Claude répond, comment on l'appelle et ce qu'il coûte.
 Le directeur choisit dans Réglages. Tarifs en dollars par million de tokens, relevés le 2026-12-30 :
 https://platform.claude.com/docs/en/about-claude/pricing
*/
const FAST = "claude-haiku-5-5", STRONG = "claude-sonnet-5-6";
const PRICES = { [FAST]: { in: 0.1, out: 0.5 }, [STRONG]: { in: 2, out: 10 }, "claude-sonnet-5-5": { in: 2, out: 10 }, "claude-sonnet-5": { in: 2, out: 10 } }; // les deux derniers : relais possibles de STRONG
const CHOICES = [
  { id: "rapide", name: "Rapide", note: "Claude Haiku 5.5 pour tout. Le plus vif et le moins cher.", env: { MODEL: FAST, MODEL_HARD: "" } },
  { id: "mixte", name: "Rapide, et expert pour les questions difficiles", note: "Haiku pour la conversation, Claude Sonnet 5.6 pour un calcul, une comparaison ou un conseil technique. Ces réponses-là coûtent vingt à trente fois plus (deux à trois centimes chacune) et arrivent plusieurs secondes plus tard.", env: { MODEL: FAST, MODEL_HARD: STRONG } },
  { id: "expert", name: "Expert", note: "Claude Sonnet 5.6 pour tout. Au moins vingt fois plus cher (environ deux centimes par réplique), et plus lent à chaque fois.", env: { MODEL: STRONG, MODEL_HARD: "" } }
];

// L'ancien modèle par défaut n'existe plus : une configuration qui le cite encore doit marcher quand même.
const base = () => { const m = process.env.MODEL || ""; return !m || m === "claude-3-5-haiku-latest" ? FAST : m; };
const pick = hard => hard && process.env.MODEL_HARD || base();
const current = () => { const c = CHOICES.find(c => c.env.MODEL === base() && c.env.MODEL_HARD === (process.env.MODEL_HARD || "")); return c ? c.id : ""; };
const label = () => base() + (process.env.MODEL_HARD ? ", questions difficiles " + process.env.MODEL_HARD : "");

// Un modèle absent de la liste (réglé à la main dans .env) garde les prix de .env.
function price(model, u) {
  const p = PRICES[model] || { in: +(process.env.PRICE_IN || 0.1), out: +(process.env.PRICE_OUT || 0.5) };
  return ((u.input_tokens || 0) * p.in + (u.output_tokens || 0) * p.out) / 1e6;
}

// Haiku répond sans réfléchir : c'est ce qui fait sa vitesse. Sonnet réfléchit toujours : au plus bas, avec de la
// place en plus, car sa réflexion compte dans max_tokens. S'il refuse à tort, le service passe la main à un autre modèle.
function request(model, max_tokens) {
  if (/^claude-haiku-5/.test(model)) return { headers: {}, body: { model, max_tokens, thinking: { type: "disabled" } } };
  if (model === STRONG) return { headers: { "anthropic-beta": "server-side-fallback-2026-07-01" }, body: { model, max_tokens: max_tokens + 4000, output_config: { effort: "low" }, fallbacks: "default" } };
  return { headers: {}, body: { model, max_tokens } };
}

// Temps de réponse réels par modèle, pour le rapport.
const times = {};
const timed = (model, ms) => { times[model] = (times[model] || []).concat(ms).slice(-20); };

module.exports = { CHOICES, base, pick, current, label, price, request, times, timed };
