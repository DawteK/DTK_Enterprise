"use strict";
/* ===== DTK Enterprise : le bureau vivant =====
   Le décor avec l'équipe autour du directeur, les objets à ouvrir, et les panneaux Mission,
   Fusées, Réseau, Finances et Équipage. Tous les chiffres viennent de la partie KSP ; ce qui est
   calculé ici (vitesse gagnée, minimum à atteindre) est annoncé comme un calcul. */
(function(){
  const $=id=>document.getElementById(id);
  const VIEWS=["bureau","mission","fusees","reseau","finances","equipage"];
  const nf=n=>n==null||isNaN(n)?"—":Math.round(n).toLocaleString("fr-CH");
  const nd=(n,d)=>Number(n).toLocaleString("fr-CH",{maximumFractionDigits:d==null?1:d});
  const LOST={Dead:1,Missing:1};
  let view="bureau", pickRocket=null, hist=[], histKey="";
  const put=(el,html)=>{ if(el&&el.__html!==html){ el.__html=html; el.innerHTML=html; return true; } return false; };   // ne pas recréer ce qui n'a pas changé

  /* ----- taille : une page 16:9, agrandie d'un bloc sur les grands écrans ----- */
  function fit(){
    const w=innerWidth, h=innerHeight, big=w>=1000&&h>=540;
    document.documentElement.classList.toggle("onepage",big);
    document.documentElement.style.setProperty("--z",big?Math.max(.72,Math.min(w/1600,h/900,2.4)).toFixed(3):1);
  }
  addEventListener("resize",fit); fit();

  /* ----- le décor ----- */
  // Places autour du bureau : la première est face au directeur.
  const SEAT=[[1278,744,1],[1476,744,.955],[1078,744,.955],[885,744,.92]];   // milieu, plateau du bureau, taille
  const tag=(x,y,t,w)=>`<rect x="${x-w/2}" y="${y}" width="${w}" height="34" rx="6" fill="#0b1114"/><text x="${x}" y="${y+23}" text-anchor="middle" font-size="18" font-weight="600" fill="#f3efe6">${t}</text>`;
  function drawScene(){
    const box=$("scene"); if(!box||box.firstChild) return;
    box.innerHTML=`<svg role="group" aria-label="Le bureau du directeur" viewBox="0 100 1600 900" preserveAspectRatio="xMaxYMax slice">
<defs><linearGradient id="sk" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c4252"/><stop offset=".5" stop-color="#5d8a90"/><stop offset=".82" stop-color="#e9b078"/><stop offset="1" stop-color="#f29a5e"/></linearGradient><linearGradient id="wa" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0d1417"/><stop offset="1" stop-color="#141d21"/></linearGradient><linearGradient id="dk" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#3a261d"/><stop offset=".55" stop-color="#6d4833"/><stop offset="1" stop-color="#3a261d"/></linearGradient><linearGradient id="gl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f0c48c" stop-opacity=".34"/><stop offset="1" stop-color="#f0c48c" stop-opacity="0"/></linearGradient></defs>
<g aria-hidden="true"><rect x="-1600" width="3200" height="1000" fill="url(#wa)"/>
<rect x="700" y="-300" width="900" height="380" fill="#1c4252"/><rect x="700" y="80" width="900" height="500" fill="url(#sk)"/>
<path d="M700 512C820 498 900 506 1010 496C1140 484 1250 502 1380 490C1470 482 1540 492 1600 486L1600 600L700 600Z" fill="#8a5f52"/>
<path d="M700 540C900 530 1120 538 1300 532C1420 528 1520 534 1600 530L1600 660L700 660Z" fill="#2c4146"/>
<g fill="#0f181c"><rect x="838" y="250" width="4" height="290"/><rect x="862" y="250" width="4" height="290"/><rect x="838" y="250" width="28" height="3"/><rect x="851" y="214" width="2" height="38"/><rect x="866" y="292" width="36" height="4"/><rect x="866" y="372" width="30" height="4"/><rect x="800" y="536" width="150" height="8"/><rect x="766" y="330" width="2" height="208"/><rect x="960" y="330" width="2" height="208"/><path d="M1452 540L1452 470L1540 470L1540 540Z"/><rect x="1476" y="446" width="3" height="26"/><path d="M1000 540L1000 516L1090 516L1090 540Z"/></g>
<path d="M838 253L866 282L838 311L866 340L838 369L866 398L838 427L866 456L838 485L866 514L838 540" stroke="#0f181c" stroke-width="2" fill="none"/>
<g fill="#f3b27c"><circle cx="852" cy="213" r="2.6"/><circle cx="767" cy="329" r="2.2"/><circle cx="961" cy="329" r="2.2"/><rect x="1462" y="484" width="68" height="4" opacity=".75"/><rect x="1008" y="524" width="26" height="3" opacity=".7"/></g>
<g fill="#080d10"><rect x="692" y="-300" width="10" height="940"/><rect x="996" y="-300" width="6" height="940"/><rect x="1300" y="-300" width="6" height="940"/><rect x="692" y="632" width="908" height="12"/></g></g>
<g id="seats"></g>
<g aria-hidden="true"><path d="M640 742L1600 742L1600 1000L600 1000Z" fill="url(#dk)"/><path d="M640 742L1600 742L1600 747L638.5 747Z" fill="#8a6148"/>
<path d="M655 566L735 566L812 742L620 742Z" fill="url(#gl)"/><path d="M690 742L690 562L738 548" stroke="#90887c" stroke-width="3" fill="none"/><path d="M652 560L742 544L744 554L654 570Z" fill="#2b3135"/><path d="M654 568L744 552L744 555L654 571Z" fill="#ffe0ae"/><rect x="664" y="737" width="54" height="6" fill="#2b3135"/></g>
<g id="objects">
<g class="obj" data-view="fusees" role="button" tabindex="0" aria-label="Ouvrir l'atelier des fusées"><rect x="880" y="540" width="140" height="205" fill="#000" fill-opacity="0"/><rect x="908" y="736" width="84" height="7" fill="#1a1f22"/><g transform="translate(950 726) scale(.62)">${DTK_ART.rocket({h:1.5})}</g>${tag(950,560,"Fusées",92)}</g>
<g class="obj" data-view="finances" role="button" tabindex="0" aria-label="Ouvrir les finances"><path d="M770 742L782 652L880 652L872 742Z" fill="#0a0e10"/><path d="M779 735L789 659L873 659L866 735Z" fill="#17272e"/><path d="M795 722L812 722L814 706L832 706L835 688L852 688L854 676L862 676" fill="none" stroke="#e8b27c" stroke-width="3"/>${tag(826,612,"Finances",106)}</g>
<g class="obj" data-view="mission" role="button" tabindex="0" aria-label="Ouvrir le dossier de mission"><rect x="1400" y="670" width="180" height="76" fill="#000" fill-opacity="0"/><path d="M1408 744L1560 744L1572 734L1420 734Z" fill="#b8b1a3"/><path d="M1412 736L1556 736L1566 728L1424 728Z" fill="#8c867a"/>${tag(1492,684,"Mission",96)}</g></g></svg>`;
    box.querySelectorAll("[data-view]").forEach(g=>{ g.onclick=()=>open(g.dataset.view); g.onkeydown=e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); open(g.dataset.view); } }; });
  }
  // ids : qui est là. Chacun garde sa place : un départ se voit (la personne marche jusqu'à sortir à droite),
  // une arrivée aussi, et celui qui reste seul revient face au directeur. Le dessin des personnages n'y joue aucun rôle.
  let seated=null, present=["noemie"]; const placed={};
  const isMan=id=>id==="noemie"&&!!(S.secretary&&S.secretary.gender==="h");
  const put3=(el,i)=>{ const [x,y,k]=SEAT[i], d=1600-x+260; el.style.setProperty("--go",d+"px"); el.style.setProperty("--t",(d/560).toFixed(2)+"s"); el.querySelector(".place").style.transform=`translate(${x}px,${y}px) scale(${k})`; };
  function leave(id){
    const p=placed[id]; if(!p) return; delete placed[id];
    p.el.classList.remove("enter","rise","quiet"); p.el.classList.add("leaving"); setTimeout(()=>p.el.remove(),(parseFloat(p.el.style.getPropertyValue("--t"))||2)*1000+100);
  }
  function seats(ids){
    present=ids.slice(0,SEAT.length); drawScene(); const g=$("seats"); if(!g) return;
    const key=present.map(id=>id+(isMan(id)?"h":"")).join(","); if(key===seated) return;
    const opening=seated===null; seated=key;
    Object.keys(placed).filter(id=>!present.includes(id)).forEach(leave);
    const kept=present.filter(id=>placed[id]);
    if(kept.length&&!kept.some(id=>placed[id].slot===0)){ const p=placed[kept[0]]; p.slot=0; put3(p.el,0); }
    present.forEach(id=>{
      const man=isMan(id), old=placed[id];
      if(old){ if(old.man!==man){ old.man=man; old.el.querySelector(".alive").innerHTML=DTK_ART.person(id,man); } return; }
      const taken=Object.values(placed).map(p=>p.slot), slot=SEAT.findIndex((_,i)=>!taken.includes(i));
      const el=document.createElementNS("http://www.w3.org/2000/svg","g");
      el.setAttribute("class","seat "+(opening?"rise":"enter")); el.dataset.id=id;
      el.innerHTML=`<g class="step"><g class="place"><g class="alive">${DTK_ART.person(id,man)}</g></g></g>`;
      put3(el,slot);
      const front=Object.values(placed).filter(p=>p.slot<slot).sort((a,b)=>b.slot-a.slot)[0];   // la personne au centre est dessinée devant
      g.insertBefore(el,front?front.el:null); placed[id]={el,slot,man};
      setTimeout(()=>el.classList.remove("enter","rise"),opening?700:(parseFloat(el.style.getPropertyValue("--t"))||2)*1000+100);
    });
  }
  function speaking(id){ document.querySelectorAll("#seats .seat").forEach(s=>{ s.classList.toggle("quiet",!!id&&s.dataset.id!==id); s.classList.toggle("speaks",s.dataset.id===id); }); }

  /* ----- ouvrir, fermer ----- */
  function open(v){
    if(!VIEWS.includes(v)) v="bureau";
    view=v; menu(false);
    const pages={
      bureau:["Vue d'ensemble","État de l'entreprise et de la carrière spatiale."],
      mission:["Missions et contrats","Suivi des objectifs, des vols et du journal de bord."],
      fusees:["Ingénierie et véhicules","Conception, simulation, plans et flotte spatiale."],
      reseau:["Réseau spatial","Infrastructures, relais et couverture de communication."],
      finances:["Finances","Ressources et situation financière de la carrière."],
      equipage:["Équipage et personnel","Astronautes, employés et organisation des équipes."]
    };
    const meta=pages[v]||pages.bureau;
    if($("screenTitle")) $("screenTitle").textContent=meta[0];
    if($("screenSub")) $("screenSub").textContent=meta[1];
    VIEWS.forEach(x=>{ $("v-"+x).hidden=x!==v; });
    $("app").dataset.view=v;
    document.querySelectorAll("#nav button").forEach(b=>{ if(b.dataset.view===v) b.setAttribute("aria-current","page"); else b.removeAttribute("aria-current"); });
    $("v-"+v).scrollTop=0;
    refresh();
  }
  function close(){ if($("tools").classList.contains("open")){ menu(false); return true; } if(view==="bureau") return false; open("bureau"); return true; }
  function menu(on){
    const panel=$("tools"), trigger=$("menuBtn"), wasOpen=panel.classList.contains("open");
    panel.classList.toggle("open",on);
    trigger.setAttribute("aria-expanded",String(on));
    if(!on&&wasOpen&&panel.contains(document.activeElement)) trigger.focus();
    // visibility visuelle, arborescence d'accessibilité et tabulation doivent partager le même état.
    panel.inert=!on;
    panel.setAttribute("aria-hidden",String(!on));
  }
  function wire(){
    menu(false); // initialise aussi inert/aria-hidden avant toute interaction.
    document.querySelectorAll("#nav button").forEach(b=>b.onclick=()=>open(b.dataset.view));
    $("menuBtn").onclick=()=>menu(!$("tools").classList.contains("open"));
    document.addEventListener("click",e=>{
      if(!e.target.closest(".menu")||e.target.closest(".tool:not(#t-son):not(#t-voix):not(#t-couper):not(#t-recit)")) menu(false);
    });
    document.addEventListener("keydown",e=>{
      if(e.key==="Escape"&&$("tools").classList.contains("open")){
        e.preventDefault();
        menu(false);
      }
    });
    document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>tab(b.closest(".pan"),b.dataset.tab));
    $("crewStrip").onclick=()=>open("equipage");
    document.querySelectorAll(".pan").forEach(p=>p.addEventListener("click",e=>{ if(e.target.closest("[data-close]")) close(); }));
  }
  function tab(pan,name){
    pan.querySelectorAll("[data-tab]").forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.tab===name)));
    pan.querySelectorAll("[data-pane]").forEach(x=>{ x.hidden=x.dataset.pane!==name; });
    pan.scrollTop=0;
  }
  const head=(t,sub)=>{
    const aliases={
      mission:["Mission","Missions","Missions et contrats"],
      fusees:["Fusées","Ingénierie et véhicules"],
      reseau:["Réseau","Réseau spatial"],
      finances:["Finances"],
      equipage:["Équipage","Équipage et personnel"]
    };
    const duplicate=(aliases[view]||[]).some(x=>String(t||"").trim().toLowerCase()===x.toLowerCase());
    const title=t&&!duplicate?'<h2>'+t+'</h2>':"";
    return `<div class="moduleContext">${title}${sub?`<p>${sub}</p>`:""}</div>`;
  };
  const off=()=>window.DTK_LOADING.waiting()?"Lecture de ta partie KSP…":"KSP n'est pas connecté. Lance le jeu et ouvre ta partie : tout se remplira ici.";

  /* ----- la mission : le contrat choisi, sinon le premier de la liste ----- */
  const current=d=>questNow(d);   // js/dtk.js est chargé après
  function plan(){ open("mission"); tab($("v-mission"),"plan"); }
  const isRss=d=>!!(d&&d.atelier&&d.atelier.rss);
  // Ce que la mission demande à la fusée : une altitude, ou une orbite.
  function goal(m,d){
    const t=(m?[m.title,m.objective].concat((m.steps||[]).map(x=>x.title)).join(". "):"").toLowerCase(), km=t.match(/plus de (\d+)\s*km d'altitude/);
    if(km&&!/orbite stable|en orbite/.test(t)){
      const h=+km[1], R=isRss(d)?6371:600;
      return {kind:"jump",km:h,need:Math.round(Math.sqrt(2*9.81*h*1000*R/(R+h))),text:`le minimum pour ${h} km, sans compter l'air ni la pesanteur`};
    }
    if(/orbit|satellite/.test(t)&&!/\b(lune|mun|minmus|mars|soleil)\b/.test(t)) return {kind:"orbit",need:isRss(d)?9400:3400,text:`l'ordre de grandeur pour rester en orbite autour ${isRss(d)?"de la Terre":"de Kerbin"}`};
    return null;
  }
  function jumpChart(km,air){
    const top=Math.max(km,air), y=k=>Math.round(532-480*k/top), a=y(air), k=y(km), sum=k-28;
    return `<svg role="img" aria-label="Profil du vol : décollage, passage de l'atmosphère à ${air} km, sommet au-dessus de ${km} km, retour au sol" viewBox="0 0 1100 600" preserveAspectRatio="xMidYMax meet">
<rect x="-600" y="-200" width="2300" height="${a+200}" fill="#0b151a"/><rect x="-600" y="${a}" width="2300" height="${532-a}" fill="#1d3139"/><rect x="-600" y="${Math.round((a+532)/2)}" width="2300" height="${Math.round((532-a)/2)}" fill="#27414b"/><rect x="-600" y="532" width="2300" height="68" fill="#4a3328"/><rect x="-600" y="532" width="2300" height="5" fill="#8a6148"/>
<path d="M-600 ${a}L1700 ${a}" stroke="#7fa3b0" stroke-width="2"/><path d="M-600 ${k}L1700 ${k}" stroke="#e8b27c" stroke-width="3" stroke-dasharray="3 12" stroke-linecap="round"/>
<g font-size="22" font-weight="600"><text x="24" y="${k-12}" fill="#e8b27c">${km} km, la hauteur à dépasser</text><text x="24" y="${a-12}" fill="#b9cacb">${air} km, fin de l'atmosphère</text></g>
<path d="M330 530C350 300 430 ${sum} 620 ${sum}C810 ${sum} 890 300 910 530" fill="none" stroke="#f3efe6" stroke-width="5" stroke-linecap="round" stroke-dasharray="1 15"/><circle cx="620" cy="${sum}" r="9" fill="#e8b27c"/>
<g transform="translate(330 526) scale(.62)">${DTK_ART.rocket({h:1.5})}</g>
<g transform="translate(910 520)"><path d="M-44 -62C-40 -100 40 -100 44 -62C30 -70 16 -70 0 -62C-16 -70 -30 -70 -44 -62Z" fill="#b0693f"/><path d="M0 -92C20 -92 40 -84 44 -62C36 -68 26 -69 16 -67Z" fill="#6f3f26"/><path d="M-44 -62L-8 -18M44 -62L8 -18M0 -62L0 -18" stroke="#b9cacb" stroke-width="2"/><path d="M-14 8L-8 -20L8 -20L14 8Z" fill="#c4c5c0"/></g>
<g font-size="22" font-weight="600" fill="#f3efe6"><text x="392" y="512">Décollage</text><text x="620" y="${sum+64}" text-anchor="middle">Sommet</text><text x="976" y="512">Retour</text></g></svg>`;
  }
  const orbitChart=body=>`<svg role="img" aria-label="Schéma : monter, incliner, puis accélérer au sommet pour rester en orbite autour de ${body}" viewBox="0 0 1100 600" preserveAspectRatio="xMidYMid meet"><rect x="-600" y="-200" width="2300" height="1000" fill="#0b151a"/><circle cx="550" cy="780" r="470" fill="#1d3139"/><circle cx="550" cy="780" r="430" fill="#27414b"/><path d="M550 350A430 430 0 0 1 980 780L550 780Z" fill="#1f353e"/>
<circle cx="550" cy="780" r="640" fill="none" stroke="#e8b27c" stroke-width="4" stroke-dasharray="2 14" stroke-linecap="round"/><path d="M424 368C420 260 470 150 640 146" fill="none" stroke="#f3efe6" stroke-width="5" stroke-dasharray="1 15" stroke-linecap="round"/><circle cx="640" cy="146" r="10" fill="#e8b27c"/>
<g font-size="22" font-weight="600" fill="#f3efe6"><text x="404" y="400" text-anchor="end">Décollage</text><text x="664" y="134">Accélérer ici pour rester en orbite</text><text x="550" y="520" text-anchor="middle" fill="#b9cacb">${body}</text></g></svg>`;
  function drawMission(d,on){
    const m=on?current(d):null;
    if(!m){
      const [t,sub]=noContract(d);
      put($("missionHead"),head(on?t:"Mission",on?sub:off()));
      return put($("missionPlan"),'<section class="missionEmpty"><span class="missionEmptyIcon">◎</span><h3>Aucun contrat sélectionné</h3><p>Les contrats de ta carrière KSP et les missions facultatives de DTK apparaîtront ici. Accepte un contrat dans le Centre de contrôle de KSP pour commencer le suivi.</p></section>');
    }
    const steps=Array.isArray(m.steps)?m.steps:[];
    const done=steps.filter(x=>!!x.done).length;
    const total=steps.length;
    const progress=total?Math.round(done/total*100):null;
    const todo=steps.slice().sort((a,b)=>Number(!!a.done)-Number(!!b.done)).slice(0,6);
    const omitted=Math.max(0,steps.length-todo.length);
    const g=total?null:goal(m,d), r=m.rewards||{}, rss=isRss(d);
    const rewards=[
      r.funds!=null?'<span><b>'+usd(r.funds)+'</b><small>Fonds</small></span>':"",
      r.rep!=null?'<span><b>+'+nf(r.rep)+'</b><small>Réputation</small></span>':"",
      r.science!=null?'<span><b>+'+nf(r.science)+'</b><small>Science</small></span>':""
    ].filter(Boolean).join("");
    const progressHtml=total
      ?'<section class="missionProgress"><div class="missionProgressTop"><div><span class="missionProgressLabel">OBJECTIFS DU CONTRAT</span><b>'+done+' / '+total+'</b><small>objectifs accomplis</small></div><strong>'+progress+' %</strong></div><div class="missionProgressTrack"><i style="width:'+progress+'%"></i></div></section>'
      :'<section class="missionProgress missionProgressUnknown"><div><span class="missionProgressLabel">SUIVI DU CONTRAT</span><b>'+(m.state==="active"?"Accepté dans KSP":"À accepter dans KSP")+'</b><small>Les objectifs détaillés ne sont pas transmis par ce contrat.</small></div></section>';
    const stepsHtml=todo.length
      ?'<section class="missionObjectives"><div class="missionSectionTitle"><h3>Objectifs</h3><span>'+done+' terminés · '+(total-done)+' restants</span></div><ol class="missionSteps">'+todo.map(x=>'<li class="'+(x.done?"done":"")+'"><span class="missionStepIcon">'+(x.done?"✓":"○")+'</span><span>'+esc(x.title)+'</span><b>'+(x.done?"Terminé":"À accomplir")+'</b></li>').join("")+'</ol>'+(omitted?'<p class="missionMore">+'+omitted+' autres objectifs dans le contrat</p>':"")+'</section>'
      :"";
    const next=steps.find(x=>!x.done);
    const chart=g?'<section class="missionPlanChart"><div class="missionSectionTitle"><h3>Profil de mission</h3><span>Estimation indicative</span></div><div class="plan">'+(g.kind==="jump"?jumpChart(g.km,rss?140:70):orbitChart(rss?"la Terre":"Kerbin"))+'</div><p class="note">Le schéma représente l’objectif du contrat, pas un vol déjà effectué. Les performances finales dépendent de ton véhicule et de son pilotage.</p></section>':"";
    const details='<section class="missionDetails"><div class="missionSectionTitle"><h3>Conditions et récompenses</h3><span>'+(m.optional?"Mission facultative":"Contrat de carrière")+'</span></div><div class="missionMeta"><div><span>Prochaine action</span><b>'+(next?esc(next.title):m.state==="active"?"Terminer le contrat dans KSP":"Accepter le contrat dans KSP")+'</b></div>'+(m.client?'<div><span>Donneur d’ordre</span><b>'+esc(m.client)+'</b></div>':"")+'<div><span>Statut</span><b class="'+(m.state==="active"?"good":"hot")+'">'+(m.state==="active"?"En cours":"À accepter")+'</b></div></div>'+(rewards?'<div class="missionRewards">'+rewards+'</div>':'<p class="note">Aucune récompense détaillée n’est fournie par les données de ce contrat.</p>')+'</section>';
    put($("missionHead"),head(esc(m.title),esc(m.objective||"")));
    put($("missionPlan"),'<div class="missionDetailLayout">'+progressHtml+stepsHtml+chart+details+'</div>');
  }

  /* ----- les vols : fiches, premières et bilan, tenus par le serveur (server/journal.js) ----- */
  let log=null, logOf=null, pickFlight=null, asking=false;
  const clock=s=>s==null?"":"T+"+(s>=3600?Math.floor(s/3600)+" h ":"")+Math.floor(s%3600/60)+" min "+String(s%60).padStart(2,"0");
  async function loadFlights(){
    if(logOf!==S.id){ log=pickFlight=null; logOf=S.id; }
    const id=S.id; try{ const j=await (await fetch("/api/vols?game="+encodeURIComponent(S.mem||""),{cache:"no-store"})).json(); if(id===S.id) log=j; }catch(e){}
    drawFlights();
  }
  function drawFlights(){
    const box=$("flights"); if(!log||!log.vols) return put(box,`<p class="note big">Lecture du journal…</p>`);
    if(box.contains(document.activeElement)&&document.activeElement.tagName==="INPUT") return;   // il est en train de répondre
    const b=log.bilan, f=(t,v,sub)=>`<div><dt>${t}</dt><dd>${v}</dd>${sub?`<dt>${sub}</dt>`:""}</div>`, by=r=>esc(r.nom+(b.vols!=null?", "+r.rang:""));
    const q=log.demande||(asking?{avant:true}:null), ask=q?`<form class="story" id="flightAsk"><div><b>${q.avant?"Combien de fusées avaient décollé avant ce journal ?":`KSP a sorti ${q.n} fusée${q.n>1?"s":""} sans DTK. Combien ont décollé ?`}</b><p>Sans cette réponse, les vols n'ont pas de numéro officiel. 0 si aucune.</p></div><input class="ob-in" type="number" min="0" max="9999" step="1" required value="${q.avant&&log.avant!=null?log.avant:""}" aria-label="Nombre de décollages"><button class="rpbtn go">Enregistrer</button></form>`:"";
    if(!log.vols.length&&!log.premieres.length){ put(box,ask+`<p class="note big">Aucun vol pour l'instant. Le journal s'écrit tout seul pendant que tu joues : décollage, étages, orbite, atterrissage. Il lui faut KSP ouvert sur cette partie, avec DTK.</p>`); return wireAsk(q); }
    const v=log.vols.find(x=>x.id===pickFlight)||log.vols[0];
    const tone=e=>e==="perdu"?"hot":e==="récupéré"?"good":"";
    const redraw=put(box,ask+`<dl class="facts flightSum">${f("Décollages",b.vols!=null?nf(b.vols):nf(b.suivis)+" suivis")}${f("Récupérés",nf(b.recuperes))}${f("Perdus",nf(b.perdus))}${b.haut?f("Record d'altitude",esc(b.haut.v),by(b.haut)):""}${b.vite?f("Record de vitesse",esc(b.vite.v),by(b.vite)):""}</dl>
      <div class="flights"><ul class="flightList" aria-label="Vols et premières">${log.vols.map(x=>`<li><button data-f="${esc(x.id)}" aria-pressed="${x===v}"><b>${x.numero?"Nº "+x.numero+" · ":""}${esc(x.nom)}</b><span class="${tone(x.etat)}">${[x.jour,esc(x.resultat.split(",")[0])].filter(Boolean).join(", ")}</span></button></li>`).join("")}
        ${log.premieres.length?`<li class="sep">Premières de l'entreprise</li>`+log.premieres.map(p=>`<li class="first"><b>${esc(p.t)}</b><span>${[p.jour,esc(p.nom),esc(p.rang)].filter(Boolean).join(", ")}</span></li>`).join(""):""}
        ${log.lecons.length?`<li class="sep">Leçons retenues</li>`+log.lecons.map(p=>`<li class="first"><span>${esc(p.t)}</span></li>`).join(""):""}</ul>
      ${v?`<article class="sheet"><h3 class="secHead">${esc(v.nom)} <span>${esc(v.rang)}${v.jour?", "+esc(v.jour):""}${v.at?", "+when(v.at):""}</span></h3>
        <p class="verdict ${tone(v.etat)}">${esc(v.resultat.charAt(0).toUpperCase()+v.resultat.slice(1))}.</p>
        <dl class="facts">${v.sommet?f("Sommet",esc(v.sommet)):""}${v.vitesse?f("Vitesse maximale",esc(v.vitesse)):""}${v.duree?f("Durée",esc(v.duree)):""}</dl>
        <p class="note">${v.equipage.length?"Équipage : "+v.equipage.map(esc).join(", ")+".":v.at?"Sans équipage.":"Ce vol a commencé sans le journal : ses débuts ne sont pas connus."}${v.objectifs.length?" Contrats en cours au départ : "+v.objectifs.map(esc).join(", ")+".":""}${v.premieres.length?` <b class="good">${v.premieres.map(esc).join(", ")}.</b>`:""}${v.autres.length?" Engins détachés : "+v.autres.map(esc).join(" ; ")+".":""}</p>
        <ol class="flightLog">${v.lignes.map(l=>`<li class="${/perte|alerte|echec/.test(l.k)?"hot":""}"><i>${clock(l.met)}</i><span>${esc(l.t)}</span></li>`).join("")||(v.at?`<li><span>Le détail de ce vol ancien a été résumé dans sa fiche.</span></li>`:"")}</ol></article>`:""}</div>
      ${!log.demande&&log.avant!=null&&!asking?`<p class="note">${log.avant} décollage${log.avant>1?"s":""} avant l'ouverture du journal, d'après toi. <button class="rplink" id="flightFix">Corriger</button></p>`:""}`);
    if(redraw){ box.querySelectorAll("[data-f]").forEach(b=>b.onclick=()=>{ const top=box.querySelector(".flightList").scrollTop; pickFlight=b.dataset.f; drawFlights(); const n=box.querySelector('[data-f][aria-pressed="true"]'); box.querySelector(".flightList").scrollTop=top; if(n) n.focus({preventScroll:true}); }); wireAsk(q); if($("flightFix")) $("flightFix").onclick=()=>{ asking=true; drawFlights(); }; }
  }
  function wireAsk(q){
    const form=$("flightAsk"); if(!form||!q) return;
    form.onsubmit=async e=>{ e.preventDefault(); const n=+form.querySelector("input").value; let r=null; try{ r=await (await fetch("/api/vols/avant",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({game:S.mem||"",n})})).json(); }catch(x){}
      if(!r||!r.ok) return toast("Le nombre n'a pas été enregistré.","bad"); asking=false; form.querySelector("input").blur(); loadFlights(); };
  }

  /* ----- l'atelier : des fusées faites avec les pièces débloquées ----- */
  // « RT-5 "Flea" Solid Fuel Booster » : le type de moteur n'aide pas à choisir, le nom complet reste au survol.
  const short=n=>String(n).replace(/\s+(Solid Fuel Booster|Liquid Fuel (Engine|Booster)|Liquid Engine)$/i,"");
  function drawWorkshop(d,on){
    const box=$("workshop"), top=$("shopHead"), w=on&&d.atelier;
    $("shopTabs").hidden=!on&&!plans.length; if(!on&&!studies.length&&!plans.length) tab($("v-fusees"),"atelier");
    if(!w){ put(top,head("Fusées",on?"Tes plans et tes vaisseaux, lus dans KSP.":off())); return put(box,on?`<p class="note big">La liste de tes pièces se prépare à partir de ton jeu. La première lecture peut prendre une minute.</p>`:""); }
    const cats=(w.cats||[]).map(([c,k])=>`${esc(c)} ${k}`).join(", ");
    const sub=`${nf(w.total)} pièces disponibles dans ta partie${cats?" : "+cats:""}.`;
    put(top,head("Fusées",sub));
    if(!w.rockets.length) return put(box,`<p class="note">${w.pod?"Aucun moteur débloqué ne fait décoller une capsule pour l'instant.":"Il manque une capsule habitée ou un parachute pour composer une fusée d'essai."} La recherche en débloquera.</p>`);
    const free=w.rockets.filter(r=>!r.locked), sel=w.rockets.find(r=>r.engine===pickRocket)||free[free.length-1]||w.rockets[0];
    const g=goal(current(d),d), max=Math.max(...w.rockets.map(r=>r.dv),g?g.need:0)*1.06, H=sel.h*60+100, step=sel.h>9?5:1, half=Math.max(110,H*.3);
    let lines=""; for(let m=0;m*60<=H;m+=step) lines+=`M${-half} ${16-m*60}L${half} ${16-m*60}`;
    // Un saut se juge sur l'altitude simulée avec l'air de la partie ; une orbite, sur la vitesse à gagner.
    const jump=g&&g.kind==="jump"&&Array.isArray(sel.alt)?sel.alt:null, tops=(k,m)=>jump[k]==null||jump[k]>=m*1000, ok=!g||(jump?tops(1,g.km):sel.dv>=g.need);
    const verdict=!g?(sel.locked?"À débloquer en recherche.":"Disponible dans ta partie."):ok?(jump&&!tops(0,g.km)?"Juste pour la mission : sans marge.":"Assez puissante sur le papier"+(sel.locked?", à débloquer en recherche.":".")):jump?`Trop juste pour la mission : sommet estimé à ${kmt(jump[1])} au mieux.`:`Trop juste pour la mission : il manque au moins ${nf(g.need-sel.dv)} m/s.`;
    const part=(n,x,lock)=>`<li><span>${esc(n)}${x?` <span>${esc(x)}</span>`:""}</span><b class="${lock?"hot":"good"}">${lock?"À débloquer":"Disponible"}</b></li>`;
    const redraw=put(box,`<div class="shop">
      <svg class="model" role="img" aria-label="Maquette de la fusée ${esc(sel.engine)}, ${nd(sel.h)} mètres sans la capsule" viewBox="${-half} ${-H-20} ${2*half} ${H+44}" preserveAspectRatio="xMidYMax meet"><path d="${lines}" stroke="#2c3e46" stroke-width="${half/110}"/>${DTK_ART.rocket(sel)}</svg>
      <div class="shopInfo">
        <h3>Comparatif de fusées d’essai — delta-v en m/s</h3>
        <p class="note">Chaque barre représente une fusée différente, construite avec une capsule, un parachute, les réservoirs adaptés et un seul modèle de moteur. Ces valeurs ne s’additionnent pas : elles ne décrivent pas les étages de ta fusée actuelle. Pour analyser Noémie-1, ouvre l’onglet Simulation et demande l’analyse du vaisseau assemblé dans KSP.</p>
        <div class="bars"${g?` style="--n:${(g.need/max).toFixed(4)}"`:""}>${w.rockets.map((r,i)=>`<button data-i="${i}" aria-pressed="${r===sel}" title="${esc(r.engine)} : ${nf(r.dv)} m/s"><span class="bn">${esc(short(r.engine))}${r.locked?" <i>à débloquer</i>":""}</span><span class="bt"><span class="bf" style="width:${(r.dv/max*100).toFixed(1)}%"></span><b>${nf(r.dv)}</b></span></button>`).join("")}${g?'<span class="need" aria-hidden="true"></span>':""}</div>
        ${g?`<p class="note">Trait blanc : ${nf(g.need)} m/s, ${g.text}.</p>`:""}
        <p class="verdict ${ok&&!sel.locked?"good":"hot"}">${verdict}</p>
        <ul class="partList">${part(w.pod,"")}${part(w.chute,"")}${sel.tank?part(sel.tank,sel.tanks>1?"× "+sel.tanks:""):""}${part(short(sel.engine),nf(sel.thrust)+" kN",sel.locked)}</ul>
        <p class="note">${nd(sel.mass,2)} t, poussée ${nd(sel.twr)} fois son poids${sel.alt?`, sommet estimé ${sel.alt[1]==null?"très haut":kmt(sel.alt[0])+" à "+kmt(sel.alt[1])}`:""}. Dessin indicatif, un trait tous les ${step} m.</p>
      </div></div>`);
    if(redraw) box.querySelectorAll("[data-i]").forEach(b=>b.onclick=()=>{ pickRocket=w.rockets[+b.dataset.i].engine; drawWorkshop(d,on); const n=box.querySelector('[aria-pressed="true"]'); if(n) n.focus(); });
  }

  /* ----- la simulation : ce que l'équipe vient de calculer avec ses vraies pièces (ksp-bridge/etude.py) ----- */
  let studies=[], pickStudy=0;
  const kmt=m=>m==null?"sans retombée":nd(m/1000,m<1e5?1:0)+" km";
  function climbChart(s){
    const W=540,H=226,L=46,R=8,T=14,B=26, hi=s.track_hi, lo=s.track, tMax=Math.max(hi[hi.length-1][0],lo[lo.length-1][0],1);
    const peak=Math.max(...hi.map(p=>p[1]),...lo.map(p=>p[1]),1), marks=[[s.air,"limite de l'espace, "+nd(s.air/1000,0)+" km","#7fa3b0"]].concat(s.goal?[[s.goal*1000,"objectif, "+nd(s.goal,0)+" km","#e8b27c"]]:[]).filter(m=>m[0]<=peak*2.2);
    const raw=Math.max(peak,...marks.map(m=>m[0]))*1.08/4, p10=Math.pow(10,Math.floor(Math.log10(raw))), st=[1,2,2.5,5,10].map(k=>k*p10).find(k=>k>=raw), top=st*4;
    const x=t=>L+(W-L-R)*t/tMax, y=h=>T+(H-T-B)*(1-Math.min(h,top)/top), path=t=>"M"+t.map(p=>x(p[0]).toFixed(1)+" "+y(p[1]).toFixed(1)).join("L");
    const grid=[0,1,2,3,4].map(k=>`<path d="M${L} ${y(k*st)}H${W-R}" stroke="#26343a"/><text x="${L-10}" y="${y(k*st)+5}" text-anchor="end">${nd(k*st/1000,1)}</text>`).join("");
    return `<div class="curve"><svg role="img" aria-label="Altitude pendant la montée, jusqu'à ${kmt(s.alt[0])} au moins" viewBox="0 0 ${W} ${H}"><g font-size="14" fill="#b9cacb">${grid}<text x="${L}" y="${H-4}">décollage</text><text x="${W-R}" y="${H-4}" text-anchor="end">${nf(tMax)} s</text></g>
      <path d="${path(hi)}L${path(lo.slice().reverse()).slice(1)}Z" fill="#e8b27c" fill-opacity=".16"/><path d="${path(hi)}" fill="none" stroke="#e8b27c" stroke-width="2.5"/><path d="${path(lo)}" fill="none" stroke="#e8b27c" stroke-width="2.5" stroke-dasharray="6 6"/>
      ${marks.map(m=>`<path d="M${L} ${y(m[0])}H${W-R}" stroke="${m[2]}" stroke-width="2" stroke-dasharray="3 8"/><text x="${L+10}" y="${y(m[0])-7}" font-size="14" font-weight="600" fill="${m[2]}">${m[1]}</text>`).join("")}</svg></div>`;
  }
  function drawStudy(){
    const box=$("study"), s=studies[pickStudy]; if(!s) return put(box,`<p class="note big">Demande à Noémie ou à un ingénieur ce que donnerait une fusée, par exemple une capsule Mk1 sur un RT-5. Son étude s'affichera ici.</p>`);
    const g=s.goal?(s.alt&&(s.alt[0]==null||s.alt[0]>=s.goal*1000)?"oui":s.alt&&(s.alt[1]==null||s.alt[1]>=s.goal*1000)?"limite":"non"):s.space, what=s.goal?`${nd(s.goal,0)} km`:"l'espace";
    const orbit=s.dv>=s.orbit, verdict=!s.stages.length||!s.lifts?["hot","Elle ne décolle pas."]:orbit?["good","Assez de delta-v pour l'orbite, avec un vol bien piloté."]:g==="oui"?["good",`Elle atteint ${what}, selon l'estimation.`]:g==="limite"?["hot",`Pour ${what}, c'est juste : sans marge.`]:["hot",`Elle n'atteint pas ${what}.`];
    const f=(t,v)=>`<div><dt>${t}</dt><dd>${v}</dd></div>`, curve=s.lifts&&s.track.length>1&&s.track_hi.length>1;
    const redraw=put(box,`<div class="studyHead"><h3 class="secHead">${esc(short(s.title))}</h3>${studies.length>1?`<div class="tabs">${studies.map((x,i)=>`<button data-s="${i}" aria-pressed="${i===pickStudy}">Version ${i+1}</button>`).join("")}</div>`:""}</div>
      <p class="verdict ${verdict[0]}">${verdict[1]}</p>
      <dl class="facts">${f("Masse au départ",nd(s.mass,2)+" t")}${f("Delta-v",nf(s.dv)+" m/s")}${s.stages.length?f("Poussée au départ",nd(s.stages[0].twr)+" fois son poids"):""}${s.alt&&s.lifts?f("Sommet estimé",s.alt[1]==null?kmt(s.alt[0]):kmt(s.alt[0])+" à "+kmt(s.alt[1])):""}</dl>
      <div class="${curve?"study":""}">${curve?climbChart(s):""}<div>
      ${s.stages.length>1?`<ul class="partList">${s.stages.map((x,i)=>`<li><span>Étage ${i+1} <span>${esc(x.engines.map(e=>(e[0]>1?e[0]+" × ":"")+short(e[1])).join(", "))}</span></span><b>${nf(x.dv)} m/s</b></li>`).join("")}</ul>`:""}
      <ul class="partList">${s.parts.slice(0,8).map(p=>`<li><span>${esc(short(p[0]))}${p[1]>1?` <span>× ${p[1]}</span>`:""}</span><b>${nd(p[2],2)} t</b></li>`).join("")}</ul>${s.parts.length>8?`<p class="note">Et ${s.parts.length-8} autres sortes de pièces.</p>`:""}
      ${curve?`<p class="note">Altitude en km. Trait plein : vol parfaitement droit. Pointillé : vol moins propre. La hauteur est estimée, la masse et le delta-v sont calculés.</p>`:""}${s.notes.map(x=>`<p class="note">${esc(x)}</p>`).join("")}</div></div>`);
    if(redraw) box.querySelectorAll("[data-s]").forEach(b=>b.onclick=()=>{ pickStudy=+b.dataset.s; drawStudy(); });
  }
  function simulation(l){ if(!Array.isArray(l)||!l.length) return; studies=l; pickStudy=l.length-1; open("fusees"); tab($("v-fusees"),"etude"); }

  /* ----- les plans : dessinés par un ingénieur (server/plans.js), construits par le directeur dans KSP ----- */
  let plans=[], plansOf=null, pickPlan=null, side="pieces", checked=null;   // checked : la dernière comparaison avec KSP
  const api=(p,b)=>fetch("/api/plans"+p,b?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.assign({game:S.mem||""},b))}:{cache:"no-store"}).then(r=>r.json());
  async function loadPlans(){ plansOf=S.id; try{ plans=(await api("?game="+encodeURIComponent(S.mem||""))).items||[]; }catch(e){ plansOf=null; } drawPlans(); }
  const SIDES={
    pieces:v=>`<ol class="planList${v.parts.length>8?" dense":""}">${v.parts.map((p,i)=>`<li><i>${i+1}</i><span>${esc(short(p.title))}</span><b>${p.n>1?"× "+p.n:""}</b></li>`).join("")}</ol>${v.notes.map(x=>`<p class="note hot">${esc(x)}</p>`).join("")}`,
    montage:v=>`<ol class="planList dense">${v.steps.map((x,i)=>`<li><i>${i+1}</i><span>${esc(x)}</span></li>`).join("")}</ol>`,
    vol:v=>`<ol class="planList">${v.stages.map(([k,x])=>`<li><i>${k}</i><span>${esc(x.charAt(0).toUpperCase()+x.slice(1))}</span></li>`).join("")}</ol><p class="note">Numéros d'étage de KSP : le plus grand part en premier.</p><ul class="planTips">${v.flight.map(x=>`<li>${esc(x)}</li>`).join("")}</ul>`,
    controles:v=>`<ul class="planTips">${v.checks.map(([g,x])=>`<li class="${g==="oui"?"good":"hot"}">${esc(x)}</li>`).join("")}</ul><p class="note">${v.exact?"Pièces lues telles que KSP les charge.":"Pièces lues dans leurs fichiers : lance KSP une fois pour des mesures exactes."} L'altitude est estimée, pour un vol droit.</p>`
  };
  const SIDE_NAMES={pieces:"Pièces",montage:"Montage",vol:"Étages et vol",controles:"Contrôles"};
  function drawPlans(){
    const box=$("plans"); if(plansOf!==S.id){ plans=[]; checked=null; loadPlans(); }
    const it=plans.find(x=>x.id===pickPlan)||plans[0];
    if(!it) return put(box,`<p class="note big">Dis à voix haute la fusée que tu veux, par exemple « il me faut un plan pour monter à 10 km ». Un ingénieur la dessine ici, et tu la construis dans KSP.</p>`);
    const v=it.plan, res=checked&&checked.id===it.id?checked:null;
    const top=v.orbit?nf(v.dv)+" m/s de delta-v":v.alt?"sommet estimé "+(v.alt[1]==null?"au moins "+kmt(v.alt[0]):kmt(v.alt[0])+" à "+kmt(v.alt[1])):"", state=!res?"":!res.diff?res.text:res.diff.length?`« ${res.name} » diffère du plan.`:`« ${res.name} » correspond au plan.`;
    const check=`<div class="planBtns"><button class="rpbtn" id="planCheck">Comparer avec ma fusée</button><button class="rplink" id="planDel">Supprimer ce plan</button></div>${res?`<p class="planDiff ${res.diff&&!res.diff.length?"good":"hot"}" role="status">${esc(state)}</p>${(res.diff||[]).length?`<ul class="planTips">${res.diff.map(x=>`<li>${esc(x)}</li>`).join("")}</ul>`:""}`:""}`;
    const redraw=put(box,`<div class="studyHead"><h3 class="secHead">${esc(v.title)} <span>par ${esc(it.by)}, ${when(it.at)}</span></h3>${plans.length>1?`<select id="planPick" aria-label="Choisir un plan">${plans.map(x=>`<option value="${esc(x.id)}"${x===it?" selected":""}>${esc(x.plan.title)}, ${when(x.at)}</option>`).join("")}</select>`:""}</div>
      <p class="planFacts">${[nd(v.mass,2)+" t",usd(v.cost),top].filter(Boolean).join(", ")}</p>
      <div class="planBox">${DTK_ART.blueprint(v)}<div class="planInfo">
        <div class="tabs">${Object.keys(SIDE_NAMES).map(k=>`<button data-side="${k}" aria-pressed="${k===side}">${SIDE_NAMES[k]}</button>`).join("")}</div>
        <div class="planSide" tabindex="0">${side==="controles"?check:""}${SIDES[side](v)}</div>
      </div></div>`);
    if(!redraw) return;
    box.querySelectorAll("[data-side]").forEach(b=>b.onclick=()=>{ side=b.dataset.side; drawPlans(); box.querySelector(`[data-side="${side}"]`).focus(); });
    if($("planPick")) $("planPick").onchange=e=>{ pickPlan=e.target.value; drawPlans(); };
    if($("planCheck")) $("planCheck").onclick=async e=>{ e.target.disabled=true; let r=null; try{ r=await api("/compare",{id:it.id}); }catch(x){} checked=Object.assign({diff:null},r||{text:"La comparaison n'a pas abouti."},{id:it.id}); box.__html=""; drawPlans(); };
    if($("planDel")) $("planDel").onclick=async()=>{ try{ await api("/remove",{id:it.id}); }catch(x){} loadPlans(); };
  }
  function showPlan(id){ pickPlan=id; side="pieces"; checked=null; loadPlans(); open("fusees"); tab($("v-fusees"),"plans"); }

  /* ----- le réseau : calculé par le pont (ksp-bridge/commnet.py), habillé par server/telecom.js ----- */
  const PLANETS={Earth:"la Terre",Moon:"la Lune",Mun:"Mun",Mars:"Mars",Venus:"Vénus",Mercury:"Mercure",Jupiter:"Jupiter",Saturn:"Saturne",Sun:"le Soleil"};
  const pct=n=>n==null?"—":n>0&&n<1?"<\u00a01\u00a0%":nd(n,0)+"\u00a0%";
  // Planisphère : longitude en abscisse, latitude en ordonnée. En clair, ce que les relais voient en ce moment.
  function netMap(n,t,home){
    const W=720,H=360, x=l=>(l+180)*2, y=l=>(90-l)*2, rad=Math.PI/180, sats=n.craft.filter(c=>c.lat!=null), S2=sats.filter(c=>c.serves).map(c=>[c.lat*rad,c.lon*rad,Math.cos(c.angle*rad)]);
    let zone=""; if(S2.length) for(let i=0;i<90;i++){ const la=(89-2*i)*rad; let from=-1; for(let j=0;j<=180;j++){ const lo=(2*j-179)*rad, on=j<180&&S2.some(s=>Math.sin(la)*Math.sin(s[0])+Math.cos(la)*Math.cos(s[0])*Math.cos(lo-s[1])>=s[2]); if(on&&from<0) from=j; if(!on&&from>=0){ zone+=`M${from*4} ${i*4}H${j*4}V${i*4+4}H${from*4}Z`; from=-1; } } }
    const lines=[30,60,90,120,150].map(v=>`M0 ${v*2}H${W}`).concat([60,120,180,240,300].map(v=>`M${v*2} 0V${H}`)).join("");
    // Liaisons entre engins placés sur la carte, telles que le jeu les donne.
    const at=Object.fromEntries(sats.map(c=>[c.name,c])), seen={}; let links="";
    sats.forEach(c=>[c.name].concat(c.via).forEach((a,i,l)=>{ const p=at[a], q=at[l[i+1]], k=[a,l[i+1]].sort().join("~"); if(p&&q&&!seen[k]&&Math.abs(p.lon-q.lon)<180){ seen[k]=1; links+=`M${x(p.lon)} ${y(p.lat)}L${x(q.lon)} ${y(q.lat)}`; } }));
    const side=l=>l>120?`x="-11" text-anchor="end"`:`x="11"`, mark=c=>`<g transform="translate(${x(c.lon)} ${y(c.lat)})"><circle r="6" fill="${c.serves?"#e8b27c":"#10191d"}" stroke="${c.link===false?"#e39a90":"#e8b27c"}" stroke-width="2.5"/>${sats.length<9?`<text ${side(c.lon)} y="-8" font-size="15" font-weight="600" fill="#f3efe6">${esc(c.name)}</text>`:""}</g>`;
    return `<svg class="netMap" role="img" aria-label="Carte de ${home} : ${pct(n.cover)} de la surface couverte en ce moment" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMinYMin"><rect width="${W}" height="${H}" fill="#17242a"/><path d="${zone}" fill="#7fa3b0" fill-opacity=".42" shape-rendering="crispEdges"/><path d="${lines}" stroke="#2c3e46"/><path d="M0 180H${W}" stroke="#3d535d"/>
      ${t.towns.map(v=>`<g transform="translate(${x(v.lon)} ${y(v.lat)})"><rect x="-3.5" y="-3.5" width="7" height="7" fill="${v.time>0?"#a9cbb8":"#62767c"}"/><title>${esc(v.name)}</title></g>`).join("")}
      ${sats.length?"":t.towns.map(v=>`<text transform="translate(${x(v.lon)} ${y(v.lat)})" ${side(v.lon)} y="5" font-size="13" fill="#8fa3a6">${esc(v.name)}</text>`).join("")}
      <path d="${links}" stroke="#f3efe6" stroke-width="1.5" stroke-dasharray="4 5" fill="none"/>${sats.map(mark).join("")}</svg>`;
  }
  function drawNet(d,on){
    const n=on&&d.network, t=on&&d.telecom, top=$("netHead"), map=$("netMap"), towns=$("netTowns"); $("netTabs").hidden=!n||!t;
    if(!n||!t){ put(top,head("Réseau",on?"Le réseau se lit dans ta partie. La première lecture peut prendre une minute.":off())); put(map,""); return put(towns,""); }
    const home=n.earth?"la Terre":"Kerbin", live=n.source==="jeu", up=n.craft.filter(c=>c.link), far=[...new Set(up.filter(c=>!c.home&&c.body).map(c=>PLANETS[c.body]||c.body))], f=(k,v)=>`<div><dt>${k}</dt><dd>${v}</dd></div>`;
    put(top,head("Réseau",(live?"Positions et liaisons lues dans KSP.":"D'après ta dernière sauvegarde. Les liaisons s'afficheront quand KSP sera ouvert.")+(far.length?` Contact établi jusqu'à ${esc(far.join(", "))}.`:""))+
      `<dl class="facts netFacts">${f("Couverture en ce moment",pct(n.cover))}${f("En moyenne sur un jour",pct(t.day))}${f("Relais en service",nf(t.relays))}${f("Abonnés",nf(t.clients))}</dl>${t.next?`<p class="verdict">${esc(t.next)}</p>`:""}`);
    // Un problème d'abord, puis les relais, puis le reste.
    const rank=c=>c.link===false?0:c.serves?1:2, list=n.craft.slice().sort((a,b)=>rank(a)-rank(b)), state=c=>c.link===false?["hot","Coupé"]:c.link?["good","Relié"]:["","À lire"],
      role=c=>[c.relay?"relais"+(c.folded?", antenne repliée":""):c.read?"":"antennes pas encore lues",c.home?"":PLANETS[c.body]||c.body||"loin de "+home,c.via.length?"via "+c.via.join(", "):""].filter(Boolean).join(", ");
    put(map,`<div class="net"><div>${netMap(n,t,home)}<p class="note">En clair, la zone qui voit un relais. Carrés : les villes. ${n.craft.some(c=>c.lat!=null)?"Rond plein : relais en service.":""}</p></div>
      <div class="netList" tabindex="0"><h3 class="secHead">Engins</h3>${list.length?`<ul class="partList">${list.map(c=>{ const [k,s]=state(c), r=role(c); return `<li><span>${esc(c.name)}${r?` <span>${esc(r)}</span>`:""}</span><b class="${k}">${s}</b></li>`; }).join("")}</ul>`:`<p class="note">Aucun engin pour l'instant. Le premier satellite apparaîtra ici.</p>`}</div></div>`);
    put(towns,`<h3 class="secHead">Abonnés par ville</h3><ul class="partList towns">${t.towns.map(v=>`<li><span>${esc(v.name)} <span>${v.service?v.service+", "+pct(v.time)+" du temps":"pas encore reliée"}</span></span><b class="${v.clients?"good":""}">${v.clients?nf(v.clients):""}</b></li>`).join("")}</ul>
      <p class="note">Téléphone dès qu'un relais passe, internet dès 90 % du temps. Les abonnés ne touchent jamais à tes fonds.</p>`);
  }

  /* ----- les finances : la courbe se remplit au fil de la partie ----- */
  async function loadHist(d){
    const s=(d&&d.save)||{}, key=[S.id,s.funds,s.science].join("~"); if(!S.id||key===histKey) return;
    histKey=key;
    try{ const j=await (await fetch("/api/ksp/history?game="+encodeURIComponent(S.id),{cache:"no-store"})).json(); hist=Array.isArray(j.points)?j.points:[]; }catch(e){ histKey=""; }
    if(view==="finances") refresh();
  }
  const when=t=>new Date(t).toLocaleString("fr-CH",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
  function drawMoney(d,on){
    const box=$("money"), s=(on&&d.save)||{}; if(!on) return put(box,head("Finances",off()));
    loadHist(d);
    const i=s.funds!=null?1:2, name=i===1?"fonds":"science", amt=i===1?usd:nf, now=i===1?s.funds:s.science;
    if(now==null){
      return put(box,moneyHead(name,amt,now,null,null,null,"",s)+
        '<p class="note">Aucune série historique n’est encore disponible pour cette ressource. Les autres indicateurs restent affichés lorsqu’ils existent dans la sauvegarde.</p>');
    }
    const pts=hist.filter(p=>p[i]!=null).slice(-120), run=i===1?kspContracts(d).filter(q=>q.state==="active"&&(q.rewards||{}).funds):[], m=current(d),
      gain=run.length>1?run.reduce((t,q)=>t+q.rewards.funds,0):i===1&&m&&(m.rewards||{}).funds, ifok=run.length>1?`Si tes ${run.length} contrats en cours réussissent`:m?`Si « ${m.title} » réussit`:"", after=gain?now+gain:null;
    const diff=pts.length>1?now-pts[0][i]:null;
    let chart=`<p class="note big">La courbe commence aujourd'hui : elle gagnera une marche à chaque changement ${i===1?"de tes fonds":"de ta science"} dans KSP.</p>`;
    if(pts.length>1){
      const W=870,Hh=262,L=i===1?104:84,Rr=after!=null?120:24,T=26,B=36, vals=pts.map(p=>p[i]).concat(after!=null?[after]:[]);
      let lo=Math.min(0,...vals), hi=Math.max(...vals,1); const raw=(hi-lo)/3, p10=Math.pow(10,Math.floor(Math.log10(raw))), st=[1,2,2.5,5,10].map(k=>k*p10).find(k=>k>=raw); hi=Math.ceil(hi/st)*st; lo=Math.floor(lo/st)*st;
      const x=k=>L+(W-L-Rr)*k/(pts.length-1), y=v=>T+(Hh-T-B)*(hi-v)/(hi-lo);
      let path=`M${x(0)} ${y(pts[0][i])}`; for(let k=1;k<pts.length;k++) path+=`H${x(k).toFixed(1)}V${y(pts[k][i]).toFixed(1)}`;
      let grid=""; for(let v=lo;v<=hi+st/2;v+=st) grid+=`<path d="M${L} ${y(v)}H${W}" stroke="#26343a"/><text x="${L-12}" y="${y(v)+5}" text-anchor="end">${amt(v)}</text>`;
      const lx=x(pts.length-1), ly=y(pts[pts.length-1][i]);
      chart=`<div class="curve"><svg role="img" aria-label="Évolution des ${name}, de ${amt(pts[0][i])} à ${amt(now)}" viewBox="0 0 ${W} ${Hh}"><g font-size="15" fill="#b9cacb">${grid}<text x="${L}" y="${Hh-8}">${when(pts[0][0])}</text><text x="${lx}" y="${Hh-8}" text-anchor="end">${when(pts[pts.length-1][0])}</text></g>
        ${after!=null?`<path d="M${lx} ${ly}H${lx+46}V${y(after)}H${lx+62}" fill="none" stroke="#7fa3b0" stroke-width="2" stroke-dasharray="5 5"/><circle cx="${lx+62}" cy="${y(after)}" r="4" fill="#7fa3b0"/><text x="${lx+52}" y="${y(after)-10}" text-anchor="middle" font-size="15" fill="#b9cacb">si réussi</text>`:""}
        <path d="${path}" fill="none" stroke="#e8b27c" stroke-width="2.5" stroke-linejoin="round"/><g id="cur"><path d="M0 ${T}V${Hh-B}" stroke="#f3efe6" stroke-width="1" opacity="0"/><circle r="5.5" fill="#e8b27c" stroke="#10191d" stroke-width="2" cx="${lx}" cy="${ly}"/></g></svg>
        <p class="note" id="curTxt">Chaque marche est un changement lu dans KSP. Survole la courbe pour le détail.</p></div>`;
      const html=moneyHead(name,amt,now,diff,gain,after,ifok,s)+chart;
      if(put(box,html)){
        const svg=box.querySelector("svg"), dot=svg.querySelector("#cur circle"), bar=svg.querySelector("#cur path"), txt=$("curTxt"), base=txt.textContent;
        svg.onpointermove=e=>{ const r=svg.getBoundingClientRect(), k=Math.max(0,Math.min(pts.length-1,Math.round(((e.clientX-r.left)/r.width*W-L)/(W-L-Rr)*(pts.length-1)))), v=pts[k][i], dv=k?v-pts[k-1][i]:0;
          dot.setAttribute("cx",x(k)); dot.setAttribute("cy",y(v)); bar.setAttribute("transform",`translate(${x(k)} 0)`); bar.setAttribute("opacity",".5");
          txt.textContent=`${when(pts[k][0])} : ${amt(v)}${dv?` (${dv>0?"+":"−"} ${amt(Math.abs(dv))})`:""}`; };
        svg.onpointerleave=()=>{ dot.setAttribute("cx",lx); dot.setAttribute("cy",ly); bar.setAttribute("opacity","0"); txt.textContent=base; };
      }
      return;
    }
    put(box,moneyHead(name,amt,now,diff,gain,after,ifok,s)+chart);
  }
  const moneyHead=(name,amt,now,diff,gain,after,ifok,s)=>{
    const fmt=[
      ["Fonds",s.funds,usd],
      ["Science",s.science,nf],
      ["Réputation",s.reputation,nf]
    ].filter(x=>x[1]!=null);
    const overview=fmt.length
      ?'<section class="financeOverview" aria-label="Ressources de la carrière">'+fmt.map(([label,value,format])=>'<article class="financeMetric"><span>'+label+'</span><b>'+format(value)+'</b><small>Donnée actuelle de KSP</small></article>').join("")+'</section>'
      :'<p class="note">Aucune ressource financière n’est disponible dans les données de cette sauvegarde.</p>';
    const selected='<section class="financeFocus"><div class="financeFocusTop"><div><span class="financeEyebrow">ÉVOLUTION HISTORIQUE</span><h3>'+(name==="fonds"?"Trésorerie de l’entreprise":"Réserves de science")+'</h3><p>'+(name==="fonds"?"Suivi des fonds de la carrière.":"Suivi des points de science de la carrière.")+'</p></div><div class="financeCurrent"><span>Valeur actuelle</span><b>'+amt(now)+'</b></div></div><dl class="facts financeFacts">'+
      (diff!=null?'<div><dt>Variation depuis le premier relevé</dt><dd class="'+(diff<0?"hot":"good")+'">'+(diff<0?"− ":"+ ")+amt(Math.abs(diff))+'</dd></div>':"")+
      (gain?'<div><dt>'+esc(ifok)+'</dt><dd>'+amt(after)+'</dd></div>':"")+
      '</dl>'+(gain?'<p class="note">La récompense de '+amt(gain)+' est une projection brute, avant les coûts éventuels du véhicule ou de l’opération.</p>':"")+'</section>';
    return head("Finances","Ressources réelles de la carrière, historiques et projections de contrats.")+overview+selected;
  };

  /* ----- l'équipage : personnes, compétences, travail et astronautes KSP ----- */
  let crewPane="staff", selectedStaffId="noemie", selectedKerbalName="";
  let crewDirectory={game:"",ready:false,loading:false,skills:[],jobs:{},error:""};
  const crewTrait={Pilot:"Pilote",Engineer:"Ingénieur",Scientist:"Scientifique",Tourist:"Touriste"};
  const crewLostLabel={Dead:"Décès en mission",Missing:"Disparition en mission"};
  function loadCrewDirectory(){
    const game=S.mem||"";
    if(crewDirectory.game===game&&(crewDirectory.ready||crewDirectory.loading)) return;
    crewDirectory={game,ready:false,loading:true,skills:[],jobs:{},error:""};
    Promise.all([
      fetch("/api/competences?game="+encodeURIComponent(game),{cache:"no-store"}).then(r=>r.json()),
      fetch("/api/equipe/taches?game="+encodeURIComponent(game),{cache:"no-store"}).then(r=>r.json())
    ]).then(([skills,jobs])=>{
      if(game!==(S.mem||"")) return;
      crewDirectory.skills=Array.isArray(skills&&skills.employees)?skills.employees:[];
      crewDirectory.jobs=(jobs&&jobs.taches)||{};
      crewDirectory.ready=true;
      crewDirectory.loading=false;
      crewDirectory.error="";
      if(view==="equipage") drawPeople(kspData(),kspConnected()&&!!kspData());
    }).catch(()=>{
      if(game!==(S.mem||"")) return;
      crewDirectory.loading=false;
      crewDirectory.error="Les données RH ne répondent pas. Les noms et fonctions restent disponibles.";
      if(view==="equipage") drawPeople(kspData(),kspConnected()&&!!kspData());
    });
  }
  const personName=p=>p.id==="noemie"?rpDisplayName({id:p.id,n:p.name}):p.name;
  const personRole=p=>p.id==="noemie"?rpDisplayRole({id:p.id,r:p.role}):p.role;
  const xpLabel=n=>n==null?"—":nf(n)+" XP";
  function drawPeople(d,on){
    loadCrewDirectory();
    const box=$("people"); if(!box) return;
    const staff=rosterStaff(), visitors=rosterActive().filter(p=>p.visitor);
    const crew=(on&&d&&d.save&&Array.isArray(d.save.crew))?d.save.crew:[];
    const available=crew.filter(k=>!LOST[k.state]&&k.state!=="Assigned");
    const assigned=crew.filter(k=>!LOST[k.state]&&k.state==="Assigned");
    const missing=crew.filter(k=>!!LOST[k.state]);
    const allJobs=Object.values(crewDirectory.jobs).reduce((n,list)=>n+(Array.isArray(list)?list.length:0),0);
    const totalXp=crewDirectory.skills.reduce((n,p)=>n+(Number(p.totalXp)||0),0);
    const metric=(label,value,sub)=>`<article class="peopleMetric"><span>${label}</span><b>${value}</b><small>${sub||""}</small></article>`;
    const stats=crewPane==="staff"
      ?`<div class="peopleMetrics">${metric("Effectif",staff.length,"Employés en poste")}${metric("Travail suivi",crewDirectory.ready?allJobs:"—","Tâches listées par le système RH")}${metric("Expérience cumulée",crewDirectory.ready?xpLabel(totalXp):"—","XP enregistrés pour l'équipe")}</div>`
      :`<div class="peopleMetrics">${metric("Astronautes",on?crew.length:"—",on?"Entrées du roster KSP":"Connexion KSP requise")}${metric("Disponibles",on?available.length:"—","Prêts à être affectés")}${metric("En mission",on?assigned.length:"—",missing.length?missing.length+" indisponible(s) / disparu(s)":"Aucun disparu enregistré")}</div>`;
    const selected=staff.find(p=>p.id===selectedStaffId)||staff[0]||null;
    if(selected&&selected.id!==selectedStaffId) selectedStaffId=selected.id;
    const skillRecord=selected&&crewDirectory.skills.find(p=>p.id===selected.id);
    const taskList=selected&&Array.isArray(crewDirectory.jobs[selected.id])?crewDirectory.jobs[selected.id]:[];
    const skillList=skillRecord&&Array.isArray(skillRecord.skills)?skillRecord.skills:[];
    const skillOrder=skillList.slice().sort((a,b)=>(Number(b.level)||0)-(Number(a.level)||0)||(Number(b.xp)||0)-(Number(a.xp)||0));
    const selectedKerbal=crew.find(k=>k.name===selectedKerbalName)||crew[0]||null;
    if(selectedKerbal&&selectedKerbal.name!==selectedKerbalName) selectedKerbalName=selectedKerbal.name;
    const staffList=`<section class="peopleDirectory"><div class="peopleSectionTitle"><div><h3>Équipe de direction et spécialistes</h3><p>Sélectionne une fiche pour consulter le rôle, les tâches et la progression.</p></div><span>${staff.length} en poste</span></div>
      <div class="peopleCards">${staff.map(p=>{
        const s=crewDirectory.skills.find(x=>x.id===p.id), jobs=crewDirectory.jobs[p.id]||[];
        const xp=s&&s.totalXp!=null?xpLabel(s.totalXp):"XP non relevés";
        return `<button class="personCard" data-staff="${esc(p.id)}" aria-pressed="${p.id===selectedStaffId}">
          <span class="memberPortrait">${DTK_ART.portrait(p.id,isMan(p.id))}</span>
          <span class="memberBody"><b>${esc(personName(p))}</b><span>${esc(personRole(p))}</span><small>${esc(p.dept||"Département non défini")}</small>
          <span class="memberBadges"><i>${jobs.length} tâche(s)</i><i>${esc(xp)}</i></span></span>
          <span class="memberChevron" aria-hidden="true">›</span></button>`;
      }).join("")}${visitors.map(p=>`<div class="personCard visitorCard"><span class="memberPortrait">${DTK_ART.portrait(p.id,isMan(p.id))}</span><span class="memberBody"><b>${esc(personName(p))}</b><span>${esc(personRole(p))}</span><small>Visiteur</small></span></div>`).join("")}</div>
      <div class="peopleDirectoryActions"><button class="rpbtn" data-people-action="manage">Gérer les effectifs</button></div></section>`;
    let profile="";
    if(selected){
      const highlights=skillOrder.slice(0,5);
      const pct=n=>Math.max(0,Math.min(100,Number(n)||0));
      profile=`<aside class="personProfile">
        <div class="profileIdentity"><span class="profilePortrait">${DTK_ART.portrait(selected.id,isMan(selected.id))}</span><div><span class="profileEyebrow">DOSSIER EMPLOYÉ</span><h3>${esc(personName(selected))}</h3><p>${esc(personRole(selected))}</p></div></div>
        <div class="profileFacts">
          <div><span>Département</span><b>${esc(selected.dept||"Non défini")}</b></div>
          <div><span>Responsable</span><b>${selected.boss&&seedById(selected.boss)?esc(first(seedById(selected.boss).name)):"Direction"}</b></div>
          <div><span>Tâches suivies</span><b>${crewDirectory.ready?taskList.length:"—"}</b></div>
          <div><span>Expérience</span><b>${skillRecord?xpLabel(skillRecord.totalXp):"Non relevée"}</b></div>
        </div>
        <section class="profileSection"><div class="profileSectionTitle"><h4>Activité actuelle</h4><span>${taskList.length}</span></div>
          ${!crewDirectory.ready?'<p class="profileEmpty"><span class="spin"></span> Lecture des tâches…</p>':taskList.length?`<ul class="profileTasks">${taskList.map(t=>`<li>${esc(t)}</li>`).join("")}</ul>`:'<p class="profileEmpty">Aucune tâche active n’est enregistrée pour cette personne.</p>'}
        </section>
        <section class="profileSection"><div class="profileSectionTitle"><h4>Compétences principales</h4><span>${skillRecord?skillList.length:0}</span></div>
          ${!crewDirectory.ready?'<p class="profileEmpty">Chargement des compétences…</p>':skillRecord&&skillList.length?`<div class="skillHighlights">${highlights.map(s=>`<div class="skillHighlight"><div><b>${esc(s.name)}</b><span>Niv. ${Number(s.level)||0}/5</span></div><div class="skillMiniTrack"><i style="width:${pct(s.progress)}%"></i></div></div>`).join("")}</div>`:'<p class="profileEmpty">Aucune progression de compétence enregistrée pour le moment.</p>'}
        </section>
        <div class="profileActions"><button class="rpbtn primary" data-person-action="talk" data-id="${esc(selected.id)}">Parler à ${esc(first(personName(selected)))}</button>
          ${selected.visitor?"":`<button class="rpbtn" data-person-action="skills" data-id="${esc(selected.id)}">Parcours de compétences</button>`}</div>
      </aside>`;
    }else{
      profile='<aside class="personProfile profileEmptyState"><h3>Aucun employé en poste</h3><p>Recrute un spécialiste pour commencer à structurer ton équipe.</p><button class="rpbtn primary" data-people-action="manage">Gérer les effectifs</button></aside>';
    }
    const staffView=`${stats}<div class="peopleWorkspace">${staffList}${profile}</div>`;
    const kerbalCard=k=>{
      const state=crewLostLabel[k.state]||((k.state||"")==="Assigned"?"En mission":"Disponible");
      return `<button class="kerbalCard" data-kerbal="${esc(k.name)}" aria-pressed="${k.name===selectedKerbalName}">
        <span class="kerbalPortrait">${DTK_ART.helmet(k.trait,k.name)}</span><span class="kerbalBody"><b>${esc(k.name)}</b><span>${esc(crewTrait[k.trait]||k.trait||"Rôle inconnu")}</span><small class="${crewLostLabel[k.state]?"lost":k.state==="Assigned"?"away":"ready"}">${esc(state)}</small></span>
      </button>`;
    };
    let kerbalDetail="";
    if(selectedKerbal){
      const state=crewLostLabel[selectedKerbal.state]||((selectedKerbal.state||"")==="Assigned"?"En mission":"Disponible");
      kerbalDetail=`<aside class="personProfile kerbalProfile">
        <div class="profileIdentity"><span class="profilePortrait kerbalPortrait">${DTK_ART.helmet(selectedKerbal.trait,selectedKerbal.name)}</span><div><span class="profileEyebrow">ROSTER KSP</span><h3>${esc(selectedKerbal.name)}</h3><p>${esc(crewTrait[selectedKerbal.trait]||selectedKerbal.trait||"Rôle inconnu")}</p></div></div>
        <div class="profileFacts">
          <div><span>État dans KSP</span><b>${esc(state)}</b></div>
          <div><span>Niveau d'expérience</span><b>${selectedKerbal.experienceLevel==null?"—":Number(selectedKerbal.experienceLevel)}</b></div>
          <div><span>Expérience KSP</span><b>${selectedKerbal.experience==null?"—":nf(selectedKerbal.experience)+" XP"}</b></div>
          <div><span>Affectation</span><b>${selectedKerbal.state==="Assigned"?"En mission":"Aucune affectation signalée"}</b></div>
        </div>
        <p class="profileFootnote">Données lues dans le roster de ta sauvegarde KSP. Les actions d’affectation restent à effectuer dans le jeu.</p>
      </aside>`;
    }
    const kerbalView=`${stats}<div class="peopleWorkspace"><section class="peopleDirectory"><div class="peopleSectionTitle"><div><h3>Astronautes KSP</h3><p>Équipage réel de la sauvegarde active ; l'affectation se pilote dans KSP.</p></div><span>${crew.length} entrées</span></div>
      ${!on?'<div class="connectionEmpty"><h3>KSP n’est pas connecté</h3><p>Lance le jeu et charge cette carrière pour lire le roster des astronautes.</p><button class="rpbtn" data-people-action="ksp">Rechercher KSP</button></div>':crew.length?`<div class="kerbalCards">${crew.map(kerbalCard).join("")}</div>`:'<div class="connectionEmpty"><h3>Aucun astronaute recruté</h3><p>Le roster est vide dans cette sauvegarde.</p></div>'}</section>${kerbalDetail}</div>`;
    const html=`<div class="peopleDashboard">
      <div class="peopleTabs" role="group" aria-label="Type de personnel">
        <button data-crew-tab="staff" aria-pressed="${crewPane==="staff"}">Employés DTK <span>${staff.length}</span></button>
        <button data-crew-tab="kerbals" aria-pressed="${crewPane==="kerbals"}">Astronautes KSP <span>${on?crew.length:"—"}</span></button>
      </div>
      ${crewPane==="staff"?staffView:kerbalView}
      ${crewDirectory.error&&crewPane==="staff"?`<p class="peopleNotice" role="status">${esc(crewDirectory.error)}</p>`:""}
    </div>`;
    if(!put(box,html)) return;
    box.querySelectorAll("[data-crew-tab]").forEach(b=>b.onclick=()=>{crewPane=b.dataset.crewTab;drawPeople(d,on);});
    box.querySelectorAll("[data-staff]").forEach(b=>b.onclick=()=>{selectedStaffId=b.dataset.staff;drawPeople(d,on);});
    box.querySelectorAll("[data-kerbal]").forEach(b=>b.onclick=()=>{selectedKerbalName=b.dataset.kerbal;drawPeople(d,on);});
    box.querySelectorAll("[data-person-action]").forEach(b=>b.onclick=()=>{
      const id=b.dataset.id;
      if(b.dataset.personAction==="talk"){open("bureau");rpTalkTo(id);}
      else if(b.dataset.personAction==="skills"){if(typeof window.openSkillTree==="function") window.openSkillTree(id); else toast("Parcours de compétences indisponible.","bad");}
    });
    box.querySelectorAll("[data-people-action]").forEach(b=>b.onclick=()=>{
      if(b.dataset.peopleAction==="manage"){if(typeof window.openStaff==="function") window.openStaff(); else toast("Gestion du personnel indisponible.","bad");}
      else if(b.dataset.peopleAction==="ksp"){const launch=$("menuBtn");if(launch) launch.focus();toast("Lance KSP puis charge cette sauvegarde pour lire les astronautes.","info");}
    });
  }
  function drawStrip(d,on){
    const all=((d&&d.save&&d.save.crew)||[]).filter(k=>!LOST[k.state]), box=$("crewStrip"); box.hidden=!on||!all.length; if(box.hidden) return;
    const home=all.filter(k=>k.state!=="Assigned").length, TR={Pilot:"Pilote",Engineer:"Ingénieur",Scientist:"Scientifique",Tourist:"Touriste"};
    put(box,`<span class="kl">${home} astronaute${home>1?"s":""} disponible${home>1?"s":""}${all.length>home?`, ${all.length-home} en mission`:""}</span><span class="strip">${all.slice(0,4).map(k=>`<span><span class="pic">${DTK_ART.helmet(k.trait,k.name)}</span><b>${esc(k.name.replace(/ Kerman$/,""))}</b><span>${esc(TR[k.trait]||k.trait||"")}</span></span>`).join("")}${all.length>4?`<span class="more">+ ${all.length-4}</span>`:""}</span>`);
  }

  function refresh(){
    if(!S.id) return;
    const d=kspData(), on=kspConnected()&&!!d;
    seats(present);
    drawStrip(d,on);
    if(view==="mission"){ drawMission(d,on); loadFlights(); }
    else if(view==="fusees"){ drawPlans(); drawWorkshop(d,on); drawStudy(); }
    else if(view==="reseau") drawNet(d,on);
    else if(view==="finances") drawMoney(d,on);
    else if(view==="equipage") drawPeople(d,on);
  }
  window.DTK_BUREAU={simulation,showPlan,plan,open,close,refresh,seats,leave,speaking};
  wire(); $("nav").querySelector("button").setAttribute("aria-current","page");
})();
