"use strict";
/* ===================================================================
   DTK Enterprise — interface de direction reliée à une VRAIE partie KSP.
   Aucune économie fictive : le tableau de bord montre les données réelles
   du jeu (fonds, science, réputation, flotte) et ses contrats, et la secrétaire IA accompagne le
   directeur à la voix. Voix et tableau de bord sont à égalité.
   =================================================================== */
const $=id=>document.getElementById(id);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const rnd=n=>Math.floor(Math.random()*n);
const pick=a=>a[rnd(a.length)];
const SAVE_V=4;
const MIC='<svg class="ic-mic" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5 11C5 20 19 20 19 11M12 18L12 21"/></svg>';
const WAVE='<span class="wave" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i></span>';

/* ===== état (épuré : identité + journal + réglages) ===== */
function freshState(opts){
  opts=opts||{};
  return {
    v:SAVE_V,
    company: opts.company||"DTK Enterprise",
    director: opts.director||"Esteban",
    secretary: opts.secretary||{name:"Noémie Carron",gender:"f"},
    sfx: opts.sfx!=null?opts.sfx:true,
    hr:{ status:{}, firedOn:{}, recruits:[] },
    log:[{t:"", c:"info", m:(opts.company||"Ton entreprise")+" est en place. Ton bureau se relie à ta partie Kerbal Space Program : fonds, science, réputation et flotte en direct. À toi de jouer."}]
  };
}
let S=freshState();

function migrate(o){
  if(!o||typeof o!=="object") return null;
  if(o.v===SAVE_V) return o;
  // Anciennes parties (ancien jeu de gestion) : on conserve l'identité, on repart épuré.
  if(o.company||o.director||o.secretary){
    const f=freshState({company:o.company,director:o.director,secretary:o.secretary,sfx:typeof o.sfx==="boolean"?o.sfx:true});
    if(o.hr) f.hr={status:o.hr.status||{},firedOn:o.hr.firedOn||{},recruits:o.hr.recruits||[]};
    if(Array.isArray(o.log)&&o.log.length) f.log=o.log.slice(0,40).map(e=>({t:"",c:e.c||"info",m:e.m}));
    return f;
  }
  return null;
}

/* ===== sauvegarde (parties : js/games.js ; loadLocal reprend l'ancienne partie unique) ===== */
function save(){ if(S.id) window.DTK_GAMES.put(S); }   // S.id : une partie est ouverte
function loadLocal(){ try{ const r=localStorage.getItem("dtk_save_v4")||localStorage.getItem("dtk_save_v3")||localStorage.getItem("dtk_save_v2"); if(r){ const m=migrate(JSON.parse(r)); if(m) return m; } }catch(e){} return null; }

/* ===== journal ===== */
function logAdd(c,m){ const t=new Date().toLocaleTimeString('fr-CH',{hour:'2-digit',minute:'2-digit'}); S.log.unshift({t,c,m}); if(S.log.length>60)S.log.pop(); }
function renderLog(){ const el=$("log"); if(el) el.innerHTML=S.log.map(e=>`<div class="entry ${esc(e.c)}"><div class="t">${esc(e.t||'')}</div>${esc(e.m)}</div>`).join(""); }

/* ===== audio (petits bips d'interface) ===== */
let AC=null;
function beep(freq,dur,type){
  if(!S.sfx) return;
  try{ AC=AC||new (window.AudioContext||window.webkitAudioContext)();
    const o=AC.createOscillator(), g=AC.createGain();
    o.type=type||"sine"; o.frequency.value=freq; g.gain.value=.04;
    o.connect(g); g.connect(AC.destination);
    o.start(); g.gain.exponentialRampToValueAtTime(.0001,AC.currentTime+dur); o.stop(AC.currentTime+dur);
  }catch(e){}
}

/* ===== toasts ===== */
function toast(msg,cls,ms){ const t=document.createElement("div"); t.className="toast "+(cls||""); t.textContent=msg; $("toasts").appendChild(t); setTimeout(()=>{ t.style.transition="opacity .4s"; t.style.opacity="0"; setTimeout(()=>t.remove(),400); },ms||4000); }

/* ===== confetti (célébration d'un contrat réussi) ===== */
function burst(ms){
  const cv=$("confetti"); if(!cv)return;
  const ctx=cv.getContext && cv.getContext("2d"); if(!ctx){ return; }
  cv.style.display="block"; cv.width=innerWidth; cv.height=innerHeight;
  const cols=["#e8b27c","#7fa3b0","#a9cbb8","#f3efe6","#a65f3a"];
  const P=[]; for(let i=0;i<120;i++) P.push({x:innerWidth/2+(Math.random()-.5)*200,y:innerHeight*.3,vx:(Math.random()-.5)*7,vy:Math.random()*-8-2,c:pick(cols),r:3+Math.random()*4,a:1});
  const end=Date.now()+(ms||1500);
  (function loop(){
    ctx.clearRect(0,0,cv.width,cv.height); let alive=false;
    P.forEach(p=>{ p.vy+=.22; p.x+=p.vx; p.y+=p.vy; p.a-=.006; if(p.a>0&&p.y<cv.height){ alive=true; ctx.globalAlpha=Math.max(0,p.a); ctx.fillStyle=p.c; ctx.fillRect(p.x,p.y,p.r,p.r*1.6); } });
    if(alive && Date.now()<end+800) requestAnimationFrame(loop); else { ctx.clearRect(0,0,cv.width,cv.height); cv.style.display="none"; }
  })();
}

/* ===== lien KSP (données réelles partagées par ksp.js) ===== */
function kspData(){ return (window.DTK_KSP && window.DTK_KSP.data) || null; }
function kspConnected(){ return !!(window.DTK_KSP && window.DTK_KSP.connected); }
function nfmt(n){ return (n==null||isNaN(n)) ? "—" : Math.round(n).toLocaleString("fr-CH"); }
function usd(n){ return nfmt(n)+"\u00a0$"; }   // la seule monnaie de l'entreprise, partout

/* ===== secrétaire : interface vocale principale ===== */
let secEditing=false, secEditName="", secEditGender="f";
function renderSec(){
  const box=$("secBox"); if(!box) return;
  if(rpOpen) return;                 // une conversation est ouverte en place : ne pas l'écraser
  box.className="secBox";
  const name=secName(), firstName=first(name);
  const role=(S.secretary&&S.secretary.gender==="h")?"Secrétaire personnel du directeur":"Secrétaire personnelle du directeur";

  if(secEditing){
    box.innerHTML=`
      <div class="secMain">
        <input id="secNameIn" class="secNameIn" maxlength="24" value="${esc(secEditName)}" placeholder="Nom de la secrétaire" spellcheck="false">
        <div class="secGender">
          <button class="secG ${secEditGender==='f'?'on':''}" data-g="f">Femme</button>
          <button class="secG ${secEditGender==='h'?'on':''}" data-g="h">Homme</button>
        </div>
      </div>
      <div class="secEditBtns">
        <button class="secTalk" id="secSave">Enregistrer</button>
        <button class="secCancel" id="secCancel">Annuler</button>
      </div>`;
    const inp=$("secNameIn"); if(inp){ inp.oninput=()=>{ secEditName=inp.value; }; inp.onkeydown=(e)=>{ if(e.key==='Enter') secSaveName(); if(e.key==='Escape') secCancelEdit(); }; setTimeout(()=>{ try{ inp.focus(); }catch(e){} },0); }
    box.querySelectorAll(".secG").forEach(b=>b.onclick=()=>{ secEditGender=b.dataset.g; renderSec(); });
    const sv=$("secSave"); if(sv) sv.onclick=secSaveName;
    const cc=$("secCancel"); if(cc) cc.onclick=secCancelEdit;
    return;
  }

  const voiceOk=rpVoiceOk();
  box.innerHTML=`
    <div class="secMain">
      <div class="secName">${esc(name)} <button class="secRename" id="secRename" title="Renommer la secrétaire">Renommer</button></div>
      <div class="secRole">${role} </div>
    </div>
    <button class="secTalk" id="secTalk">${voiceOk?MIC+'Parler à '+esc(firstName):'Ouvrir la discussion'}</button>`;
  const b=$("secTalk"); if(b) b.onclick=openSecretary;
  const rn=$("secRename"); if(rn) rn.onclick=()=>{ secEditName=name; secEditGender=(S.secretary&&S.secretary.gender)||"f"; secEditing=true; renderSec(); };
}
function secSaveName(){
  const nm=(secEditName||"").trim();
  if(!S.secretary) S.secretary={name:"Noémie Carron",gender:"f"};
  if(nm) S.secretary.name=nm.slice(0,24);
  S.secretary.gender=secEditGender;
  secEditing=false; save(); render();
  toast("Secrétaire renommée : "+S.secretary.name,"ok");
}
function secCancelEdit(){ secEditing=false; renderSec(); }
function openSecretary(){
  rpOpen=true;
  rpChar={id:"noemie",n:(S.secretary&&S.secretary.name)||"Noémie Carron",r:"Direction du secrétariat"};
  rpMsgs=rpLoad("noemie"); rpView(); rpSyncFromServer("noemie");
  try{ rpHost().scrollIntoView({behavior:'smooth',block:'nearest'}); }catch(e){}
}

/* ===== contrats : ceux de la carrière KSP, puis les missions DTK, facultatives ===== */
// Le pont les donne dans l'ordre : acceptés d'abord, la carrière avant DTK. Le premier est celui qui compte.
function kspContracts(d){ return kspConnected()&&d&&Array.isArray(d.quests)?d.quests:[]; }
// Seule la Carrière a des contrats. Sinon, on dit pourquoi il n'y en a pas.
function noContract(d){
  const mode=((d&&d.save)||{}).mode||"CAREER";
  return mode!=="CAREER"?["Pas de contrats ici","KSP n'en propose qu'en mode Carrière."]
    : ["Tes contrats attendent dans KSP","Lance le jeu et ouvre ta partie : ceux du Centre de contrôle s'afficheront ici."];
}
function contractLabel(q){ return q.state==="active"?(q.optional?"Demande d'investisseur en cours, facultative":"Contrat en cours"):(q.optional?"Demande d'investisseur, facultative, à accepter dans KSP":"Contrat proposé, à accepter dans KSP"); }
// Le contrat dont on regarde le plan : celui qu'on a choisi, sinon le premier.
let questPick=null;
function questNow(d){ const l=kspContracts(d); return l.find(q=>q.id===questPick)||l[0]||null; }
function openQuest(id){ questPick=id; renderQuests(); window.DTK_BUREAU.plan(); }
function nextStep(q){ const s=(q.steps||[]).find(x=>!x.done); return s?s.title:q.objective||""; }
// Au-delà, la liste des contrats proposés sortirait de l'écran : le reste se lit au Centre de contrôle.
const ROWS=5;
function renderQuests(){
  const main=$("mission"), box=$("questBox"); if(!main||!box) return;
  const d=kspData(), list=kspContracts(d), q=list[0], active=list.filter(x=>x.state==="active");
  if(!q){
    const [t,sub]=noContract(d);
    main.className="mission none";
    main.innerHTML=kspConnected()
      ? `<h2>${t}</h2><p class="msDir">${sub}</p>`
      : window.DTK_LOADING.waiting() ? `<h2><span class="spin"></span> Lecture de ta partie KSP</h2><p class="msDir">Ta mission, tes fonds et ta flotte arrivent.</p>`
      : `<h2>KSP n'est pas connecté</h2><p class="msDir">Lance le jeu et ouvre ta partie : ta mission, tes fonds et ta flotte s'afficheront ici.</p>`;
  } else if(active.length>1){
    // Plusieurs contrats acceptés : tous visibles d'un coup, plus serrés quand ils sont nombreux.
    const n=active.length;
    main.className="mission many "+(n<3?"two":n<4?"three":n<7?"rows":"rows cols");
    main.innerHTML=`<div class="msState">${n} contrats en cours</div><div class="msList">`+active.map(x=>`<button class="msItem" data-q="${esc(x.id)}" title="${esc(x.title)}">
        <span class="msTop"><b>${esc(x.title)}</b>${(x.rewards||{}).funds?`<span class="msPay">${usd(x.rewards.funds)}</span>`:""}</span>
        ${n<4?`<span class="msNext">${esc(nextStep(x))}</span>`:""}</button>`).join("")+`</div>`;
    main.querySelectorAll("[data-q]").forEach(b=>b.onclick=()=>openQuest(b.dataset.q));
  } else {
    main.className="mission "+q.state;
    main.innerHTML=`<div class="msState">${contractLabel(q)}</div>
      <h2>${esc(q.title)}</h2>
      ${q.objective?`<p class="msObj">${esc(q.objective)}</p>`:""}
      <button class="hm-text" id="msMore">Voir le plan de vol</button>`;
    $("msMore").onclick=()=>openQuest(q.id);
  }
  // La carrière garde la place : les missions DTK, trois au plus, viennent après.
  const others=list.filter(x=>x!==questNow(d)), on=others.filter(x=>x.state==="active"), side=others.filter(x=>x.state!=="active"&&x.optional), career=others.filter(x=>x.state!=="active"&&!x.optional);
  const shown=on.concat(career.slice(0,Math.max(0,ROWS-on.length-side.length)),side), more=others.length-shown.length;
  box.hidden=!shown.length;
  box.innerHTML=shown.length?`<div class="quests">`+shown.map(x=>`<button class="quest ${x.state}" data-q="${esc(x.id)}">
        <div class="qtop"><span class="qtitle">${esc(x.title)}${x.optional?` <i>${esc(x.client||"DTK")}, facultatif</i>`:""}</span><span class="qstate ${x.state}">${x.state==="active"?"en cours":"à accepter"}</span></div>
      </button>`).join("")+`</div>${more?`<p class="note">Et ${more} de plus au Centre de contrôle de KSP.</p>`:""}`:"";
  box.querySelectorAll("[data-q]").forEach(b=>b.onclick=()=>openQuest(b.dataset.q));
}

/* ===== mise à jour depuis KSP (appelée par ksp.js à chaque sondage) ===== */
let _seenEnd={};   // par bureau : le dernier contrat fini déjà annoncé
function onKspUpdate(){
  if(!S.id) return;   // encore sur l'écran d'accueil
  const d=kspData();
  if(d){
    const ends=Array.isArray(d.finished)?d.finished:[], before=_seenEnd[S.id];
    if(before!=null) ends.filter(c=>c.at>before).forEach(c=>{
      if(c.ok){ logAdd("good","Contrat réussi dans KSP : « "+c.title+" »."); toast("Contrat réussi ✓","ok"); beep(760,.14,"triangle"); setTimeout(()=>beep(1040,.16,"triangle"),120); burst(1500); }
      else { logAdd("bad","Contrat raté dans KSP : « "+c.title+" »."); toast("Contrat raté"); }
    });
    _seenEnd[S.id]=ends.reduce((m,c)=>Math.max(m,c.at),before||0);
  }
  renderQuests(); renderLog(); window.DTK_BUREAU.refresh();
  rpProactive(d);   // la secrétaire te prévient d'elle-même si quelque chose le mérite
}
window.DTK_onKsp=onKspUpdate;

/* ===== rendu principal ===== */
function render(){
  const cn=S.company||"DTK Enterprise";
  $("coName").textContent=cn;
  $("coSub").textContent="Direction : "+(S.director||"Directeur");
  $("logo").textContent=(cn.replace(/[^A-Za-zÀ-ÿ ]/g,'').split(/\s+/).filter(Boolean).slice(0,3).map(w=>w[0].toUpperCase()).join('')||"DTK").slice(0,3);
  $("t-son").textContent="Bruitages : "+(S.sfx?"activés":"coupés");
  $("t-recit").textContent="Mise en scène : "+(window.DTK_TTS.told()?"racontée":"muette");
  $("t-couper").textContent="L'interrompre : "+(rpCutOn()?"oui":"non");
  { const vb=$("t-voix"); if(vb) vb.textContent="Voix : "+((window.DTK_TTS&&window.DTK_TTS.enabled())?"activée":"coupée"); }
  renderSec();
  renderQuests();
  renderLog();
  window.DTK_BUREAU.refresh();
}

/* ===== aide (réelle) ===== */
function openAide(){
  const first=((S.secretary&&S.secretary.name)||"Noémie").split(/\s+/)[0];
  openModal(`<div class="tag" style="color:var(--accent)">Aide</div>
    <h2>Comment ça marche</h2>
    <p>DTK Enterprise n'invente rien : ton bureau est le reflet de ta vraie partie <b>Kerbal Space Program</b>. Lance KSP et charge ta partie : les étapes de préparation passent au vert et le bureau affiche tes vrais fonds, ta science, ta réputation et chaque vaisseau de ta flotte.</p>
    <div class="rows helpRows">
      <div class="row"><span class="l">Tableau de bord</span><span class="r">données réelles, lues dans KSP</span></div>
      <div class="row"><span class="l">Contrats</span><span class="r">ceux de ta carrière KSP ; des investisseurs peuvent t'en confier d'autres, toujours facultatifs</span></div>
      <div class="row"><span class="l">Secrétaire</span><span class="r">${esc(first)} t'accompagne à la voix, et peut réunir l'équipe autour de toi</span></div>
      <div class="row"><span class="l">Agir dans KSP</span><span class="r">demande-lui des fonds, de la science ou de la réputation : elle propose, tu valides (mod DTK requis)</span></div>
      <div class="row"><span class="l">Sauvegarde</span><span class="r">auto · transférable par code ou GitHub</span></div>
    </div>
    <button class="rpbtn choice" data-x="1">Fermer</button>`);
  $("card").querySelector(".choice").onclick=closeModal;
}

/* ===== personnel (équipe RP + astronautes Kerbals réels depuis KSP) ===== */
const SEED_STAFF=[
  {id:"noemie",name:"Noémie Carron",role:"Direction du secrétariat",dept:"Direction",boss:"esteban",orgRole:"executive_liaison",start:true},
  {id:"helene",name:"Hélène Vasseur",role:"Directrice technique (CTO)",dept:"Technique",boss:"esteban",orgRole:"department_head",start:true},
  {id:"dimitri",name:"Dimitri Rohan",role:"Chef propulsion",dept:"Propulsion",boss:"helene",orgRole:"team_lead",start:true},
  {id:"rafael",name:"Rafael Ortega",role:"Chef récupération",dept:"Récupération",boss:"sofia",orgRole:"team_lead",start:true},
  {id:"clara",name:"Clara Nieminen",role:"Cheffe structures & lanceurs",dept:"Structures",boss:"helene",orgRole:"team_lead"},
  {id:"lea",name:"Léa Morel",role:"Directrice financière",dept:"Finance",boss:"esteban",orgRole:"department_head"},
  {id:"sofia",name:"Sofia Marchetti",role:"Directrice des opérations de lancement",dept:"Opérations",boss:"esteban",orgRole:"department_head"},
  {id:"yara",name:"Yara Okonkwo",role:"Responsable dynamique de vol",dept:"Dynamique de vol",boss:"helene",orgRole:"team_lead"},
  {id:"soren",name:"Soren Haugen",role:"Chef satellites & charge utile",dept:"Satellites",boss:"helene",orgRole:"team_lead"},
  {id:"priya",name:"Priya Deshmukh",role:"Cheffe réseau sol & communications",dept:"Réseau sol",boss:"helene",orgRole:"team_lead"},
  {id:"ingrid",name:"Ingrid Solberg",role:"Qualité & sécurité",dept:"Qualité",boss:"esteban",orgRole:"independent_control"},
  {id:"amara",name:"Amara Diallo",role:"Contrôle de mission",dept:"Contrôle mission",boss:"esteban",orgRole:"team_lead"},
  {id:"marco",name:"Marco Ferri",role:"Sécurité informatique",dept:"IT",boss:"helene"},
  {id:"viktor",name:"Viktor Lindqvist",role:"Ex-directeur des opérations",dept:"Opérations",boss:"esteban",fired:true},
  {id:"tomas",name:"Tomas Belkacem",role:"Ex-chef guidage & pilotage",dept:"Guidage",boss:"helene",fired:true},
  {id:"julien",name:"Julien Mercier",role:"Ex-technicien réseau",dept:"Réseau sol",boss:"helene",fired:true}
];
function hrInit(){ if(!S.hr) S.hr={status:{},firedOn:{},recruits:[]}; S.hr.status=S.hr.status||{}; S.hr.firedOn=S.hr.firedOn||{}; S.hr.recruits=S.hr.recruits||[]; }
function seedById(id){ return SEED_STAFF.find(p=>p.id===id) || (id==="esteban"?{id:"esteban",name:"Esteban (DawteK)",role:"Directeur général",dept:"Direction",start:true}:null) || (S.hr&&S.hr.recruits||[]).find(r=>r.id===id); }
function staffStatus(id){ hrInit(); if(S.hr.status[id]) return S.hr.status[id]; const s=seedById(id); if(!s) return "active"; if(s.fired) return "fired"; if(s.start||s.recruit) return "active"; return "pool"; }
function rosterAll(){ hrInit(); const rec=S.hr.recruits.filter(r=>!SEED_STAFF.some(s=>s.id===r.id)); return SEED_STAFF.concat(rec); }
function rosterActive(){ return rosterAll().filter(p=>staffStatus(p.id)==="active"); }
function rosterStaff(){ return rosterActive().filter(p=>!p.visitor); }   // sans les gens de l'extérieur, qui ne font que passer
function rosterPool(){ return rosterAll().filter(p=>staffStatus(p.id)==="pool"); }
function rosterFired(){ return rosterAll().filter(p=>staffStatus(p.id)==="fired"); }
async function syncStaff(id,patch){
  const response=await fetch('/api/staff/'+encodeURIComponent(id),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.assign({actor:"esteban"},patch))});
  let result={}; try{result=await response.json();}catch(e){}
  if(!response.ok) throw new Error(result.error||((result.errors||[]).join(" "))||"Le serveur a refusé la modification du personnel.");
  return result;
}
async function hrFire(id,persist=true){
  const p=seedById(id); if(!p)return false; hrInit();
  const firedOn=new Date().toLocaleDateString('fr-CH');
  if(persist){try{await syncStaff(id,{status:"fired",firedOn});}catch(error){toast(error.message,"bad");return false;}}
  S.hr.status[id]="fired"; S.hr.firedOn[id]=firedOn;
  logAdd("warn",p.name+" quitte "+(S.company||"l'entreprise")+" (licenciement).");
  if(S.sfx)beep(200,.16,"sawtooth"); save(); return true;
}
async function hrHire(id,persist=true){
  const p=seedById(id); if(!p)return false; hrInit();
  const wasFired=staffStatus(id)==="fired";
  if(persist){try{await syncStaff(id,Object.assign({},p,{status:"active"}));}catch(error){toast(error.message,"bad");return false;}}
  S.hr.status[id]="active"; delete S.hr.firedOn[id];
  logAdd("good",p.name+(wasFired?" est réembauché(e) chez ":" rejoint ")+(S.company||"l'entreprise")+".");
  if(S.sfx)beep(680,.12,"sine"); save(); return true;
}
const hrCap=()=>Math.min(17,Math.max(2,+S.hr.cap||8));
function hrFull(){ if(rosterStaff().length<hrCap()) return false; toast("L'équipe est au complet : "+hrCap()+" personnes au maximum. Ce nombre se change dans Menu, Personnel.","bad"); return true; }
// Embauche ou départ que le directeur vient de valider : le serveur a créé la fiche, la page la range dans la partie.
function hrApply(kind,f){
  hrInit();
  if(kind==="départ"){ if(staffStatus(f.id)==="active") hrFire(f.id,false); }
  else{ if(!seedById(f.id)) S.hr.recruits.push(f); if(staffStatus(f.id)!=="active"||!S.hr.status[f.id]) hrHire(f.id,false); }
  render();
}
// Un notaire, une banquière : la fiche sert le temps de la visite, puis reste de côté pour la prochaine.
function visitorIn(f){ hrInit(); const i=S.hr.recruits.findIndex(r=>r.id===f.id); if(i<0) S.hr.recruits.push(f); else S.hr.recruits[i]=f; S.hr.status[f.id]="active"; save(); }
function visitorsOut(){ hrInit(); const here=rpPeople(); let n=0; S.hr.recruits.forEach(r=>{ if(r.visitor&&S.hr.status[r.id]==="active"&&!here.includes(r.id)){ S.hr.status[r.id]="visite"; n++; } }); if(n) save(); }
// Validé d'un clic : la personne entre et se présente, ou s'en va.
async function hrDecided(a){
  hrApply(a.kind,a.fiche);
  for(let i=0;rpBusy||rpStarting||rpThinking||rpMoves;i++){ if(i>40) return; await new Promise(r=>setTimeout(r,300)); }
  const here=rpPeople(), out=a.kind==="départ", id=a.fiche.id;
  if(!rpOpen||!here.length||(out?!here.includes(id):here.includes(id)||here.length>3)) return rpActed(a);
  rpStopListen(); window.DTK_TTS.stop();
  rpMoves={out:out?[id]:[],in:out?[]:[id],said:"Je valide : "+a.label+".",reply:""}; rpSettle(false);
}
async function openSkillTree(id){
  let data={employees:[]};
  try{ data=await (await fetch("/api/competences?game="+encodeURIComponent(S.mem||""),{cache:"no-store"})).json(); }catch(e){ toast("Arbre de compétences indisponible.","bad"); return; }
  const p=(data.employees||[]).find(x=>x.id===id)||{id,name:(seedById(id)||{}).name||id,skills:[]};
  const groups=[["Fondamentaux",p.skills.filter(x=>["analyse","communication","collaboration","encadrement","expertise"].includes(x.id))],["Spécialisations",p.skills.filter(x=>!["analyse","communication","collaboration","encadrement","expertise"].includes(x.id))]];
  const node=n=>`<article class="skillNode ${n.unlocked?"ready":"locked"}"><div class="skillTop"><b>${esc(n.name)}</b><span>Niv. ${n.level}/5</span></div><p>${esc(n.desc)}</p><div class="skillTrack"><i style="width:${n.progress}%"></i></div><small>${n.xp} XP ${n.nextXp===null?"· Maîtrise acquise":"· prochain niveau : "+n.nextXp+" XP"}</small>${n.prereq.length?`<small>Prérequis : ${esc(n.prereq.join(", "))}</small>`:""}<button class="hireBtn go" data-train="${esc(n.id)}" ${n.unlocked?"":"disabled"}>Formation (+25 XP)</button></article>`;
  openModal(`<div class="panHead"><div><h2>Arbre de compétences — ${esc(p.name)}</h2><p>${esc(p.role||"")} · ${p.totalXp||0} XP cumulés. Les tâches terminées font progresser les compétences liées.</p></div><div class="headBtns"><button class="rpbtn" data-a="back">Retour</button><button class="rpbtn" data-a="close">Fermer</button></div></div><div class="skillLegend"><span>Une formation est possible toutes les 6 heures par compétence.</span><span>Les branches se débloquent avec leurs prérequis.</span></div>${groups.map(([name,list])=>list.length?`<h3 class="secHead">${name} <span>${list.length}</span></h3><div class="skillGrid">${list.map(node).join("")}</div>`:"").join("")}`, "staffCard skillModal");
  $("card").querySelector('[data-a="close"]').onclick=closeModal;
  $("card").querySelector('[data-a="back"]').onclick=openStaff;
  $("card").querySelectorAll("[data-train]").forEach(b=>b.onclick=async()=>{b.disabled=true;try{const r=await fetch("/api/competences/train",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({game:S.mem||"",employee:id,skill:b.dataset.train})});const j=await r.json();toast(j.msg||"Formation terminée",j.ok?"ok":"bad");}catch(e){toast("La formation n'a pas pu être enregistrée.","bad");}openSkillTree(id);});
}
async function openOrg(){
  let data;
  try{
    const response=await fetch("/api/org",{cache:"no-store"});
    data=await response.json();
    if(!response.ok&&!data.people) throw new Error(data.error||"Référentiel RH indisponible.");
  }catch(error){
    openModal('<div class="panHead"><div><h2>Organigramme</h2><p>Le serveur RH ne répond pas.</p></div><button class="rpbtn" data-a="close">Fermer</button></div><p class="note">'+esc(error.message)+'</p>',"staffCard");
    $("card").querySelector('[data-a="close"]').onclick=closeModal;
    return;
  }
  const active=(data.people||[]).filter(p=>p.status==="active");
  const director=active.find(p=>p.id==="esteban");
  const liaison=active.find(p=>p.id==="noemie");
  const managers=active.filter(p=>p.id!=="noemie");
  const byId=new Map((data.people||[]).map(p=>[p.id,p]));
  const card=p=>{
    const manager=p.manager||byId.get(p.boss);
    const reports=(p.directReports||[]).map(id=>byId.get(id)).filter(Boolean);
    const editable=p.id!=="esteban"&&p.id!=="noemie";
    const options=managers.filter(m=>m.id!==p.id).map(m=>'<option value="'+esc(m.id)+'"'+(m.id===p.boss?' selected':'')+'>'+esc(m.name)+' — '+esc(m.role)+'</option>').join("");
    const authorityLabels={director:"Direction générale",executive_liaison:"Liaison exécutive",department_head:"Responsable de département",team_lead:"Responsable d'équipe",independent_control:"Contrôle indépendant",employee:"Collaborateur"};
    return '<article class="org-person-card"><div class="org-person-top"><div><b>'+esc(p.name)+'</b><small>'+esc(p.role||"Fonction non renseignée")+' · '+esc(p.dept||"Service non renseigné")+' · '+esc(authorityLabels[p.orgRole]||authorityLabels.employee)+'</small></div><span class="org-count">'+reports.length+' direct(s)</span></div>'+
      '<p class="org-manager">Responsable : '+esc(manager?manager.name:"Non renseigné")+'</p>'+
      (reports.length?'<p class="org-reports">Équipe : '+reports.map(x=>esc(x.name)).join(", ")+'</p>':'')+
      (editable?'<div class="org-reassign"><label for="org-manager-'+esc(p.id)+'">Rattachement</label><select id="org-manager-'+esc(p.id)+'" data-org-manager="'+esc(p.id)+'">'+options+'</select><button class="rpbtn" data-org-save="'+esc(p.id)+'">Enregistrer</button></div>':'')+
      '</article>';
  };
  const departments=(data.departments||[]).map(d=>{
    const people=d.employeeIds.map(id=>byId.get(id)).filter(Boolean);
    return '<section class="org-dept"><header><b>'+esc(d.name)+'</b><span>'+d.headcount+' personne(s)</span></header><div class="org-person-grid">'+people.map(card).join("")+'</div></section>';
  }).join("");
  const errors=data.validation&&!data.validation.valid?'<section class="org-warning"><b>Incohérences à corriger</b><ul>'+data.validation.errors.map(e=>'<li>'+esc(e)+'</li>').join("")+'</ul></section>':'';
  openModal('<div class="panHead"><div><div class="eyebrow">ORGANISATION / RESSOURCES HUMAINES</div><h2>Organigramme DTK Enterprise</h2><p>'+(data.counts?data.counts.active:active.length)+' personnes actives · '+(data.counts?data.counts.departments:0)+' services · données serveur</p></div><div class="headBtns"><button class="rpbtn" data-a="refresh">Actualiser</button><button class="rpbtn" data-a="close">Fermer</button></div></div>'+
    '<section class="org-topline">'+(director?card(director):'<p>Directeur général non renseigné.</p>')+'</section>'+
    '<section class="org-liaison"><div class="eyebrow">LIAISON TRANSVERSALE — HORS CHAÎNE HIÉRARCHIQUE</div>'+(liaison?card(liaison):'<p>Noémie absente du registre.</p>')+'</section>'+
    errors+departments+
    '<p class="org-footnote">Les rattachements sont enregistrés dans les données de la partie. Une réaffectation qui crée une boucle ou laisse un employé sous un responsable inactif est refusée.</p>',"staffCard orgModal");
  $("card").querySelector('[data-a="close"]').onclick=closeModal;
  $("card").querySelector('[data-a="refresh"]').onclick=openOrg;
  $("card").querySelectorAll("[data-org-save]").forEach(button=>button.onclick=async()=>{
    const id=button.dataset.orgSave, select=$("org-manager-"+id), boss=select&&select.value;
    if(!boss)return toast("Choisis un responsable valide.","bad");
    button.disabled=true;
    try{
      const response=await fetch("/api/staff/"+encodeURIComponent(id),{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({boss,actor:"esteban"})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error||((result.errors||[]).join(" "))||"Rattachement refusé.");
      toast("Rattachement de "+(byId.get(id)?.name||id)+" enregistré.","ok");
      await openOrg();
    }catch(error){button.disabled=false;toast(error.message,"bad");}
  });
}
async function openStaff(){
  hrInit();
  let jobs={}; try{ jobs=(await (await fetch("/api/equipe/taches?game="+encodeURIComponent(S.mem||""),{cache:"no-store"})).json()).taches||{}; }catch(e){}
  const act=rosterStaff(), pool=rosterPool(), fired=rosterFired();
  const man=!!(S.secretary&&S.secretary.gender==="h");
  const row=(p,label,act)=>`<li class="pcard"><span class="pic">${window.DTK_ART.portrait(p.id,p.id==="noemie"&&man)}</span><span><b>${esc(p.id==="noemie"?((S.secretary&&S.secretary.name)||p.name):p.name)}</b><span>${esc(p.id==="noemie"?rpDisplayRole({id:"noemie"}):p.role)}</span>${p.boss&&seedById(p.boss)?`<span>Sous la responsabilité de ${esc(first(seedById(p.boss).name))}</span>`:""}${jobs[p.id]?`<span class="job" title="${esc(jobs[p.id].join("\n"))}">${jobs[p.id].length} tâche${jobs[p.id].length>1?"s":""} : ${esc(jobs[p.id].join(" ; "))}</span>`:""}${p.visitor?"":`<button class="skillOpen" data-skills="${esc(p.id)}">Arbre de compétences</button>`}${S.hr.firedOn[p.id]?`<span>Parti le ${esc(S.hr.firedOn[p.id])}</span>`:""}</span>${label?`<button class="hireBtn${act==="hire"?" go":""}" data-act="${act}" data-id="${esc(p.id)}" aria-label="${label} ${esc(p.name)}">${label}</button>`:""}</li>`;
  const group=(t,l,f)=>l.length?`<h3 class="secHead">${t} <span>${l.length}</span></h3><ul class="cards">${l.map(f).join("")}</ul>`:"";
  openModal(`<div class="panHead"><div><h2>Personnel</h2><p>Pour embaucher ou répartir le travail, parles-en à ${esc(first(secName()))}. Un employé ne coûte rien tant qu'il ne parle pas.</p></div><div class="headBtns"><label class="capSel">Maximum <select id="hrCap">${Array.from({length:16},(_,i)=>i+2).map(n=>`<option${n===hrCap()?" selected":""}>${n}</option>`).join("")}</select></label><button class="rpbtn" data-a="org">Organigramme</button><button class="rpbtn" data-a="recruit">Embaucher quelqu'un</button><button class="rpbtn" data-a="close">Fermer</button></div></div>
    ${group("En poste",act,p=>row(p,p.id==="noemie"?"":"Renvoyer","fire"))}
    ${group("À embaucher",pool,p=>row(p,"Embaucher","hire"))}
    ${group("Anciens",fired,p=>row(p,"Reprendre","hire"))}`,"staffCard");
  $("card").querySelectorAll("[data-act]").forEach(b=>b.onclick=async()=>{ const id=b.dataset.id; if(b.dataset.act==="fire"){ const ok=await hrFire(id); if(!ok)return; if(rpPeople().includes(id)){ rpMoves={out:[id],in:[],said:"",reply:""}; rpSettle(true); } } else if(!hrFull()){ const ok=await hrHire(id); if(!ok)return; } render(); openStaff(); });
  $("card").querySelector('[data-a="org"]').onclick=openOrg;
  $("card").querySelector('[data-a="recruit"]').onclick=()=>{ if(hrFull()) return; closeModal(); rpSwitch({id:"noemie",n:secName(),r:"Direction du secrétariat"}); rpDoSend("Je voudrais embaucher quelqu'un."); };
  $("hrCap").onchange=e=>{ S.hr.cap=+e.target.value; save(); };
  $("card").querySelectorAll("[data-skills]").forEach(b=>b.onclick=()=>openSkillTree(b.dataset.skills));
  $("card").querySelector('[data-a="close"]').onclick=closeModal;
}

/* ===== carnet de la secrétaire (écrit par elle, côté serveur) ===== */
async function openCarnet(){
  let l=[]; try{ l=(await (await fetch("/api/carnet?game="+encodeURIComponent(S.mem||""),{cache:"no-store"})).json()).items||[]; }catch(e){}
  const at=t=>new Date(t).toLocaleString("fr-CH",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}), who=first(secName());
  const head=x=>x.due?(x.told?"Rappel donné, ":"Rappel, ")+at(x.due):(x.kind==="compte rendu"?"Compte rendu, ":"Note, ")+at(x.at);
  openModal(`<div class="panHead"><div><h2>Carnet de ${esc(who)}</h2><p>Dis-lui « note ceci », « fais le compte rendu » ou « rappelle-moi à 15 heures ».</p></div><div class="headBtns"><button class="rpbtn" data-a="close">Fermer</button></div></div>
    ${l.length?`<ul class="carnet">${l.slice().reverse().map(x=>`<li class="${x.told?"past":""}"><div><b>${head(x)}</b><p>${esc(x.text)}</p></div><button class="hireBtn" data-del="${esc(x.id)}" aria-label="Rayer : ${esc(x.text.slice(0,40))}">Rayer</button></li>`).join("")}</ul>`:`<p class="note big">Le carnet est vide.</p>`}`,"staffCard");
  $("card").querySelector('[data-a="close"]').onclick=closeModal;
  $("card").querySelectorAll("[data-del]").forEach(b=>b.onclick=async()=>{ await fetch("/api/carnet/remove",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({game:S.mem||"",id:b.dataset.del})}).catch(()=>{}); openCarnet(); });
}
/* ===== parts de l'entreprise et contrats signés (server/entreprise.js) ===== */
async function openFirm(){
  let f={parts:[],actes:[]}; try{ f=await (await fetch("/api/entreprise?game="+encodeURIComponent(S.mem||"")+"&director="+encodeURIComponent(S.director||"")+"&secretary="+encodeURIComponent(secName()),{cache:"no-store"})).json(); }catch(e){}
  const pct=n=>String(n).replace(".",",")+" %", day=t=>new Date(t).toLocaleDateString("fr-CH",{day:"2-digit",month:"2-digit",year:"numeric"});
  openModal(`<div class="panHead"><div><h2>Parts et décisions</h2><p>Dis à ta secrétaire « je veux offrir des parts à Hélène » ou « créons un musée des fusées » : elle rédige, tu signes.</p></div><div class="headBtns"><button class="rpbtn" data-a="close">Fermer</button></div></div>
    <ul class="shares">${f.parts.map(x=>`<li><span>${esc(x.name)}${x.boss?" <i>directeur</i>":""}</span><b>${pct(x.pct)}</b><em style="width:${Math.max(1,x.pct)}%"></em></li>`).join("")}</ul>
    ${f.actes.length?`<ul class="carnet">${f.actes.map(x=>`<li><div><b>${esc(x.label)}, signé le ${day(x.at)}</b><p>${x.clauses.map(esc).join("<br>")}</p></div></li>`).join("")}</ul>`:`<p class="note big">Aucun contrat signé pour l'instant.</p>`}`,"staffCard");
  $("card").querySelector('[data-a="close"]').onclick=closeModal;
}
/* ===== ambiance, histoire en cours et mémoire de l'univers (server/univers.js) ===== */
async function openLife(){
  let v=null; try{ v=await (await fetch("/api/univers?game="+encodeURIComponent(S.mem||""),{cache:"no-store"})).json(); }catch(e){}
  if(!v||!v.choix) return toast("Le programme DTK ne répond pas.","bad");
  const say={calme:"Aucune histoire ne commence d'elle-même.",vivante:"De temps en temps, quelqu'un a quelque chose sur le cœur.",explosive:"Souvent, et la zone grise s'invite : chantage, enveloppe, fronde."};
  const post=async(what,b)=>{ await fetch("/api/univers/"+what,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.assign({game:S.mem||""},b))}).catch(()=>{}); openLife(); };
  openModal(`<div class="panHead"><div><h2>Vie de la maison</h2><p>Tout ce que tu inventes en parlant existe ici, et l'équipe s'en souvient. ${v.reputation?`Dans les couloirs, tu es <b>${esc(v.reputation)}</b>.`:""}</p></div><div class="headBtns"><button class="rpbtn" data-a="world">Découvrir le monde</button><button class="rpbtn" data-a="past">${v.patron?"Relire ton histoire":"Raconter ton histoire"}</button><button class="rpbtn" data-a="close">Fermer</button></div></div>
    <div class="moods" role="group" aria-label="Ambiance">${v.choix.map(c=>`<button class="rpbtn" data-mood="${esc(c.id)}" aria-pressed="${c.id===v.ambiance}">${esc(c.name)}</button>`).join("")}<span>${say[v.ambiance]||""}</span></div>
    ${v.histoire?`<div class="story"><div><b>En ce moment : ${esc(v.histoire.titre)}</b><p>${esc(v.histoire.ou)}</p></div><button class="rpbtn" data-a="cut">Couper cette histoire</button></div>`:""}
    ${v.faits.length?`<ul class="carnet">${v.faits.map(f=>`<li><div><b>${new Date(f.at).toLocaleDateString("fr-CH",{day:"2-digit",month:"2-digit"})}${f.secret?", entre vous":""}</b><p>${esc(f.text)}</p></div><button class="rpbtn" data-del="${esc(f.id)}">Retirer</button></li>`).join("")}</ul>`:`<p class="note big">Rien encore. Invente un lieu, une tradition, une rumeur : elle apparaîtra ici.</p>`}`,"staffCard");
  $("card").querySelector('[data-a="close"]').onclick=closeModal;
  $("card").querySelector('[data-a="past"]').onclick=()=>openPast(v.patron,post);
  $("card").querySelector('[data-a="world"]').onclick=()=>openWorld(v);
  const c=$("card").querySelector('[data-a="cut"]'); if(c) c.onclick=()=>post("couper");
  $("card").querySelectorAll("[data-mood]").forEach(b=>b.onclick=()=>post("ambiance",{id:b.dataset.mood}));
  $("card").querySelectorAll("[data-del]").forEach(b=>b.onclick=()=>post("retirer",{id:b.dataset.del}));
}
// Le décor commun, sans les secrets de l'équipe : ceux-là se découvrent en parlant.
function openWorld(v){
  const send=async(what,b)=>{ try{ return await (await fetch("/api/univers/"+what,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(Object.assign({game:S.mem||""},b))})).json(); }catch(e){ return null; } };
  openModal(`<div class="panHead"><div><h2>Le monde autour de toi</h2><p>${v.monde?"Ton équipe connaît ces gens et ces lieux. Chacun a aussi sa vie et ses secrets, que tu découvriras en gagnant sa confiance.":"Ce monde est coupé : seul existe ce que tu inventes."}</p></div><div class="headBtns"><button class="rpbtn" data-a="load">Charger un univers</button><button class="rpbtn" data-a="on">${v.monde?"Couper ce monde":"Utiliser ce monde"}</button><button class="rpbtn" data-a="back">Retour</button></div></div>
    <input type="file" accept=".json,application/json" hidden>
    ${v.monde?`<ul class="carnet">${v.autour.map(g=>g.l.map(e=>`<li><div><b>${esc(g.nom)} · ${esc(e.t)}</b><p>${esc(e.d)}</p></div></li>`).join("")).join("")}</ul>`:""}`,"staffCard");
  const q=a=>$("card").querySelector(a), file=q("input[type=file]");
  q('[data-a="back"]').onclick=openLife;
  q('[data-a="on"]').onclick=async()=>{ await send("monde",{on:!v.monde}); openLife(); };
  q('[data-a="load"]').onclick=()=>file.click();
  file.onchange=async()=>{
    let u=null; try{ u=JSON.parse(await file.files[0].text()); }catch(e){}
    const r=u&&await send("charger",{univers:u});
    if(!r||!r.ok) return toast("Ce fichier n'est pas un univers DTK.","bad");
    toast(`Univers chargé : ${r.faits} éléments et ${r.histoires} histoires ajoutés.`,"ok"); openLife();
  };
}
function openPast(text,post){
  openModal(`<div class="panHead"><div><h2>Ton histoire</h2><p>Qui es-tu, d'où viens-tu, comment as-tu réussi ? Toute l'équipe le saura et t'en parlera avec naturel. Ta fortune reste à part de la caisse de l'entreprise.</p></div><div class="headBtns"><button class="rpbtn" data-a="back">Retour</button><button class="rpbtn go" data-a="ok">Enregistrer</button></div></div>
    <textarea class="past" maxlength="1500" aria-label="Ton histoire" placeholder="Je suis parti de rien…"></textarea>`,"staffCard");
  const t=$("card").querySelector("textarea"); t.value=text||""; t.focus();
  $("card").querySelector('[data-a="back"]').onclick=openLife;
  $("card").querySelector('[data-a="ok"]').onclick=()=>{ post("patron",{texte:t.value}); toast("Ton équipe connaît maintenant ton histoire.","ok"); };
}
// Un rappel échu : elle le dit de vive voix, même si elle avait quitté la pièce.
setInterval(async()=>{
  if(!S.id||rpBusy||rpThinking||rpStarting||rpMoves||window.DTK_TTS.speaking()) return;
  try{ const j=await (await fetch("/api/carnet/due",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({game:S.mem||""})})).json(); if(j.item) rpProDeliver("Rappel qu'il t'avait demandé : "+j.item.text,true); }catch(e){}
},15000);

/* ===== scènes RP (serveur auto-hébergé + API Claude) ===== */
let rpFull=false;   // toute la conversation à l'écran, ou seulement le dernier échange
let rpChar=null, rpMsgs=[], rpOpen=false, rpThinking=false;
let rpHere=null;      // qui est dans la pièce pendant une réunion (null : l'équipe choisie)
let rpMoves=null;     // entrées et sorties décidées par le dernier échange, jouées une fois la réplique dite
const rpGone=new Set();   // priés de sortir : ils ne reprennent pas la parole d'eux-mêmes
let rpListening=false, rpHands=false, rpBusy=false, rpStarting=false;
let rpLost=null, rpTurn=null, rpSlow=null;   // enregistrement pas encore transcrit ; délais de l'échange en cours ; attente qui se prolonge
// Secrétaire proactive : elle te prévient d'elle-même à partir de tes VRAIES données KSP.
let _proInit=false, _proLast=0, _proFundsLow=false, _proQuest={}, _proSciMk=0, _proRep=0, _proNews=[];
// La conversation vit DANS l'HUD (panneau #secBox), jamais dans une modale qui cache le reste.
function rpHost(){ return $("secBox"); }
function rpCollapse(){ rpOpen=rpFull=false; try{ rpStopListen(); }catch(e){} rpHands=false; renderSec(); }
function esc(s){ return String(s||"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c])); }
function rpDisplayName(c){ return (c.id==="noemie" && S.secretary && S.secretary.name) ? S.secretary.name : c.n; }
function rpDisplayRole(c){ if(c.id==="noemie" && S.secretary){ return S.secretary.gender==="h"?"Secrétaire personnel du directeur":"Secrétaire personnelle du directeur"; } return c.r; }
function secName(){ return (S.secretary&&S.secretary.name)||"Noémie Carron"; }
function rpKey(id){ return "dtk_rp:"+((S&&S.mem)||"")+":"+id; }
// Les pannes d'anciennes versions étaient rangées dans la conversation, avec les phrases inventées par le micro.
function rpClean(a){
  const out=[];
  a.forEach(m=>{
    if(m.role==="assistant" && /^\((RP indisponible|La conversation fonctionne via)/.test(m.content||"")){ const p=out[out.length-1]; if(p&&p.role==="user"&&sttJunk(p.content)) out.pop(); }
    else out.push(m);
  });
  return out;
}
let rpError="";   // panne en cours : affichée avec « Réessayer », jamais enregistrée
// Un geste entre *astérisques* se lit dans la même ligne que la parole ; jamais de ligne vide.
function rpText(s){ return esc(String(s||"").trim().replace(/(\*[^*\n]+\*)[ \t]*\n+\s*/g,"$1 ").replace(/\n\s*\n+/g,"\n")).replace(/\*([^*\n]+)\*/g,"<em>$1</em>"); }
function rpLoad(id){ rpError=""; rpLost=null; try{ const r=localStorage.getItem(rpKey(id)); if(r){ const a=JSON.parse(r); if(Array.isArray(a)) return rpClean(a); } }catch(e){} return []; }
function rpSaveMsgs(id){ try{ localStorage.setItem(rpKey(id), JSON.stringify(rpMsgs.slice(-60))); }catch(e){} }
// Accueil scripté (repli hors-ligne) : la secrétaire t'accueille et rappelle le lien KSP.
function rpSeedWelcome(){
  try{
    const co=(S&&S.company)||"DTK Enterprise";
    const key=rpKey("noemie");
    try{ const ex=localStorage.getItem(key); if(ex){ const a=JSON.parse(ex); if(Array.isArray(a)&&a.length) return; } }catch(e){}
    const sec=(S&&S.secretary&&S.secretary.name)||"Noémie Carron";
    const first=sec.split(/\s+/)[0]||"Noémie";
    const dir=(S&&S.director)||"Esteban";
    const msg="*"+first+" vient à votre rencontre, un dossier sous le bras, et se présente.* Bienvenue à la tête de "+co+", "+dir+". Je suis "+sec+", votre secrétaire — c'est moi qui vous accompagne au quotidien. Ce bureau est en liaison directe avec le centre spatial : les fonds, la science, la réputation et la flotte que vous voyez ici sont ceux de l'entreprise, à l'instant. Dites-moi quand vous voulez préparer un lancement, faire le point, ou comprendre une mission.";
    localStorage.setItem(key, JSON.stringify([{role:"assistant",content:msg}]));
  }catch(e){}
}
// Accueil naturel : la secrétaire t'accueille elle-même, te salue par ton nom (ou te le demande).
async function rpGreetOpening(){
  try{
    if(!rpChar || rpChar.id!=="noemie") return;
    if(rpMsgs.length>1 || (rpMsgs.length===1 && rpMsgs[0].role!=="assistant")) return;
    const dir=((S&&S.director)||"").trim();
    const known = dir && !/^(v|vous|directeur|director|patron)$/i.test(dir);
    const instr="[PREMIÈRE ARRIVÉE] Le directeur entre dans l'entreprise pour la première fois. Accueille-le TOI-MÊME, de façon chaleureuse et NATURELLE, en 1 à 2 phrases. "
      + (known ? ("Salue-le par son nom (« "+dir+" »), présente-toi d'une touche, et propose ton aide pour démarrer.")
               : ("Présente-toi brièvement, puis demande-lui poliment comment tu dois l'appeler."));
    const payload=rpPayload([{role:"user",content:instr}],"noemie");
    const r=await fetch('/api/rp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const j=await r.json().catch(()=>null);
    if(r && r.ok && j && j.reply && rpChar && rpChar.id==="noemie" && !rpMsgs.some(m=>m.role==="user")){
      rpThinking=false; rpMsgs=[{role:"assistant",content:j.reply}]; rpSaveMsgs("noemie");
      if(rpOpen && rpChar && rpChar.id==="noemie") rpView();
      // Mode vocal automatique : elle parle, puis se met à t'écouter toute seule (mains libres).
      const autoListen=()=>{ if(rpOpen && rpHands && rpChar) rpStartListen(); };
      rpSay(j.reply, "secretary", autoListen);
    }
  }catch(e){}
}
// « Oublier » efface pour de bon : on demande d'abord, puis la personne se représente et l'écoute reprend.
function rpAskForget(){
  const foot=rpHost().querySelector(".rpfoot"), who=rpDisplayName(rpChar).split(/\s+/)[0]; if(!foot) return;
  foot.innerHTML=`<span class="rpask">Effacer toute la conversation avec ${esc(who)} ?</span><button class="hm-text" data-a="keep">Garder</button><button class="hm-text bad" data-a="erase">Effacer</button>`;
  foot.querySelector('[data-a="keep"]').onclick=()=>{ rpView(); };
  foot.querySelector('[data-a="erase"]').onclick=rpForget;
  foot.querySelector('[data-a="keep"]').focus();
}
async function rpForget(){
  const id=rpChar.id;
  rpStopListen(); try{ window.DTK_TTS.stop(); }catch(e){}
  rpMsgs=[]; rpFull=false; rpError=""; rpSaveMsgs(id); rpThinking=true; rpView();
  try{ await fetch('/api/rp/forget',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company:S.mem||'',character:id})}); }catch(e){}
  toast("Conversation effacée","ok");
  if(!rpChar || rpChar.id!==id){ rpThinking=false; return; }
  if(id==="reunion"){ rpThinking=false; return rpView(); }
  if(id!=="noemie"){ rpThinking=false; return rpIntro(); }
  await rpGreetOpening(); rpThinking=false;
  if(!rpChar || rpChar.id!==id) return;
  if(!rpMsgs.length){ rpSeedWelcome(); rpMsgs=rpLoad(id); if(rpOpen) rpStartListen(); }   // l'IA ne répond pas : mot d'accueil écrit d'avance
  if(rpOpen) rpView();
}
// Accueil AUTOMATIQUE à chaque arrivée : la secrétaire s'ouvre et vient t'accueillir, sans clic.
// Plus besoin de cliquer « Parler » : elle est déjà là, ouverte, prête. Au premier geste, tu parles direct.
function rpAutoOpen(){
  try{
    hrInit(); S.hr.recruits.filter(r=>r.domaine).forEach(r=>{ if(!r.boss)r.boss="esteban"; syncStaff(r.id,Object.assign({},r,{status:staffStatus(r.id)})).catch(error=>console.warn("Fiche RH non synchronisée :",error.message)); });   // reprise : chaque recrue conserve un responsable valide
    rpChar={id:"noemie",n:(S&&S.secretary&&S.secretary.name)||"Noémie Carron",r:"Direction du secrétariat"};
    rpMsgs=rpLoad("noemie");
    rpOpen=true; rpView();
    rpSyncFromServer("noemie");
    if(!localStorage.getItem("dtk_greeted:"+S.mem) && rpMsgs.length<=1){
      localStorage.setItem("dtk_greeted:"+S.mem,"1");
      rpGreetOpening();   // première fois : accueil vivant généré, parlé, puis écoute auto
    } else if(window.DTK_STATUS && window.DTK_STATUS.openai) kickVoiceOnce();   // le clic sur l'accueil suffit : on peut parler tout de suite
  }catch(e){}
}
function rpGreetSoon(){ setTimeout(()=>{ try{ rpAutoOpen(); }catch(e){} }, 500); }
async function rpSyncFromServer(id){
  try{
    const r=await fetch('/api/rp/history?company='+encodeURIComponent(S.mem||'')+'&character='+encodeURIComponent(id));
    if(!r.ok) return;
    const j=await r.json();
    const msgs=rpClean((j&&j.messages)||[]);
    if(msgs.length>rpMsgs.length && rpChar && rpChar.id===id){
      rpMsgs=msgs; rpSaveMsgs(id); rpView();
    }
  }catch(e){}
}
// Micro (js/micro.js) : le navigateur enregistre, le serveur transcrit.
function rpVoiceOk(){ return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder); }
// Whisper invente souvent une phrase type sur un silence ("Merci d'avoir regardé cette vidéo",
// "Sous-titres...", etc.). On les filtre pour ne pas les envoyer comme un vrai message.
function sttJunk(t){
  var s=(t||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9 ]/g," ").replace(/\s+/g," ").trim();
  if(!s) return true;
  if(/merci d avoir regarde|sous titr|amara org|radio canada|thanks for watching|please subscribe|abonnez vous|like et abonne/.test(s)) return true;
  var exact=["merci","merci a tous","thank you","au revoir","a bientot","bye","sous titres"];
  return exact.indexOf(s)>-1;
}
function rpSyncMic(){
  const c=rpHost(); if(!c)return;
  const mic=c.querySelector('[data-a="mic"]'); if(mic){ mic.innerHTML = MIC+(rpBusy?"<span>"+(rpBusy==="lent"?"Connexion lente, je réessaie":"Je note")+"</span>" : rpListening?"<span>Je vous écoute</span>"+WAVE : "<span>Parler</span>"); mic.classList.toggle("rec",rpListening); }
}
function rpSetBusy(on){ clearTimeout(rpSlow); rpBusy=on; if(on) rpSlow=setTimeout(()=>{ if(rpBusy){ rpBusy="lent"; rpSyncMic(); } },3500); rpSyncMic(); }
function rpStopListen(){ rpListening=false; rpStarting=false; rpSetBusy(false); window.DTK_MICRO.close(); window.DTK_TTS.release(); }
// Ce que le micro raconte, qu'il écoute ou qu'on parle par-dessus la voix de l'équipe.
function rpEars(over){
  return {
    speech(){ if(over){ window.DTK_TTS.hold(); rpListening=true; rpSyncMic(); } },
    drone(){ window.DTK_TTS.release(); rpListening=false; rpSyncMic(); },   // un bruit continu, pas une voix
    closed(){ rpListening=false; rpSetBusy(true); },
    lost(){ rpListening=false; rpSetBusy(false); window.DTK_TTS.release(); toast("Le micro s'est déconnecté. Rebranche-le, puis clique sur Parler.","bad"); },
    result(r,t){
      rpSetBusy(false);
      const junk=!r.error&&sttJunk(r.text);
      if(over&&junk){ window.DTK_TTS.release(); if(over()) rpGuard(over); else rpStartListen(); return; }   // un bruit, pas une phrase : la réplique reprend où elle en était
      if(over){ window.DTK_TTS.stop(); window.DTK_BUREAU.speaking(null); rpSettle(true); }
      rpHeard(r,t);
    }
  };
}
function rpHeard(r,t){
  if(r.error){
    if(r.network){ rpLost=r.blob; rpError=r.error+" Ta phrase est gardée."; rpView(); } else toast(r.error,"bad"); if(rpHands&&rpChar) rpStartListen(); return;
  }
  if(sttJunk(r.text)){ toast("Je ne t'ai pas entendu, reparle un peu plus fort.","bad"); if(rpHands&&rpChar) rpStartListen(); return; }
  rpTurn=t||null; if(rpTurn) rpTurn.envoi=Date.now();
  const ta=$("rpin"); if(ta) ta.value=r.text; rpDoSend(r.text);
}
// « Réessayer » : la même phrase, sans la redire.
async function rpResend(){
  const b=rpLost; if(!b||rpBusy) return;
  rpStopListen(); rpError=""; rpView(); rpSetBusy(true);
  const r=await window.DTK_MICRO.transcribe(b); if(rpLost!==b) return;
  rpSetBusy(false); rpLost=null; rpHeard(r);
}
async function rpStartListen(manual){
  if(window.DTK_STATUS && !window.DTK_STATUS.openai){ if(manual) toast("Pour parler au micro, ajoute ta clé OpenAI dans Réglages. Tu peux déjà lui écrire.","bad"); return; }
  if(!rpVoiceOk()||!rpChar||rpListening||rpBusy||rpStarting) return;
  rpSettle(true);
  rpStarting=true;   // bloque toute double-entrée pendant l'ouverture du micro
  window.DTK_TTS.stop();   // si elle parle, on la coupe quand tu prends la parole
  try{ await window.DTK_MICRO.open(); }
  catch(e){ rpStarting=false; window.DTK_RAPPORT.error("micro : "+e.name+" "+e.message); toast(e.name==="NotAllowedError"?"Micro refusé. Autorise le micro pour DTK, puis clique sur Parler.":"Le micro ne s'ouvre pas. Vérifie qu'il est branché et qu'aucun autre programme ne le bloque.","bad"); rpSyncMic(); return; }
  if(!rpStarting){ window.DTK_MICRO.close(); return; }   // on a fermé la conversation entre-temps
  rpStarting=false; rpListening=true; rpSyncMic();
  try{ window.DTK_MICRO.listen(rpEars()); }
  catch(e){ window.DTK_RAPPORT.error("enregistrement : "+e.message); toast("Le micro n'a pas pu enregistrer.","bad"); rpStopListen(); }
}
// Pendant que l'équipe parle : on peut lui couper la parole en parlant. playing() dit si la réplique dure encore.
const rpCutOn=()=>{ try{ return localStorage.getItem("dtk_couper")!=="0"; }catch(e){ return true; } };
function rpGuard(playing){
  if(!rpHands||rpListening||rpBusy||!window.DTK_MICRO.ready()) return;
  if(!rpCutOn()) return window.DTK_MICRO.close();
  try{ window.DTK_MICRO.guard(rpEars(playing)); }catch(e){}
}
// Une réplique à voix haute, interruptible ; done() si elle est allée au bout.
const rpGender=role=>role==="secretary"&&S.secretary?S.secretary.gender:undefined;
function rpSay(text,role,done){
  let on=true;
  if(!rpListening&&!rpBusy) window.DTK_MICRO.stop();
  window.DTK_TTS.speak(text,role,()=>{ on=false; if(rpListening||rpBusy) return; done(); },()=>{ rpTimes(); rpGuard(()=>on); },rpGender(role));
}
// Où part le temps entre la fin de sa phrase et la voix : seulement des durées, pour le rapport.
function rpTimes(){
  const t=rpTurn; rpTurn=null; if(!t||!t.reponse) return;
  const now=Date.now();
  fetch("/api/rapport/page",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({delais:{ecoute:t.ecoute,texte:t.texte,reponse:t.reponse-t.envoi,voix:now-t.reponse,total:now-t.parole}})}).catch(()=>{});
}
async function rpDoSend(txt){
  txt=(txt||"").trim(); if(!txt)return;
  window.DTK_MICRO.stop(); window.DTK_TTS.stop(); rpListening=false; rpLost=null; rpSetBusy(false); rpSettle(true);
  if(rpChar.id==="vide") return rpCall(txt);
  rpError=""; rpMsgs.push(rpTag({role:"user",content:txt})); rpThinking=true; rpView();
  const btn=rpHost()&&rpHost().querySelector('[data-a="send"]'); if(btn){ btn.textContent="…"; btn.disabled=true; }
  let spoke=false;
  try{
    const payload=rpPayload(rpMsgs);
    const who=rpChar.id;
    const r=await fetch('/api/rp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const j=await r.json();
    rpThinking=false; if(rpTurn) rpTurn.reponse=Date.now();
    if(r.ok && j && j.reply){
      if(!rpChar || rpChar.id!==who) return;   // on est passé à quelqu'un d'autre entre-temps : la réponse est gardée côté serveur
      // Le serveur peut router une demande adressée à Noémie vers le spécialiste compétent.
      const speaker=j.character||who;
      if(who==="noemie" && speaker!==who && speaker!=="reunion"){ rpChar=rpOne(speaker); rpMsgs=rpLoad(speaker); rpMsgs.push(rpTag({role:"user",content:txt})); rpHere=null; }
      const msg=rpTag({role:"assistant",content:j.reply}); rpMsgs.push(msg); rpSaveMsgs(rpChar.id); rpView();
      if(j.actions && j.actions.length) rpDoActions(j.actions);
      if(window.DTK_MOD) window.DTK_MOD.refresh();   // une proposition KSP a pu être faite, validée ou annulée
      spoke=true;
      const rearm=()=>{ if(rpHands&&rpChar)rpStartListen(); };
      const mv=j.moves||{}, mine=rpMoves=(mv.out||[]).length||(mv.in||[]).length?{out:mv.out||[],in:mv.in||[],said:txt,reply:j.reply}:null;
      const then=()=>{ if(mine) mine.reply=msg.content; if(!mine) rearm(); else if(rpMoves===mine) setTimeout(()=>{ if(rpMoves===mine) rpSettle(false); },window.DTK_TTS&&window.DTK_TTS.enabled()?150:1800); };   // sans voix, le temps de lire
      if(who==="reunion") rpSpeakTeam(j.reply,then,rpFollow(msg,j.next));
      else rpSay(j.reply, rpChar.id==="noemie"?"secretary":rpChar.id, then);
      return;
    }
    else { rpError="Pas de réponse : "+String((j&&j.error)||"erreur inconnue").replace(/\.$/,"")+"."; }
  }catch(e){ rpThinking=false; rpError="Le programme DTK ne répond pas. Relance DTK si ça dure."; }
  rpThinking=false; rpSaveMsgs(rpChar.id); rpView();
  if(!spoke && rpHands && rpChar) rpStartListen();
}
// ===== Réunion : plusieurs membres de l'équipe à la fois, Noémie comprise =====
function rpTeam(){
  if(rpHere) return rpHere.map(id=>seedById(id)).filter(Boolean).map(p=>({id:p.id,n:rpDisplayName({id:p.id,n:p.name}),r:p.role}));
  const act=rosterStaff(), chosen=(Array.isArray(S.team)?S.team:[]).filter(id=>id!=="noemie"&&act.some(p=>p.id===id));
  const ids=(chosen.length?chosen:act.filter(p=>p.id!=="noemie").map(p=>p.id)).slice(0,3);
  return ["noemie"].concat(ids).map(id=>act.find(p=>p.id===id)).filter(Boolean).map(p=>({id:p.id,n:rpDisplayName({id:p.id,n:p.name}),r:p.role}));
}
const rpTag=m=>rpChar.id==="reunion"?Object.assign(m,{who:rpPeople()}):m;   // en réunion, on garde qui était là pour l'entendre
// Les suivants répondent chacun à leur tour, avec leur propre IA, pendant que le premier parle encore.
// Rend une file que rpSpeakTeam vide ; elle s'arrête si le directeur reprend la parole.
function rpFollow(msg,next){
  const q={lines:[],open:!!(next&&next.length),wake:null}, msgs=rpMsgs, ring=()=>{ const w=q.wake; q.wake=null; if(w) w(); };
  (async()=>{
    for(let rest=next||[];rest.length;rest=rest.slice(1)){
      let j=null; try{ const r=await fetch('/api/rp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.assign(rpPayload(msgs.slice()),{suite:rest}))}); if(r.ok) j=await r.json(); }catch(e){}
      if(rpMsgs!==msgs||msgs[msgs.length-1]!==msg||!rpChar||rpChar.id!=="reunion"||rpListening||rpBusy) break;
      if(j&&j.reply){ msg.content+="\n"+j.reply; q.lines=q.lines.concat(rpLines(j.reply)); rpSaveMsgs("reunion"); rpView(); if(j.actions&&j.actions.length) rpDoActions(j.actions); if(window.DTK_MOD) window.DTK_MOD.refresh(); }
      ring();
    }
    q.open=false; ring();
  })();
  return q;
}
const rpPeople=()=>!rpChar||rpChar.id==="vide"?[]:rpChar.id==="reunion"?rpTeam().map(p=>p.id):[rpChar.id];
function rpPayload(messages,id){
  const p={ character:id||rpChar.id, messages, director:S.director, company:S.company, game:S.mem, colleagues:rosterActive().map(x=>x.id), cap:hrCap() };
  if(p.character==="reunion") p.people=rpPeople();
  if(S.secretary){ p.secretaryName=S.secretary.name; p.secretaryGender=S.secretary.gender; }
  return p;
}
const rpOne=id=>{ const p=seedById(id); return {id,n:id==="noemie"?secName():p.name,r:p.role}; };
// ===== Entrées et sorties : la pièce, la conversation et le dessin changent ensemble =====
// quick : le directeur a déjà repris la parole, on applique sans faire parler l'arrivant.
function rpSettle(quick){
  const m=rpMoves; rpMoves=null; if(!m||!rpChar) return;
  const from=rpChar.id, now=rpPeople(), stay=now.filter(id=>!m.out.includes(id)), come=m.in.filter(id=>!now.includes(id)&&seedById(id)&&staffStatus(id)==="active").slice(0,4-stay.length), next=stay.concat(come);
  m.out.forEach(id=>rpGone.add(id)); next.forEach(id=>rpGone.delete(id));
  const told={role:"user",content:m.said}, lines=from==="reunion"?rpLines(m.reply):[{id:from,n:first(rpDisplayName(rpChar)),t:m.reply.replace(/\s*\n+\s*/g," ")}];
  if(!next.length){ rpChar={id:"vide",n:"",r:""}; rpMsgs=[]; rpHere=null; }
  else if(next.length===1){
    rpChar=rpOne(next[0]); rpHere=null; rpMsgs=rpLoad(next[0]);
    if(stay.length&&m.said){ const mine=lines.filter(l=>l.id===next[0]).map(l=>l.t).join(" "); rpMsgs.push(told,{role:"assistant",content:mine||"*reste dans le bureau avec vous.*"}); rpSaveMsgs(next[0]); }   // l'échange d'avant le suit en tête-à-tête
  } else {
    rpHere=next;
    if(from!=="reunion"){ rpChar={id:"reunion",n:"Réunion",r:""}; rpMsgs=rpLoad("reunion"); if(m.reply) rpMsgs.push(Object.assign(told,{who:[from]}),{role:"assistant",content:lines.map(l=>l.n+" : "+l.t).join("\n"),who:[from]}); rpSaveMsgs("reunion"); }
  }
  visitorsOut();
  rpThinking=false; rpError=""; window.DTK_BUREAU.speaking(null); rpView();
  if(quick) return;
  if(come.length) return rpArrive(come,m.said);
  if(rpHands) rpStartListen();
}
// Celui qui arrive dit un mot, à sa propre voix.
async function rpArrive(ids,said){
  const here=rpChar, names=ids.map(id=>first(rpDisplayName(rpOne(id)))).join(" et "), many=ids.length>1, msgs=rpMsgs;
  const rearm=()=>{ if(rpOpen&&rpHands&&rpChar===here) rpStartListen(); };
  rpThinking=true; rpView();
  try{
    const r=await fetch('/api/rp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.assign(rpPayload(rpMsgs.concat({role:"user",content:"[ARRIVÉE] "+names+(many?" viennent":" vient")+" d'entrer dans le bureau, à la demande du directeur, qui a dit : « "+said.slice(0,400)+" ». Seul"+(many?"s ":" ")+names+(many?" parlent":" parle")+". Raconte d'abord l'entrée dans la mise en scène. Si le directeur a dit pourquoi, réponds directement à ce sujet ; sinon, une phrase courte pour saluer et demander ce qu'il attend."})),{suite:ids}))});
    const j=await r.json().catch(()=>null);
    if(rpChar!==here||rpMsgs!==msgs) return;
    rpThinking=false;
    if(r.ok&&j&&j.reply){
      const msg=rpTag({role:"assistant",content:j.reply}); rpMsgs.push(msg); rpSaveMsgs(here.id); rpView();
      if(here.id==="reunion") rpSpeakTeam(j.reply,rearm,rpFollow(msg,j.next)); else rpSay(j.reply,here.id==="noemie"?"secretary":here.id,rearm);
      return;
    }
  }catch(e){}
  if(rpChar===here){ rpThinking=false; rpView(); rearm(); }
}
// Bureau vide : on appelle quelqu'un par son prénom.
async function rpCall(txt){
  rpThinking=true; rpView();
  let ids=[]; try{ ids=((await (await fetch('/api/rp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(rpPayload([{role:"user",content:txt}]))})).json()).moves||{}).in||[]; }catch(e){}
  if(!rpChar||rpChar.id!=="vide") return;
  rpThinking=false; rpView();
  if(!ids.length){ toast("Il n'y a personne ici. Appelle quelqu'un par son prénom."); if(rpHands) rpStartListen(); return; }
  rpMoves={out:[],in:ids,said:txt,reply:""}; rpSettle(false);
}
const first=n=>String(n||"").split(/\s+/)[0];
// « Prénom : texte », une réplique par ligne (server/meeting.js garantit ce format).
function rpLines(text){
  const all=rosterAll().map(p=>({id:p.id,n:rpDisplayName({id:p.id,n:p.name})})), team=rpTeam().concat(all);   // un collègue parti garde son nom dans l'historique
  return String(text||"").split(/\n+/).map(l=>{ const m=l.match(/^([^:]{1,40}?) : (.+)$/); if(!m) return {n:"",t:l}; const p=team.find(x=>first(x.n)===m[1]); return {id:p&&p.id,n:m[1],t:m[2]}; }).filter(l=>l.t.trim());
}
// more : la file de rpFollow, qui se remplit pendant que les premiers parlent.
function rpSpeakTeam(reply,done,more){
  const lines=rpLines(reply), role=x=>x.id==="noemie"?"secretary":(x.id||"secretary"); let i=0;
  const pull=()=>{ if(more) lines.push(...more.lines.splice(0)); };
  (function next(){
    pull();
    if(!lines[i]&&more&&more.open&&rpChar&&rpChar.id==="reunion"&&!rpListening){ window.DTK_BUREAU.speaking(null); more.wake=next; return; }   // le suivant réfléchit encore
    const past=lines[i-1], l=lines[i++];
    if(past && past.id && rpMoves && rpMoves.out.includes(past.id) && !lines.slice(i-1).some(x=>x.id===past.id) && rpChar && rpChar.id==="reunion" && !rpListening) window.DTK_BUREAU.leave(past.id);   // il a dit son mot : il sort
    if(!l || !rpChar || rpChar.id!=="reunion" || rpListening){ window.DTK_BUREAU.speaking(null); if(!l) done(); return; }   // il a pris la parole : on se tait
    if(!window.DTK_TTS || !window.DTK_TTS.enabled()) return next();
    window.DTK_BUREAU.speaking(l.id);
    const ahead=()=>{ pull(); if(lines[i]) window.DTK_TTS.prepare(lines[i].t, role(lines[i]), rpGender(role(lines[i]))); else if(more&&more.open) more.wake=ahead; };   // la suivante se prépare pendant celle-ci
    rpSay(l.t, role(l), ()=>{ if(more&&more.wake===ahead) more.wake=null; pull(); lines[i]?setTimeout(next,250):next(); });   // une respiration avant que l'autre prenne la parole
    ahead();
  })();
}
function rpMeet(){
  rpHere=null;
  if(rpTeam().length<2){ toast("Il faut au moins un autre collègue en poste : Menu, Personnel.","bad"); return; }
  rpSwitch({id:"reunion",n:"Réunion",r:""});
}
function rpSwitch(c){
  rpStopListen(); try{ window.DTK_TTS.stop(); }catch(e){}
  rpMoves=null; if(c.id!=="reunion") rpHere=null;
  rpThinking=false; rpChar=c; visitorsOut(); rpPeople().forEach(id=>rpGone.delete(id)); rpMsgs=rpLoad(c.id); rpView(); rpSyncFromServer(c.id);
  if(!rpMsgs.length && c.id!=="reunion" && c.id!=="noemie") return rpIntro();
  setTimeout(()=>{ if(rpOpen && rpChar===c && !rpThinking) rpStartListen(); },300);   // mains libres : on enchaîne sans recliquer
}
function rpTalkTo(id){ if(id==="noemie") return rpSwitch({id:"noemie",n:secName(),r:"Direction du secrétariat"}); const p=rosterActive().find(x=>x.id===id); if(p) rpSwitch({id:p.id,n:p.name,r:p.role}); }
// Premier contact avec un personnage : il se présente lui-même (nom + rôle), à sa propre voix.
async function rpIntro(){
  try{
    if(!rpChar || rpMsgs.length) return;
    const instr="[PREMIER CONTACT] Le directeur ("+((S&&S.director)||"le directeur")+") vient te voir pour la première fois aujourd'hui. Présente-toi TOI-MÊME, brièvement et chaleureusement — ton nom et ton rôle dans l'entreprise — en 1 à 2 phrases.";
    const payload=rpPayload([{role:"user",content:instr}]);
    rpThinking=true; rpView();
    const r=await fetch('/api/rp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const j=await r.json().catch(()=>null);
    rpThinking=false;
    if(r && r.ok && j && j.reply && rpChar && !rpMsgs.length){
      rpMsgs=[{role:"assistant",content:j.reply}]; rpSaveMsgs(rpChar.id); rpView();
      const rearm=()=>{ if(rpOpen && rpHands && rpChar) rpStartListen(); };
      rpSay(j.reply, rpChar.id==="noemie"?"secretary":rpChar.id, rearm);
    } else rpView();
  }catch(e){ rpThinking=false; rpView(); }
}
// ===== Secrétaire PROACTIVE : prévient le directeur d'elle-même selon le réel KSP =====
function rpProSeed(d){
  const s=(d&&d.save)||{};
  (d&&d.quests||[]).forEach(q=>{ _proQuest[q.id]=true; });
  if(s.science!=null) _proSciMk=Math.floor(s.science/100);
  if(s.reputation!=null) _proRep=s.reputation;
  if(s.funds!=null) _proFundsLow = s.funds<12000;
  _proInit=true;
}
function rpProactive(d){
  try{
    if(!d || !d.save) return;
    if(window.DTK_KSP && !window.DTK_KSP.connected) return;
    if(!_proInit){ rpProSeed(d); return; }   // premier passage : on mémorise sans alerter
    const s=d.save, now=Date.now();
    const news=[];   // tout ce qui vient d'arriver : rien n'est laissé de côté
    // 1) Fonds bas (réarmé quand ça remonte)
    if(s.funds!=null){
      if(s.funds<12000 && !_proFundsLow){ _proFundsLow=true; news.push("Les caisses sont basses, "+usd(s.funds)+" — mieux vaut un contrat rentable avant de relancer."); }
      if(s.funds>=20000) _proFundsLow=false;
    }
    // 2) Nouvelle étape de la carrière, ou mission DTK. Les autres contrats du jeu changent sans cesse : pas d'annonce.
    const fresh=(d.quests||[]).filter(q=>q.state==="offered"&&(q.main||q.optional)&&!_proQuest[q.id]); fresh.forEach(q=>_proQuest[q.id]=true);
    if(fresh.length) news.push((fresh.length>1?fresh.length+" nouveaux contrats vous attendent":"Un nouveau contrat vous attend")+" au Centre de contrôle : "+fresh.slice(0,3).map(q=>"« "+q.title+" »"+(q.optional?", pour "+q.client.replace(/^(Une?|Des|Les?|L')/,m=>m.toLowerCase())+", facultatif":"")).join(", ")+(fresh.length>3?" et "+(fresh.length-3)+" autre"+(fresh.length>4?"s":""):"")+". Je vous détaille tout quand vous voulez.");
    // 3) Palier de science franchi
    if(s.science!=null){ const mk=Math.floor(s.science/100); if(mk>_proSciMk){ const crossed=mk*100; _proSciMk=mk; news.push("Vous dépassez "+crossed+" en science — de quoi financer de nouvelles recherches au bureau de R&D."); } }
    // 4) Réputation : palier de 50
    if(s.reputation!=null){ const before=Math.floor(_proRep/50), after=Math.floor(s.reputation/50); if(after>before) news.push("La réputation de l'entreprise passe un cap ("+Math.round(s.reputation)+") — de meilleurs contrats devraient s'ouvrir."); _proRep=s.reputation; }
    _proNews=_proNews.concat(news).slice(-6);
    if(!_proNews.length) return;
    // Pas plus d'une alerte / 45 s, et jamais par-dessus une conversation : la nouvelle attend son tour.
    if(now-_proLast < 45000 || rpBusy || rpStarting || rpThinking || rpMoves || window.DTK_TTS.speaking()) return;
    _proLast=now;
    const all=_proNews; _proNews=[]; rpProDeliver(all.join(" "));
  }catch(e){}
}
// plain : ce qui se dit tel quel si l'IA ne répond pas.
async function rpProDeliver(condition,aloud,plain){
  const wasListening = rpListening||window.DTK_TTS.speaking();
  window.DTK_TTS.stop();
  try{ if(rpListening) rpStopListen(); }catch(e){}
  let line=plain||condition;
  try{
    const payload=rpPayload([{role:"user",content:"[ALERTE PROACTIVE] Le directeur ne t'a rien demandé : préviens-le de vive voix, une phrase courte et naturelle par nouvelle, sans en oublier, avec les faits et les chiffres donnés, sans rien y ajouter : "+condition}],"noemie");
    const r=await fetch('/api/rp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const j=await r.json().catch(()=>null);
    if(r && r.ok && j && j.reply) line=j.reply;
  }catch(e){}
  // Ajoute la remarque à la conversation de la secrétaire (ou à son historique si fermée)
  if(rpChar && rpChar.id==="noemie"){ rpMsgs.push({role:"assistant",content:line}); rpSaveMsgs("noemie"); if(rpOpen) rpView(); }
  else { try{ const k=rpKey("noemie"); const ex=JSON.parse(localStorage.getItem(k)||"[]"); ex.push({role:"assistant",content:line}); localStorage.setItem(k, JSON.stringify(ex.slice(-60))); }catch(e){} }
  toast(secName().split(/\s+/)[0]+" : "+line.slice(0,70)+(line.length>70?"…":""),"ok");
  const resume=()=>{ if(wasListening && rpHands && rpChar) rpStartListen(); };
  const out=rpGone.has("noemie")&&!aloud;   // on lui a demandé de sortir : elle prévient par écrit
  if(!out && window.DTK_TTS.enabled()) rpSay(line, "secretary", resume); else resume();
}

// KSP vient de répondre à une action validée : elle le dit tout de suite. Si le directeur parle, elle attend ;
// au-delà, elle se tait : le résultat est à l'écran et dans son registre.
async function rpActed(a){
  if(!S.id) return;
  for(let i=0;rpBusy||rpStarting||rpThinking||rpMoves;i++){ if(i>40) return; await new Promise(r=>setTimeout(r,300)); }
  rpProDeliver("le directeur vient de valider « "+a.label+" ». Résultat : "+(a.said||a.result),false,a.said||a.result);   // said : le même résultat, avec les mots de l'équipe
}

// Actions RÉELLES décidées par la secrétaire (outils serveur) et exécutées ici sur l'HUD.
function rpDoActions(actions){
  (actions||[]).forEach(a=>{ let ok=true, result=""; try{
    const inp=a.input||{};
    if(a.name==="open_panel"){
      const p=inp.panel;
      if(["bureau","mission","fusees","reseau","finances","equipage"].includes(p)) window.DTK_BUREAU.open(p);
      else if(p==="personnel") openStaff();
      else if(p==="carnet") openCarnet();
      else if(p==="entreprise") openFirm();
      else if(p==="univers") openLife();
      else if(p==="aide") openAide();
      else if(p==="archives") openSaveMenu();
    }
    else if(a.name==="embauche"||a.name==="depart") hrApply(a.name==="depart"?"départ":"embauche",inp.fiche);
    else if(a.name==="visiteur") visitorIn(inp.fiche);
    else if(a.name==="journal"){ if(inp.texte){ logAdd("info",String(inp.texte).slice(0,400)); save(); renderLog(); } }
    else if(a.name==="montrer_simulation") window.DTK_BUREAU.simulation(inp.etudes);
    else if(a.name==="montrer_plan") window.DTK_BUREAU.showPlan(inp.id);
    else if(a.name==="souci"){ logAdd("warn",String(inp.texte)); save(); renderLog(); toast(inp.texte,"bad",9000); }   // la cause technique que l'employé dit autrement
    else if(a.name==="montrer_quetes")window.DTK_BUREAU.open("mission");
    else if(a.name==="lire_tableau_de_bord")window.DTK_BUREAU.open("bureau");
    else if(a.name==="set_voix"){ const on=!!inp.on; if(window.DTK_TTS) window.DTK_TTS.setEnabled(on); render(); toast("Voix "+(on?"activée":"coupée"),"ok"); }
    else if(a.name==="set_son"){ S.sfx=!!inp.on; save(); render(); toast("Son "+(S.sfx?"activé":"coupé"),"ok"); }
  }catch(e){ ok=false; result="L'écran n'a pas pu le faire."; }
  fetch("/api/actions/result",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:a.id,ok,result})}).catch(()=>{}); });
}
function rpPicker(){
  rpOpen=true; rpFull=false;
  const C=rpHost(); if(!C) return;
  const others=rosterActive(), chosen=new Set(rpTeam().map(p=>p.id));
  C.className="secBox talking picking";
  C.innerHTML=`<div class="rphead"><div><div class="rpname">Avec qui parler ?</div><div class="rprole">Une seule personne, ou coche jusqu'à trois collègues pour les réunir autour de toi.</div></div><div class="headBtns"><button class="rpbtn" data-a="meet">Réunir les personnes cochées</button><button class="rpbtn" data-a="min">Fermer</button></div></div>
    <div class="rppick">${others.map(p=>({id:p.id,n:p.name,r:p.role})).map(c=>`<div class="rppickItem"><button data-c="${esc(c.id)}"><span class="pic">${window.DTK_ART.portrait(c.id,c.id==="noemie"&&S.secretary&&S.secretary.gender==="h")}</span><span><span class="nm">${esc(rpDisplayName(c))}</span><span class="rl">${esc(rpDisplayRole(c))}</span></span></button>${c.id==="noemie"?"":`<label title="Inviter à la réunion"><input type="checkbox" value="${esc(c.id)}" ${chosen.has(c.id)?"checked":""}><span class="sr">Inviter ${esc(c.n)} à la réunion</span></label>`}</div>`).join("")}</div>`;
  C.querySelector('[data-a="min"]').onclick=()=>rpSwitch(rpChar||{id:"noemie",n:secName(),r:""});
  C.querySelectorAll("[data-c]").forEach(b=>b.onclick=()=>rpTalkTo(b.dataset.c));
  const boxes=[...C.querySelectorAll("input")], sync=()=>{ const n=boxes.filter(b=>b.checked).length; boxes.forEach(b=>b.disabled=!b.checked&&n>=3); C.querySelector('[data-a="meet"]').disabled=!n; };
  boxes.forEach(b=>b.onchange=sync); sync();
  C.querySelector('[data-a="meet"]').onclick=()=>{ S.team=boxes.filter(b=>b.checked).map(b=>b.value); save(); rpMeet(); };
}
function rpView(){
  if(rpVoiceOk()) rpHands=true;   // mode principal : conversation vocale mains libres
  rpOpen=true;
  const C=rpHost(); if(!C) return;
  const meet=rpChar.id==="reunion", empty=rpChar.id==="vide", draft=$("rpin")?$("rpin").value:"", writing=$("rpwrite")&&!$("rpwrite").hidden, focus=document.activeElement===$("rpin");
  const shown=rpMsgs[rpMsgs.length-1];
  C.className="secBox talking"+(rpFull?" full":shown&&shown.role!=="user"&&shown.content.length>420?" long":"");   // longue réponse : un peu plus petite, pour tenir en entier
  const voiceKey=!!(window.DTK_STATUS && window.DTK_STATUS.openai);   // sans clé OpenAI, on écrit : le champ passe devant le micro
  const dispName=rpDisplayName(rpChar), sec=first(secName());
  let from=0; if(!rpFull) for(let i=rpMsgs.length-1;i>=0;i--) if(rpMsgs[i].role==="user"||i===0){ from=i; break; }   // en bas d'écran : le dernier échange
  const bub=m=>m.role==="user" ? `<div class="rpbub me"><div class="rpbub-txt">${rpText(m.content)}</div></div>`
    : (meet?rpLines(m.content):[{n:"",t:m.content}]).map(l=>`<div class="rpbub them"><div class="rpbub-txt">${l.n?`<b>${esc(l.n)}</b> `:""}${rpText(l.t)}</div></div>`).join("");
  C.innerHTML=`<div class="rphead"><div class="rpname">${esc(empty?"Bureau":meet?"Réunion":first(dispName))}</div><div class="rprole">${esc(empty?"tu es seul":meet?"avec "+rpTeam().map(p=>first(p.n)).join(", "):rpDisplayRole(rpChar))}</div></div>
    <div id="rplog" class="rplog" aria-live="polite">${
      (rpMsgs.length?rpMsgs.slice(from).map(bub).join(""):(rpThinking?'':`<div class="rpempty">${empty?"Il n'y a plus personne ici. Appelle quelqu'un par son prénom.":meet?"Tout le monde est là. Pose ta question.":"La conversation commence. Parle, ou écris."}</div>`))
      + (rpThinking?`<div class="rpbub them"><div class="rpbub-txt rptyping"><span></span><span></span><span></span></div></div>`:'')
      + (rpError?`<div class="rperr" role="alert">${esc(rpError)} <button class="hm-text" data-a="retry">Réessayer</button></div>`:'')
    }</div>
    <div class="rpctl">
      <button class="rpbtn" data-a="meet">${empty?"Faire revenir "+esc(sec):meet?"Revenir à "+esc(sec)+" seul"+(S.secretary&&S.secretary.gender==="h"?"":"e"):"Réunir l'équipe"}</button>
      ${rpVoiceOk()?'<button class="rpmic'+(voiceKey?'':' quiet')+'" data-a="mic"></button>':'<span class="rprole">Micro indisponible dans ce navigateur</span>'}
    </div>
    <div class="rpwrite" id="rpwrite"${voiceKey&&!writing?" hidden":""}><textarea id="rpin" aria-label="Ton message" placeholder="Écris ici. Entrée pour envoyer, HRP: pour une remarque hors-jeu."></textarea><button class="rpbtn" data-a="send">Envoyer</button></div>
    <div class="rpfoot">
      <button class="rplink" data-a="writetoggle">Écrire</button>
      <button class="rplink" data-a="full" aria-expanded="${rpFull}">${rpFull?"Réduire":"Toute la conversation"}</button>
      <button class="rplink" data-a="back">${meet?"Changer les présents":"Changer de personne"}</button>
      ${rpFull&&rpChar.id==="noemie"?'<button class="rplink" data-a="rename">Renommer</button>':''}
      ${rpFull&&rpMsgs.length?'<button class="rplink" data-a="forget">Oublier</button>':''}
    </div>`;
  window.DTK_BUREAU.seats(rpPeople());
  const logEl=$("rplog"); if(logEl) logEl.scrollTop=rpFull?logEl.scrollHeight:0;
  const ta=$("rpin"); ta.value=rpThinking?"":draft; if(focus) ta.focus();
  ta.onkeydown=e=>{ if(e.key==="Enter"&&!e.shiftKey&&!e.isComposing){ e.preventDefault(); if(!rpThinking) rpDoSend(ta.value); } };
  const on=(a,f)=>{ const b=C.querySelector('[data-a="'+a+'"]'); if(b) b.onclick=f; };
  on("meet",()=>meet||empty?rpTalkTo("noemie"):rpMeet());
  on("full",()=>{ rpFull=!rpFull; rpView(); });
  on("rename",()=>{ secEditName=secName(); secEditGender=(S.secretary&&S.secretary.gender)||"f"; secEditing=true; rpCollapse(); });
  on("back",()=>{ rpStopListen(); rpHands=false; rpPicker(); });
  on("forget",rpAskForget);
  on("send",()=>{ if(!rpThinking) rpDoSend(ta.value); });
  on("retry",()=>{ if(rpLost) return rpResend(); const last=rpMsgs[rpMsgs.length-1]; if(last&&last.role==='user'){ rpMsgs.pop(); rpDoSend(last.content); } });
  on("writetoggle",()=>{ const w=$("rpwrite"); w.hidden=!w.hidden; if(!w.hidden) ta.focus(); });
  on("mic",()=>{ if(rpListening)rpStopListen(); else rpStartListen(true); });
  rpSyncMic();
}

/* ===== sauvegarde : transfert ===== */
function openSaveMenu(){
  const code = btoa(unescape(encodeURIComponent(JSON.stringify(S))));
  openModal(`<div class="tag" style="color:var(--gold)">Sauvegarde</div>
    <h2>Transférer ta partie</h2>
    <p>Ton profil (entreprise, directeur, secrétaire, équipe) est enregistré dans ce navigateur. Les données de jeu, elles, vivent dans ta partie KSP. Pour reprendre ton profil ailleurs : copie ce code et ajoute-le là-bas.</p>
    <textarea id="savecode" spellcheck="false" style="width:100%;height:84px;resize:vertical;background:var(--panel2);border:1px solid var(--line);border-radius:9px;color:var(--ink);font:12px/1.4 ui-monospace,Menlo,Consolas,monospace;padding:9px;margin-bottom:12px">${code}</textarea>
    <div class="choices">
      <button class="choice" data-a="copy">Copier le code</button>
      <button class="choice" data-a="restore">Ajouter la partie de ce code</button>
      <button class="choice" data-a="dl">Télécharger un fichier de sauvegarde</button>
    </div>
    <p style="margin:14px 0 0">Pour retrouver toutes tes parties sur un autre ordinateur, connecte GitHub sur l'écran d'accueil (« Changer de partie »).</p>
    <div class="choices" style="margin-top:9px"><button class="choice" data-a="cancel" style="color:var(--dim)">Fermer</button></div>`);
  $("card").querySelectorAll(".choice").forEach(b=>b.onclick=async()=>{
    const a=b.dataset.a, ta=$("savecode");
    if(a==="copy"){ try{ await navigator.clipboard.writeText(ta.value); b.textContent="Copié ✓"; }catch(e){ ta.focus(); ta.select(); b.textContent="Sélectionné — Ctrl/Cmd+C"; } return; }
    if(a==="dl"){ try{ const blob=new Blob([ta.value],{type:"text/plain"}); const u=URL.createObjectURL(blob); const link=document.createElement("a"); link.href=u; link.download="dtk-profil.txt"; document.body.appendChild(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(u),1000); b.textContent="Téléchargé ✓"; }catch(e){ b.textContent="Indisponible ici"; } return; }
    if(a==="restore"){ try{ const o=migrate(JSON.parse(decodeURIComponent(escape(atob(ta.value.trim()))))); if(o){ window.DTK_GAMES.create(o); location.reload(); } else b.textContent="Code invalide"; }catch(e){ b.textContent="Code illisible"; } return; }
    closeModal();
  });
}

/* ===== modales ===== */
function openModal(h,cls){ $("card").className="card"+(cls?" "+cls:""); $("card").innerHTML=h; $("modal").classList.add("on"); }
function closeModal(){ $("modal").classList.remove("on"); rpHands=false; try{ rpStopListen(); }catch(e){} }

/* ===== câblage ===== */
// Recharger la page coupe net voix, micro et réponses en cours : rien ne déborde sur la partie suivante.
const menuBtn=$("menuBtn"), tools=$("tools");
function closeTools(restore=true){
  if(!tools||!menuBtn)return;
  tools.classList.remove("open");
  menuBtn.setAttribute("aria-expanded","false");
  menuBtn.setAttribute("aria-label","Ouvrir le menu principal");
  if(restore) menuBtn.focus();
}
document.addEventListener("keydown",e=>{
  if(e.key==="Tab"&&!e.shiftKey&&document.activeElement===menuBtn&&tools&&tools.classList.contains("open")){
    const first=tools.querySelector("button:not([disabled])");
    if(first){e.preventDefault();first.focus();}
  }
},true);
if(menuBtn&&tools) menuBtn.addEventListener("keydown",e=>{
  if(e.key==="Tab"&&!e.shiftKey&&tools.classList.contains("open")){
    const first=tools.querySelector("button:not([disabled])");
    if(first){e.preventDefault();first.focus();}
  }
});
if(menuBtn&&tools) menuBtn.onclick=()=>{
  const open=!tools.classList.contains("open");
  tools.classList.toggle("open",open);
  menuBtn.setAttribute("aria-expanded",String(open));
  menuBtn.setAttribute("aria-label",open?"Fermer le menu principal":"Ouvrir le menu principal");
};
document.addEventListener("click",e=>{
  if(tools&&tools.classList.contains("open")&&!e.target.closest(".menu")) closeTools(false);
});
$("switch").onclick=()=>window.DTK_openSave("");
// Retour à l'accueil ; avec un nom, il ouvre directement le bureau de cette sauvegarde KSP.
window.DTK_openSave=name=>{ save(); try{ if(name) sessionStorage.setItem("dtk_open",name); }catch(e){} location.reload(); };
$("settings").onclick=()=>{ const on=rpListening; if(on) rpStopListen(); window.DTK_HOME.settings(()=>{ if(on&&rpOpen&&rpHands&&rpChar) rpStartListen(); }); };   // le micro se tait pendant l'écoute des voix
$("savemenu").onclick=openSaveMenu;
$("t-staff").onclick=openStaff;
$("t-rp").onclick=rpPicker;
$("t-aide").onclick=openAide;
$("t-carnet").onclick=openCarnet;
$("t-firm").onclick=openFirm;
$("t-life").onclick=openLife;
$("t-son").onclick=()=>{ S.sfx=!S.sfx; if(S.sfx)beep(660,.12,"sine"); save(); render(); };
$("t-recit").onclick=()=>{ const on=!window.DTK_TTS.told(); window.DTK_TTS.setTold(on); render(); toast(on?"Les gestes en italique sont racontés à voix basse.":"Les gestes en italique restent écrits.","ok"); };
$("t-couper").onclick=()=>{ const on=!rpCutOn(); try{ localStorage.setItem("dtk_couper",on?"1":"0"); }catch(e){} render(); toast(on?"Parle pendant qu'elle parle : elle s'arrête et t'écoute.":"Elle finit toujours sa phrase avant de t'écouter.","ok"); };
$("t-voix").onclick=()=>{ const on=!(window.DTK_TTS&&window.DTK_TTS.enabled()); if(window.DTK_TTS)window.DTK_TTS.setEnabled(on); if(on)beep(660,.1,"sine"); render(); if(on)toast("Voix activée","ok"); };
$("modal").onclick=e=>{ if(e.target===$("modal")) closeModal(); };
document.addEventListener('keydown',e=>{ if(e.key==='Escape'){ if($("modal").classList.contains("on")) closeModal(); else if(tools&&tools.classList.contains("open")) closeTools(); else if(rpFull){ rpFull=false; rpView(); } else if(window.DTK_BUREAU.close()){} else if(rpOpen) rpCollapse(); } });
// Mode vocal automatique : le navigateur bloque micro+son tant qu'il n'y a eu aucune action.
// Au tout premier geste, si l'accueil de la secrétaire est ouvert, on démarre l'écoute mains libres.
let _voiceKicked=false;
function kickVoiceOnce(){
  try{ if(window.DTK_TTS && window.DTK_TTS.unlock) window.DTK_TTS.unlock(); }catch(e){}  // débloque l'audio dès le 1er geste
  if(_voiceKicked) return;
  if(!(rpOpen && rpChar && rpChar.id==="noemie")) return;   // seulement pendant l'accueil auto
  _voiceKicked=true;
  if(!rpListening && !rpBusy && !rpStarting && rpHands && rpChar) rpStartListen();
}
document.addEventListener('pointerdown', kickVoiceOnce);
document.addEventListener('keydown', kickVoiceOnce);
let eggI=0;
const EGG=["DTK : viser haut, aller en orbite.","Ad astra — mais d'abord, la checklist.","Tout vient de ta vraie partie KSP.","Bounty approuve ce lanceur."];
$("logo").onclick=()=>{ toast(EGG[eggI%EGG.length],"ok"); eggI++; beep(720,.1,"sine"); };

/* ===== démarrage : l'écran d'accueil, puis la partie choisie ===== */
function enter(game){
  S=game; hrInit();
  const people=Object.keys(S.hr.status).map(id=>{ const p=seedById(id)||{id}; return {id,name:p.name,role:p.role,dept:p.dept,status:S.hr.status[id],firedOn:S.hr.firedOn[id]}; });
  if(window.DTK_KSP) window.DTK_KSP.reset();   // les chiffres affichés doivent être ceux de cette partie
  const ready=fetch("/api/game/enter",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({game:S.id,mem:S.mem,save:S.ksp||"",people})}).then(r=>r.ok,()=>false);
  rpSeedWelcome(); save(); render();
  window.DTK_LOADING.run(S,ready).then(()=>{ render(); rpGreetSoon(); });
}
function start(data){
  const m=migrate(data);
  if(m){ S=m; render(); return; }
  window.DTK_HOME.open(enter);
}
window.DTK_newState=freshState;
window.DTK_loadLegacy=loadLocal;
window.DTK_migrate=migrate;
window.claude?.hot?.snapshot?.(()=>S);
if(window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data);
