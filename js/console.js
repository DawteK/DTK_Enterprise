"use strict";
/* DTK Enterprise — couche d'interface du centre de contrôle.
   Cette couche ne remplace aucun moteur métier : elle organise les vues existantes,
   expose l'état KSP réellement publié par DTK_KSP et mémorise uniquement la disposition UI. */
(function () {
  const app = document.getElementById("app");
  if (!app) return;

  const KEY = "dtk_console_layout_v1";
  const PRESETS = {
    direction: { sidebarWidth: 248, inspectorWidth: 326, sidebarVisible: true, inspectorVisible: true },
    mission:   { sidebarWidth: 218, inspectorWidth: 285, sidebarVisible: true, inspectorVisible: true },
    analysis:  { sidebarWidth: 205, inspectorWidth: 410, sidebarVisible: true, inspectorVisible: true },
    focus:     { sidebarWidth: 225, inspectorWidth: 326, sidebarVisible: true, inspectorVisible: false }
  };
  const DEFAULT = { version: 1, preset: "direction", ...PRESETS.direction };
  let state = load();
  let resizeFrame = 0;

  function clamp(value, min, max) {
    return Math.max(min, Math.min(max, Number(value) || min));
  }
  function load() {
    try {
      const value = JSON.parse(localStorage.getItem(KEY) || "null");
      if (!value || value.version !== 1) return { ...DEFAULT };
      return {
        ...DEFAULT, ...value,
        sidebarWidth: clamp(value.sidebarWidth, 190, 340),
        inspectorWidth: clamp(value.inspectorWidth, 260, 480),
        sidebarVisible: value.sidebarVisible !== false,
        inspectorVisible: value.inspectorVisible !== false
      };
    } catch (_) {
      return { ...DEFAULT };
    }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (_) {}
  }
  function apply() {
    /* La préférence mémorisée reste intacte ; on ne réduit que la largeur effective du shell
       quand l'espace disponible ne permet plus d'afficher les panneaux à leur taille desktop. */
    const compact = window.innerWidth <= 1280;
    const sidebarWidth = compact ? Math.min(state.sidebarWidth, 220) : state.sidebarWidth;
    /* Le panneau d'analyse reste à la largeur demandée dès qu'il est en colonne.
       Sous 1100 px, il passe en tiroir superposé et sa largeur est bornée par le CSS. */
    const inspectorWidth = state.inspectorWidth;
    app.style.setProperty("--dtk-sidebar-w", state.sidebarVisible ? sidebarWidth + "px" : "0px");
    app.style.setProperty("--dtk-sidebar-handle", state.sidebarVisible && window.innerWidth > 820 ? "5px" : "0px");
    app.style.setProperty("--dtk-inspector-w", state.inspectorVisible ? inspectorWidth + "px" : "0px");
    app.style.setProperty("--dtk-inspector-handle", state.inspectorVisible && window.innerWidth > 1100 ? "5px" : "0px");
    app.classList.toggle("sidebar-hidden", !state.sidebarVisible);
    app.classList.toggle("inspector-hidden", !state.inspectorVisible);
    if (!state.inspectorVisible) app.classList.remove("inspector-open");
    updateResizeHandles();
    updateLayoutControls();
  }
  function updateLayoutControls() {
    document.querySelectorAll("[data-layout]").forEach(button => {
      button.setAttribute("aria-pressed", String(button.dataset.layout === state.preset));
    });
    document.querySelectorAll("[data-toggle-panel]").forEach(button => {
      const visible = button.dataset.togglePanel === "sidebar" ? state.sidebarVisible : state.inspectorVisible;
      button.setAttribute("aria-pressed", String(visible));
      const noun = button.dataset.togglePanel === "sidebar" ? "Navigation" : "Noémie";
      button.textContent = (visible ? "Masquer " : "Afficher ") + noun.toLowerCase();
    });
    const menu = document.getElementById("layoutMenu");
    const toggle = document.getElementById("layoutToggle");
    if (toggle) toggle.setAttribute("aria-expanded", String(!!(menu && !menu.hidden)));
    updateInspectorButton();
    updateResizeHandles();
  }
  function updateInspectorButton() {
    const button = document.getElementById("inspectorToggle");
    const backdrop = document.getElementById("inspectorBackdrop");
    const drawerMode = window.matchMedia("(max-width: 1100px)").matches;
    const open = drawerMode ? app.classList.contains("inspector-open") && state.inspectorVisible : state.inspectorVisible;
    if (button) {
      button.setAttribute("aria-expanded", String(open));
      button.setAttribute("aria-label", open ? "Masquer le panneau Noémie" : "Afficher le panneau Noémie");
      button.textContent = open && drawerMode ? "Fermer Noémie" : "Noémie";
    }
    if (backdrop) backdrop.setAttribute("aria-hidden", String(!open || !drawerMode));
  }
  function updateResizeHandles() {
    const sidebar = document.querySelector('[data-resize="sidebar"]');
    const inspector = document.querySelector('[data-resize="inspector"]');
    if (sidebar) {
      sidebar.setAttribute("aria-valuenow", String(state.sidebarWidth));
      sidebar.setAttribute("aria-disabled", String(!state.sidebarVisible || window.matchMedia("(max-width: 820px)").matches));
    }
    if (inspector) {
      inspector.setAttribute("aria-valuenow", String(state.inspectorWidth));
      inspector.setAttribute("aria-disabled", String(!state.inspectorVisible || window.matchMedia("(max-width: 1100px)").matches));
    }
  }
  function setPreset(name) {
    if (!PRESETS[name]) return;
    state = { ...state, ...PRESETS[name], preset: name };
    apply(); save();
  }
  function togglePanel(name) {
    if (name === "sidebar") state.sidebarVisible = !state.sidebarVisible;
    if (name === "inspector") {
      state.inspectorVisible = !state.inspectorVisible;
      if (window.matchMedia("(max-width: 1100px)").matches) {
        app.classList.toggle("inspector-open", state.inspectorVisible);
      }
    }
    state.preset = "custom";
    apply(); save();
  }

  const menu = document.getElementById("layoutMenu");
  const menuToggle = document.getElementById("layoutToggle");
  if (menuToggle && menu) {
    menuToggle.addEventListener("click", () => {
      menu.hidden = !menu.hidden;
      updateLayoutControls();
    });
    document.addEventListener("pointerdown", event => {
      if (!menu.hidden && !menu.contains(event.target) && !menuToggle.contains(event.target)) {
        menu.hidden = true; updateLayoutControls();
      }
    });
    document.addEventListener("keydown", event => {
      if (event.key === "Escape" && !menu.hidden) {
        menu.hidden = true; menuToggle.focus(); updateLayoutControls();
      }
    });
  }
  document.querySelectorAll("[data-layout]").forEach(button => {
    button.addEventListener("click", () => {
      setPreset(button.dataset.layout);
      if (menu) menu.hidden = true;
    });
  });
  document.querySelectorAll("[data-toggle-panel]").forEach(button => {
    button.addEventListener("click", () => togglePanel(button.dataset.togglePanel));
  });
  const reset = document.getElementById("layoutReset");
  if (reset) reset.addEventListener("click", () => {
    state = { ...DEFAULT }; app.classList.remove("inspector-open"); apply(); save(); if (menu) menu.hidden = true;
  });

  /* Redimensionnement des panneaux latéraux. Les largeurs sont mémorisées localement. */
  function bindResize(handle, side) {
    if (!handle) return;
    handle.addEventListener("keydown", event => {
      const direction = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
      if (!direction || handle.getAttribute("aria-disabled") === "true") return;
      event.preventDefault();
      const step = event.shiftKey ? 32 : 12;
      if (side === "sidebar") state.sidebarWidth = clamp(state.sidebarWidth + direction * step, 190, 340);
      else state.inspectorWidth = clamp(state.inspectorWidth - direction * step, 260, 480);
      state.preset = "custom";
      apply();
      save();
    });
    handle.addEventListener("pointerdown", event => {
      if (event.button !== 0) return;
      event.preventDefault();
      handle.classList.add("dragging");
      handle.setPointerCapture(event.pointerId);
      const startX = event.clientX;
      const startWidth = side === "sidebar" ? state.sidebarWidth : state.inspectorWidth;
      const move = pointer => {
        const delta = pointer.clientX - startX;
        if (side === "sidebar") state.sidebarWidth = clamp(startWidth + delta, 190, 340);
        else state.inspectorWidth = clamp(startWidth - delta, 260, 480);
        state.preset = "custom";
        updateResizeHandles();
        if (!resizeFrame) resizeFrame = requestAnimationFrame(() => {
          resizeFrame = 0; apply();
        });
      };
      const end = () => {
        handle.classList.remove("dragging");
        handle.removeEventListener("pointermove", move);
        handle.removeEventListener("pointerup", end);
        handle.removeEventListener("pointercancel", end);
        save();
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", end);
      handle.addEventListener("pointercancel", end);
    });
  }
  bindResize(document.querySelector('[data-resize="sidebar"]'), "sidebar");
  bindResize(document.querySelector('[data-resize="inspector"]'), "inspector");

  const inspectorToggle = document.getElementById("inspectorToggle");
  const inspectorBackdrop = document.getElementById("inspectorBackdrop");
  function closeInspectorDrawer() {
    app.classList.remove("inspector-open");
    updateInspectorButton();
    if (inspectorToggle) inspectorToggle.focus();
  }
  if (inspectorToggle) {
    inspectorToggle.addEventListener("click", () => {
      if (window.matchMedia("(max-width: 1100px)").matches) {
        if (!state.inspectorVisible) { state.inspectorVisible = true; apply(); save(); }
        app.classList.toggle("inspector-open");
        updateInspectorButton();
      } else {
        togglePanel("inspector");
      }
    });
  }
  if (inspectorBackdrop) inspectorBackdrop.addEventListener("click", closeInspectorDrawer);
  window.addEventListener("resize", () => { apply(); updateInspectorButton(); updateResizeHandles(); });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && app.classList.contains("inspector-open")) {
      event.preventDefault();
      closeInspectorDrawer();
    }
  });

  const PAGE = {
    bureau: ["Tableau de bord", "Vue d'ensemble de la carrière et de l'entreprise"],
    mission: ["Missions", "Contrats KSP, préparation, vols et journal de bord"],
    fusees: ["Véhicules", "Analyse des plans, composants, étages et flotte"],
    equipage: ["Personnel", "Employés de l'entreprise et Kerbals de la carrière"],
    reseau: ["Données et réseau", "Informations KSP, réseau de communication et relevés disponibles"],
    finances: ["Finances", "Fonds, science, réputation et historique économique"]
  };
  function updatePage() {
    const current = document.querySelector("#nav [data-view][aria-current],#nav [data-view][aria-current='page']");
    const view = (app.dataset.view || (current && current.dataset.view) || "bureau").toLowerCase();
    const meta = PAGE[view] || PAGE.bureau;
    const title = document.getElementById("viewHeading");
    const desc = document.getElementById("viewDescription");
    const crumb = document.getElementById("viewBreadcrumb");
    if (title) title.textContent = meta[0];
    if (desc) desc.textContent = meta[1];
    if (crumb) crumb.textContent = meta[0].toUpperCase();
  }
  const nav = document.getElementById("nav");
  if (nav) nav.addEventListener("click", () => setTimeout(updatePage, 0));
  new MutationObserver(updatePage).observe(app, { attributes: true, attributeFilter: ["data-view"] });
  if (nav) new MutationObserver(updatePage).observe(nav, { subtree: true, attributes: true, attributeFilter: ["aria-current"] });

  const fmt = (value, suffix) => {
    if (value == null || !Number.isFinite(Number(value))) return "—";
    const n = Number(value);
    return Math.round(n).toLocaleString("fr-CH") + (suffix || "");
  };
  function updateKsp() {
    const ksp = window.DTK_KSP || {};
    const data = ksp.data || {};
    const saveData = data.save || {};
    const connected = !!ksp.connected;
    const live = !!(connected && ksp.live);
    const pill = document.getElementById("kspStatusPill");
    const label = document.getElementById("kspStatusText");
    const side = document.getElementById("sidebarKspText");
    const dot = document.querySelector("#kspStatusPill .status-dot");
    const sideDot = document.querySelector(".sidebar-sync .status-dot");
    const status = live ? "Vol en direct" : connected ? "Carrière synchronisée" : "KSP non connecté";
    if (pill) pill.dataset.state = connected ? (live ? "live" : "waiting") : "offline";
    if (label) label.textContent = status;
    if (side) side.textContent = status;
    if (dot) dot.className = "status-dot " + (live ? "live" : connected ? "warn" : "");
    if (sideDot) sideDot.className = "status-dot " + (live ? "live" : connected ? "warn" : "");
    const resources = {
      shellFunds: [saveData.funds, " $"],
      shellScience: [saveData.science, " pts"],
      shellReputation: [saveData.reputation, ""]
    };
    Object.entries(resources).forEach(([id, [value, suffix]]) => {
      const node = document.getElementById(id);
      if (node) node.textContent = connected ? fmt(value, suffix) : "—";
    });
    const career = document.getElementById("shellCareer");
    const careerChip = document.getElementById("careerChip");
    if (career) {
      const name = data.save_name || data.saveName || saveData.name || saveData.title || "";
      career.textContent = connected ? (name ? String(name) : "Carrière active — nom indisponible") : "Aucune carrière active";
      if (careerChip) careerChip.dataset.state = connected ? "active" : "offline";
    }
  }

  function updatePortrait() {
    const target = document.getElementById("assistantPortrait");
    if (!target || target.dataset.ready) return;
    try {
      const art = window.DTK_ART && window.DTK_ART.portrait ? window.DTK_ART.portrait("noemie", false) : "";
      if (art) target.innerHTML = art;
      else target.textContent = "N";
    } catch (_) { target.textContent = "N"; }
    target.dataset.ready = "1";
  }

  function updateActivity() {
    const target = document.getElementById("shellActivity");
    const source = document.getElementById("log");
    if (!target) return;
    const entries = source ? Array.from(source.querySelectorAll(".entry")).slice(0, 5) : [];
    if (!entries.length) {
      target.innerHTML = '<div class="activity-empty">Aucun événement récent enregistré pour cette carrière.</div>';
      return;
    }
    target.innerHTML = entries.map(entry => {
      const cls = ["good", "warn", "bad"].find(name => entry.classList.contains(name)) || "";
      const time = entry.querySelector(".t");
      const copy = Array.from(entry.childNodes).filter(node => !(node.nodeType === 1 && node.classList.contains("t"))).map(node => node.textContent).join(" ").trim();
      const safe = String(copy).replace(/[&<>"']/g, ch => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" })[ch]);
      const stamp = time ? time.textContent : "";
      return '<div class="shell-activity-item ' + cls + '"><span class="dot" aria-hidden="true"></span><div class="copy">' + safe +
        (stamp ? '<span class="time">' + stamp.replace(/[&<>"]/g, "") + '</span>' : "") + '</div></div>';
    }).join("");
  }

  const log = document.getElementById("log");
  if (log) new MutationObserver(updateActivity).observe(log, { childList: true, subtree: true, characterData: true });
  const kspLink = document.getElementById("kspLink");
  if (kspLink) new MutationObserver(updateKsp).observe(kspLink, { attributes: true, childList: true, subtree: true });
  const secBox = document.getElementById("secBox");
  if (secBox) new MutationObserver(() => {
    const name = secBox.querySelector(".secName");
    const target = document.getElementById("assistantName");
    if (name && target) target.textContent = name.textContent.replace(/Renommer/g, "").trim();
  }).observe(secBox, { childList: true, subtree: true });

  /* Les mises à jour KSP déclenchent une mise à jour immédiate du bandeau, sans nouvelle requête. */
  const previousKspUpdate = window.DTK_onKsp;
  if (typeof previousKspUpdate === "function") {
    window.DTK_onKsp = function () {
      const result = previousKspUpdate.apply(this, arguments);
      updateKsp(); updateActivity();
      return result;
    };
  }
  apply();
  updatePage();
  updateKsp();
  updatePortrait();
  updateActivity();
  window.setInterval(updateKsp, 2500);
})();