"use strict";
(function () {
  const button = document.getElementById("t-rapport");
  if (!button) return;

  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", "Rapport de diagnostic");
  dialog.style.cssText = "width:min(860px,92vw);max-height:85vh;border:1px solid #53666a;border-radius:14px;padding:22px;background:#101a1d;color:#edf3f2;box-shadow:0 20px 80px #0009";
  const title = document.createElement("h2");
  title.textContent = "Rapport de diagnostic";
  const intro = document.createElement("p");
  intro.textContent = "Le rapport est généré localement. Aucun envoi n'a lieu sans activation explicite.";
  const pre = document.createElement("pre");
  pre.style.cssText = "white-space:pre-wrap;overflow:auto;max-height:48vh;padding:14px;background:#0a1113;border-radius:8px;font:12px/1.5 ui-monospace,monospace";
  const status = document.createElement("p");
  status.setAttribute("role", "status");
  const actions = document.createElement("div");
  actions.style.cssText = "display:flex;flex-wrap:wrap;gap:10px;margin-top:16px";
  const makeButton = (label, fn) => {
    const b = document.createElement("button");
    b.type = "button"; b.className = "tool"; b.textContent = label; b.addEventListener("click", fn); return b;
  };
  const copy = makeButton("Copier", async () => {
    try { await navigator.clipboard.writeText(pre.textContent); status.textContent = "Rapport copié."; }
    catch (_) { status.textContent = "Copie indisponible : sélectionne le texte du rapport puis Ctrl+C."; }
  });
  const toggle = makeButton("Activer l'envoi privé", async () => {
    toggle.disabled = true;
    try {
      const response = await fetch("/api/rapport/envoi", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ enabled: !toggle.dataset.enabled || toggle.dataset.enabled !== "true" }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Échec de la modification du réglage.");
      toggle.dataset.enabled = String(!!result.enabled);
      toggle.textContent = result.enabled ? "Désactiver l'envoi privé" : "Activer l'envoi privé";
      status.textContent = result.error || (result.enabled ? "Envoi automatique activé." : "Envoi automatique désactivé.");
    } catch (error) { status.textContent = error.message || "Impossible de joindre le serveur DTK."; }
    finally { toggle.disabled = false; }
  });
  const close = makeButton("Fermer", () => dialog.close());
  actions.append(copy, toggle, close);
  dialog.append(title, intro, pre, status, actions);
  document.body.appendChild(dialog);

  button.addEventListener("click", async () => {
    dialog.showModal();
    pre.textContent = "Génération du rapport…";
    status.textContent = "";
    try {
      const response = await fetch("/api/rapport", { cache: "no-store" });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Erreur serveur");
      pre.textContent = result.text || "Rapport vide.";
      const enabled = !!(result.envoi && result.envoi.enabled);
      toggle.dataset.enabled = String(enabled);
      toggle.textContent = enabled ? "Désactiver l'envoi privé" : "Activer l'envoi privé";
      status.textContent = result.envoi && result.envoi.error ? result.envoi.error : (enabled ? "Envoi automatique activé." : "Envoi automatique désactivé.");
    } catch (error) {
      pre.textContent = "Impossible de générer le rapport : " + error.message;
    }
  });
})();
