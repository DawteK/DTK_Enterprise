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

  const TYPE_ICON = { satellite:"🛰️", probe:"📡", relay:"📡", ship:"🚀", lander:"🛬",
    rover:"🚙", station:"🛰️", base:"🏗️", plane:"✈️", spaceobject:"☄️", debris:"🗑️",
    eva:"🧑‍🚀", flag:"🚩", unknown:"❔" };
  const SIT_FR = { ORBITING:"en orbite", FLYING:"en vol", SUB_ORBITAL:"suborbital",
    PRELAUNCH:"prêt au tir", LANDED:"posé", SPLASHED:"amerri", ESCAPING:"en fuite",
    DOCKED:"amarré" };
  const SAT_TYPES = new Set(["satellite","probe","relay"]);
  // Pas tes vaisseaux : astéroïdes, débris, drapeaux, objets inconnus, science déployée.
  const NOT_CRAFT = new Set(["spaceobject","asteroid","comet","debris","unknown","flag",
    "eva","deployedsciencecontroller","deployedscience"]);

  function icon(t){ return TYPE_ICON[(t||"").toLowerCase()] || "🛰️"; }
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
    if(s<90) return "màj il y a "+s+" s";
    return "màj il y a "+Math.round(s/60)+" min";
  }

  function render(){
    const box=document.getElementById("kspLive"); if(!box) return;
    box.hidden=false;
    if(!KSP.connected){
      box.className="kspLive off";
      box.innerHTML=`<div class="kspHead"><span class="dot"></span><b>KSP non connecté</b>
        — le HUD affiche la simulation interne. Lance KSP, ouvre kRPC (« Start server »)
        et le pont (<code>play.bat</code>) pour voir ta vraie flotte ici.</div>`;
      return;
    }
    const d=KSP.data||{}, save=d.save||{}, live=d.live||{}, c=counts(d);
    box.className="kspLive on";
    // Programme réel (fonds/science/réputation) — seulement ce qui existe vraiment.
    const prog=[];
    if(save.funds!=null)      prog.push(`<div><span class="kl">Fonds</span><span class="kv">√ ${nfmt(save.funds)}</span></div>`);
    if(save.science!=null)    prog.push(`<div><span class="kl">Science</span><span class="kv">${nfmt(save.science)}</span></div>`);
    if(save.reputation!=null) prog.push(`<div><span class="kl">Réputation</span><span class="kv">${nfmt(save.reputation)}</span></div>`);
    prog.push(`<div><span class="kl">Vaisseaux</span><span class="kv">${c.total}</span></div>`);
    prog.push(`<div><span class="kl">En orbite</span><span class="kv">${c.orbit}</span></div>`);
    prog.push(`<div><span class="kl">Satellites</span><span class="kv">${c.sats}${c.satsOrbit<c.sats?` <small>(${c.satsOrbit} en orbite)</small>`:""}</span></div>`);

    // Flotte réelle : chaque vaisseau représenté (nom, type, situation, corps).
    let fleet="";
    if(c.vs.length){
      fleet=`<div class="kspFleet">`+c.vs.map(v=>{
        const body=v.body?` · ${v.body}`:"";
        const sit=sitFr(v.situation);
        return `<div class="kv-item" title="${(v.type||"")} ${sit}${body}">
          <span class="ic">${icon(v.type)}</span>
          <span class="nm">${v.name||"sans nom"}</span>
          <span class="meta">${sit}${body}</span></div>`;
      }).join("")+`</div>`;
    } else {
      fleet=`<div class="kspEmpty">Aucun vaisseau enregistré pour l'instant — construis et lance depuis KSP.</div>`;
    }
    const trackedLine = c.tracked ? `<div class="kspTracked">+ ${c.tracked} objet(s) suivi(s) (astéroïdes, débris) — hors flotte</div>` : "";

    // Vol en cours (kRPC temps réel).
    let flight="";
    if(live.available && live.situation){
      const name=save.active_vessel || live.name || "Vaisseau actif";
      const bits=[sitFr(live.situation)];
      if(live.body) bits.push("autour de "+live.body);
      if(live.altitude!=null) bits.push(nfmt(live.altitude/1000)+" km d'altitude");
      if(live.apoapsis!=null) bits.push("Ap "+nfmt(live.apoapsis/1000)+" km");
      flight=`<div class="kspFlight"><span class="dot live"></span><b>${name}</b> — ${bits.join(" · ")}</div>`;
    }

    box.innerHTML=`<div class="kspHead"><span class="dot live"></span><b>KSP — EN DIRECT</b>
        <span class="age">${ageTxt()}</span></div>
      <div class="kspProg">${prog.join("")}</div>
      ${flight}
      <div class="kspFleetWrap"><div class="kspFleetTitle">Flotte réelle · ${c.vs.length}</div>${fleet}${trackedLine}</div>`;
  }

  // Écrase les compteurs opérationnels du HUD par la vérité KSP, et neutralise le
  // lancement « au dé ». Appelé après chaque rendu du jeu + à chaque sondage.
  window.DTK_applyKsp=function(){
    if(!KSP.connected) return;
    const c=counts(KSP.data);
    const oc=document.getElementById("orbitCount");
    if(oc) oc.textContent=c.orbit+" en orbite";
    // Carte « Satellites » : vraie valeur.
    document.querySelectorAll("#stats .stat").forEach(st=>{
      const k=st.querySelector(".k"); if(k && /satellites/i.test(k.textContent)){
        const v=st.querySelector(".v"); if(v) v.innerHTML=c.sats+`<small> réels</small>`;
      }
    });
    // Décision fictive « Lancer un satellite » : on la bloque, les tirs se font dans KSP.
    document.querySelectorAll("#actions .act").forEach(b=>{
      const n=b.querySelector(".n"); if(n && /lancer un satellite/i.test(n.textContent)){
        b.setAttribute("disabled","");
        b.classList.add("ksp-locked");
        const dd=b.querySelector(".d"); if(dd) dd.textContent="Piloté depuis KSP — lance ta fusée dans le jeu, le réseau se met à jour ici.";
      }
    });
  };

  async function poll(){
    try{
      const r=await fetch("/api/ksp",{cache:"no-store"});
      const j=await r.json();
      const fresh = j && j.at && (Date.now()-j.at < FRESH_MS) && j.data && Object.keys(j.data).length>0;
      KSP.data=j&&j.data||null; KSP.at=(j&&j.at)||0; KSP.connected=!!fresh;
      KSP.live=!!(fresh && KSP.data.live && KSP.data.live.available);
    }catch(e){ KSP.connected=false; }
    render();
    try{ window.DTK_applyKsp&&window.DTK_applyKsp(); }catch(e){}
    setTimeout(poll, 4000);
  }

  window.DTK_KSP=KSP;
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded", poll);
  else poll();
})();
