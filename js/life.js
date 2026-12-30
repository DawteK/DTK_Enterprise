/* Vie interne de DTK — scénarios simulés, réunions suggérées et initiatives soumises au PDG. */
(function(){
  "use strict";
  const esc = v => String(v == null ? "" : v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const when = v => { const d=new Date(v); return Number.isNaN(d.getTime())?"":d.toLocaleString("fr-CH",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}); };
  let busy=false, staffNames={};
  function mount(){
    const host=document.querySelector(".office-log");
    if(!host || document.getElementById("company-life")) return;
    const el=document.createElement("section");
    el.className="company-life";
    el.id="company-life";
    el.innerHTML='<div class="panel-heading"><div><span class="view-kicker">VIE DE L’ENTREPRISE</span><h2>Activité des équipes</h2></div><span class="panel-caption" id="life-state">Initialisation…</span></div><p class="life-disclaimer">Simulation narrative : ces éléments sont des scénarios, pas des conversations ou réunions réellement exécutées.</p><div class="life-stats" id="life-stats"></div><div class="life-feed" id="life-feed"><p class="muted">Chargement de l’activité interne…</p></div><div class="life-subhead">Initiatives suggérées à la direction</div><div id="life-initiatives"><p class="muted">Aucune initiative en attente.</p></div>';
    host.appendChild(el);
    el.addEventListener("click",handleClick);
  }
  function render(data){
    const stats=document.getElementById("life-stats"), feed=document.getElementById("life-feed"), init=document.getElementById("life-initiatives"), status=document.getElementById("life-state");
    if(!feed)return;
    if(status)status.textContent="Simulation active · "+(data.unread||0)+" non lu(s)";
    if(stats)stats.innerHTML='<span><b>'+esc(data.stats.interactions||0)+'</b> scénarios internes</span><span><b>'+esc(data.stats.meetings||0)+'</b> réunions suggérées</span><span><b>'+esc(data.pendingInitiatives||0)+'</b> initiatives à examiner</span>';
    const names=staffNames;
    feed.innerHTML=(data.feed||[]).slice(0,14).map(x=>{
      const who=(x.people||[]).map(id=>names[id]||id).join(" · ");
      return '<article class="life-item '+(x.read?"":"unread")+'"><div class="life-item-meta"><span>'+esc(when(x.at))+'</span><span>'+esc(x.kind==="scenario"?"Scénario":x.kind==="meeting_suggestion"?"Suggestion de réunion":x.kind==="initiative_suggestion"?"Suggestion d’initiative":x.kind==="decision"?"Décision":x.kind)+'</span></div><b>'+esc(x.title)+'</b><p>'+esc(x.detail)+'</p>'+(who?'<small>'+esc(who)+'</small>':'')+'</article>';
    }).join("")||'<p class="muted">La simulation commence. Les scénarios internes apparaîtront au fil du temps.</p>';
    init.innerHTML=(data.initiatives||[]).filter(x=>x.status==="pending").map(x=>'<article class="life-initiative"><div><b>'+esc(x.title)+'</b><p>'+esc(x.detail)+'</p><small>'+esc(when(x.at))+' · '+esc(names[x.owner]||x.owner)+'</small></div><div class="life-actions"><button type="button" data-life-decision="approved" data-life-id="'+esc(x.id)+'">Retenir</button><button type="button" data-life-decision="declined" data-life-id="'+esc(x.id)+'">Refuser</button></div></article>').join("")||'<p class="muted">Aucune initiative en attente de décision.</p>';
  }
  async function refresh(){
    if(busy)return;
    busy=true;
    try{
      if(!Object.keys(staffNames).length){
        const sr=await fetch("/api/staff",{cache:"no-store"});
        if(sr.ok){const sj=await sr.json();(sj.people||[]).forEach(p=>{staffNames[p.id]=p.name||p.id;});}
      }
      const r=await fetch("/api/life",{cache:"no-store"});if(!r.ok)throw new Error();render(await r.json());
    }
    catch(_){const s=document.getElementById("life-state");if(s)s.textContent="Serveur local requis";}
    finally{busy=false;}
  }
  async function handleClick(e){
    const b=e.target.closest("[data-life-decision]");
    if(!b)return;
    b.disabled=true;
    try{
      const r=await fetch("/api/life/initiative/"+encodeURIComponent(b.dataset.lifeId)+"/decision",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({decision:b.dataset.lifeDecision})});
      if(!r.ok)throw new Error();
      await refresh();
    }catch(_){b.disabled=false;b.textContent="Erreur";}
  }
  document.addEventListener("DOMContentLoaded",()=>{mount();refresh();window.setInterval(refresh,60000);});
})();
