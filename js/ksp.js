/* ===== DTK Enterprise — lien direct avec Kerbal Space Program =====
   Lit l'état RÉEL de la partie (via le serveur local /api/ksp, alimenté par le pont)
   et le reflète dans le HUD : fonds / science / réputation réels, et CHAQUE vaisseau
   et satellite de ta sauvegarde, représenté fidèlement. Rien de fictif.
   Quand KSP est connecté, les compteurs opérationnels du HUD montrent la vérité du jeu
   et le lancement « au dé » est désactivé (les tirs se font dans KSP). Hors-ligne, la
   simulation interne du jeu reste intacte. */
(function(){
  const KSP = { data:null, at:0, connected:false, live:false };
  const FRESH_MS = 120*1000;   // au-delà, on considère KSP déconnecté (le pont rafraîchit ~toutes les 6 s)

  const SIT_FR = { ORBITING:"en orbite", FLYING:"en vol", SUB_ORBITAL:"suborbital",
    PRELAUNCH:"prêt au tir", LANDED:"posé", SPLASHED:"amerri", ESCAPING:"en fuite",
    DOCKED:"amarré" };
  const TRAIT = { Pilot:"Pilote", Engineer:"Ingénieur", Scientist:"Scientifique", Tourist:"Touriste" };
  const LOST = { Dead:"décès en mission", Missing:"disparition en mission" };
  const SAT_TYPES = new Set(["satellite","probe","relay"]);
  // Pas tes vaisseaux : astéroïdes, débris, drapeaux, objets inconnus, science déployée.
  const NOT_CRAFT = new Set(["spaceobject","asteroid","comet","debris","unknown","flag",
    "eva","deployedsciencecontroller","deployedscience"]);

  function sitFr(s){ s=(s||"").toUpperCase(); return SIT_FR[s] || (s? s.toLowerCase() : ""); }
  function nfmt(n){ return (n==null||isNaN(n)) ? "—" : Math.round(n).toLocaleString("fr-CH"); }

  // Source des vaisseaux : la vue temps réel kRPC si dispo, sinon la sauvegarde.
  function vesselList(d){
    const live=(d&&d.live)||{}, save=(d&&d.save)||{};
    if(live.available && Array.isArray(live.vessels_all) && live.vessels_all.length) return live.vessels_all;
    return Array.isArray(save.vessels)? save.vessels : [];
  }
  function counts(d){
    const all=vesselList(d);
    const craft=all.filter(v=>!NOT_CRAFT.has((v.type||"").toLowerCase()));
    const tracked=all.length-craft.length;   // astéroïdes/débris : suivis, mais pas ta flotte
    const inOrbit=craft.filter(v=>(v.situation||"").toUpperCase()==="ORBITING");
    const sats=craft.filter(v=>SAT_TYPES.has((v.type||"").toLowerCase()));
    const satsOrbit=sats.filter(v=>(v.situation||"").toUpperCase()==="ORBITING");
    return { total:craft.length, orbit:inOrbit.length, sats:sats.length, satsOrbit:satsOrbit.length, vs:craft, tracked };
  }
  function ageTxt(){
    const s=Math.max(0,Math.round((Date.now()-KSP.at)/1000));
    if(s<90) return "Mis à jour il y a "+s+" s";
    return "Mis à jour il y a "+Math.round(s/60)+" min";
  }
  const dec=(v,d=1)=>v==null||!Number.isFinite(Number(v))?"—":Number(v).toLocaleString("fr-CH",{maximumFractionDigits:d});
  const metric=(label,value)=>`<div class="kspMetric"><span>${label}</span><b>${value}</b></div>`;

  function render(){
    const box=document.getElementById("kspLive"), fleetBox=document.getElementById("kspFleet"),
      hangarBox=document.getElementById("kspHangar"), crewBox=document.getElementById("kspCrew"); if(!box||!fleetBox) return;
    box.hidden=fleetBox.hidden=hangarBox.hidden=crewBox.hidden=!KSP.connected;   // hors ligne, la zone « mission » dit quoi faire
    if(!KSP.connected) return;
    const d=KSP.data||{}, save=d.save||{}, live=d.live||{}, c=counts(d);
    // Programme réel : seulement ce qui existe vraiment. Les fonds d'abord, en grand.
    const fig=[];
    if(save.funds!=null)      fig.push(`<div class="fig main"><span class="kl">Fonds</span><span class="kv">${usd(save.funds)}</span></div>`);
    if(save.science!=null)    fig.push(`<div class="fig"><span class="kl">Science</span><span class="kv">${nfmt(save.science)}</span></div>`);
    if(save.reputation!=null) fig.push(`<div class="fig"><span class="kl">Réputation</span><span class="kv">${nfmt(save.reputation)}</span></div>`);

    // En-tête d'état : le pont peut lire la sauvegarde même lorsque kRPC est indisponible.
    const liveBadge=live.available
      ? '<span class="kspStatus live">Télémétrie en direct</span>'
      : '<span class="kspStatus saved">Données de sauvegarde</span>';

    // Vol en cours (kRPC temps réel).
    let flight="";
    if(live.available && live.situation){
      const name=live.vessel || save.active_vessel || "Vaisseau actif";
      const bits=[sitFr(live.situation)];
      if(live.body) bits.push("autour de "+live.body);
      if(live.altitude_m!=null) bits.push(nfmt(live.altitude_m/1000)+" km d'altitude");
      if(live.apoapsis_m!=null) bits.push("Ap "+nfmt(live.apoapsis_m/1000)+" km");
      flight=`<div class="kspFlight kspFlightHead"><div><span class="kspEyebrow">Vaisseau actif</span><b>${esc(name)}</b></div><span class="kspSituation">${esc(bits.join(" · "))}</span></div>`;
    }
    const telemetry=live.available && live.situation?[
      metric("Altitude",live.altitude_m==null?"—":dec(live.altitude_m/1000,2)+" km"),
      metric("Vitesse",live.speed_ms==null?"—":dec(live.speed_ms,1)+" m/s"),
      metric("Apoapside",live.apoapsis_m==null?"—":dec(live.apoapsis_m/1000,2)+" km"),
      metric("Périapside",live.periapsis_m==null?"—":dec(live.periapsis_m/1000,2)+" km"),
      metric("Masse",live.mass_t==null?"—":dec(live.mass_t,2)+" t"),
      metric("Poussée",live.thrust_kN==null?"—":dec(live.thrust_kN,1)+" kN"),
      metric("Temps de mission",live.met==null?"—":"T+"+dec(live.met,0)+" s"),
      metric("Pièces",live.part_count==null?"—":nfmt(live.part_count))
    ].join(""):"";
    const active=d.vessel&&d.vessel.ok?d.vessel:null;
    const stages=active&&Array.isArray(active.stages)?active.stages:[];
    // Résumé de flotte dans le tableau de bord : uniquement les vaisseaux présents dans KSP.
    const countN=(v,one,many)=>v+" "+(v>1?many:one);
    const fleetSummary=[
      countN(c.total,"vaisseau","vaisseaux"),
      countN(c.orbit,"vaisseau en orbite","vaisseaux en orbite"),
      countN(c.sats,"satellite","satellites")
    ].join(" · ");
    const fleetRows=c.vs.slice(0,5).map(v=>'<li><b>'+esc(v.name||"Vaisseau sans nom")+'</b><span>'+esc(sitFr(v.situation)||"Situation inconnue")+(v.body?" · "+esc(v.body):"")+'</span></li>').join("");
    const fleetPreview='<section class="kspFleetPreview" aria-label="Résumé de la flotte">+'+
      '<div class="kspSubHead"><div><b>Flotte de la carrière</b><span>'+esc(fleetSummary)+'</span></div><span>'+c.satsOrbit+' satellite(s) en orbite</span></div>'+
      (c.total?'<ul class="kspFleetRows">'+fleetRows+'</ul>'+(c.total>5?'<p class="kspTracked">Et '+(c.total-5)+' autres vaisseaux dans la carrière.</p>':""):'<p class="kspFleetEmpty">Aucun vaisseau enregistré pour le moment.</p>')+
      (c.tracked?'<p class="kspTracked">'+countN(c.tracked,"objet suivi hors flotte","objets suivis hors flotte")+' (débris, astéroïdes ou objets de mission).</p>':"")+
      '</section>';
    const stageHtml=stages.length?`<section class="kspStages" aria-label="Performances de chaque étage">
      <div class="kspSubHead"><div><b>Performances par étage</b><span>${esc(active.name||"Vaisseau actif")}</span></div><span>Calculs natifs de KSP</span></div>
      <div class="kspStageList">${stages.map(s=>`<article class="kspStage">
        <b>Étage ${nfmt(s.stage)}</b>
        <span>Δv vide <strong>${dec(s.vac,0)} m/s</strong></span>
        <span>Δv mer <strong>${dec(s.asl,0)} m/s</strong></span>
        <span>TWR <strong>${dec(s.twr,2)}</strong></span>
        <span>Combustion <strong>${dec(s.burn,1)} s</strong></span>
      </article>`).join("")}</div>
    </section>`:"";
    box.innerHTML=`<div class="kspHudHead"><div><span class="kspEyebrow">Centre de contrôle</span><b>État de la partie</b></div><div class="kspHudState">${liveBadge}<span class="age">${ageTxt()}</span></div></div>
      <div class="figs">${fig.join("")}</div>
      ${flight}
      ${telemetry?'<div class="kspTelemetry" aria-label="Télémétrie du vaisseau">'+telemetry+'</div>':""}
      ${fleetPreview}
      ${stageHtml}`;

    // Flotte réelle : chaque vaisseau représenté (nom, type, situation, corps).
    const n=(v,un,pl)=>v+" "+(v>1?pl:un);
    const sum=[n(c.total,"vaisseau","vaisseaux"), c.orbit+" en orbite", n(c.sats,"satellite","satellites")].join(", ");
    fleetBox.innerHTML=`<h3 class="secHead">Flotte <span>${c.total?sum:"aucun vaisseau pour l'instant"}</span></h3>
      <div class="fleetList">${c.vs.map(v=>`<div class="kv-item">
          <span class="nm">${esc(v.name||"sans nom")}</span>
          <span class="meta">${esc(sitFr(v.situation)+(v.body?" · "+v.body:""))}</span></div>`).join("")}</div>
      ${c.tracked?`<div class="kspTracked">+ ${n(c.tracked,"objet suivi","objets suivis")} hors flotte (astéroïdes, débris)</div>`:""}`;

    // Hangar : les fusées dessinées dans cette partie. Astronautes : l'équipage recruté.
    const line=(a,b)=>`<div class="kv-item"><span class="nm">${esc(a)}</span><span class="meta">${esc(b)}</span></div>`;
    const plans=Array.isArray(d.fleet)?d.fleet:[];
    hangarBox.innerHTML=`<h3 class="secHead">Hangar <span>${plans.length?n(plans.length,"plan","plans"):"aucun plan enregistré, dessine ta première fusée dans KSP"}</span></h3>
      <div class="fleetList">${plans.map(p=>line(p.ship||p.file||"sans nom", [n(p.parts||0,"pièce","pièces"),p.stages?n(p.stages,"étage","étages"):"",p.mass?p.mass.toLocaleString("fr-CH",{maximumFractionDigits:1})+" t":"",p.twr?"poussée/poids "+p.twr.toLocaleString("fr-CH",{maximumFractionDigits:1})+(p.twr<1?", trop lourd":""):""].filter(Boolean).join(", "))).join("")}</div>`;
    const crew=(Array.isArray(save.crew)?save.crew:[]).slice().sort((a,b)=>(LOST[a.state]?1:0)-(LOST[b.state]?1:0));
    const alive=crew.filter(k=>!LOST[k.state]), away=alive.filter(k=>k.state==="Assigned").length;
    crewBox.innerHTML=`<h3 class="secHead">Astronautes <span>${alive.length?n(alive.length,"actif","actifs")+(away?", "+away+" en mission":""):"aucun pour l'instant"}</span></h3>
      <ul class="cards">${crew.map(k=>`<li class="pcard${LOST[k.state]?" lost":""}"><span class="pic">${window.DTK_ART.helmet(k.trait,k.name)}</span><span><b>${esc(k.name)}</b><span>${esc(TRAIT[k.trait]||k.trait||"")}</span><span class="st">${LOST[k.state]||(k.state==="Assigned"?"en mission":"disponible")}</span></span></li>`).join("")}</ul>`;
  }

  // Signature des données réelles : on ne reconstruit le DOM que quand elle change.
  function dsig(d){
    if(!d) return "none";
    const s=d.save||{}, l=d.live||{};
    const vl=(l.available && Array.isArray(l.vessels_all) && l.vessels_all.length)?l.vessels_all:(Array.isArray(s.vessels)?s.vessels:[]);
    const vs=vl.map(v=>(v.name||"")+":"+(v.situation||"")+":"+(v.body||"")).join("|");
    const q=JSON.stringify(d.quests||0)+(d.finished||[]).map(x=>x.at).join(",");
    const fl=l.available?[l.situation,l.vessel,Math.round(l.altitude_m||0),Math.round(l.speed_ms||0),Math.round(l.apoapsis_m||0),Math.round(l.periapsis_m||0),Math.round(l.mass_t||0),Math.round(l.thrust_kN||0),Math.round(l.met||0)].join(":"):"";
    const native=d.vessel||{};
    const stageSig=JSON.stringify([native.scene,native.name,native.mass,native.stages||[]]);
    return [JSON.stringify([d.network,d.telecom]),JSON.stringify(d.atelier||0).length,(d.atelier||{}).total,s.mode,s.funds,s.science,s.reputation,(s.crew||[]).map(k=>k.name+k.state).join(","),(d.fleet||[]).map(p=>p.ship+p.parts+"/"+p.stages).join(","),vs,q,fl,stageSig].join("~");
  }
  let lastSig=null, lastConn=null;
  let seq=0;
  async function refresh(){
    const mine=++seq;
    try{
      const r=await fetch("/api/ksp",{cache:"no-store"});
      const j=await r.json();
      if(mine!==seq) return;   // une lecture plus récente est partie : celle-ci peut venir de la partie d'avant
      const fresh = j && j.at && (Date.now()-j.at < FRESH_MS) && j.data && Object.keys(j.data).length>0;
      KSP.data=j&&j.data||null; KSP.at=(j&&j.at)||0; KSP.connected=!!fresh;
      KSP.live=!!(fresh && KSP.data.live && KSP.data.live.available);
    }catch(e){ if(mine!==seq) return; KSP.connected=false; }
    const nsig = KSP.connected ? dsig(KSP.data) : "off";
    if(nsig!==lastSig || KSP.connected!==lastConn){
      lastSig=nsig; lastConn=KSP.connected;
      render();
      try{ window.DTK_onKsp&&window.DTK_onKsp(); }catch(e){}
    } else {
      // Rien n'a changé : on ne reconstruit pas le DOM, on rafraîchit juste l'horodatage.
      const age=document.querySelector("#kspLive .age"); if(age) age.textContent=ageTxt();
    }
  }
  async function poll(){ await refresh(); setTimeout(poll, 4000); }
  KSP.refresh=refresh;
  // On entre dans une partie : la prochaine lecture compte comme nouvelle, même si les chiffres n'ont pas bougé.
  KSP.reset=()=>{ KSP.connected=false; lastSig=lastConn=null; };

  window.DTK_KSP=KSP;
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded", poll);
  else poll();
})();
