/* ===== DTK Enterprise — navigation du bureau immersif ===== */
(function(){
  "use strict";
  const $ = id => document.getElementById(id);
  const tabs = ["bureau","mission","fusees","reseau","finances"];
  const views = {
    bureau:"view-bureau", mission:"view-mission", fusees:"view-fusees",
    reseau:"view-reseau", finances:"view-finances"
  };
  const esc = value => String(value == null ? "" : value).replace(/[&<>"']/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[ch]));
  const fmt = value => value == null || !Number.isFinite(Number(value))
    ? "—" : Math.round(Number(value)).toLocaleString("fr-CH");

  function setView(name){
    if(name === "equipage"){
      const staff = $("t-staff"); if(staff) staff.click();
      return;
    }
    if(!views[name]) return;
    tabs.forEach(key => {
      const view = $(views[key]);
      const tab = $("nav-"+key);
      if(view) view.hidden = key !== name;
      if(tab){
        const active = key === name;
        tab.classList.toggle("active", active);
        if(active) tab.setAttribute("aria-current","page");
        else tab.removeAttribute("aria-current");
      }
    });
    document.body.dataset.dtkView = name;
    refresh();
  }

  function kspSnapshot(){
    const k = window.DTK_KSP;
    const d = k && k.data;
    return {connected:!!(k && k.connected && d), data:d || {}, save:(d && d.save) || {}, live:(d && d.live) || {}};
  }

  function refresh(){
    const {connected,data,save,live} = kspSnapshot();
    const finance = $("financeView");
    const network = $("networkView");
    if(finance){
      if(!connected){
        finance.innerHTML = '<div class="module-empty"><span class="module-kicker">DONNÉES FINANCIÈRES</span><h2>Finances</h2><p>Les fonds et indicateurs financiers apparaîtront ici lorsque la partie KSP sera connectée.</p><span class="module-state">En attente de KSP</span></div>';
      } else {
        const cards = [
          ["Fonds disponibles",save.funds == null ? "—" : fmt(save.funds)+" $","Solde réel de la sauvegarde KSP"],
          ["Science",save.science == null ? "—" : fmt(save.science),"Points de science KSP"],
          ["Réputation",save.reputation == null ? "—" : fmt(save.reputation),"Réputation KSP"]
        ].filter((x,i)=> i===0 || (i===1 && save.science!=null) || (i===2 && save.reputation!=null));
        finance.innerHTML = '<div class="module-head"><div><span class="module-kicker">RESSOURCES DE LA PARTIE</span><h2>Finances</h2><p>Indicateurs issus de la sauvegarde Kerbal Space Program.</p></div><span class="module-state live-state">Synchronisé avec KSP</span></div><div class="metric-grid">'+cards.map(c=>'<article class="metric-card"><span>'+c[0]+'</span><strong>'+c[1]+'</strong><small>'+c[2]+'</small></article>').join("")+'</div><p class="module-footnote">Aucune projection ni dépense fictive : seuls les chiffres réellement fournis par KSP sont affichés.</p>';
      }
    }
    if(network){
      const vessels = (live.available && Array.isArray(live.vessels_all) && live.vessels_all.length)
        ? live.vessels_all : (Array.isArray(save.vessels) ? save.vessels : []);
      const sats = vessels.filter(v=>["satellite","probe","relay"].includes(String(v.type||"").toLowerCase()));
      const relays = sats.filter(v=>String(v.type||"").toLowerCase()==="relay");
      const orbit = sats.filter(v=>String(v.situation||"").toUpperCase()==="ORBITING");
      if(!connected){
        network.innerHTML = '<div class="module-empty"><span class="module-kicker">INFRASTRUCTURE ORBITALE</span><h2>Réseau</h2><p>Le réseau sera renseigné à partir des satellites et relais présents dans ta sauvegarde KSP.</p><span class="module-state">En attente de KSP</span></div>';
      } else {
        network.innerHTML = '<div class="module-head"><div><span class="module-kicker">INFRASTRUCTURE ORBITALE</span><h2>Réseau</h2><p>Éléments identifiés dans la sauvegarde KSP.</p></div><span class="module-state live-state">Synchronisé avec KSP</span></div><div class="metric-grid"><article class="metric-card"><span>Satellites & sondes</span><strong>'+sats.length+'</strong><small>Objets de type satellite, sonde ou relais</small></article><article class="metric-card"><span>En orbite</span><strong>'+orbit.length+'</strong><small>Situation orbitale déclarée par KSP</small></article><article class="metric-card"><span>Relais</span><strong>'+relays.length+'</strong><small>Vaisseaux identifiés comme relais</small></article></div>'+(sats.length?'<div class="module-list">'+sats.map(v=>'<div class="module-list-row"><span class="module-list-icon">⌁</span><span><b>'+esc(v.name||"Satellite sans nom")+'</b><small>'+esc(v.type||"Objet orbital")+' · '+esc(v.situation||"Situation inconnue")+(v.body?" · "+esc(v.body):"")+'</small></span></div>').join("")+'</div>':'<p class="module-footnote">Aucun satellite, sonde ou relais détecté dans la sauvegarde actuelle.</p>');
      }
    }
  }

  document.addEventListener("DOMContentLoaded",()=>{
    tabs.forEach(key=>{
      const tab=$("nav-"+key);
      if(tab) tab.addEventListener("click",()=>setView(key));
    });
    document.querySelectorAll("[data-go]").forEach(button=>button.addEventListener("click",()=>setView(button.dataset.go)));
    const crew=$("nav-equipage");
    if(crew) crew.addEventListener("click",()=>setView("equipage"));
    const menu=$("nav-menu");
    if(menu) menu.addEventListener("click",()=>{ const b=$("savemenu"); if(b)b.click(); });
    setView("bureau");
  });
  window.DTK_refreshViews = refresh;
  window.DTK_setView = setView;
})();