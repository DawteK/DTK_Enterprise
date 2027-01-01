"use strict";
/* Organigramme DTK : affichage des rattachements réellement présents dans /api/staff.
   Aucun lien hiérarchique n'est déduit d'un simple intitulé de poste. */
(function () {
  const byId = id => document.getElementById(id);
  const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  })[c]);
  const active = p => p && p.status !== "fired" && p.status !== "inactive";
  const card = (p, note) => '<article class="org-person">' +
    '<div class="org-person-name">' + esc(p.name || p.id) + '</div>' +
    '<div class="org-person-role">' + esc(p.role || "Fonction non renseignée") + '</div>' +
    (p.dept ? '<div class="org-person-dept">' + esc(p.dept) + '</div>' : '') +
    (note ? '<div class="org-person-note">' + esc(note) + '</div>' : '') +
    '</article>';
  function open() {
    const modal = byId("modal"), panel = byId("card");
    if (!modal || !panel) return;
    panel.innerHTML = '<div class="tag" style="color:var(--accent)">Organisation</div>' +
      '<h2>Organigramme de DTK Enterprise</h2><p class="muted">Chargement du registre du personnel…</p>';
    modal.classList.add("on");
    fetch("/api/org", { headers: { "Accept":"application/json" } })
      .then(r => { if (!r.ok) throw new Error("Serveur personnel indisponible (" + r.status + ")"); return r.json(); })
      .then(data => render(panel, Array.isArray(data.people) ? data.people : [], data))
      .catch(err => {
        panel.innerHTML = '<div class="tag" style="color:var(--warn)">Organisation</div><h2>Registre indisponible</h2>' +
          '<p>' + esc(err.message) + '</p><p class="muted">L’organigramme dynamique nécessite le serveur local DTK. Aucune hiérarchie fictive n’est affichée.</p>' +
          '<button class="choice" data-org-close>Fermer</button>';
        panel.querySelector("[data-org-close]").onclick = () => modal.classList.remove("on");
      });
  }
  function render(panel, people, meta) {
    const director = people.find(p => p.id === "esteban");
    const secretary = people.find(p => p.id === "noemie");
    const current = people.filter(active);
    const byDept = new Map();
    current.filter(p => !["esteban","noemie"].includes(p.id)).forEach(p => {
      const key = p.dept || "Service non renseigné";
      if (!byDept.has(key)) byDept.set(key, []);
      byDept.get(key).push(p);
    });
    const direct = current.filter(p => p.boss);
    const unresolved = current.filter(p => !["esteban","noemie"].includes(p.id) && !p.boss);
    const groups = Array.from(byDept.entries()).sort((a,b) => a[0].localeCompare(b[0],"fr")).map(([dept, members]) =>
      '<section class="org-department"><h3>' + esc(dept) + '</h3><div class="org-people">' +
      members.map(p => card(p, p.boss ? "Responsable hiérarchique : " + (people.find(x => x.id === p.boss)?.name || "identifiant " + p.boss) : "Rattachement hiérarchique à renseigner")).join("") +
      '</div></section>').join("");
    panel.innerHTML = '<div class="org-head"><div><div class="tag" style="color:var(--accent)">Organisation vivante</div>' +
      '<h2>Organigramme de DTK Enterprise</h2><p class="muted">' + ((meta && meta.counts && meta.counts.active) || current.length) + ' personnes actives · ' + ((meta && meta.counts && meta.counts.departments) || byDept.size) + ' services · référentiel serveur validé</p></div>' +
      '<button class="tool" data-org-refresh>Actualiser</button></div>' +
      '<section class="org-director">' + (director ? card(director,"Direction générale — décision finale") : '<p>Directeur non renseigné.</p>') + '</section>' +
      '<section class="org-liaison"><div class="org-liaison-label">Liaison de direction · hors chaîne hiérarchique des spécialistes</div>' +
      (secretary ? card(secretary,"Interlocutrice du directeur : oriente les demandes, sollicite les responsables et synthétise leurs retours. Elle ne les dirige pas.") : '<p>Noémie n’est pas présente dans le registre.</p>') + '</section>' +
      '<div class="org-section-title">Services et équipes</div>' + (groups || '<p class="muted">Aucun service actif renseigné.</p>') +
      '<section class="org-audit"><strong>Contrôle de cohérence des rattachements</strong><p>' +
      (unresolved.length ? unresolved.length + ' personne(s) sans champ boss : ' + unresolved.map(p => esc(p.name)).join(", ") + '.' : 'Tous les employés hors direction possèdent un rattachement boss.') +
      '</p><p class="muted">Les équipes sont regroupées par service. Un rattachement hiérarchique n’est affirmé que si le champ boss existe dans le registre. Les intitulés de poste seuls ne suffisent pas à inventer une relation.</p></section>' +
      '<button class="choice" data-org-close>Fermer</button>';
    panel.querySelector("[data-org-close]").onclick = () => byId("modal").classList.remove("on");
    panel.querySelector("[data-org-refresh]").onclick = open;
  }
  const button = byId("t-org");
  if (button) button.addEventListener("click", open);
  window.DTK_ORG = { open };
})();