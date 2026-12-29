"use strict";
const $=id=>document.getElementById(id);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const rnd=n=>Math.floor(Math.random()*n);
const pick=a=>a[rnd(a.length)];
const chance=p=>Math.random()*100<p;
const SAVE_V=3;
let CUR="CHF";
const fmtCHF=v=>Math.round(v*1e6).toLocaleString('fr-CH')+" "+CUR;
const fmtShort=v=>{ if(Math.abs(v)>=1000)return (Math.round(v/100)/10)+" Md"; return (Math.round(v*10)/10)+" M"; };
const fmtClock=h=>{ const hh=Math.floor(h), mm=Math.round((h-hh)*60); return String(hh).padStart(2,'0')+":"+String(mm).padStart(2,'0'); };

/* ===== starfield ===== */
(function(){ const s=$("stars"); let h=""; for(let i=0;i<70;i++){ h+=`<i style="left:${(Math.random()*100).toFixed(1)}%;top:${(Math.random()*100).toFixed(1)}%;animation-delay:${(Math.random()*4).toFixed(1)}s"></i>`; } s.innerHTML=h; })();

/* ===== state ===== */
function freshState(opts){
  opts=opts||{};
  return {
    v:SAVE_V, mois:1, ap:2, apMax:2,
    company: opts.company||"DTK Enterprise",
    currency: opts.currency||"CHF",
    director: opts.director||"Esteban",
    secretary: opts.secretary||{name:"Noémie Carron",gender:"f"},
    tresorerie: opts.tresorerie!=null?opts.tresorerie:30,
    fortunePerso: opts.fortunePerso!=null?opts.fortunePerso:95000,
    reputation: opts.reputation!=null?opts.reputation:40, moral:70, securite:45,
    techMoteur:1, techSat:0, recup:false,
    employes: opts.employes!=null?opts.employes:6,
    phase:"equatorial", satEq: opts.satEq!=null?opts.satEq:0, satPol: opts.satPol!=null?opts.satPol:0,
    menaceKane: opts.menaceKane!=null?opts.menaceKane:0, kaneLibre:false, kaneNeutralise:false,
    revenu:0, clients:0,
    stats:{ tirs:0, reussites:0, echecs:0, injecte:0 },
    hr:{ status:{}, firedOn:{}, recruits:[] },
    done:{}, sfx:true,
    log:[{t:"Mois 1",c:"info",m:(opts.company||"Votre entreprise")+" est fondée. Une petite équipe, une caisse à remplir, et tout l'espace à conquérir. À vous de jouer."}],
    over:false
  };
}
let S=freshState();

function migrate(o){
  if(!o||typeof o!=="object") return null;
  if(o.v===SAVE_V) return o;
  if(o.v===2){ o.v=3; o.stats=o.stats||{tirs:0,reussites:0,echecs:0,injecte:0}; o.done=o.done||{}; if(typeof o.sfx!=="boolean")o.sfx=true; return o; }
  return null;
}
let _cloudTimer=null;
function cloudAutoSync(){ if(!(window.DTK_CLOUD&&window.DTK_CLOUD.login()))return; clearTimeout(_cloudTimer); _cloudTimer=setTimeout(()=>{ try{ window.DTK_CLOUD.push(S); }catch(e){} },4000); }
function save(){ try{ localStorage.setItem("dtk_save_v3",JSON.stringify(S)); }catch(e){} cloudAutoSync(); }
function loadLocal(){ try{ const r=localStorage.getItem("dtk_save_v3")||localStorage.getItem("dtk_save_v2"); if(r){ const m=migrate(JSON.parse(r)); if(m) return m; } }catch(e){} return freshState(); }

/* ===== helpers ===== */
function burn(){ return (1200000 + S.employes*38500)/1e6; }
function networkRevenue(){ return Math.round(Math.max(0,totalSats())*0.3*10)/10; }
function totalSats(){ return S.satEq + S.satPol; }
function ringSats(){ return S.phase==="polaire"?S.satPol:S.satEq; }
function launchCost(){ let c=8 - S.techSat*1; if(S.recup)c-=3; return Math.max(3,c); }
function launchChance(){ return clamp(Math.round(40 + S.techMoteur*10 + (S.securite-50)*0.22 + (S.moral-50)*0.2),15,95); }
function logAdd(c,m){ S.log.unshift({t:"Mois "+S.mois,c,m}); if(S.log.length>60)S.log.pop(); }

/* ===== audio ===== */
let AC=null;
function beep(freq,dur,type){
  if(!S.sfx) return;
  try{ AC=AC||new (window.AudioContext||window.webkitAudioContext)();
    const o=AC.createOscillator(), g=AC.createGain();
    o.type=type||"sine"; o.frequency.value=freq;
    g.gain.value=.04; o.connect(g); g.connect(AC.destination);
    o.start(); g.gain.exponentialRampToValueAtTime(.0001,AC.currentTime+dur);
    o.stop(AC.currentTime+dur);
  }catch(e){}
}
// Balayage de fréquence (ascension d'un lanceur / chute).
function sweep(f1,f2,dur,type){
  if(!S.sfx) return;
  try{ AC=AC||new (window.AudioContext||window.webkitAudioContext)();
    const o=AC.createOscillator(), g=AC.createGain();
    o.type=type||"sawtooth"; o.frequency.setValueAtTime(f1,AC.currentTime);
    o.frequency.exponentialRampToValueAtTime(Math.max(1,f2),AC.currentTime+dur);
    g.gain.value=.05; o.connect(g); g.connect(AC.destination);
    o.start(); g.gain.exponentialRampToValueAtTime(.0001,AC.currentTime+dur);
    o.stop(AC.currentTime+dur);
  }catch(e){}
}
// Petit accord de réussite.
function chord(freqs,dur){ (freqs||[523,659,784]).forEach((f,i)=>setTimeout(()=>beep(f,dur||.22,"triangle"),i*70)); }
// Flash/secousse du panneau orbital au lancement.
function flashOrbit(kind){ const b=document.querySelector(".orbitBox"); if(!b)return; b.classList.remove("launch","fail"); void b.offsetWidth; b.classList.add(kind==="fail"?"fail":"launch"); setTimeout(()=>b.classList.remove("launch","fail"), kind==="fail"?550:950); }

/* ===== toasts ===== */
function toast(msg,cls){ const t=document.createElement("div"); t.className="toast "+(cls||""); t.textContent=msg; $("toasts").appendChild(t); setTimeout(()=>{ t.style.transition="opacity .4s"; t.style.opacity="0"; setTimeout(()=>t.remove(),400); },2600); }

/* ===== achievements ===== */
const ACH=[
  {id:"first",ic:"🚀",t:"Premiers pas",d:"Placer un cinquième satellite",f:s=>totalSats()>=5},
  {id:"eq",ic:"🛰️",t:"Anneau équatorial",d:"20 satellites sur l'anneau équatorial",f:s=>s.satEq>=20},
  {id:"pol",ic:"🌍",t:"Couverture mondiale",d:"Compléter l'anneau polaire",f:s=>s.satPol>=20},
  {id:"kane",ic:"⚖️",t:"Kane écarté",d:"Neutraliser Victor Kane",f:s=>s.kaneNeutralise},
  {id:"rep",ic:"⭐",t:"Icône mondiale",d:"Atteindre 100 de réputation",f:s=>s.reputation>=100},
  {id:"tech",ic:"🔧",t:"Ingénierie de pointe",d:"Moteur 5, satellite 3 et récupération",f:s=>s.techMoteur>=5&&s.techSat>=3&&s.recup},
  {id:"team",ic:"👥",t:"Grande maison",d:"Atteindre 70 employés",f:s=>s.employes>=70},
  {id:"deals",ic:"📈",t:"Carnet plein",d:"Signer 5 contrats",f:s=>s.clients>=5},
  {id:"cash",ic:"💰",t:"Trésorerie solide",d:"Dépasser 100 M en caisse",f:s=>s.tresorerie>=100},
  {id:"vet",ic:"🎖️",t:"Deux ans aux commandes",d:"Diriger DTK 24 mois",f:s=>s.mois>=24}
];
function checkAch(){
  ACH.forEach(a=>{ if(!S.done[a.id] && a.f(S)){ S.done[a.id]=true; toast("Succès débloqué — "+a.t,"ok"); beep(880,.18,"triangle"); setTimeout(()=>beep(1180,.2,"triangle"),120); } });
}

/* ===== press headlines ===== */
function headline(){
  const L=[];
  L.push("DTK Enterprise poursuit le déploiement de son réseau orbital.");
  if(totalSats()>=20) L.push("Le premier anneau de satellites DTK est salué dans le monde entier.");
  if(S.reputation>=70) L.push("DTK, nouvelle référence du spatial privé selon la presse.");
  if(S.reputation<35) L.push("Des analystes doutent de la solidité de DTK.");
  if(!S.kaneNeutralise && S.menaceKane>=55) L.push("Rumeurs : Victor Kane manœuvrerait contre DTK.");
  if(S.kaneLibre) L.push("Victor Kane, libéré sous caution, promet de revenir.");
  if(S.kaneNeutralise) L.push("Kane Dynamics passe sous le contrôle de DTK.");
  if(S.tresorerie<5) L.push("DTK sous tension financière, selon des sources internes.");
  if(S.phase==="polaire") L.push("DTK attaque l'anneau polaire pour couvrir toute la Terre.");
  if(S.phase==="fini") L.push("Couverture mondiale : DTK a bouclé son réseau de satellites.");
  if(S.clients>=3) L.push("Les contrats de lancement s'accumulent sur le carnet de DTK.");
  return pick(L);
}
let tickerTimer=null;
function startTicker(){ if(tickerTimer)clearInterval(tickerTimer); $("ticker").textContent=headline(); tickerTimer=setInterval(()=>{ if(!$("modal").classList.contains("on")) $("ticker").textContent=headline(); },5200); }

/* ===== advisors (couleur avatar) ===== */
const AV={accent:"#4da3ff",good:"#38d39f",warn:"#ffce5a",bad:"#ff6b6b",gold:"#f4c04a",p:"#7b61ff"};

/* ===== ACTIONS ===== */
function actionList(){
  const list=[
    {id:"launch",n:"Lancer un satellite",cost:fmtShort(launchCost()),cls:"",
     d:()=>"Anneau "+(S.phase==="polaire"?"polaire":"équatorial")+" · réussite "+launchChance()+"%"+(S.recup?" · récup. active":""),
     can:()=>S.tresorerie>=launchCost()&&S.phase!=="fini",
     run(){ const cost=launchCost(); S.tresorerie-=cost; S.stats.tirs++; const p=launchChance(); const wasPhase=S.phase;
       if(chance(p)){ S.stats.reussites++; placeSat(); S.reputation=clamp(S.reputation+5,0,100); S.moral=clamp(S.moral+2,0,100);
         const n=wasPhase==="polaire"?S.satPol:S.satEq, rn=wasPhase==="polaire"?"polaire":"équatorial";
         logAdd("good","Tir réussi — satellite placé ("+n+"/20, anneau "+rn+")."); toast("Satellite en orbite ✓","ok");
         sweep(200,900,.55,"sawtooth"); setTimeout(()=>chord([523,659,784],.2),480); flashOrbit("go");
       } else { S.stats.echecs++; S.reputation=clamp(S.reputation-9,0,100); S.moral=clamp(S.moral-6,0,100);
         logAdd("bad","Échec au lancement. Satellite perdu, réputation entamée."); toast("Échec au lancement"); sweep(320,70,.5,"sawtooth"); setTimeout(()=>beep(90,.26,"square"),300); flashOrbit("fail"); } }},
    {id:"rd",n:"Recherche & développement",cost:"6 M",cls:"",
     d:()=>"Moteur "+S.techMoteur+"/5 · Satellite "+S.techSat+"/3 · Récup. "+(S.recup?"✓":"—"),
     can:()=>S.tresorerie>=6,
     run(){ openRD(); return "noap"; }},
    {id:"hire",n:"Recruter 5 vétérans",cost:"2 M",cls:"",
     d:()=>"Capacité + moral, mais alourdit les charges mensuelles.",
     can:()=>S.tresorerie>=2,
     run(){ S.tresorerie-=2; S.employes+=5; S.moral=clamp(S.moral+4,0,100); S.securite=clamp(S.securite+2,0,100);
       logAdd("info","Cinq vétérans vérifiés rejoignent DTK ("+S.employes+" employés)."); }},
    {id:"sec",n:"Renforcer la sécurité",cost:"4 M",cls:"",
     d:()=>"Sécurité "+S.securite+"/100 — contre l'espionnage et Kane.",
     can:()=>S.tresorerie>=4,
     run(){ S.tresorerie-=4; S.securite=clamp(S.securite+13,0,100); S.menaceKane=clamp(S.menaceKane-10,0,100);
       logAdd("info","Sécurité renforcée : badges biométriques, caméras H24."); }},
    {id:"deal",n:"Signer un contrat de lancement",cost:"—",cls:"",
     d:()=>"Réputation ≥ 40 et ≥ 5 satellites. Avance + revenu récurrent.",
     can:()=>S.reputation>=40&&totalSats()>=5,
     run(){ S.revenu=Math.round((S.revenu+1.5)*10)/10; S.clients++; S.tresorerie+=5; S.reputation=clamp(S.reputation+3,0,100);
       logAdd("good","Contrat signé : +5 M d'avance, +1,5 M/mois ("+S.clients+" client"+(S.clients>1?"s":"")+")."); }},
    {id:"pr",n:"Campagne de communication",cost:"3 M",cls:"",
     d:()=>"Réputation "+S.reputation+"/100. Attire clients et investisseurs.",
     can:()=>S.tresorerie>=3,
     run(){ S.tresorerie-=3; S.reputation=clamp(S.reputation+8,0,100);
       logAdd("info","Campagne de com' : DTK fait la une, réputation en hausse."); }},
    {id:"inject",n:"Injecter des fonds personnels",cost:"perso",cls:"",
     d:()=>"Fortune perso : "+fmtShort(S.fortunePerso)+" "+CUR+". Renflouer la caisse.",
     can:()=>S.fortunePerso>0,
     run(){ openInject(); return "noap"; }},
  ];
  if(!S.kaneNeutralise){
    list.push({id:"opa",n:"OPA sur Kane Dynamics",cost:"2 Md",cls:"special",
      d:()=>S.reputation>=55?"Racheter l'empire de Kane et le neutraliser pour de bon.":"Nécessite réputation ≥ 55.",
      can:()=>S.reputation>=55&&S.fortunePerso>=2000,
      run(){ openOPA(); return "noap"; }});
  }
  return list;
}
function placeSat(){
  if(S.phase==="polaire"){ S.satPol++; if(S.satPol>=20){ S.phase="fini"; } }
  else { S.satEq++; if(S.satEq>=20){ ringDonePopup(); } }
}

/* ===== modales d'action ===== */
function openRD(){
  openModal(`<div class="tag" style="color:var(--accent)">Recherche & développement</div>
    <div class="evhead"><div class="ava" style="background:${AV.accent}">DR</div><div><h2 style="margin:0">Dans quoi investir ? (−6 M)</h2><div class="faint" style="font-size:12px">Dimitri Rohan, chef propulsion</div></div></div>
    <div class="choices">
      <button class="choice" data-b="moteur" ${S.techMoteur>=5?"disabled":""}>Moteur — fiabilité des tirs<small>Niveau ${S.techMoteur}/5 · +10% de réussite</small></button>
      <button class="choice" data-b="sat" ${S.techSat>=3?"disabled":""}>Satellite — production<small>Niveau ${S.techSat}/3 · −1 M par lancement</small></button>
      <button class="choice" data-b="recup" ${S.recup?"disabled":""}>Récupération d'étage<small>${S.recup?"Déjà débloquée":"−3 M par lancement (façon SpaceX)"}</small></button>
      <button class="choice" data-b="cancel" style="color:var(--dim)">Annuler</button>
    </div>`);
  $("card").querySelectorAll(".choice").forEach(b=>b.onclick=()=>{
    const v=b.dataset.b; if(b.disabled)return;
    if(v==="cancel"){ closeModal(); return; }
    S.tresorerie-=6; S.ap--;
    if(v==="moteur"){ S.techMoteur=clamp(S.techMoteur+1,1,5); logAdd("info","R&D moteur : fiabilité portée à "+S.techMoteur+"/5."); }
    if(v==="sat"){ S.techSat=clamp(S.techSat+1,0,3); logAdd("info","R&D satellite : production optimisée ("+S.techSat+"/3)."); }
    if(v==="recup"){ S.recup=true; logAdd("good","Récupération d'étage débloquée — Rafael exulte. Tirs moins chers."); }
    afterAction();
  });
}
function openInject(){
  openModal(`<div class="tag" style="color:var(--gold)">Fonds personnels</div>
    <h2>Injecter du capital</h2>
    <p>Fortune personnelle : <b>${fmtCHF(S.fortunePerso)}</b>. Combien verser à DTK&nbsp;?</p>
    <div class="choices">
      <button class="choice" data-b="10">10 M</button>
      <button class="choice" data-b="50">50 M</button>
      <button class="choice" data-b="200">200 M</button>
      <button class="choice" data-b="cancel" style="color:var(--dim)">Annuler</button>
    </div>`);
  $("card").querySelectorAll(".choice").forEach(b=>b.onclick=()=>{
    const v=b.dataset.b;
    if(v!=="cancel"){ const a=Math.min(+v,S.fortunePerso); S.fortunePerso-=a; S.tresorerie+=a; S.stats.injecte+=a; S.ap--; logAdd("info","Capital injecté : +"+fmtCHF(a)+" en trésorerie."); }
    afterAction();
  });
}
function openOPA(){
  openModal(`<div class="tag" style="color:var(--accent2)">Opération financière</div>
    <div class="evhead"><div class="ava" style="background:${AV.p}">LM</div><div><h2 style="margin:0">OPA sur Kane Dynamics</h2><div class="faint" style="font-size:12px">Léa Morel, directrice financière</div></div></div>
    <p>Offre publique d'achat sur l'empire de Victor Kane, financée sur votre fortune personnelle. Coût : <b>2 Md ${CUR}</b>. Kane perd sa société, et sa menace disparaît.</p>
    <div class="choices">
      <button class="choice" data-b="go">Lancer l'OPA (−2 Md perso)<small>Kane neutralisé · +30 employés · +3 M/mois · +10 réputation</small></button>
      <button class="choice" data-b="cancel" style="color:var(--dim)">Pas maintenant</button>
    </div>`);
  $("card").querySelectorAll(".choice").forEach(b=>b.onclick=()=>{
    if(b.dataset.b==="go"){
      S.fortunePerso-=2000; S.kaneNeutralise=true; S.menaceKane=0; S.kaneLibre=false;
      S.employes+=30; S.revenu=Math.round((S.revenu+3)*10)/10; S.reputation=clamp(S.reputation+10,0,100); S.ap--;
      logAdd("good","OPA réussie : Kane Dynamics devient filiale de DTK. Victor Kane est écarté pour de bon."); toast("Kane Dynamics racheté","win"); burst();
    }
    afterAction();
  });
}
function afterAction(){ closeModal(); checkAch(); save(); render(); }

/* ===== événements ===== */
const EVENTS=[
  ()=>({w:3,c:"good",tag:"Opportunité",titre:"Contrat surprise",who:["SH",AV.good,"Soren Haugen, chef satellites"],
    texte:"Un opérateur télécom veut réserver un lancement. Avance immédiate contre un engagement de calendrier.",
    choix:[{l:"Accepter (+6 M, +1 M/mois)",go(){S.tresorerie+=6;S.revenu+=1;S.clients++;S.reputation=clamp(S.reputation+2,0,100);logAdd("good","Contrat télécom signé : +6 M et +1 M/mois.");}},
           {l:"Refuser",go(){logAdd("info","Contrat télécom refusé.");}}]}),
  ()=>({w:2,c:"bad",tag:"Incident",titre:"Panne en orbite",who:["MF",AV.accent,"Marco Ferri, sécurité informatique"],
    texte:"Un satellite envoie des signaux erratiques. Marco tente une récupération à distance.",
    auto(){ if(S.techSat>=2||chance(55)){logAdd("good","Panne corrigée à distance — satellite sauvé.");}
      else {if(S.phase==="polaire"&&S.satPol>0)S.satPol--;else if(S.satEq>0)S.satEq--;S.reputation=clamp(S.reputation-4,0,100);logAdd("bad","Satellite perdu : un maillon de moins dans l'anneau.");} }}),
  ()=>({w:2,c:"warn",tag:"Sécurité",titre:"Tentative d'espionnage",who:["IS",AV.warn,"Ingrid Solberg, sécurité"],
    texte:"Un badge réactivé s'est connecté à la salle blanche cette nuit. Ingrid lance l'alerte.",
    auto(){ if(S.securite>=60){S.reputation=clamp(S.reputation+3,0,100);S.menaceKane=clamp(S.menaceKane-5,0,100);logAdd("good","Intrusion bloquée net. La taupe est prise.");}
      else {S.securite=clamp(S.securite-4,0,100);S.moral=clamp(S.moral-4,0,100);logAdd("bad","Données volées. La méfiance monte dans le hangar.");} }}),
  ()=>({w:2,c:"info",tag:"Direction",titre:secName().split(/\s+/)[0]+" optimise l'agenda",who:[secIni(),AV.p,secName()+", secrétariat"],
    texte:"Votre secrétariat a réorganisé la semaine. Vous gagnez une décision ce mois-ci.",
    auto(){ S.ap+=1; S.apMax=(S.apMax||2)+1; logAdd("good",secName().split(/\s+/)[0]+" dégage du temps : +1 décision ce mois-ci."); }}),
  ()=>({w:2,c:"warn",tag:"Équipe",titre:"Moral en berne",who:["HV",AV.accent,"Hélène Vasseur, CTO"],
    texte:"Les semaines s'enchaînent sans répit. Hélène suggère de souffler.",
    choix:[{l:"Soirée d'équipe (−2 M)",go(){S.tresorerie-=2;S.moral=clamp(S.moral+12,0,100);logAdd("good","Soirée DTK : le moral repart.");}},
           {l:"On garde le cap",go(){S.moral=clamp(S.moral-6,0,100);logAdd("warn","L'équipe serre les dents, le moral s'effrite.");}}]}),
  ()=>({w:2,c:"info",tag:"Finance",titre:"Un investisseur frappe à la porte",who:["LM",AV.gold,"Léa Morel, DAF"],
    texte:"Un fonds propose 15 M contre une petite part. Argent frais, mais un œil de plus dans vos comptes.",
    choix:[{l:"Accepter (+15 M)",go(){S.tresorerie+=15;logAdd("good","Fonds entré au capital : +15 M.");}},
           {l:"Décliner",go(){S.reputation=clamp(S.reputation+1,0,100);logAdd("info","Investisseur décliné. DTK reste indépendante.");}}]}),
  ()=>({w:1,c:"good",tag:"Médias",titre:"La presse encense DTK",
    texte:"Un reportage présente DTK comme la relève après la chute de l'ancienne agence.",
    auto(){ S.reputation=clamp(S.reputation+7,0,100); logAdd("good","Couverture presse élogieuse : +7 de réputation."); }}),
  ()=>({w:1,c:"bad",tag:"Logistique",titre:"Grève des fournisseurs",who:["CN",AV.accent,"Clara Nieminen, structures"],
    texte:"Un sous-traitant bloque une livraison de propergol. Il faut payer pour débloquer.",
    choix:[{l:"Payer le surcoût (−4 M)",go(){S.tresorerie-=4;logAdd("warn","Surcoût réglé, production relancée.");}},
           {l:"Changer de fournisseur",go(){S.moral=clamp(S.moral-3,0,100);logAdd("warn","Nouveau fournisseur : du retard, un peu de friction.");}}]}),
  ()=>({w:1,c:"warn",tag:"Clients",titre:"Un client menace de partir",who:["PD",AV.accent,"Priya Deshmukh, réseau sol"],
    texte:"Un opérateur trouve vos délais longs et parle de vous lâcher.",
    auto(){ if(S.clients<=0){logAdd("info","Fausse alerte : aucun contrat ferme concerné.");return;}
      if(S.reputation>=60){logAdd("good","Rassuré par votre réputation, le client reste.");}
      else {S.clients--;S.revenu=Math.max(0,Math.round((S.revenu-1.5)*10)/10);logAdd("bad","Client perdu : −1,5 M/mois de revenu.");} }}),
  ()=>({w:1,c:"good",tag:"Technique",titre:"Percée en labo",who:["DR",AV.good,"Dimitri Rohan, propulsion"],
    texte:"L'équipe de Dimitri débloque un gain de fiabilité inattendu sur le moteur.",
    auto(){ S.techMoteur=clamp(S.techMoteur+1,1,5); logAdd("good","Bonus R&D : fiabilité moteur +1 ("+S.techMoteur+"/5)."); }}),
  ()=>({w:1,c:"good",tag:"Institutionnel",titre:"Subvention spatiale",
    texte:"Reconnaissant l'intérêt stratégique de DTK, un fonds public accorde une aide.",
    auto(){ const g=S.reputation>=55?12:6; S.tresorerie+=g; logAdd("good","Subvention accordée : +"+g+" M en trésorerie."); }}),
  ()=>({w:2,c:"warn",tag:"Opérations",titre:"Fenêtre de tir serrée",who:["SM",AV.warn,"Sofia Marchetti, lancement"],
    texte:"Sofia signale une météo capricieuse. Lancer ce mois-ci, c'est prendre un risque.",
    choix:[{l:"Attendre, par prudence",go(){S.moral=clamp(S.moral+2,0,100);logAdd("info","Tir reporté par prudence. L'équipe approuve.");}},
           {l:"Forcer le calendrier",go(){if(S.securite<50||chance(40)){S.moral=clamp(S.moral-5,0,100);logAdd("warn","Pression sur les équipes : le moral baisse.");}else{S.reputation=clamp(S.reputation+3,0,100);logAdd("good","Pari tenu : le calendrier impressionne les clients.");}}}]}),
  ()=>({w:1,c:"info",tag:"Insolite",titre:"Le chat du hangar",who:["🐾",AV.gold,"Mascotte officieuse"],
    texte:"Un chat tigré s'est installé dans l'atelier et dort sur les plans de vol. L'équipe l'a baptisé Bounty, comme le premier lanceur. Personne n'ose le déloger.",
    auto(){ S.moral=clamp(S.moral+5,0,100); logAdd("good","Bounty le chat remonte le moral de tout le hangar (+5)."); toast("Bounty veille sur DTK 🐾","ok"); }}),
];
function kaneEvent(){
  return {w:0,c:"bad",tag:"Menace Kane",titre:S.kaneLibre?"Kane contre-attaque":"Kane manœuvre depuis sa cellule",who:["VK",AV.bad,"Victor Kane, rival"],
    texte:S.kaneLibre?"Libéré sous caution, Victor Kane débauche vos talents et attaque DTK en justice.":"Même en garde à vue, Kane tire des ficelles via un contact interne.",
    choix:[{l:"Frappe préventive sécurité (−5 M)",go(){S.tresorerie-=5;S.securite=clamp(S.securite+8,0,100);S.menaceKane=clamp(S.menaceKane-18,0,100);logAdd("good","Relais de Kane neutralisés. Menace en net recul.");}},
           {l:"L'ignorer",go(){
             if(S.securite>=65){S.menaceKane=clamp(S.menaceKane-4,0,100);logAdd("info","Kane tente un coup, la sécurité tient. Sans dégât.");}
             else {const b=rnd(2); if(b===0){if(S.phase==="polaire"&&S.satPol>0)S.satPol--;else if(S.satEq>0)S.satEq--;logAdd("bad","Kane sabote un satellite : un maillon perdu.");}
               else {S.reputation=clamp(S.reputation-6,0,100);S.moral=clamp(S.moral-4,0,100);logAdd("bad","Fuite orchestrée par Kane : réputation et moral entamés.");}}
           }}]};
}

/* ===== fin de mois ===== */
function endMonth(){
  if(S.over) return;
  const b=burn(); const inc=Math.round((S.revenu+networkRevenue())*1e6)/1e6;
  S.tresorerie=Math.round((S.tresorerie - b + inc)*1e6)/1e6;
  logAdd("info","Clôture du mois "+S.mois+" : −"+fmtCHF(b)+" de charges, +"+fmtCHF(inc)+" de revenus.");
  if(!S.kaneNeutralise){
    S.menaceKane=clamp(S.menaceKane + rnd(5) + (S.securite<40?3:0),0,100);
    if(!S.kaneLibre && S.menaceKane>=70 && chance(35)){ S.kaneLibre=true; logAdd("bad","Victor Kane est libéré sous caution. Il revient dans la partie."); toast("Kane est libéré ⚠"); }
  }
  if(S.tresorerie<0){ offerBailout(); return; }
  advance();
}
function advance(){
  S.mois++; S.ap=2; S.apMax=2; checkAch();
  if(S.phase==="fini"){ S.over=true; save(); render(); return winScreen(); }
  let ev=null;
  if(!S.kaneNeutralise && S.menaceKane>=45 && chance(S.menaceKane*0.6)) ev=kaneEvent();
  else if(chance(74)){ const pool=[]; EVENTS.forEach(f=>{const e=f(); for(let i=0;i<e.w;i++)pool.push(e);}); ev=pool[rnd(pool.length)]; }
  save(); render();
  if(ev) showEvent(ev);
}
function offerBailout(){
  openModal(`<div class="tag" style="color:var(--bad)">Trésorerie négative</div>
    <h2>DTK est à sec</h2>
    <p>Les caisses sont vides (${fmtCHF(S.tresorerie)}). Puiser dans la fortune personnelle, ou laisser couler&nbsp;?</p>
    <div class="choices">
      <button class="choice" data-b="50">Injecter 50 M<small>Fortune perso : ${fmtCHF(S.fortunePerso)}</small></button>
      <button class="choice" data-b="200">Injecter 200 M<small>De quoi voir venir</small></button>
      <button class="choice" data-b="fail">Laisser couler<small>Fin de la partie</small></button>
    </div>`);
  $("card").querySelectorAll(".choice").forEach(b=>b.onclick=()=>{
    const v=b.dataset.b;
    if(v==="fail"){ S.over=true; closeModal(); loseScreen(); return; }
    const a=+v; S.fortunePerso-=a; S.tresorerie+=a; S.stats.injecte+=a; logAdd("warn","Renflouement perso : +"+fmtCHF(a)+".");
    closeModal(); advance();
  });
}

/* ===== modales ===== */
function col(c){ return c==='good'?'good':c==='bad'?'bad':c==='warn'?'warn':'accent'; }
function showEvent(ev){
  const head = ev.who?`<div class="evhead"><div class="ava" style="background:${ev.who[1]}">${ev.who[0]}</div><div><h2 style="margin:0">${ev.titre}</h2><div class="faint" style="font-size:12px">${ev.who[2]}</div></div></div>`:`<h2>${ev.titre}</h2>`;
  if(ev.auto){ ev.auto(); checkAch(); save(); render();
    openModal(`<div class="tag" style="color:var(--${col(ev.c)})">${ev.tag}</div>${head}<p>${ev.texte}</p>
      <div class="choices"><button class="choice" data-x="1">Continuer</button></div>`);
    $("card").querySelector(".choice").onclick=()=>closeModal(); return;
  }
  openModal(`<div class="tag" style="color:var(--${col(ev.c)})">${ev.tag}</div>${head}<p>${ev.texte}</p>
    <div class="choices">${ev.choix.map((c,i)=>`<button class="choice" data-i="${i}">${c.l}${c.s?`<small>${c.s}</small>`:""}</button>`).join("")}</div>`);
  $("card").querySelectorAll(".choice").forEach(b=>b.onclick=()=>{ ev.choix[+b.dataset.i].go(); closeModal(); checkAch(); save(); render(); });
}
function ringDonePopup(){
  S.phase="polaire";
  logAdd("good","🛰️ Anneau équatorial complet — 20 satellites ! Passage à l'anneau polaire."); burst();
  setTimeout(()=>{
    openModal(`<div class="tag" style="color:var(--good)">Jalon atteint</div>
    <h2>🛰️ Anneau équatorial complet</h2>
    <p>Vingt satellites répartis au-dessus de l'équateur. Le premier anneau est vivant. Reste l'anneau polaire pour couvrir toute la Terre.</p>
    <div class="choices"><button class="choice" data-x="1">En avant</button></div>`);
    const b=$("card").querySelector(".choice"); if(b)b.onclick=()=>closeModal();
  },60);
}
function winScreen(){
  burst(2200);
  openModal(`<div class="tag" style="color:var(--good)">Mission accomplie</div>
    <h2>🌍 Réseau mondial complet</h2>
    <p>Quarante satellites, deux anneaux — équatorial et polaire. DTK couvre toute la Terre, en <b>${S.mois} mois</b>, réputation ${S.reputation}/100. L'ancienne agence est oubliée. Le monde regarde DTK.</p>
    <div class="rows">
      <div class="row"><span class="l">Tirs réussis</span><span class="r num">${S.stats.reussites} / ${S.stats.tirs}</span></div>
      <div class="row"><span class="l">Kane</span><span class="r">${S.kaneNeutralise?"écarté":"toujours là"}</span></div>
    </div>
    <div class="choices"><button class="choice" data-x="1">Rejouer</button></div>`);
  $("card").querySelector(".choice").onclick=()=>{ S=freshState(); closeModal(); save(); render(); startTicker(); };
}
function loseScreen(){
  openModal(`<div class="tag" style="color:var(--bad)">Partie terminée</div>
    <h2>DTK dépose le bilan</h2>
    <p>Les fonds sont épuisés et personne ne remet au pot. L'aventure s'arrête au mois ${S.mois}, avec ${totalSats()} satellites en orbite. Kane doit bien rire.</p>
    <div class="choices"><button class="choice" data-x="1">Rejouer</button></div>`);
  $("card").querySelector(".choice").onclick=()=>{ S=freshState(); closeModal(); save(); render(); startTicker(); };
}
function openModal(h){ $("card").innerHTML=h; $("modal").classList.add("on"); }
function closeModal(){ $("modal").classList.remove("on"); rpHands=false; try{ rpStopListen(); }catch(e){} }

/* ===== panneaux outils ===== */
function openDossier(){
  openModal(`<div class="tag" style="color:var(--accent)">Dossier d'entreprise</div>
    <h2>${esc(S.company||"DTK Enterprise")}</h2>
    <p>Startup spatiale privée fondée par ${esc(S.director||"le directeur")} (90 % du capital). Objectif : un réseau mondial de satellites. Univers de jeu de rôle fictif.</p>
    <div class="rows">
      <div class="row"><span class="l">Programme</span><span class="r">Bounty Prime · 2 anneaux × 20 sats</span></div>
      <div class="row"><span class="l">État-major</span><span class="r">Vasseur · Rohan · Diallo · Solberg…</span></div>
      <div class="row"><span class="l">Rival</span><span class="r">Victor Kane / Kane Dynamics</span></div>
      <div class="row"><span class="l">Valorisation</span><span class="r">~120 M ${CUR} (pré-orbital)</span></div>
    </div>
    <div class="choices"><button class="choice" data-x="1">Fermer</button></div>`);
  $("card").querySelector(".choice").onclick=()=>closeModal();
}
function openSucces(){
  const n=ACH.filter(a=>S.done[a.id]).length;
  openModal(`<div class="tag" style="color:var(--gold)">Succès — ${n}/${ACH.length}</div>
    <h2>Trophées</h2>
    ${ACH.map(a=>`<div class="ach ${S.done[a.id]?"on":"off"}"><div class="ic">${S.done[a.id]?a.ic:"🔒"}</div><div><div class="tt">${a.t}</div><div class="ds">${a.d}</div></div></div>`).join("")}
    <div class="choices"><button class="choice" data-x="1">Fermer</button></div>`);
  $("card").querySelector(".choice").onclick=()=>closeModal();
}
function openBilan(){
  const tx=S.stats.tirs?Math.round(S.stats.reussites/S.stats.tirs*100):0;
  openModal(`<div class="tag" style="color:var(--accent)">Bilan de carrière</div>
    <h2>Mois ${S.mois}</h2>
    <div class="rows">
      <div class="row"><span class="l">Satellites en orbite</span><span class="r num">${totalSats()} / 40</span></div>
      <div class="row"><span class="l">Tirs (réussis / total)</span><span class="r num">${S.stats.reussites} / ${S.stats.tirs} · ${tx}%</span></div>
      <div class="row"><span class="l">Contrats signés</span><span class="r num">${S.clients}</span></div>
      <div class="row"><span class="l">Employés</span><span class="r num">${S.employes}</span></div>
      <div class="row"><span class="l">Revenu mensuel</span><span class="r num">${fmtCHF(S.revenu+networkRevenue())}</span></div>
      <div class="row"><span class="l">Fonds perso injectés</span><span class="r num">${fmtCHF(S.stats.injecte)}</span></div>
      <div class="row"><span class="l">Succès débloqués</span><span class="r num">${ACH.filter(a=>S.done[a.id]).length} / ${ACH.length}</span></div>
    </div>
    <div class="choices"><button class="choice" data-x="1">Fermer</button></div>`);
  $("card").querySelector(".choice").onclick=()=>closeModal();
}
function openAide(){
  openModal(`<div class="tag" style="color:var(--accent)">Aide</div>
    <h2>Comment jouer</h2>
    <p>Chaque mois, 2 décisions. L'horloge de bureau avance quand vous décidez — jamais toute seule, et sans pénalité si vous prenez votre temps. Quand vos décisions sont prises, votre secrétaire signale que la journée touche à sa fin ; clôturez le mois quand vous le sentez. Les charges tombent, les revenus rentrent, un événement peut survenir.</p>
    <div class="rows">
      <div class="row"><span class="l">Objectif</span><span class="r">40 satellites (2 anneaux)</span></div>
      <div class="row"><span class="l">Défaite</span><span class="r">trésorerie à sec sans renflouement</span></div>
      <div class="row"><span class="l">Entrée (clavier)</span><span class="r">clôturer le mois</span></div>
      <div class="row"><span class="l">Sauvegarde</span><span class="r">auto + export/import par code</span></div>
    </div>
    <div class="choices"><button class="choice" data-x="1">Fermer</button></div>`);
  $("card").querySelector(".choice").onclick=()=>closeModal();
}
function openSaveMenu(){
  const code = btoa(unescape(encodeURIComponent(JSON.stringify(S))));
  const ghLogin = (window.DTK_CLOUD && window.DTK_CLOUD.login()) || "";
  const ghBlock = ghLogin
    ? `<div class="faint" style="font-size:12px;margin-bottom:8px">Compte GitHub : <b style="color:var(--good)">connecté — ${esc(ghLogin)}</b>. Ta partie se range dans un Gist privé sur ton compte ; reprends-la sur n'importe quel appareil.</div>
       <div class="choices">
         <button class="choice" data-a="ghpush">Sauver sur GitHub</button>
         <button class="choice" data-a="ghpull">Charger depuis GitHub</button>
         <button class="choice" data-a="ghout" style="color:var(--dim)">Se déconnecter</button>
       </div>`
    : `<div class="faint" style="font-size:12px;margin-bottom:8px">Compte GitHub : lie ta sauvegarde à ton compte (gratuit, sans serveur). Crée un <a href="https://github.com/settings/tokens/new?scopes=gist&description=DTK%20Enterprise" target="_blank" rel="noopener" style="color:var(--accent)">jeton perso (scope « gist »)</a>, colle-le ci-dessous. Il reste dans CE navigateur, et ne sert qu'à tes Gists.</div>
       <input id="ghtok" type="password" spellcheck="false" placeholder="jeton GitHub (ghp_…)" autocomplete="off" style="width:100%;background:var(--panel2);border:1px solid var(--line);border-radius:9px;color:var(--ink);font:13px ui-monospace,Menlo,monospace;padding:9px;margin-bottom:9px">
       <div class="choices"><button class="choice" data-a="ghconnect">Connecter GitHub</button></div>`;
  openModal(`<div class="tag" style="color:var(--gold)">Sauvegarde</div>
    <h2>Transférer ta partie</h2>
    <p>Ta partie est enregistrée dans ce navigateur. Pour la reprendre ailleurs : copie ce code, colle-le là-bas et clique « Restaurer ».</p>
    <textarea id="savecode" spellcheck="false" style="width:100%;height:84px;resize:vertical;background:var(--panel2);border:1px solid var(--line);border-radius:9px;color:var(--ink);font:12px/1.4 ui-monospace,Menlo,Consolas,monospace;padding:9px;margin-bottom:12px">${code}</textarea>
    <div class="choices">
      <button class="choice" data-a="copy">Copier le code</button>
      <button class="choice" data-a="restore">Restaurer depuis le code ci-dessus</button>
      <button class="choice" data-a="dl">Télécharger un fichier de sauvegarde</button>
    </div>
    <div style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px">
      <div class="faint" style="font-size:12px;margin-bottom:8px">Serveur de sauvegarde (auto-hébergé) : reprends ta partie sur n'importe quel appareil avec une clé. Actif quand le jeu est servi par ton serveur local.</div>
      <input id="srvkey" spellcheck="false" placeholder="clé de sauvegarde (ex : esteban-01)" value="${localStorage.getItem('dtk_key')||''}" style="width:100%;background:var(--panel2);border:1px solid var(--line);border-radius:9px;color:var(--ink);font:13px ui-monospace,Menlo,monospace;padding:9px;margin-bottom:9px">
      <div class="choices">
        <button class="choice" data-a="push">Envoyer au serveur</button>
        <button class="choice" data-a="pull">Charger depuis le serveur</button>
      </div>
    </div>
    <div style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px">${ghBlock}</div>
    <div class="choices" style="margin-top:9px"><button class="choice" data-a="cancel" style="color:var(--dim)">Fermer</button></div>`);
  $("card").querySelectorAll(".choice").forEach(b=>b.onclick=async()=>{
    const a=b.dataset.a, ta=$("savecode");
    if(a==="copy"){ try{ await navigator.clipboard.writeText(ta.value); b.textContent="Copié ✓"; }catch(e){ ta.focus(); ta.select(); b.textContent="Sélectionné — Ctrl/Cmd+C"; } return; }
    if(a==="dl"){ try{ const blob=new Blob([ta.value],{type:"text/plain"}); const u=URL.createObjectURL(blob); const link=document.createElement("a"); link.href=u; link.download="dtk-sauvegarde-mois"+S.mois+".txt"; document.body.appendChild(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(u),1000); b.textContent="Téléchargé ✓"; }catch(e){ b.textContent="Indisponible ici"; } return; }
    if(a==="restore"){ try{ const o=migrate(JSON.parse(decodeURIComponent(escape(atob(ta.value.trim()))))); if(o){ S=o; closeModal(); save(); render(); startTicker(); toast("Partie restaurée ✓","ok"); } else b.textContent="Code invalide"; }catch(e){ b.textContent="Code illisible"; } return; }
    if(a==="push"){ const key=$("srvkey").value.trim(); if(!key){ b.textContent="Entre une clé"; return; } localStorage.setItem('dtk_key',key); b.textContent="Envoi…"; try{ const r=await fetch('/api/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,data:S})}); b.textContent=r.ok?"Envoyé ✓":"Serveur indisponible"; }catch(e){ b.textContent="Serveur indisponible"; } return; }
    if(a==="pull"){ const key=$("srvkey").value.trim(); if(!key){ b.textContent="Entre une clé"; return; } localStorage.setItem('dtk_key',key); b.textContent="Chargement…"; try{ const r=await fetch('/api/save?key='+encodeURIComponent(key)); const j=await r.json(); const o=migrate(j&&j.data); if(o){ S=o; closeModal(); save(); render(); startTicker(); toast("Partie chargée du serveur ✓","ok"); } else b.textContent="Aucune sauvegarde pour cette clé"; }catch(e){ b.textContent="Serveur indisponible"; } return; }
    if(a==="ghconnect"){ const tok=($("ghtok").value||"").trim(); if(!tok){ b.textContent="Colle ton jeton"; return; } b.textContent="Connexion…"; b.disabled=true; const res=await window.DTK_CLOUD.connect(tok); if(res.ok){ toast("GitHub connecté — "+res.login+" ✓","ok"); openSaveMenu(); } else { b.disabled=false; b.textContent=res.error||"Échec"; } return; }
    if(a==="ghpush"){ b.textContent="Sauvegarde…"; b.disabled=true; const res=await window.DTK_CLOUD.push(S); b.disabled=false; b.textContent=res.ok?"Sauvé sur GitHub ✓":(res.error||"Échec"); if(res.ok)toast("Partie sauvée sur GitHub ✓","ok"); return; }
    if(a==="ghpull"){ b.textContent="Chargement…"; b.disabled=true; const res=await window.DTK_CLOUD.pull(); if(res.ok){ const o=migrate(res.data); if(o){ S=o; closeModal(); save(); render(); startTicker(); toast("Partie chargée depuis GitHub ✓","ok"); return; } b.disabled=false; b.textContent="Sauvegarde illisible"; } else { b.disabled=false; b.textContent=res.error||"Échec"; } return; }
    if(a==="ghout"){ window.DTK_CLOUD.disconnect(); toast("GitHub déconnecté","ok"); openSaveMenu(); return; }
    closeModal();
  });
}

/* ===== scènes RP (via serveur auto-hébergé + API Claude) ===== */
// Base du personnel (mêmes noms/rôles que server/staff.json). "start" = en poste dès la fondation.
const SEED_STAFF=[
  {id:"noemie",name:"Noémie Carron",role:"Direction du secrétariat",dept:"Direction",start:true},
  {id:"helene",name:"Hélène Vasseur",role:"Directrice technique (CTO)",dept:"Technique",start:true},
  {id:"dimitri",name:"Dimitri Rohan",role:"Chef propulsion",dept:"Propulsion",start:true},
  {id:"rafael",name:"Rafael Ortega",role:"Chef récupération",dept:"Récupération",start:true},
  {id:"clara",name:"Clara Nieminen",role:"Cheffe structures & lanceurs",dept:"Structures"},
  {id:"lea",name:"Léa Morel",role:"Directrice financière",dept:"Finance"},
  {id:"sofia",name:"Sofia Marchetti",role:"Directrice des opérations de lancement",dept:"Opérations"},
  {id:"yara",name:"Yara Okonkwo",role:"Responsable dynamique de vol",dept:"Dynamique de vol"},
  {id:"soren",name:"Soren Haugen",role:"Chef satellites & charge utile",dept:"Satellites"},
  {id:"priya",name:"Priya Deshmukh",role:"Cheffe réseau sol & communications",dept:"Réseau sol"},
  {id:"ingrid",name:"Ingrid Solberg",role:"Qualité & sécurité",dept:"Qualité"},
  {id:"amara",name:"Amara Diallo",role:"Contrôle de mission",dept:"Contrôle mission"},
  {id:"marco",name:"Marco Ferri",role:"Sécurité informatique",dept:"IT"},
  {id:"viktor",name:"Viktor Lindqvist",role:"Ex-directeur des opérations",dept:"Opérations",fired:true},
  {id:"tomas",name:"Tomas Belkacem",role:"Ex-chef guidage & pilotage",dept:"Guidage",fired:true},
  {id:"julien",name:"Julien Mercier",role:"Ex-technicien réseau",dept:"Réseau sol",fired:true}
];
function hrInit(){ if(!S.hr) S.hr={status:{},firedOn:{},recruits:[]}; S.hr.status=S.hr.status||{}; S.hr.firedOn=S.hr.firedOn||{}; S.hr.recruits=S.hr.recruits||[]; }
function seedById(id){ return SEED_STAFF.find(p=>p.id===id) || (S.hr&&S.hr.recruits||[]).find(r=>r.id===id); }
function staffStatus(id){ hrInit(); if(S.hr.status[id]) return S.hr.status[id]; const s=seedById(id); if(!s) return "active"; if(s.fired) return "fired"; if(s.start||s.recruit) return "active"; return "pool"; }
function rosterAll(){ hrInit(); const rec=S.hr.recruits.filter(r=>!SEED_STAFF.some(s=>s.id===r.id)); return SEED_STAFF.concat(rec); }
function rosterActive(){ return rosterAll().filter(p=>staffStatus(p.id)==="active"); }
function rosterPool(){ return rosterAll().filter(p=>staffStatus(p.id)==="pool"); }
function rosterFired(){ return rosterAll().filter(p=>staffStatus(p.id)==="fired"); }
function syncStaff(id,patch){ try{ fetch('/api/staff/'+encodeURIComponent(id),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(patch)}); }catch(e){} }
function hrFire(id){ const p=seedById(id); if(!p)return; hrInit(); S.hr.status[id]="fired"; S.hr.firedOn[id]="Mois "+S.mois; S.employes=Math.max(0,S.employes-1); S.moral=clamp(S.moral-2,0,100); logAdd("warn",p.name+" quitte "+(S.company||"l'entreprise")+" (licenciement)."); syncStaff(id,{status:"fired",firedOn:"Mois "+S.mois}); if(S.sfx)beep(200,.16,"sawtooth"); save(); }
function hrHire(id){ const p=seedById(id); if(!p)return; hrInit(); const wasFired=staffStatus(id)==="fired"; S.hr.status[id]="active"; delete S.hr.firedOn[id]; S.employes+=1; logAdd("good",p.name+(wasFired?" est réembauché(e) chez ":" rejoint ")+(S.company||"l'entreprise")+"."); syncStaff(id,{status:"active",name:p.name,role:p.role,dept:p.dept}); if(S.sfx)beep(680,.12,"sine"); save(); }
const _FN=["Noah","Léna","Marius","Inès","Tom","Jade","Hugo","Lina","Eliott","Zoé","Aaron","Maya","Noé","Ambre","Ruben","Nora","Gabriel","Alba"];
const _LN=["Besson","Perret","Keller","Fontaine","Bianchi","Nowak","Haddad","Berger","Costa","Ricci","Schmid","Lambert","Olsen","Mendes"];
const _ROLES=[["Ingénieur·e propulsion","Propulsion"],["Technicien·ne d'intégration","Structures"],["Analyste trajectoires","Dynamique de vol"],["Ingénieur·e satellites","Satellites"],["Opérateur·rice de lancement","Opérations"],["Technicien·ne réseau sol","Réseau sol"],["Ingénieur·e qualité","Qualité"]];
function hrRecruit(){ hrInit(); const fn=pick(_FN),ln=pick(_LN),rr=pick(_ROLES); const id="rec"+Date.now().toString(36); const p={id,name:fn+" "+ln,role:rr[0],dept:rr[1],recruit:true}; S.hr.recruits.push(p); S.hr.status[id]="active"; S.employes+=1; logAdd("good",p.name+" ("+p.role+") rejoint "+(S.company||"l'entreprise")+"."); syncStaff(id,{status:"active",name:p.name,role:p.role,dept:p.dept}); if(S.sfx)beep(680,.12,"sine"); save(); return p; }
let _kerbals=[]; // astronautes Kerbals synchronisés par le pont (serveur self-hébergé)
function openStaff(skipFetch){
  hrInit();
  const act=rosterActive(), pool=rosterPool(), fired=rosterFired();
  const mini=(label,actn,id)=>`<button class="choice" style="padding:4px 11px;font-size:12px" data-act="${actn}" data-id="${id}">${label}</button>`;
  const roleOf=p=> p.id==="noemie" ? rpDisplayRole({id:"noemie"}) : p.role;
  const row=(p,right)=>`<div class="row"><span class="l">${esc(p.name)} <span class="faint">· ${esc(roleOf(p))}</span>${S.hr.firedOn[p.id]?` <span class="faint">(${esc(S.hr.firedOn[p.id])})</span>`:""}</span><span class="r">${right}</span></div>`;
  const krow=k=>`<div class="row"><span class="l">${esc(k.name)} <span class="faint">· ${esc(k.role||'Astronaute')}</span></span><span class="r faint" style="font-size:12px">${k.status==='deceased'?'† perdu en mission':esc(k.state==='Assigned'?'en mission':'disponible')}</span></div>`;
  openModal(`<div class="tag" style="color:var(--accent)">Personnel</div>
    <h2>Équipe de ${esc(S.company||"l'entreprise")}</h2>
    <p class="faint" style="font-size:13px;margin-top:-4px">${act.length} en poste · ${pool.length} recrutables · ${fired.length} anciens · effectif total ${S.employes}</p>
    <h3 class="actsHead">En poste</h3><div class="rows">${act.map(p=>row(p, p.id==="noemie"?'<span class="faint" style="font-size:12px">secrétaire</span>':mini("Renvoyer","fire",p.id))).join("")}</div>
    ${pool.length?`<h3 class="actsHead">Recrutables</h3><div class="rows">${pool.map(p=>row(p,mini("Embaucher","hire",p.id))).join("")}</div>`:""}
    ${fired.length?`<h3 class="actsHead">Anciens</h3><div class="rows">${fired.map(p=>row(p,mini("Réembaucher","hire",p.id))).join("")}</div>`:""}
    ${_kerbals.length?`<h3 class="actsHead">Astronautes (depuis KSP)</h3><div class="rows">${_kerbals.map(krow).join("")}</div>`:""}
    <div class="choices" style="margin-top:12px">
      <button class="choice" data-a="recruit">Embaucher une recrue</button>
      <button class="choice" data-a="close" style="color:var(--dim)">Fermer</button></div>`);
  $("card").querySelectorAll("[data-act]").forEach(b=>b.onclick=()=>{ const id=b.dataset.id; if(b.dataset.act==="fire")hrFire(id); else hrHire(id); render(); openStaff(true); });
  $("card").querySelector('[data-a="recruit"]').onclick=()=>{ const p=hrRecruit(); toast(p.name+" embauché(e) ✓","ok"); render(); openStaff(true); };
  $("card").querySelector('[data-a="close"]').onclick=closeModal;
  // Récupère les astronautes Kerbals depuis la base serveur (si le pont tourne).
  if(!skipFetch){ fetch('/api/staff').then(r=>r.ok?r.json():null).then(j=>{
      if(!j||!j.people)return;
      const ks=j.people.filter(p=>p&&(p.kerbal||p.dept==="Astronautes"));
      const sig=JSON.stringify(ks.map(k=>[k.name,k.status,k.state]));
      if(sig!==JSON.stringify(_kerbals.map(k=>[k.name,k.status,k.state]))){ _kerbals=ks; if($("modal").classList.contains("on")) openStaff(true); }
    }).catch(()=>{}); }
}
let rpChar=null, rpMsgs=[];
let rpRec=null, rpListening=false, rpHands=false, rpMedia=null, rpChunks=[], rpStream=null, rpBusy=false, rpCancel=false, rpVad=null, rpVadAC=null;
function esc(s){ return (s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }
// La secrétaire porte le nom/genre choisis par le joueur ; les autres gardent leur fiche.
function rpDisplayName(c){ return (c.id==="noemie" && S.secretary && S.secretary.name) ? S.secretary.name : c.n; }
function rpDisplayRole(c){ if(c.id==="noemie" && S.secretary){ return S.secretary.gender==="h"?"Secrétaire personnel du directeur":"Secrétaire personnelle du directeur"; } return c.r; }
// Mémoire persistante par personnage (et par entreprise), pour qu'ils se souviennent d'une session à l'autre.
function secName(){ return (S.secretary&&S.secretary.name)||"Noémie Carron"; }
function secIni(){ return secName().split(/\s+/).filter(Boolean).slice(0,2).map(w=>w[0].toUpperCase()).join('')||"NC"; }
function rpKey(id){ return "dtk_rp:"+((S&&S.company)||"")+":"+id; }
function rpLoad(id){ try{ const r=localStorage.getItem(rpKey(id)); if(r){ const a=JSON.parse(r); if(Array.isArray(a)) return a; } }catch(e){} return []; }
function rpSaveMsgs(id){ try{ localStorage.setItem(rpKey(id), JSON.stringify(rpMsgs.slice(-60))); }catch(e){} }
// Départ propre : efface TOUT l'historique RP (local + serveur) pour repartir comme un nouveau joueur.
function rpForgetAll(){
  try{ const del=[]; for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(k&&(k.indexOf("dtk_rp:")===0||k.indexOf("dtk_greeted:")===0))del.push(k); } del.forEach(k=>localStorage.removeItem(k)); }catch(e){}
  try{ const co=(S&&S.company)||""; rosterAll().forEach(p=>{ try{ fetch('/api/rp/forget',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company:co,character:p.id})}); }catch(e){} }); }catch(e){}
}
// Accueil : la secrétaire t'accueille, et rappelle que l'entreprise est calée sur ta carrière KSP.
function rpSeedWelcome(){
  try{
    const co=(S&&S.company)||"DTK Enterprise";
    const key="dtk_rp:"+co+":noemie";
    // Ne s'affiche que s'il n'y a AUCUNE conversation (nouvelle partie OU partie en cours jamais entamée côté RP).
    try{ const ex=localStorage.getItem(key); if(ex){ const a=JSON.parse(ex); if(Array.isArray(a)&&a.length) return; } }catch(e){}
    const sec=(S&&S.secretary&&S.secretary.name)||"Noémie Carron";
    const first=sec.split(/\s+/)[0]||"Noémie";
    const dir=(S&&S.director)||"Esteban";
    const msg="*"+first+" vient à votre rencontre dans le hall de la direction, un dossier sous le bras, et se présente.* Bienvenue à la tête de "+co+", "+dir+". Je suis "+sec+", votre secrétaire — c'est moi qui vous accompagne au quotidien. Votre bureau est relié en direct à votre programme Kerbal Space Program : vos fonds, votre science, votre réputation et votre flotte sont ceux de votre vraie partie, je les suis en temps réel. Dites-moi quand vous voulez préparer un lancement, faire le point sur l'entreprise, ou comprendre une mission — je suis là pour ça.";
    localStorage.setItem(key, JSON.stringify([{role:"assistant",content:msg}]));
  }catch(e){}
}
// La secrétaire vient t'accueillir d'elle-même, UNE fois (le « starting » du jeu) : au démarrage,
// si elle n'a que son message d'accueil (jamais parlé), on ouvre sa scène automatiquement.
function rpMaybeGreet(){
  try{
    const co=(S&&S.company)||"DTK Enterprise";
    if(localStorage.getItem("dtk_greeted:"+co)) return;
    const ex=localStorage.getItem("dtk_rp:"+co+":noemie"); if(!ex) return;
    const a=JSON.parse(ex);
    if(!Array.isArray(a)||a.length!==1||a[0].role!=="assistant") return; // seulement l'accueil, seul
    localStorage.setItem("dtk_greeted:"+co,"1");
    rpChar={id:"noemie",n:(S&&S.secretary&&S.secretary.name)||"Noémie Carron",r:"Direction du secrétariat"};
    rpMsgs=a; rpView();
    rpGreetOpening();   // tente un accueil VIVANT généré par l'IA (remplace le scripté si le serveur répond)
  }catch(e){}
}
// Accueil naturel : la secrétaire t'accueille elle-même, te salue par ton nom (ou te le demande).
async function rpGreetOpening(){
  try{
    if(!rpChar || rpChar.id!=="noemie") return;
    if(rpMsgs.length>1 || (rpMsgs.length===1 && rpMsgs[0].role!=="assistant")) return; // ne touche pas à une vraie conversation
    const dir=((S&&S.director)||"").trim();
    const known = dir && !/^(v|vous|directeur|director|patron)$/i.test(dir);
    const instr="[OUVERTURE DE PARTIE] Le directeur arrive à l'entreprise pour la première fois de la session. Accueille-le TOI-MÊME, de façon chaleureuse et NATURELLE, en 1 à 2 phrases, pleinement en RP (aucune méta). "
      + (known ? ("Salue-le par son nom (« "+dir+" »), présente-toi d'une touche, et propose ton aide pour démarrer.")
               : ("Présente-toi brièvement, puis demande-lui poliment comment tu dois l'appeler."));
    const payload={ character:"noemie", messages:[{role:"user",content:instr}], director:S.director, company:S.company };
    if(S&&S.secretary){ payload.secretaryName=S.secretary.name; payload.secretaryGender=S.secretary.gender; }
    const r=await fetch('/api/rp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const j=await r.json().catch(()=>null);
    if(r && r.ok && j && j.reply){
      rpMsgs=[{role:"assistant",content:j.reply}]; rpSaveMsgs("noemie");
      if($("card") && rpChar && rpChar.id==="noemie") rpView();
      if(window.DTK_TTS) window.DTK_TTS.speak(j.reply, "secretary");
    }
  }catch(e){}
}
function rpGreetSoon(){ setTimeout(()=>{ try{ rpMaybeGreet(); }catch(e){} }, 700); }
// Reprise de la mémoire côté serveur (self-hébergé) : si le serveur en a plus, on l'adopte.
async function rpSyncFromServer(id){
  try{
    const r=await fetch('/api/rp/history?company='+encodeURIComponent(S.company||'')+'&character='+encodeURIComponent(id));
    if(!r.ok) return;
    const j=await r.json();
    if(j && Array.isArray(j.messages) && j.messages.length>rpMsgs.length && rpChar && rpChar.id===id){
      rpMsgs=j.messages; rpSaveMsgs(id); rpView();
    }
  }catch(e){ /* pas de serveur : on garde la mémoire locale */ }
}
// Micro UNIVERSEL : le navigateur enregistre l'audio (marche dans Firefox, Chrome, Safari),
// et le serveur le transcrit (Whisper). Clique « Parler » pour démarrer, reclique pour envoyer.
function rpVoiceOk(){ return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder); }
function rpStopStream(){ try{ if(rpStream){ rpStream.getTracks().forEach(t=>t.stop()); rpStream=null; } }catch(e){} }
// Détection de silence (VAD) : en mains libres, on envoie tout seul dès que tu te tais.
function rpVadStop(){ try{ if(rpVad){ clearInterval(rpVad); rpVad=null; } }catch(e){} try{ if(rpVadAC){ rpVadAC.close(); rpVadAC=null; } }catch(e){} }
function rpVadStart(stream){
  rpVadStop();
  try{
    const AC=window.AudioContext||window.webkitAudioContext; if(!AC) return;
    rpVadAC=new AC();
    const an=rpVadAC.createAnalyser(); an.fftSize=512;
    rpVadAC.createMediaStreamSource(stream).connect(an);
    const buf=new Uint8Array(an.fftSize);
    let spoke=false, silence=0; const t0=Date.now();
    rpVad=setInterval(()=>{
      if(!rpListening){ rpVadStop(); return; }
      an.getByteTimeDomainData(buf);
      let dev=0; for(let i=0;i<buf.length;i++){ const d=buf[i]-128; dev+=d*d; }
      const rms=Math.sqrt(dev/buf.length);
      if(rms>7){ spoke=true; silence=0; } else if(spoke){ silence+=130; }
      if(spoke && silence>=1100){ rpVadStop(); rpStopListen(false); return; }          // parlé puis silence -> on envoie
      if(!spoke && Date.now()-t0>9000){ rpVadStop(); rpStopListen(true); if(rpHands&&rpChar) rpStartListen(); } // rien dit -> on relance
    },130);
  }catch(e){}
}
function rpSyncMic(){
  const c=$("card"); if(!c)return;
  const mic=c.querySelector('[data-a="mic"]'); if(mic){ mic.textContent = rpBusy?"⏳ transcription…" : rpListening?(rpHands?"● Je t'écoute… (parle, je t'entends)":"● Écoute… (reclique pour envoyer)") : (rpHands?"🎤 Démarrer la conversation":"🎤 Parler"); mic.classList.toggle("rec",rpListening); }
  const hf=c.querySelector('[data-a="hands"]'); if(hf){ hf.textContent="Mains libres : "+(rpHands?"on":"off"); hf.classList.toggle("on",rpHands); }
}
// cancel !== false  => on annule (fermeture, retour) ; rpStopListen(false) => on transcrit et on envoie.
function rpStopListen(cancel){ rpVadStop(); rpCancel=(cancel!==false); rpListening=false; try{ if(rpMedia && rpMedia.state!=="inactive") rpMedia.stop(); }catch(e){} rpSyncMic(); }
async function rpStartListen(){
  if(!rpVoiceOk()||!rpChar||rpListening||rpBusy) return;
  let stream;
  try{ stream=await navigator.mediaDevices.getUserMedia({audio:true}); }
  catch(e){ toast("Micro refusé — autorise le micro dans le navigateur pour parler.","bad"); rpListening=false; rpSyncMic(); return; }
  rpStream=stream; rpChunks=[]; rpCancel=false;
  let mime="";
  try{ if(window.MediaRecorder && MediaRecorder.isTypeSupported){ mime=MediaRecorder.isTypeSupported("audio/webm")?"audio/webm":(MediaRecorder.isTypeSupported("audio/ogg")?"audio/ogg":""); } }catch(e){}
  try{ rpMedia=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream); }
  catch(e){ try{ rpMedia=new MediaRecorder(stream); }catch(e2){ rpStopStream(); toast("Enregistrement non supporté ici.","bad"); return; } }
  rpMedia.ondataavailable=(e)=>{ if(e.data && e.data.size) rpChunks.push(e.data); };
  rpMedia.onstop=async ()=>{
    rpStopStream();
    if(rpCancel){ rpBusy=false; rpSyncMic(); return; }
    const blob=new Blob(rpChunks,{type:(rpMedia&&rpMedia.mimeType)||"audio/webm"}); rpChunks=[];
    if(!blob.size){ rpBusy=false; rpSyncMic(); if(rpHands&&rpChar)rpStartListen(); return; }
    rpBusy=true; rpSyncMic();
    try{
      const r=await fetch("/api/stt",{method:"POST",headers:{"Content-Type":blob.type||"audio/webm"},body:blob});
      const j=await r.json().catch(()=>({}));
      rpBusy=false; rpSyncMic();
      const txt=((j&&j.text)||"").trim();
      if(r.ok && txt){ const ta=$("rpin"); if(ta)ta.value=txt; rpDoSend(txt); }
      else { toast((j&&j.error)||"Transcription indisponible (clé OpenAI ?).","bad"); if(rpHands&&rpChar)rpStartListen(); }
    }catch(e){ rpBusy=false; rpSyncMic(); toast("Micro : serveur injoignable.","bad"); }
  };
  rpListening=true; rpSyncMic();
  try{ rpMedia.start(); if(rpHands) rpVadStart(rpStream); }catch(e){ rpListening=false; rpStopStream(); rpSyncMic(); }
}
async function rpDoSend(txt){
  txt=(txt||"").trim(); if(!txt)return;
  rpStopListen();
  rpMsgs.push({role:"user",content:txt}); rpView();
  const btn=$("card")&&$("card").querySelector('[data-a="send"]'); if(btn){ btn.textContent="…"; btn.disabled=true; }
  let spoke=false;
  try{
    const payload={ character:rpChar.id, messages:rpMsgs,
      director:S.director, company:S.company };
    if(rpChar.id==="noemie" && S.secretary){ payload.secretaryName=S.secretary.name; payload.secretaryGender=S.secretary.gender; }
    const r=await fetch('/api/rp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const j=await r.json();
    if(r.ok && j && j.reply){
      rpMsgs.push({role:"assistant",content:j.reply}); rpSaveMsgs(rpChar.id); rpView();
      spoke=true;
      const rearm=()=>{ if(rpHands&&rpChar)rpStartListen(); };
      if(window.DTK_TTS)window.DTK_TTS.speak(j.reply, rpChar.id==="noemie"?"secretary":rpChar.id, rearm); else rearm();
      return;
    }
    else { rpMsgs.push({role:"assistant",content:"(RP indisponible : "+((j&&j.error)||"serveur ou clé API manquants")+". Lance le serveur auto-hébergé pour activer les scènes.)"}); }
  }catch(e){ rpMsgs.push({role:"assistant",content:"(Les scènes RP fonctionnent sur le serveur auto-hébergé, avec ta clé API Claude. En ligne sur GitHub Pages, cette partie est inactive.)"}); }
  rpSaveMsgs(rpChar.id); rpView();
  if(!spoke && rpHands && rpChar) rpStartListen();
}
function rpPicker(){
  openModal(`<div class="tag" style="color:var(--accent2)">Scènes RP</div>
    <h2>Avec qui ?</h2>
    <p>Discute en jeu de rôle avec un membre de l'équipe. Les personnages restent en RP ; préfixe un message par <b>HRP:</b> pour une remarque hors-jeu. Nécessite le serveur auto-hébergé (ta clé API Claude).</p>
    <div class="choices">${rosterActive().map(p=>({id:p.id,n:p.name,r:p.role})).map(c=>`<button class="choice" data-c="${c.id}">${esc(rpDisplayName(c))}<small>${esc(rpDisplayRole(c))}</small></button>`).join("")}
      <button class="choice" data-c="cancel" style="color:var(--dim)">Fermer</button></div>`);
  $("card").querySelectorAll(".choice").forEach(b=>b.onclick=()=>{ const c=b.dataset.c; if(c==="cancel"){closeModal();return;} const p=rosterActive().find(x=>x.id===c); if(!p)return; rpChar={id:p.id,n:p.name,r:p.role}; rpMsgs=rpLoad(rpChar.id); rpView(); rpSyncFromServer(rpChar.id); });
}
function rpView(){
  if(rpVoiceOk()) rpHands=true;   // mode principal : conversation vocale mains libres (sans clic pour envoyer)
  const dispName=rpDisplayName(rpChar);
  const ini=dispName.split(/\s+/).filter(Boolean).slice(0,2).map(w=>(w[0]||'').toUpperCase()).join('')||'?';
  const dirIni=(((S&&S.director)||'V')[0]||'V').toUpperCase();
  openModal(`<div class="rphead"><div class="rpava them">${ini}</div><div><div class="rpname">${esc(dispName)}</div><div class="rprole">${esc(rpDisplayRole(rpChar))}${rpMsgs.length?' · vous vous connaissez déjà':''}</div></div></div>
    <div id="rplog" class="rplog">${
      rpMsgs.length?rpMsgs.map(m=>{ const me=m.role==='user'; return `<div class="rpbub ${me?'me':'them'}">${me?'':`<div class="rpava them sm">${ini}</div>`}<div class="rpbub-txt">${esc(m.content)}</div>${me?`<div class="rpava me sm">${dirIni}</div>`:''}</div>`; }).join(""):'<div class="rpempty">La scène commence… clique sur « Démarrer la conversation » et parle.</div>'
    }</div>
    <div class="rpvoice">
      ${rpVoiceOk()?'<button class="rpmic" data-a="mic">🎤 Démarrer la conversation</button>':'<span class="faint" style="font-size:12px;align-self:center">🎤 micro indisponible ici — fais « git pull » pour l\'activer</span>'}
    </div>
    <div class="rpwrite" id="rpwrite" hidden><textarea id="rpin" placeholder="Ou écris… (HRP: pour une remarque hors-RP)"></textarea><button class="choice" data-a="send">Envoyer</button></div>
    <div class="rpfoot">
      <button class="rplink" data-a="writetoggle">⌨ écrire</button>
      <button class="rplink" data-a="back">Changer de personnage</button>
      ${rpMsgs.length?'<button class="rplink" data-a="forget">Oublier</button>':''}
    </div>`);
  const logEl=$("rplog"); if(logEl) logEl.scrollTop=logEl.scrollHeight;
  const C=$("card");
  C.querySelector('[data-a="back"]').onclick=()=>{ rpStopListen(); rpHands=false; rpPicker(); };
  const fgB=C.querySelector('[data-a="forget"]'); if(fgB) fgB.onclick=()=>{ rpStopListen(); rpMsgs=[]; rpSaveMsgs(rpChar.id); try{ fetch('/api/rp/forget',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company:S.company||'',character:rpChar.id})}); }catch(e){} rpView(); toast("Conversation oubliée","ok"); };
  const sB=C.querySelector('[data-a="send"]'); if(sB) sB.onclick=()=>{ const ta=$("rpin"); rpDoSend(ta?ta.value:""); };
  const wt=C.querySelector('[data-a="writetoggle"]'); if(wt) wt.onclick=()=>{ const w=$("rpwrite"); if(w){ w.hidden=!w.hidden; if(!w.hidden){ const ta=$("rpin"); if(ta)ta.focus(); } } };
  const micB=C.querySelector('[data-a="mic"]'); if(micB) micB.onclick=()=>{ if(rpListening)rpStopListen(true); else rpStartListen(); };
  const hfB=C.querySelector('[data-a="hands"]'); if(hfB) hfB.onclick=()=>{ rpHands=!rpHands; if(rpHands&&!rpListening)rpStartListen(); else if(!rpHands)rpStopListen(); rpSyncMic(); };
  rpSyncMic();
}

/* ===== confetti ===== */
function burst(ms){
  const cv=$("confetti"); cv.style.display="block";
  const ctx=cv.getContext("2d"); cv.width=innerWidth; cv.height=innerHeight;
  const cols=["#4da3ff","#38d39f","#f4c04a","#7b61ff","#ff6b6b"];
  const P=[]; for(let i=0;i<120;i++) P.push({x:innerWidth/2+(Math.random()-.5)*200,y:innerHeight*.3,vx:(Math.random()-.5)*7,vy:Math.random()*-8-2,c:pick(cols),r:3+Math.random()*4,a:1});
  const end=Date.now()+(ms||1500);
  (function loop(){
    ctx.clearRect(0,0,cv.width,cv.height);
    let alive=false;
    P.forEach(p=>{ p.vy+=.22; p.x+=p.vx; p.y+=p.vy; p.a-=.006; if(p.a>0&&p.y<cv.height){ alive=true; ctx.globalAlpha=Math.max(0,p.a); ctx.fillStyle=p.c; ctx.fillRect(p.x,p.y,p.r,p.r*1.6); } });
    if(alive && Date.now()<end+800) requestAnimationFrame(loop); else { ctx.clearRect(0,0,cv.width,cv.height); cv.style.display="none"; }
  })();
}

/* ===== orbit ===== */
function orbitSVG(){
  const cx=85,cy=85,R=72;
  function ring(rx,ry,count,active){
    let s=`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="none" stroke="#22304a" stroke-width="1"/>`;
    for(let i=0;i<20;i++){ const a=(i/20)*Math.PI*2 - Math.PI/2; const x=cx+Math.cos(a)*rx, y=cy+Math.sin(a)*ry; const on=i<count;
      s+=`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${on?3.1:1.5}" fill="${on?(active?'#4da3ff':'#38d39f'):'#2a3a56'}"/>`; }
    return s;
  }
  return `<svg width="170" height="170" viewBox="0 0 170 170" xmlns="http://www.w3.org/2000/svg">
    <defs><radialGradient id="earth" cx="38%" cy="35%" r="75%"><stop offset="0%" stop-color="#3b7edb"/><stop offset="60%" stop-color="#1f4f94"/><stop offset="100%" stop-color="#12203a"/></radialGradient></defs>
    <circle cx="${cx}" cy="${cy}" r="60" fill="none" stroke="#162236" stroke-width="1" stroke-dasharray="3 7">
      <animateTransform attributeName="transform" type="rotate" from="0 ${cx} ${cy}" to="360 ${cx} ${cy}" dur="60s" repeatCount="indefinite"/>
    </circle>
    ${ring(R,24,S.satEq,S.phase==="equatorial")}
    ${ring(24,R,S.satPol,S.phase==="polaire")}
    <circle cx="${cx}" cy="${cy}" r="20" fill="url(#earth)" stroke="#2b5fae" stroke-width="1"/>
  </svg>`;
}

/* ===== render ===== */
function statBar(v,c){ return `<div class="bar"><span style="width:${v}%;background:var(--${c})"></span></div>`; }
function render(){
  CUR=S.currency||"CHF";
  if(typeof S.apMax!=="number") S.apMax=Math.max(2,S.ap||2);
  const cn=S.company||"DTK Enterprise";
  $("coName").textContent=cn;
  $("coSub").textContent="Direction générale — "+(S.director||"Esteban");
  $("logo").textContent=(cn.replace(/[^A-Za-zÀ-ÿ ]/g,'').split(/\s+/).filter(Boolean).slice(0,3).map(w=>w[0].toUpperCase()).join('')||"DTK").slice(0,3);
  $("mois").textContent=S.mois;
  $("ap").textContent=S.ap;
  /* horloge de bureau : le temps avance quand on décide, jamais de lui-même */
  const apMax=Math.max(S.apMax||2,S.ap);
  const spent=Math.max(0,apMax-S.ap);
  const hour=clamp(9+spent*(9/Math.max(1,apMax)),9,18);
  const heureEl=$("heure"); if(heureEl) heureEl.textContent=fmtClock(hour);
  const clockEl=document.querySelector(".moisBox .clock"); if(clockEl) clockEl.classList.toggle("late",S.ap<=0&&!S.over);
  /* relance de la secrétaire : aucune pénalité, c'est le joueur qui clôture */
  const nudge=$("dayNudge");
  if(nudge){
    if(S.ap<=0&&!S.over){
      const sec=(S.secretary&&S.secretary.name)||"Noémie Carron";
      const parts=sec.split(/\s+/).filter(Boolean);
      const secFirst=parts[0]||"Noémie";
      const ini=parts.slice(0,2).map(w=>w[0].toUpperCase()).join('')||"NC";
      const dir=S.director||"Esteban";
      nudge.hidden=false;
      nudge.innerHTML=`<div class="who">${ini}</div><div class="msg"><b>${secFirst}</b> : « La journée touche à sa fin, ${dir}. On a bien avancé — vous clôturez le mois quand vous le sentez, rien ne presse. »</div>`;
    } else { nudge.hidden=true; nudge.innerHTML=""; }
  }
  const endBtn2=$("end"); if(endBtn2) endBtn2.classList.toggle("ready",S.ap<=0&&!S.over);
  $("t-son").textContent="Son : "+(S.sfx?"on":"off");
  { const vb=$("t-voix"); if(vb) vb.textContent="Voix : "+((window.DTK_TTS&&window.DTK_TTS.enabled())?"on":"off"); }
  $("phasePill").textContent = S.phase==="fini"?"Réseau complet":(S.phase==="polaire"?"Anneau polaire · "+S.satPol+"/20":"Anneau équatorial · "+S.satEq+"/20");
  $("tresVal").textContent=fmtCHF(S.tresorerie);
  $("tresFlow").innerHTML=`charges <b class="num">−${fmtCHF(burn())}</b>/mois · revenus <b class="num">+${fmtCHF(S.revenu+networkRevenue())}</b>/mois`;
  $("persoLine").textContent="Fortune personnelle : "+fmtCHF(S.fortunePerso);
  $("orbit").innerHTML=orbitSVG();
  $("orbitCount").textContent=totalSats()+" / 40";

  const kCol=S.kaneNeutralise?"good":(S.menaceKane>=60?"bad":S.menaceKane>=35?"warn":"good");
  const kVal=S.kaneNeutralise?"écarté":(S.menaceKane+(S.kaneLibre?" ⚠":""));
  $("stats").innerHTML=`
    <div class="stat"><div class="k">Satellites</div><div class="v num">${totalSats()}<small> / 40</small></div>${statBar(totalSats()/40*100,"accent")}</div>
    <div class="stat"><div class="k">Réputation</div><div class="v num">${S.reputation}</div>${statBar(S.reputation,"good")}</div>
    <div class="stat"><div class="k">Moral équipe</div><div class="v num">${S.moral}</div>${statBar(S.moral,"good")}</div>
    <div class="stat"><div class="k">Sécurité</div><div class="v num">${S.securite}</div>${statBar(S.securite,"accent")}</div>
    <div class="stat"><div class="k">R&amp;D moteur</div><div class="v num">${S.techMoteur}<small> / 5</small></div>${statBar(S.techMoteur/5*100,"accent")}</div>
    <div class="stat"><div class="k">R&amp;D satellite</div><div class="v num">${S.techSat}<small> / 3</small></div>${statBar(S.techSat/3*100,"accent")}</div>
    <div class="stat"><div class="k">Employés</div><div class="v num">${S.employes}</div><div class="faint" style="font-size:11px;margin-top:5px">${S.clients} client${S.clients>1?"s":""} · récup. ${S.recup?"active":"—"}</div></div>
    <div class="stat"><div class="k">Menace Kane</div><div class="v num">${kVal}</div>${statBar(S.kaneNeutralise?0:S.menaceKane,kCol)}</div>`;

  $("log").innerHTML=S.log.map(e=>`<div class="entry ${e.c}"><div class="t">${e.t}</div>${e.m}</div>`).join("");

  const noAp=S.ap<=0||S.over;
  const acts=actionList();
  $("actions").innerHTML=acts.map(a=>{ const ok=a.can()&&!noAp;
    return `<button class="act ${a.cls}" data-id="${a.id}" ${ok?"":"disabled"}>
      <div class="n"><span>${a.n}</span><span class="cost">${a.cost}</span></div><div class="d">${a.d()}</div></button>`; }).join("");
  $("actions").querySelectorAll(".act").forEach(btn=>btn.onclick=()=>{
    const a=acts.find(x=>x.id===btn.dataset.id); if(!a.can()||S.ap<=0||S.over) return;
    const r=a.run(); if(r!=="noap"){ S.ap--; checkAch(); save(); render(); }
  });
  $("end").disabled=S.over;
  if(window.DTK_applyKsp) try{ window.DTK_applyKsp(); }catch(e){}
}

/* ===== wire ===== */
$("end").onclick=endMonth;
$("reset").onclick=()=>{ if(confirm("Recommencer une nouvelle partie ? Cela efface aussi l'historique des conversations.")){ rpForgetAll(); const after=(st)=>{ S=st; CUR=S.currency||"CHF"; rpSeedWelcome(); save(); render(); startTicker(); rpGreetSoon(); }; if(window.DTK_onboarding){ window.DTK_onboarding(after); } else { S=freshState(); rpSeedWelcome(); save(); render(); startTicker(); rpGreetSoon(); } } };
$("savemenu").onclick=openSaveMenu;
$("t-dossier").onclick=openDossier;
$("t-succes").onclick=openSucces;
$("t-bilan").onclick=openBilan;
$("t-aide").onclick=openAide;
$("t-staff").onclick=openStaff;
$("t-rp").onclick=rpPicker;
$("t-son").onclick=()=>{ S.sfx=!S.sfx; if(S.sfx)beep(660,.12,"sine"); save(); render(); };
$("t-voix").onclick=()=>{ const on=!(window.DTK_TTS&&window.DTK_TTS.enabled()); if(window.DTK_TTS)window.DTK_TTS.setEnabled(on); if(on)beep(660,.1,"sine"); render(); if(on)toast("Voix activée — nécessite le serveur auto-hébergé + une clé TTS","ok"); };
$("modal").onclick=e=>{ if(e.target===$("modal")) closeModal(); };
document.addEventListener('keydown',e=>{
  if(e.key==='Escape'){ closeModal(); return; }
  if(e.key==='Enter'&&!$("modal").classList.contains('on')&&!S.over){ e.preventDefault(); endMonth(); }
});
let eggI=0;
const EGG=["DTK : viser haut, aller en orbite.","Bounty approuve ce lanceur. 🐾","Ad astra — mais d'abord, la trésorerie.","L'ancienne agence est tombée. DTK se lève."];
$("logo").onclick=()=>{ toast(EGG[eggI%EGG.length],"ok"); eggI++; beep(720,.1,"sine"); };

/* ===== boot ===== */
function start(data){
  const m=migrate(data);
  if(m){ S=m; CUR=S.currency||"CHF"; render(); startTicker(); return; }
  let local=null; try{ const r=localStorage.getItem('dtk_save_v3')||localStorage.getItem('dtk_save_v2'); if(r){ local=migrate(JSON.parse(r)); } }catch(e){}
  if(local){ S=local; CUR=S.currency||"CHF"; rpSeedWelcome(); render(); startTicker(); rpGreetSoon(); return; }
  if(window.DTK_onboarding){ window.DTK_onboarding(function(st){ S=st; CUR=S.currency||"CHF"; rpSeedWelcome(); save(); render(); startTicker(); rpGreetSoon(); }); }
  else { S=freshState(); rpSeedWelcome(); render(); startTicker(); rpGreetSoon(); }
}
window.DTK_newState=freshState;
window.claude?.hot?.snapshot?.(()=>S);
if(window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data);
