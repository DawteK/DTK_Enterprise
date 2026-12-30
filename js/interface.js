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
  const money = value => Number(value || 0).toLocaleString("fr-CH", { minimumFractionDigits:2, maximumFractionDigits:2 });
  let usageBusy = false;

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

  async function refreshApiUsage(){
    const host = $("apiUsage");
    if(!host || usageBusy) return;
    usageBusy = true;
    try {
      const response = await fetch("/api/usage", { cache:"no-store" });
      if(!response.ok) throw new Error("HTTP " + response.status);
      const usage = await response.json();
      const limit = Math.max(0, Number(usage.budget) || 0);
      const spent = Math.max(0, Number(usage.spent) || 0);
      const reserved = Math.max(0, Number(usage.reserved) || 0);
      const available = Math.max(0, Number(usage.available) || 0);
      const committed = spent + reserved;
      const percent = limit > 0 ? Math.min(100, committed / limit * 100) : 0;
      const currency = usage.currency ? " · " + esc(usage.currency) : " · devise des tarifs configurés";
      const byKind = usage.transactionsByKind || {};
      const labels = {
        "anthropic-rp":"Conversations IA",
        "tts-openai":"Voix OpenAI",
        "tts-elevenlabs":"Voix ElevenLabs",
        "stt-openai":"Transcriptions"
      };
      const rows = Object.keys(byKind).filter(key => Number(byKind[key]) > 0).map(key =>
        '<span class="api-usage-type"><b>' + fmt(byKind[key]) + '</b>' + esc(labels[key] || key) + '</span>'
      ).join("");
      let status = "Budget sous contrôle", statusClass = "is-good";
      if(limit > 0 && committed >= limit) { status = "Plafond atteint · nouveaux appels bloqués"; statusClass = "is-bad"; }
      else if(limit > 0 && percent >= 80) { status = "Budget bientôt atteint"; statusClass = "is-warn"; }
      host.innerHTML =
        '<div class="api-usage-head"><div><span class="module-kicker">COÛTS DES SERVICES CONNECTÉS</span><h3>Budget API</h3><p>Indépendant des fonds de ta sauvegarde KSP' + currency + '.</p></div><span class="api-usage-status ' + statusClass + '">' + esc(status) + '</span></div>' +
        '<div class="api-usage-numbers">' +
          '<article><span>Dépensé</span><strong>' + money(spent) + '</strong><small>Coûts comptabilisés</small></article>' +
          '<article><span>Réservé</span><strong>' + money(reserved) + '</strong><small>Appels en cours</small></article>' +
          '<article><span>Disponible</span><strong>' + money(available) + '</strong><small>Avant le plafond mensuel</small></article>' +
        '</div>' +
        '<div class="api-usage-progress" role="progressbar" aria-label="Consommation du budget API" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + Math.round(percent) + '"><span style="width:' + percent.toFixed(1) + '%"></span></div>' +
        '<div class="api-usage-foot"><span>' + money(committed) + ' / ' + money(limit) + '</span><b>' + Math.round(percent) + '% utilisé</b></div>' +
        (rows ? '<div class="api-usage-types">' + rows + '</div>' : '<p class="api-usage-empty">Aucune transaction comptabilisée ce mois-ci.</p>') +
        '<p class="api-usage-note">La voix OpenAI Realtime est comptabilisée à partir des tokens retournés par l’API. ElevenLabs et la transcription Whisper restent estimés selon le texte ou la durée. Les coûts RP sont réconciliés avec les tokens retournés par Anthropic.</p>';
    } catch(error) {
      host.innerHTML = '<div class="api-usage-head"><div><span class="module-kicker">COÛTS DES SERVICES CONNECTÉS</span><h3>Budget API</h3></div><span class="api-usage-status is-muted">Indisponible</span></div><p class="api-usage-empty">Le budget API sera visible lorsque le serveur local est démarré. Aucune transaction n’est déclenchée par cet affichage.</p>';
    } finally {
      usageBusy = false;
    }
  }

  function refresh(){
    const {connected,data,save,live} = kspSnapshot();
    const finance = $("financeView");
    const network = $("networkView");
    if(finance){
      if(!connected){
        finance.innerHTML = '<div class="module-empty"><span class="module-kicker">DONNÉES FINANCIÈRES</span><h2>Finances</h2><p>Les fonds et indicateurs financiers apparaîtront ici lorsque la partie KSP sera connectée.</p><span class="module-state">En attente de KSP</span></div><section class="api-usage" id="apiUsage"><p class="api-usage-loading">Chargement du budget des services IA…</p></section>';
      } else {
        const cards = [
          ["Fonds disponibles",save.funds == null ? "—" : fmt(save.funds)+" $","Solde réel de la sauvegarde KSP"],
          ["Science",save.science == null ? "—" : fmt(save.science),"Points de science KSP"],
          ["Réputation",save.reputation == null ? "—" : fmt(save.reputation),"Réputation KSP"]
        ].filter((x,i)=> i===0 || (i===1 && save.science!=null) || (i===2 && save.reputation!=null));
        finance.innerHTML = '<div class="module-head"><div><span class="module-kicker">RESSOURCES DE LA PARTIE</span><h2>Finances</h2><p>Indicateurs issus de la sauvegarde Kerbal Space Program.</p></div><span class="module-state live-state">Synchronisé avec KSP</span></div><div class="metric-grid">'+cards.map(c=>'<article class="metric-card"><span>'+c[0]+'</span><strong>'+c[1]+'</strong><small>'+c[2]+'</small></article>').join("")+'</div><p class="module-footnote">Aucune projection ni dépense fictive : seuls les chiffres réellement fournis par KSP sont affichés.</p><section class="api-usage" id="apiUsage"><p class="api-usage-loading">Chargement du budget des services IA…</p></section>';
      }
      refreshApiUsage();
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
    window.setInterval(() => {
      if(document.body.dataset.dtkView === "finances") refreshApiUsage();
    }, 20000);
  });
  window.DTK_refreshViews = refresh;
  window.DTK_setView = setView;
})();