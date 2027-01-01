"use strict";
/* Registre partagé KSP : seules les propositions validées manuellement sont injectées aux spécialistes. */
(function () {
  const form = document.getElementById("knowledgeForm");
  const list = document.getElementById("knowledgeList");
  const stats = document.getElementById("knowledgeStats");
  const notice = document.getElementById("knowledgeNotice");
  const refresh = document.getElementById("knowledgeRefresh");
  const submit = document.getElementById("knowledgeSubmit");
  if (!form || !list || !stats || !notice || !submit) return;

  let loaded = false;
  let busy = false;

  function el(tag, className, text) {
    const element = document.createElement(tag);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = String(text);
    return element;
  }
  function message(text, kind) {
    notice.textContent = text;
    notice.dataset.state = kind || "info";
  }
  async function request(url, options) {
    const response = await fetch(url, Object.assign({
      cache: "no-store",
      credentials: "same-origin",
      headers: { "Accept": "application/json" }
    }, options || {}));
    let data;
    try { data = await response.json(); }
    catch (_) { throw new Error("Le serveur a renvoyé une réponse illisible."); }
    if (!response.ok) throw new Error(data && data.error ? String(data.error) : "La demande a échoué (HTTP " + response.status + ").");
    return data;
  }
  function render(data) {
    const counts = data.stats || { total: 0, pending: 0, verified: 0, rejected: 0 };
    stats.textContent = counts.total + " entrée(s) · " + counts.pending + " en attente · " +
      counts.verified + " validée(s) · " + counts.rejected + " rejetée(s)";
    list.replaceChildren();
    const items = Array.isArray(data.items) ? data.items : [];
    if (!items.length) {
      list.append(el("p", "knowledge-empty", "Aucune connaissance enregistrée pour cette carrière."));
      return;
    }
    items.slice(0, 160).forEach(function (item) {
      const card = el("article", "knowledge-item");
      card.dataset.status = item.status;
      card.dataset.itemId = item.id;
      const top = el("div", "knowledge-item-top");
      const category = el("span", "knowledge-category", item.category);
      const state = el("span", "knowledge-state", item.status === "verified" ? "VALIDÉ" : item.status === "rejected" ? "REJETÉ" : "À VÉRIFIER");
      top.append(category, state);
      card.append(top);
      card.append(el("p", "knowledge-statement", item.statement));
      const evidence = item.evidence || {};
      card.append(el("p", "knowledge-evidence",
        "Preuve : " + (evidence.type || "non précisée") + " — " + (evidence.reference || "non précisée")));
      const meta = "Proposé par " + (item.proposedBy || "inconnu") + " · " + (item.proposedAt || "date inconnue");
      card.append(el("p", "knowledge-meta", meta));
      if (item.status === "verified") {
        card.append(el("p", "knowledge-review", "Validé par " + (item.reviewedBy || "inconnu") + " · " + (item.reviewedAt || "")));
      } else if (item.status === "rejected" && item.reviewNote) {
        card.append(el("p", "knowledge-review", "Motif : " + item.reviewNote));
      }
      if (item.status === "pending") {
        const actions = el("div", "knowledge-item-actions");
        const approve = el("button", "knowledge-approve", "Valider ce fait");
        approve.type = "button";
        approve.dataset.decision = "validate";
        const reject = el("button", "knowledge-reject", "Rejeter");
        reject.type = "button";
        reject.dataset.decision = "reject";
        actions.append(approve, reject);
        card.append(actions);
      }
      list.append(card);
    });
  }
  async function load(force) {
    if (busy && !force) return;
    const previousBusy = busy;
    busy = true;
    if (refresh) refresh.disabled = true;
    try {
      const data = await request("/api/knowledge");
      render(data);
      loaded = true;
      message("Registre chargé. Seules les connaissances validées sont communiquées aux spécialistes.", "success");
    } catch (error) {
      message(error.message, "error");
      stats.textContent = "Registre indisponible";
      list.replaceChildren(el("p", "knowledge-empty", "Impossible de lire les connaissances de cette carrière."));
    } finally {
      busy = previousBusy;
      if (refresh) refresh.disabled = previousBusy;
    }
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (busy) return;
    const statement = document.getElementById("knowledgeStatement").value.trim();
    const category = document.getElementById("knowledgeCategory").value;
    const sourceType = document.getElementById("knowledgeSourceType").value;
    const source = document.getElementById("knowledgeSource").value.trim();
    if (!statement || !source) {
      message("Une connaissance et sa preuve sont obligatoires.", "error");
      return;
    }
    busy = true;
    submit.disabled = true;
    submit.textContent = "Enregistrement…";
    try {
      const data = await request("/api/knowledge/proposals", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ statement, category, sourceType, source, author: "Direction générale" })
      });
      if (!data.ok) throw new Error(data.message || "La proposition n'a pas été enregistrée.");
      form.reset();
      message("Proposition enregistrée en attente de validation. Elle n'est pas encore utilisée par les spécialistes.", "success");
      await load(true);
    } catch (error) {
      message(error.message, "error");
    } finally {
      busy = false;
      submit.disabled = false;
      submit.textContent = "Proposer une connaissance";
      if (refresh) refresh.disabled = false;
    }
  });

  list.addEventListener("click", async function (event) {
    const button = event.target && event.target.closest && event.target.closest("button[data-decision]");
    if (!button || busy) return;
    const card = button.closest("[data-item-id]");
    if (!card) return;
    const decision = button.dataset.decision;
    const reviewer = "Direction générale";
    const note = decision === "reject" ? "Preuve insuffisante ou non confirmée." : null;
    busy = true;
    button.disabled = true;
    try {
      const data = await request("/api/knowledge/" + encodeURIComponent(card.dataset.itemId) + "/decision", {
        method: "POST",
        headers: { "Content-Type": "application/json", "Accept": "application/json" },
        body: JSON.stringify({ decision, reviewer, note })
      });
      if (!data.ok) throw new Error(data.message || "La décision n'a pas été enregistrée.");
      message(decision === "validate"
        ? "Connaissance validée. Elle sera désormais fournie à tous les spécialistes de cette carrière."
        : "Proposition rejetée. Elle ne sera pas injectée dans les analyses.", "success");
      await load(true);
    } catch (error) {
      message(error.message, "error");
      button.disabled = false;
    } finally {
      busy = false;
      if (refresh) refresh.disabled = false;
    }
  });

  if (refresh) refresh.addEventListener("click", load);
  document.addEventListener("click", function (event) {
    const trigger = event.target && event.target.closest && event.target.closest('#nav [data-view="diagnostics"]');
    if (trigger) window.setTimeout(load, 180);
  });
  window.DTK_refreshKnowledge = load;
})();