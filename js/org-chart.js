"use strict";
/* Organigramme dynamique : construit depuis /api/staff, donc depuis la partie active.
   Aucun lien hiérarchique n'est inventé à l'affichage ; les rattachements manquants sont signalés. */
(function () {
  const host = document.getElementById("organizationTree");
  const summary = document.getElementById("organizationSummary");
  const status = document.getElementById("organizationStatus");
  const refreshButton = document.getElementById("organizationRefresh");
  const unassignedHost = document.getElementById("organizationUnassigned");
  if (!host || !summary || !status || !unassignedHost) return;

  function escapeHtml(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
    });
  }

  function activeEmployees(people) {
    return people.filter(function (person) {
      return person && person.id && person.name && person.status !== "fired" &&
        person.status !== "dismissed" && !person.visitor && !person.kerbal;
    });
  }

  function renderCard(person, childCount) {
    const id = escapeHtml(person.id);
    const name = escapeHtml(person.name);
    const role = escapeHtml(person.role || "Poste non renseigné");
    const department = escapeHtml(person.dept || "Service non renseigné");
    return '<article class="org-person" data-person-id="' + id + '">' +
      '<div class="org-person-heading"><strong>' + name + '</strong>' +
      (childCount ? '<span class="org-team-size">' + childCount + ' direct report(s)</span>' : '') +
      '</div><span class="org-role">' + role + '</span><span class="org-department">' + department + '</span></article>';
  }

  function renderNode(person, children, visited) {
    if (visited.has(person.id)) return "";
    visited.add(person.id);
    const reports = children.get(person.id) || [];
    const nested = reports.map(function (child) { return renderNode(child, children, visited); }).join("");
    return '<li class="org-node">' + renderCard(person, reports.length) +
      (nested ? '<ul class="org-children">' + nested + '</ul>' : '') + '</li>';
  }

  function render(people) {
    const employees = activeEmployees(people);
    const idCounts = new Map();
    employees.forEach(function (person) { idCounts.set(person.id, (idCounts.get(person.id) || 0) + 1); });
    const byId = new Map();
    employees.forEach(function (person) { if (!byId.has(person.id)) byId.set(person.id, person); });

    const children = new Map(employees.map(function (person) { return [person.id, []]; }));
    const roots = [];
    const unresolved = [];
    employees.forEach(function (person) {
      const bossId = String(person.boss || "").trim();
      if (!bossId) {
        if (person.id === "esteban") roots.push(person);
        else unresolved.push({ person: person, reason: "Aucun responsable défini" });
        return;
      }
      if (bossId === person.id) {
        unresolved.push({ person: person, reason: "Auto-rattachement détecté" });
        return;
      }
      const boss = byId.get(bossId);
      if (!boss) {
        unresolved.push({ person: person, reason: "Responsable absent ou non actif" });
        return;
      }
      children.get(bossId).push(person);
    });

    const visited = new Set();
    const html = roots.map(function (root) { return renderNode(root, children, visited); }).join("");
    employees.forEach(function (person) {
      if (!visited.has(person.id) && !unresolved.some(function (item) { return item.person.id === person.id; })) {
        unresolved.push({ person: person, reason: "Cycle hiérarchique ou rattachement hors direction générale" });
      }
    });

    host.innerHTML = html
      ? '<ul class="org-level org-level-root">' + html + '</ul>'
      : '<p class="org-empty">Aucun directeur général racine n’est défini dans les données de cette partie.</p>';

    unassignedHost.replaceChildren();
    unassignedHost.hidden = unresolved.length === 0;
    if (unresolved.length) {
      const heading = document.createElement("h4");
      heading.textContent = "Rattachements à corriger (" + unresolved.length + ")";
      const list = document.createElement("ul");
      list.className = "org-unassigned-list";
      unresolved.forEach(function (entry) {
        const li = document.createElement("li");
        const name = document.createElement("strong");
        name.textContent = entry.person.name;
        const reason = document.createElement("span");
        reason.textContent = entry.reason;
        li.append(name, reason);
        list.append(li);
      });
      unassignedHost.append(heading, list);
    }

    const managers = employees.filter(function (person) { return (children.get(person.id) || []).length > 0; }).length;
    const duplicateIds = Array.from(idCounts.values()).some(function (count) { return count > 1; });
    const valid = roots.length === 1 && unresolved.length === 0 && visited.size === employees.length && !duplicateIds;
    summary.textContent = employees.length + " personne(s) active(s) · " + managers + " responsable(s) · " +
      unresolved.length + " rattachement(s) à corriger.";
    summary.dataset.state = valid ? "PASS" : "FAIL";
    status.textContent = valid
      ? "Structure hiérarchique cohérente : tous les employés actifs sont rattachés à la direction générale."
      : "La structure est incomplète ou incohérente. Les personnes à rattacher sont listées ci-dessous.";
    host.dataset.state = valid ? "PASS" : "FAIL";
    host.dataset.employeeCount = String(employees.length);
  }

  async function load() {
    if (refreshButton) {
      refreshButton.disabled = true;
      refreshButton.textContent = "Actualisation…";
    }
    status.textContent = "Lecture du registre du personnel…";
    try {
      const response = await fetch("/api/staff", {
        method: "GET", cache: "no-store", credentials: "same-origin",
        headers: { "Accept": "application/json" }
      });
      if (!response.ok) throw new Error("Le registre du personnel répond HTTP " + response.status + ".");
      const data = await response.json();
      if (!data || !Array.isArray(data.people)) throw new Error("Le registre du personnel est invalide.");
      render(data.people);
    } catch (error) {
      host.textContent = "Impossible de charger l’organigramme : " + String(error && error.message || "service indisponible").slice(0, 180);
      summary.textContent = "Données indisponibles";
      summary.dataset.state = "FAIL";
      status.textContent = "Aucun rattachement ne sera déduit d'une liste indisponible.";
      unassignedHost.hidden = true;
    } finally {
      if (refreshButton) {
        refreshButton.disabled = false;
        refreshButton.textContent = "Actualiser";
      }
    }
  }

  if (refreshButton) refreshButton.addEventListener("click", load);
  document.addEventListener("click", function (event) {
    const trigger = event.target && event.target.closest && event.target.closest('#nav [data-view="equipage"]');
    if (trigger) window.setTimeout(load, 180);
  });
  window.DTK_refreshOrganisation = load;
})();