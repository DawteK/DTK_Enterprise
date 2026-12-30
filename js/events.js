/* Journal d'entreprise — événements persistants fournis par le serveur local. */
(function(){
  "use strict";
  const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, c => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[c]));
  const time = value => {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleString("fr-CH",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
  };
  function mount(){
    const host = document.querySelector(".office-log");
    if(!host || document.getElementById("company-events")) return;
    const section = document.createElement("section");
    section.className = "company-events";
    section.id = "company-events";
    section.innerHTML = '<div class="panel-heading"><div><span class="view-kicker">MÉMOIRE DE L’ENTREPRISE</span><h2>Événements récents</h2></div><span class="panel-caption" id="company-events-state">Connexion au journal…</span></div><div class="company-events-list" id="company-events-list"><p class="muted">Chargement du journal…</p></div>';
    host.appendChild(section);
  }
  async function refresh(){
    const list = document.getElementById("company-events-list");
    const state = document.getElementById("company-events-state");
    if(!list) return;
    try{
      const response = await fetch("/api/events?limit=20",{cache:"no-store"});
      if(!response.ok) throw new Error("Serveur indisponible");
      const payload = await response.json();
      const items = Array.isArray(payload.events) ? payload.events : [];
      if(state) state.textContent = "Journal synchronisé";
      list.innerHTML = items.length ? items.map(e =>
        '<article class="company-event"><span class="company-event-time">'+esc(time(e.at))+'</span><div><b>'+esc(e.title)+'</b><p>'+esc(e.detail)+'</p></div><span class="company-event-type">'+esc(e.type)+'</span></article>'
      ).join("") : '<p class="muted">Aucun événement enregistré pour le moment. Les changements KSP et les échanges avec les employés apparaîtront ici.</p>';
    }catch(_){
      if(state) state.textContent = "Serveur local requis";
      list.innerHTML = '<p class="muted">Le journal persistant est disponible lorsque DTK est lancé avec son serveur local.</p>';
    }
  }
  document.addEventListener("DOMContentLoaded",()=>{
    mount();
    refresh();
    window.setInterval(refresh,30000);
  });
})();
