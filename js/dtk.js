"use strict";
/* ===================================================================
   DTK Enterprise — interface de direction reliée à une VRAIE partie KSP.
   Aucune économie fictive : le tableau de bord montre les données réelles
   du jeu (fonds, science, réputation, flotte), les quêtes DTK sont pilotées
   par l'état réel des contrats KSP, et la secrétaire IA accompagne le
   directeur à la voix. Voix et tableau de bord sont à égalité.
   =================================================================== */
const $=id=>document.getElementById(id);
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const rnd=n=>Math.floor(Math.random()*n);
const pick=a=>a[rnd(a.length)];
const SAVE_V=4;

/* ===== starfield ===== */
(function(){ const s=$("stars"); if(!s)return; let h=""; for(let i=0;i<70;i++){ h+=`<i style="left:${(Math.random()*100).toFixed(1)}%;top:${(Math.random()*100).toFixed(1)}%;animation-delay:${(Math.random()*4).toFixed(1)}s"></i>`; } s.innerHTML=h; })();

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
    log:[{t:"", c:"info", m:(opts.company||"Votre entreprise")+" est en place. Votre bureau se relie à votre partie Kerbal Space Program : fonds, science, réputation et flotte en direct. À vous de jouer."}]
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

/* ===== sauvegarde (locale + serveur + GitHub) ===== */
let _cloudTimer=null;
function cloudAutoSync(){ if(!(window.DTK_CLOUD&&window.DTK_CLOUD.login()))return; clearTimeout(_cloudTimer); _cloudTimer=setTimeout(()=>{ try{ window.DTK_CLOUD.push(S); }catch(e){} },4000); }
function save(){ try{ localStorage.setItem("dtk_save_v4",JSON.stringify(S)); }catch(e){} cloudAutoSync(); }
function loadLocal(){ try{ const r=localStorage.getItem("dtk_save_v4")||localStorage.getItem("dtk_save_v3")||localStorage.getItem("dtk_save_v2"); if(r){ const m=migrate(JSON.parse(r)); if(m) return m; } }catch(e){} return null; }

/* ===== journal ===== */
function logAdd(c,m){ const t=new Date().toLocaleTimeString('fr-CH',{hour:'2-digit',minute:'2-digit'}); S.log.unshift({t,c,m}); if(S.log.length>60)S.log.pop(); }
function renderLog(){ const el=$("log"); if(el) el.innerHTML=S.log.map(e=>`<div class="entry ${e.c}"><div class="t">${esc(e.t||'')}</div>${esc(e.m)}</div>`).join(""); }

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
function toast(msg,cls){ const t=document.createElement("div"); t.className="toast "+(cls||""); t.textContent=msg; $("toasts").appendChild(t); setTimeout(()=>{ t.style.transition="opacity .4s"; t.style.opacity="0"; setTimeout(()=>t.remove(),400); },2600); }

/* ===== confetti (célébration d'une quête validée) ===== */
function burst(ms){
  const cv=$("confetti"); if(!cv)return;
  const ctx=cv.getContext && cv.getContext("2d"); if(!ctx){ return; }
  cv.style.display="block"; cv.width=innerWidth; cv.height=innerHeight;
  const cols=["#4da3ff","#38d39f","#f4c04a","#7b61ff","#ff6b6b"];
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

/* ===== secrétaire : interface vocale principale ===== */
let secEditing=false, secEditName="", secEditGender="f";
function renderSec(){
  const box=$("secBox"); if(!box) return;
  if(rpOpen) return;                 // une conversation est ouverte en place : ne pas l'écraser
  box.className="secBox";
  const name=(S.secretary&&S.secretary.name)||"Noémie Carron";
  const first=name.split(/\s+/)[0]||name;
  const ini=name.split(/\s+/).filter(Boolean).slice(0,2).map(w=>(w[0]||'').toUpperCase()).join('')||'NC';
  const role=(S.secretary&&S.secretary.gender==="h")?"Secrétaire personnel du directeur":"Secrétaire personnelle du directeur";

  if(secEditing){
    const edIni=(secEditName||name).split(/\s+/).filter(Boolean).slice(0,2).map(w=>(w[0]||'').toUpperCase()).join('')||'?';
    box.innerHTML=`
      <div class="secAva">${edIni}</div>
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
    <div class="secAva">${ini}</div>
    <div class="secMain">
      <div class="secName">${esc(name)} <button class="secRename" id="secRename" title="Renommer la secrétaire">✎</button></div>
      <div class="secRole">${role} · reliée à ta partie KSP en direct</div>
    </div>
    <button class="secTalk" id="secTalk">${voiceOk?'🎤 Parler à '+esc(first):'💬 Ouvrir la discussion'}</button>`;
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

/* ===== quêtes DTK (pilotées par l'état réel des contrats KSP) ===== */
function questState(id, contracts){
  const c=(contracts||[]).find(x=>x.id===id);
  if(!c) return {k:"proposed",t:"proposée"};
  const s=(c.state||"").toLowerCase();
  if(s==="completed") return {k:"done",t:"validée ✓"};
  if(s==="failed"||s==="deadlineexpired") return {k:"failed",t:"échouée"};
  if(s==="active"||s==="offered") return {k:"active",t:"en cours dans KSP"};
  return {k:"active",t:c.state||"en cours"};
}
function renderQuests(){
  const box=$("questBox"); if(!box) return;
  const d=kspData();
  const quests=(d&&Array.isArray(d.quests))?d.quests:[];
  const contracts=(d&&d.save&&Array.isArray(d.save.contracts))?d.save.contracts:[];
  if(!kspConnected()||!quests.length){
    box.innerHTML=`<h3 class="secHead">Quêtes DTK</h3>
      <div class="questEmpty">${kspConnected()
        ? "Aucune quête active pour l'instant — ta secrétaire t'en proposera selon ta progression."
        : "Connecte KSP (lance le jeu, ouvre kRPC, puis <code>play.bat</code>) pour voir tes quêtes — elles se calent sur ta vraie partie."}</div>`;
    return;
  }
  box.innerHTML=`<h3 class="secHead">Quêtes DTK · pilotées par ta partie KSP</h3>
    <div class="quests">`+quests.map(q=>{
      const st=questState(q.id, contracts);
      return `<div class="quest ${st.k}">
        <div class="qtop"><span class="qtitle">${esc(q.title||"Mission")}</span><span class="qstate ${st.k}">${esc(st.t)}</span></div>
        ${q.direction?`<div class="qdir">${esc(q.direction)}</div>`:""}
        ${q.objective?`<div class="qobj"><span class="ql">Objectif KSP</span> ${esc(q.objective)}</div>`:""}
        ${q.giver?`<div class="qgiver">confiée par ${esc(q.giver)}</div>`:""}
      </div>`;
    }).join("")+`</div>`;
}

/* ===== bandeau + pastille de phase (depuis le réel) ===== */
function tickerText(){
  const d=kspData();
  if(kspConnected() && d){
    const save=d.save||{}; const bits=[];
    if(save.funds!=null) bits.push(nfmt(save.funds)+" de fonds");
    if(save.science!=null) bits.push(nfmt(save.science)+" science");
    const q=d.quests&&d.quests[0]; if(q) bits.push("mission : "+q.title);
    return bits.length ? ("DTK Enterprise — "+bits.join(" · ")) : "DTK Enterprise — programme spatial en direct.";
  }
  return "DTK Enterprise — relie ta partie KSP pour piloter l'entreprise en direct.";
}
function phaseText(){
  const d=kspData();
  if(kspConnected() && d){ const q=d.quests&&d.quests[0]; return q?("Objectif : "+q.title):"Programme spatial · en direct"; }
  return "KSP non connecté";
}
let tickerTimer=null;
function startTicker(){
  if(tickerTimer)clearInterval(tickerTimer);
  const t=$("ticker"); if(t)t.textContent=tickerText();
  tickerTimer=setInterval(()=>{ if(!$("modal").classList.contains("on")){ const el=$("ticker"); if(el)el.textContent=tickerText(); } },5200);
}

/* ===== mise à jour depuis KSP (appelée par ksp.js à chaque sondage) ===== */
let _lastContract={};
function onKspUpdate(){
  const d=kspData();
  if(d){
    const contracts=(d.save&&d.save.contracts)||[];
    const quests=d.quests||[];
    const titleOf=id=>{ const q=quests.find(x=>x.id===id); return q?q.title:id; };
    contracts.forEach(c=>{
      const s=(c.state||"").toLowerCase(), prev=_lastContract[c.id];
      if(s && prev!==undefined && s!==prev){
        if(s==="completed"){ logAdd("good","Contrat KSP réussi — « "+titleOf(c.id)+" » validé. L'entreprise enchaîne sur la suite."); toast("Quête validée ✓","ok"); beep(760,.14,"triangle"); setTimeout(()=>beep(1040,.16,"triangle"),120); burst(1500); }
        else if(s==="failed"||s==="deadlineexpired"){ logAdd("bad","Contrat KSP échoué — « "+titleOf(c.id)+" ». On encaisse et on réessaie."); toast("Quête échouée"); }
      }
      if(s) _lastContract[c.id]=s;
    });
  }
  renderQuests(); renderLog();
  if(window.DTK_refreshViews) window.DTK_refreshViews();
  const el=$("ticker"); if(el && !$("modal").classList.contains("on")) el.textContent=tickerText();
  const pp=$("phasePill"); if(pp) pp.textContent=phaseText();
  rpProactive(d);   // la secrétaire te prévient d'elle-même si quelque chose le mérite
}
window.DTK_onKsp=onKspUpdate;

/* ===== rendu principal ===== */
function render(){
  const cn=S.company||"DTK Enterprise";
  $("coName").textContent=cn;
  $("coSub").textContent="Direction générale — "+(S.director||"Esteban");
  $("logo").textContent=(cn.replace(/[^A-Za-zÀ-ÿ ]/g,'').split(/\s+/).filter(Boolean).slice(0,3).map(w=>w[0].toUpperCase()).join('')||"DTK").slice(0,3);
  const pp=$("phasePill"); if(pp) pp.textContent=phaseText();
  $("t-son").textContent="Son : "+(S.sfx?"on":"off");
  { const vb=$("t-voix"); if(vb) vb.textContent="Voix IA : "+((window.DTK_TTS&&window.DTK_TTS.enabled())?"on":"off"); }
  renderSec();
  renderQuests();
  renderLog();
}

/* ===== aide (réelle) ===== */
function openAide(){
  const first=((S.secretary&&S.secretary.name)||"Noémie").split(/\s+/)[0];
  openModal(`<div class="tag" style="color:var(--accent)">Aide</div>
    <h2>Comment ça marche</h2>
    <p>DTK Enterprise n'invente rien : votre bureau est le reflet de votre vraie partie <b>Kerbal Space Program</b>. Lancez KSP, ouvrez kRPC (« Start server »), puis <code>play.bat</code> — la checklist en haut passe au vert et le tableau de bord affiche vos vrais fonds, votre science, votre réputation et chaque vaisseau de votre flotte.</p>
    <div class="rows">
      <div class="row"><span class="l">Tableau de bord</span><span class="r">données réelles, en lecture seule depuis KSP</span></div>
      <div class="row"><span class="l">Quêtes DTK</span><span class="r">des contrats dans KSP ; réussis dans le jeu, validés ici</span></div>
      <div class="row"><span class="l">Secrétaire</span><span class="r">${esc(first)} vous accompagne à la voix</span></div>
      <div class="row"><span class="l">Sauvegarde</span><span class="r">auto · transférable par code / serveur / GitHub</span></div>
    </div>
    <div class="choices"><button class="choice" data-x="1">Fermer</button></div>`);
  $("card").querySelector(".choice").onclick=closeModal;
}

/* ===== personnel (équipe RP + astronautes Kerbals réels depuis KSP) ===== */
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
function hrFire(id){ const p=seedById(id); if(!p)return; hrInit(); S.hr.status[id]="fired"; S.hr.firedOn[id]=new Date().toLocaleDateString('fr-CH'); logAdd("warn",p.name+" quitte "+(S.company||"l'entreprise")+" (licenciement)."); syncStaff(id,{status:"fired",firedOn:S.hr.firedOn[id]}); if(S.sfx)beep(200,.16,"sawtooth"); save(); }
function hrHire(id){ const p=seedById(id); if(!p)return; hrInit(); const wasFired=staffStatus(id)==="fired"; S.hr.status[id]="active"; delete S.hr.firedOn[id]; logAdd("good",p.name+(wasFired?" est réembauché(e) chez ":" rejoint ")+(S.company||"l'entreprise")+"."); syncStaff(id,{status:"active",name:p.name,role:p.role,dept:p.dept}); if(S.sfx)beep(680,.12,"sine"); save(); }
const _FN=["Noah","Léna","Marius","Inès","Tom","Jade","Hugo","Lina","Eliott","Zoé","Aaron","Maya","Noé","Ambre","Ruben","Nora","Gabriel","Alba"];
const _LN=["Besson","Perret","Keller","Fontaine","Bianchi","Nowak","Haddad","Berger","Costa","Ricci","Schmid","Lambert","Olsen","Mendes"];
const _ROLES=[["Ingénieur·e propulsion","Propulsion"],["Technicien·ne d'intégration","Structures"],["Analyste trajectoires","Dynamique de vol"],["Ingénieur·e satellites","Satellites"],["Opérateur·rice de lancement","Opérations"],["Technicien·ne réseau sol","Réseau sol"],["Ingénieur·e qualité","Qualité"]];
function hrRecruit(){ hrInit(); const fn=pick(_FN),ln=pick(_LN),rr=pick(_ROLES); const id="rec"+Date.now().toString(36); const p={id,name:fn+" "+ln,role:rr[0],dept:rr[1],recruit:true}; S.hr.recruits.push(p); S.hr.status[id]="active"; logAdd("good",p.name+" ("+p.role+") rejoint "+(S.company||"l'entreprise")+"."); syncStaff(id,{status:"active",name:p.name,role:p.role,dept:p.dept}); if(S.sfx)beep(680,.12,"sine"); save(); return p; }
let _kerbals=[];
function openStaff(skipFetch){
  hrInit();
  const act=rosterActive(), pool=rosterPool(), fired=rosterFired();
  const mini=(label,actn,id)=>`<button class="choice" style="padding:4px 11px;font-size:12px" data-act="${actn}" data-id="${id}">${label}</button>`;
  const roleOf=p=> p.id==="noemie" ? rpDisplayRole({id:"noemie"}) : p.role;
  const row=(p,right)=>`<div class="row"><span class="l">${esc(p.name)} <span class="faint">· ${esc(roleOf(p))}</span>${S.hr.firedOn[p.id]?` <span class="faint">(${esc(S.hr.firedOn[p.id])})</span>`:""}</span><span class="r">${right}</span></div>`;
  const krow=k=>`<div class="row"><span class="l">${esc(k.name)} <span class="faint">· ${esc(k.role||'Astronaute')}</span></span><span class="r faint" style="font-size:12px">${k.status==='deceased'?'† perdu en mission':esc(k.state==='Assigned'?'en mission':'disponible')}</span></div>`;
  openModal(`<div class="tag" style="color:var(--accent)">Personnel</div>
    <h2>Équipe de ${esc(S.company||"l'entreprise")}</h2>
    <p class="faint" style="font-size:13px;margin-top:-4px">${act.length} en poste · ${pool.length} recrutables · ${fired.length} anciens${_kerbals.length?` · ${_kerbals.length} astronautes (KSP)`:""}</p>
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
  if(!skipFetch){ fetch('/api/staff').then(r=>r.ok?r.json():null).then(j=>{
      if(!j||!j.people)return;
      const ks=j.people.filter(p=>p&&(p.kerbal||p.dept==="Astronautes"));
      const sig=JSON.stringify(ks.map(k=>[k.name,k.status,k.state]));
      if(sig!==JSON.stringify(_kerbals.map(k=>[k.name,k.status,k.state]))){ _kerbals=ks; if($("modal").classList.contains("on")) openStaff(true); }
    }).catch(()=>{}); }
}

/* ===== scènes RP (serveur auto-hébergé + API Claude) ===== */
let rpChar=null, rpMsgs=[], rpOpen=false, rpThinking=false, rpNotice="", rpRecordingStartedAt=0;
let rpRec=null, rpListening=false, rpHands=false, rpMedia=null, rpChunks=[], rpStream=null, rpBusy=false, rpCancel=false, rpVad=null, rpVadAC=null, rpStarting=false;
// Secrétaire proactive : elle te prévient d'elle-même à partir de tes VRAIES données KSP.
let _proInit=false, _proLast=0, _proFundsLow=false, _proQuest={}, _proSciMk=0, _proRep=0;
// La conversation vit DANS l'HUD (panneau #secBox), jamais dans une modale qui cache le reste.
function rpHost(){ return $("secBox"); }
function rpCollapse(){ rpOpen=false; try{ rpStopListen(); }catch(e){} rpHands=false; renderSec(); }
function esc(s){ return (s||"").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;"); }
function rpDisplayName(c){ return (c.id==="noemie" && S.secretary && S.secretary.name) ? S.secretary.name : c.n; }
function rpDisplayRole(c){ if(c.id==="noemie" && S.secretary){ return S.secretary.gender==="h"?"Secrétaire personnel du directeur":"Secrétaire personnelle du directeur"; } return c.r; }
function secName(){ return (S.secretary&&S.secretary.name)||"Noémie Carron"; }
function rpKey(id){ return "dtk_rp:"+((S&&S.company)||"")+":"+id; }
function rpLoad(id){ try{ const r=localStorage.getItem(rpKey(id)); if(r){ const a=JSON.parse(r); if(Array.isArray(a)) return a; } }catch(e){} return []; }
function rpSaveMsgs(id){ try{ localStorage.setItem(rpKey(id), JSON.stringify(rpMsgs.slice(-60))); }catch(e){} }
function rpForgetAll(){
  try{ const del=[]; for(let i=0;i<localStorage.length;i++){ const k=localStorage.key(i); if(k&&(k.indexOf("dtk_rp:")===0||k.indexOf("dtk_greeted:")===0))del.push(k); } del.forEach(k=>localStorage.removeItem(k)); }catch(e){}
  try{ const co=(S&&S.company)||""; rosterAll().forEach(p=>{ try{ fetch('/api/rp/forget',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company:co,character:p.id})}); }catch(e){} }); }catch(e){}
}
// Accueil scripté (repli hors-ligne) : la secrétaire t'accueille et rappelle le lien KSP.
function rpSeedWelcome(){
  try{
    const co=(S&&S.company)||"DTK Enterprise";
    const key="dtk_rp:"+co+":noemie";
    try{ const ex=localStorage.getItem(key); if(ex){ const a=JSON.parse(ex); if(Array.isArray(a)&&a.length) return; } }catch(e){}
    const sec=(S&&S.secretary&&S.secretary.name)||"Noémie Carron";
    const first=sec.split(/\s+/)[0]||"Noémie";
    const dir=(S&&S.director)||"Esteban";
    const msg="*"+first+" vient à votre rencontre, un dossier sous le bras, et se présente.* Bienvenue à la tête de "+co+", "+dir+". Je suis "+sec+", votre secrétaire — c'est moi qui vous accompagne au quotidien. Votre bureau est relié en direct à votre partie Kerbal Space Program : vos fonds, votre science, votre réputation et votre flotte sont ceux de votre vraie partie. Dites-moi quand vous voulez préparer un lancement, faire le point, ou comprendre une mission.";
    localStorage.setItem(key, JSON.stringify([{role:"assistant",content:msg}]));
  }catch(e){}
}
// La secrétaire vient t'accueillir d'elle-même, UNE fois, au démarrage.
function rpMaybeGreet(){
  try{
    const co=(S&&S.company)||"DTK Enterprise";
    if(localStorage.getItem("dtk_greeted:"+co)) return;
    const ex=localStorage.getItem("dtk_rp:"+co+":noemie"); if(!ex) return;
    const a=JSON.parse(ex);
    if(!Array.isArray(a)||a.length!==1||a[0].role!=="assistant") return;
    localStorage.setItem("dtk_greeted:"+co,"1");
    rpChar={id:"noemie",n:(S&&S.secretary&&S.secretary.name)||"Noémie Carron",r:"Direction du secrétariat"};
    rpMsgs=a; rpView();
    rpGreetOpening();   // accueil VIVANT généré par l'IA (remplace le scripté si le serveur répond)
  }catch(e){}
}
// Accueil naturel : la secrétaire t'accueille elle-même, te salue par ton nom (ou te le demande).
async function rpGreetOpening(){
  try{
    if(!rpChar || rpChar.id!=="noemie") return;
    if(rpMsgs.length>1 || (rpMsgs.length===1 && rpMsgs[0].role!=="assistant")) return;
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
      if(rpOpen && rpChar && rpChar.id==="noemie") rpView();
      // Mode vocal automatique : elle parle, puis se met à t'écouter toute seule (mains libres).
      const autoListen=()=>{ if(rpOpen && rpHands && rpChar) rpStartListen(); };
      if(window.DTK_TTS) window.DTK_TTS.speak(j.reply, "secretary", autoListen); else autoListen();
    }
  }catch(e){}
}
// Accueil AUTOMATIQUE à chaque arrivée : la secrétaire s'ouvre et vient t'accueillir, sans clic.
// Plus besoin de cliquer « Parler » : elle est déjà là, ouverte, prête. Au premier geste, tu parles direct.
function rpAutoOpen(){
  try{
    rpChar={id:"noemie",n:(S&&S.secretary&&S.secretary.name)||"Noémie Carron",r:"Direction du secrétariat"};
    rpMsgs=rpLoad("noemie");
    rpOpen=true; rpView();
    rpSyncFromServer("noemie");
    const co=(S&&S.company)||"DTK Enterprise";
    if(!localStorage.getItem("dtk_greeted:"+co) && rpMsgs.length<=1){
      localStorage.setItem("dtk_greeted:"+co,"1");
      rpGreetOpening();   // première fois : accueil vivant généré, parlé, puis écoute auto
    }
  }catch(e){}
}
function rpGreetSoon(){ setTimeout(()=>{ try{ rpAutoOpen(); }catch(e){} }, 500); }
async function rpSyncFromServer(id){
  try{
    const r=await fetch('/api/rp/history?company='+encodeURIComponent(S.company||'')+'&character='+encodeURIComponent(id));
    if(!r.ok) return;
    const j=await r.json();
    if(j && Array.isArray(j.messages) && j.messages.length>rpMsgs.length && rpChar && rpChar.id===id){
      rpMsgs=j.messages; rpSaveMsgs(id); rpView();
    }
  }catch(e){}
}
async function rpLoadMemory() {
  const panel = $("rpMemoryPanel");
  if (!panel || !rpChar) return;
  panel.innerHTML = '<div class="rp-memory-loading">Chargement des souvenirs…</div>';
  try {
    const query = "?company=" + encodeURIComponent(S.company || "") + "&character=" + encodeURIComponent(rpChar.id);
    const response = await fetch("/api/rp/memory" + query, { cache:"no-store" });
    if (!response.ok) throw new Error("Mémoire indisponible (HTTP " + response.status + ").");
    const payload = await response.json();
    const facts = Array.isArray(payload.facts) ? payload.facts : [];
    const date = value => { const d = new Date(Number(value) || 0); return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("fr-CH", { day:"2-digit", month:"short", year:"numeric" }); };
    panel.innerHTML = '<div class="rp-memory-head"><div><b>Souvenirs de ' + esc(rpDisplayName(rpChar)) + '</b><small>' + facts.length + ' souvenir(s) conservé(s)</small></div><span>Stockage local · sans appel IA</span></div>' +
      (facts.length ? '<div class="rp-memory-list">' + facts.map(f =>
        '<article class="rp-memory-item"><div><span class="rp-memory-kind">' + esc(f.category || "souvenir") + '</span><time>' + esc(date(f.created)) + '</time></div><p>' + esc(f.content || "") + '</p><button type="button" data-memory-delete="' + esc(f.id) + '">Supprimer</button></article>'
      ).join("") + '</div>' :
      '<p class="rp-memory-empty">Aucun souvenir durable pour le moment. Pour en enregistrer un, écris simplement : <b>« Souviens-toi que… »</b> Les conversations ordinaires ne sont pas automatiquement transformées en souvenirs.</p>');
    panel.querySelectorAll("[data-memory-delete]").forEach(button => {
      button.addEventListener("click", async () => {
        button.disabled = true;
        try {
          const result = await fetch("/api/rp/memory/" + encodeURIComponent(button.dataset.memoryDelete), { method:"DELETE", headers:{"Content-Type":"application/json"}, body:JSON.stringify({ company:S.company || "", character:rpChar.id }) });
          if (!result.ok) throw new Error("Suppression impossible.");
          await rpLoadMemory();
          toast("Souvenir supprimé.", "ok");
        } catch (error) { button.disabled = false; toast(error.message || "Suppression impossible.", "bad"); }
      });
    });
  } catch (error) { panel.innerHTML = '<p class="rp-memory-error">' + esc(error.message || "Le serveur local est indisponible.") + '</p>'; }
}
// Micro UNIVERSEL : le navigateur enregistre, le serveur transcrit (Whisper).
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
function rpStopStream(){ try{ if(rpStream){ rpStream.getTracks().forEach(t=>t.stop()); rpStream=null; } }catch(e){} }
function rpVadStop(){ try{ if(rpVad){ clearInterval(rpVad); rpVad=null; } }catch(e){} try{ if(rpVadAC){ rpVadAC.close(); rpVadAC=null; } }catch(e){} }
function rpVadStart(stream){
  rpVadStop();
  try{
    const ACc=window.AudioContext||window.webkitAudioContext; if(!ACc) return;
    rpVadAC=new ACc();
    const an=rpVadAC.createAnalyser(); an.fftSize=512;
    rpVadAC.createMediaStreamSource(stream).connect(an);
    const buf=new Uint8Array(an.fftSize);
    let spoke=false, silence=0; const t0=Date.now();
    rpVad=setInterval(()=>{
      if(!rpListening){ rpVadStop(); return; }
      an.getByteTimeDomainData(buf);
      let dev=0; for(let i=0;i<buf.length;i++){ const dd=buf[i]-128; dev+=dd*dd; }
      const rms=Math.sqrt(dev/buf.length);
      if(rms>6){ spoke=true; silence=0; } else if(spoke){ silence+=130; }
      if(spoke && silence>=1100){ rpVadStop(); rpStopListen(false); return; }
      if(!spoke && Date.now()-t0>9000){ rpVadStop(); rpStopListen(true); if(rpHands&&rpChar) rpStartListen(); }
    },130);
  }catch(e){}
}
function rpSyncMic(){
  const c=rpHost(); if(!c)return;
  const mic=c.querySelector('[data-a="mic"]'); if(mic){ mic.textContent = rpBusy?"⏳ transcription…" : rpListening?(rpHands?"● Je t'écoute… (parle, je t'entends)":"● Écoute… (reclique pour envoyer)") : (rpHands?"🎤 Démarrer la conversation":"🎤 Parler"); mic.classList.toggle("rec",rpListening); }
}
function rpStopListen(cancel){ rpVadStop(); rpCancel=(cancel!==false); rpListening=false; try{ if(rpMedia && rpMedia.state!=="inactive") rpMedia.stop(); }catch(e){} rpSyncMic(); }
async function rpStartListen(){
  if(!rpVoiceOk()||!rpChar||rpListening||rpBusy||rpStarting) return;
  rpStarting=true;   // bloque toute double-entrée pendant l'await getUserMedia
  try{ if(window.DTK_TTS) window.DTK_TTS.stop(); }catch(e){}   // barge-in : si elle parle, on la coupe quand tu prends la parole
  let stream;
  try{ stream=await navigator.mediaDevices.getUserMedia({audio:true}); }
  catch(e){ rpStarting=false; toast("Micro refusé — autorise le micro dans le navigateur pour parler.","bad"); rpListening=false; rpSyncMic(); return; }
  rpStream=stream; rpChunks=[]; rpCancel=false;
  let mime="";
  try{ if(window.MediaRecorder && MediaRecorder.isTypeSupported){ mime=MediaRecorder.isTypeSupported("audio/webm")?"audio/webm":(MediaRecorder.isTypeSupported("audio/ogg")?"audio/ogg":""); } }catch(e){}
  try{ rpMedia=mime?new MediaRecorder(stream,{mimeType:mime}):new MediaRecorder(stream); }
  catch(e){ try{ rpMedia=new MediaRecorder(stream); }catch(e2){ rpStarting=false; rpStopStream(); toast("Enregistrement non supporté ici.","bad"); return; } }
  rpMedia.ondataavailable=(e)=>{ if(e.data && e.data.size) rpChunks.push(e.data); };
  rpMedia.onstop=async ()=>{
    const durationMs = rpRecordingStartedAt ? Math.max(1000, Date.now() - rpRecordingStartedAt) : 0;
    rpRecordingStartedAt = 0;
    rpStopStream();
    if(rpCancel){ rpBusy=false; rpSyncMic(); return; }
    const blob=new Blob(rpChunks,{type:(rpMedia&&rpMedia.mimeType)||"audio/webm"}); rpChunks=[];
    if(!blob.size){ rpBusy=false; rpSyncMic(); if(rpHands&&rpChar)rpStartListen(); return; }
    rpBusy=true; rpSyncMic();
    try{
      const r=await fetch("/api/stt",{method:"POST",headers:{"Content-Type":blob.type||"audio/webm","X-DTK-Audio-Duration-Ms":String(durationMs)},body:blob});
      const j=await r.json().catch(()=>({}));
      rpBusy=false; rpSyncMic();
      const txt=((j&&j.text)||"").trim();
      if(r.ok && txt && !sttJunk(txt)){ const ta=$("rpin"); if(ta)ta.value=txt; rpDoSend(txt); }
      else if(r.ok){ toast("Je ne t'ai pas entendu — reparle, un peu plus fort.","bad"); if(rpHands&&rpChar)rpStartListen(); }
      else { toast((j&&j.error)||"Transcription indisponible (clé OpenAI ?).","bad"); if(rpHands&&rpChar)rpStartListen(); }
    }catch(e){ rpBusy=false; rpSyncMic(); toast("Micro : serveur injoignable.","bad"); }
  };
  rpStarting=false; rpListening=true; rpSyncMic();
  try{ rpRecordingStartedAt=Date.now(); rpMedia.start(); if(rpHands) rpVadStart(rpStream); }catch(e){ rpRecordingStartedAt=0; rpListening=false; rpStopStream(); rpSyncMic(); }
}
async function rpDoSend(txt){
  txt=(txt||"").trim(); if(!txt)return;
  rpNotice="";
  rpStopListen();
  rpMsgs.push({role:"user",content:txt}); rpThinking=true; rpView();
  const btn=rpHost()&&rpHost().querySelector('[data-a="send"]'); if(btn){ btn.textContent="…"; btn.disabled=true; }
  let spoke=false;
  try{
    const payload={ character:rpChar.id, messages:rpMsgs, director:S.director, company:S.company };
    if(rpChar.id==="noemie" && S.secretary){ payload.secretaryName=S.secretary.name; payload.secretaryGender=S.secretary.gender; }
    const r=await fetch('/api/rp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const j=await r.json();
    rpThinking=false;
    if(r.ok && j && j.reply){
      rpMsgs.push({role:"assistant",content:j.reply}); rpSaveMsgs(rpChar.id); rpView();
      if(j.actions && j.actions.length){
        const outcomes = rpDoActions(j.actions);
        const done = outcomes.filter(item => item.ok);
        const failed = outcomes.filter(item => !item.ok);
        if(failed.length) {
          rpNotice = failed.slice(0,2).map(item => "Action non exécutée (" + item.label + ") : " + item.error).join(" · ");
          if(done.length) rpNotice = done.length + " action(s) exécutée(s). " + rpNotice;
        } else if(done.length) {
          rpNotice = done.map(item => item.label).join(" · ") + ".";
        }
        rpView();
      }
      spoke=true;
      const rearm=()=>{ if(rpHands&&rpChar)rpStartListen(); };
      if(window.DTK_TTS)window.DTK_TTS.speak(j.reply, rpChar.id==="noemie"?"secretary":rpChar.id, rearm); else rearm();
      return;
    }
    else { rpNotice=(j&&j.error)||("Le serveur a répondu avec le statut "+r.status+". Vérifie le serveur local et le budget IA."); }
  }catch(e){ rpThinking=false; rpNotice="Connexion au serveur impossible. Vérifie que DTK est lancé avec play.bat."; }
  rpThinking=false; rpSaveMsgs(rpChar.id); rpView();
  if(!spoke && rpHands && rpChar) rpStartListen();
}
// Premier contact avec un personnage : il se présente lui-même (nom + rôle), à sa propre voix.
async function rpIntro(){
  try{
    if(!rpChar || rpMsgs.length) return;
    const instr="[PREMIER CONTACT] Le directeur ("+((S&&S.director)||"le directeur")+") vient te voir pour la première fois de la session. Présente-toi TOI-MÊME, brièvement et chaleureusement — ton nom et ton rôle dans l'entreprise — en 1 à 2 phrases, pleinement en RP (aucune méta).";
    const payload={ character:rpChar.id, messages:[{role:"user",content:instr}], director:S.director, company:S.company };
    if(rpChar.id==="noemie" && S.secretary){ payload.secretaryName=S.secretary.name; payload.secretaryGender=S.secretary.gender; }
    rpThinking=true; rpView();
    const r=await fetch('/api/rp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const j=await r.json().catch(()=>null);
    rpThinking=false;
    if(r && r.ok && j && j.reply && rpChar && !rpMsgs.length){
      rpMsgs=[{role:"assistant",content:j.reply}]; rpSaveMsgs(rpChar.id); rpView();
      const rearm=()=>{ if(rpOpen && rpHands && rpChar) rpStartListen(); };
      if(window.DTK_TTS) window.DTK_TTS.speak(j.reply, rpChar.id==="noemie"?"secretary":rpChar.id, rearm); else rearm();
    } else rpView();
  }catch(e){ rpThinking=false; rpView(); }
}
// ===== Secrétaire PROACTIVE : prévient le directeur d'elle-même selon le réel KSP =====
function rpProSeed(d){
  const s=(d&&d.save)||{};
  (d&&d.quests||[]).forEach(q=>{ if(q&&q.id) _proQuest[q.id]=true; });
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
    let alert=null;
    // 1) Fonds bas (réarmé quand ça remonte)
    if(s.funds!=null){
      if(s.funds<12000 && !_proFundsLow){ _proFundsLow=true; if(!alert) alert="Les caisses sont basses, "+Math.round(s.funds).toLocaleString('fr-CH')+" en fonds — mieux vaut un contrat rentable avant de relancer."; }
      if(s.funds>=20000) _proFundsLow=false;
    }
    // 2) Nouvelle quête DTK disponible
    (d.quests||[]).forEach(q=>{ if(q&&q.id&&!_proQuest[q.id]){ _proQuest[q.id]=true; if(!alert) alert="Nouvelle mission pour l'entreprise : « "+q.title+" ». Je te la détaille quand tu veux."; } });
    // 3) Palier de science franchi
    if(s.science!=null){ const mk=Math.floor(s.science/100); if(mk>_proSciMk){ const crossed=mk*100; _proSciMk=mk; if(!alert) alert="Tu dépasses "+crossed+" en science — de quoi débloquer de nouvelles technologies en R&D."; } }
    // 4) Réputation : palier de 50
    if(s.reputation!=null){ const before=Math.floor(_proRep/50), after=Math.floor(s.reputation/50); if(after>before && !alert) alert="La réputation de l'entreprise passe un cap ("+Math.round(s.reputation)+") — de meilleurs contrats devraient s'ouvrir."; _proRep=s.reputation; }
    if(!alert) return;
    if(now-_proLast < 45000) return;         // pas plus d'une alerte / 45 s
    if(rpBusy || rpStarting) return;
    _proLast=now;
    rpProDeliver(alert);
  }catch(e){}
}
async function rpProDeliver(condition){
  const wasListening = rpListening;
  try{ if(wasListening) rpStopListen(true); }catch(e){}
  let line=condition;
  try{
    const payload={ character:"noemie", messages:[{role:"user",content:"[ALERTE PROACTIVE] De ta PROPRE initiative (le directeur ne t'a rien demandé), préviens-le en UNE phrase courte et naturelle, en RP : "+condition}], director:S.director, company:S.company };
    if(S.secretary){ payload.secretaryName=S.secretary.name; payload.secretaryGender=S.secretary.gender; }
    const r=await fetch('/api/rp',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const j=await r.json().catch(()=>null);
    if(r && r.ok && j && j.reply) line=j.reply;
  }catch(e){}
  // Ajoute la remarque à la conversation de la secrétaire (ou à son historique si fermée)
  if(rpChar && rpChar.id==="noemie"){ rpMsgs.push({role:"assistant",content:line}); rpSaveMsgs("noemie"); if(rpOpen) rpView(); }
  else { try{ const k=rpKey("noemie"); const ex=JSON.parse(localStorage.getItem(k)||"[]"); ex.push({role:"assistant",content:line}); localStorage.setItem(k, JSON.stringify(ex.slice(-60))); }catch(e){} }
  toast(secName().split(/\s+/)[0]+" : "+line.slice(0,70)+(line.length>70?"…":""),"ok");
  const resume=()=>{ if(wasListening && rpHands && rpChar) rpStartListen(); };
  if(window.DTK_TTS && window.DTK_TTS.enabled()) window.DTK_TTS.speak(line, "secretary", resume); else resume();
}

// Actions RÉELLES décidées par la secrétaire (outils serveur) et exécutées ici sur l'HUD.
function rpDoActions(actions){
  const results = [];
  (actions || []).forEach(action => {
    const input = action && action.input || {};
    try {
      let label = "";
      if(action.name === "open_panel"){
        const panel = input.panel;
        if(panel === "personnel") { openStaff(); label = "Panneau du personnel ouvert"; }
        else if(panel === "aide") { openAide(); label = "Aide ouverte"; }
        else if(panel === "sauvegarde") { openSaveMenu(); label = "Sauvegarde ouverte"; }
        else throw new Error("Panneau non reconnu.");
      } else if(action.name === "recruter"){
        const person = hrRecruit();
        if(!person || !person.name) throw new Error("Le recrutement n'a pas retourné de recrue.");
        label = person.name + " ajouté(e) au personnel";
        render();
      } else if(action.name === "montrer_quetes"){
        const element = $("questBox");
        if(!element) throw new Error("Le panneau des missions est introuvable.");
        element.scrollIntoView({behavior:"smooth",block:"nearest"});
        label = "Missions affichées";
      } else if(action.name === "lire_tableau_de_bord"){
        const element = $("kspLive");
        if(!element) throw new Error("Le tableau de bord KSP est introuvable.");
        element.scrollIntoView({behavior:"smooth",block:"nearest"});
        label = "Tableau de bord KSP affiché";
      } else if(action.name === "set_voix"){
        const on = !!input.on;
        if(!window.DTK_TTS || typeof window.DTK_TTS.setEnabled !== "function") throw new Error("Le module vocal n'est pas chargé.");
        window.DTK_TTS.setEnabled(on);
        render();
        label = "Voix " + (on ? "activée" : "coupée");
      } else if(action.name === "set_son"){
        S.sfx = !!input.on;
        save();
        render();
        label = "Son " + (S.sfx ? "activé" : "coupé");
      } else {
        throw new Error("Action inconnue : " + String(action.name || "sans nom"));
      }
      results.push({ok:true,label});
    } catch(error) {
      results.push({ok:false,label:String(action && action.name || "action"),error:error.message || "échec inconnu"});
    }
  });
  return results;
}
function rpPicker(){
  rpOpen=true;
  const C=rpHost(); if(!C) return;
  C.className="secBox talking";
  C.innerHTML=`<div class="rphead"><div><div class="rpname">Avec qui parler ?</div><div class="rprole">Un membre de l'équipe — <b>HRP:</b> pour une remarque hors-jeu</div></div><button class="rpmin" data-a="min" title="Réduire">▾</button></div>
    <div class="rppick">${rosterActive().map(p=>({id:p.id,n:p.name,r:p.role})).map(c=>`<button class="rppickItem" data-c="${c.id}"><span class="nm">${esc(rpDisplayName(c))}</span><span class="rl">${esc(rpDisplayRole(c))}</span></button>`).join("")}</div>
    <div class="rpfoot"><button class="rplink" data-a="min">▾ réduire</button></div>`;
  C.querySelectorAll('[data-a="min"]').forEach(b=>b.onclick=rpCollapse);
  C.querySelectorAll(".rppickItem").forEach(b=>b.onclick=()=>{ const p=rosterActive().find(x=>x.id===b.dataset.c); if(!p)return; rpChar={id:p.id,n:p.name,r:p.role}; rpMsgs=rpLoad(rpChar.id); rpView(); rpSyncFromServer(rpChar.id); if(!rpMsgs.length) rpIntro(); });
}
function rpView(){
  if(rpVoiceOk()) rpHands=true;   // mode principal : conversation vocale mains libres
  rpOpen=true;
  const C=rpHost(); if(!C) return;
  C.className="secBox talking";
  const dispName=rpDisplayName(rpChar);
  const ini=dispName.split(/\s+/).filter(Boolean).slice(0,2).map(w=>(w[0]||'').toUpperCase()).join('')||'?';
  const dirIni=(((S&&S.director)||'V')[0]||'V').toUpperCase();
  C.innerHTML=`<div class="rphead"><div class="rpava them">${ini}</div><div style="flex:1"><div class="rpname">${esc(dispName)}</div><div class="rprole">${esc(rpDisplayRole(rpChar))}${rpMsgs.length?' · vous vous connaissez déjà':''}</div></div><button class="rpmin" data-a="min" title="Réduire">▾</button></div>
    <div id="rplog" class="rplog">${
      (rpMsgs.length?rpMsgs.map(m=>{ const me=m.role==='user'; return `<div class="rpbub ${me?'me':'them'}">${me?'':`<div class="rpava them sm">${ini}</div>`}<div class="rpbub-txt">${esc(m.content)}</div>${me?`<div class="rpava me sm">${dirIni}</div>`:''}</div>`; }).join(""):(rpThinking?'':'<div class="rpempty">La conversation commence… clique sur « Démarrer la conversation » et parle.</div>'))
      + (rpThinking?`<div class="rpbub them"><div class="rpava them sm">${ini}</div><div class="rpbub-txt rptyping"><span></span><span></span><span></span></div></div>`:'')
    }</div>
    <div class="rp-memory-panel" id="rpMemoryPanel" hidden></div>
    <div class="rp-notice" id="rpNotice" ${rpNotice ? "" : "hidden"}>${esc(rpNotice)}</div>
    <div class="rpvoice">
      ${rpVoiceOk()?'<button class="rpmic" data-a="mic">🎤 Démarrer la conversation</button>':'<span class="faint" style="font-size:12px;align-self:center">🎤 micro indisponible ici — fais « git pull » pour l\'activer</span>'}
    </div>
    <div class="rpwrite" id="rpwrite" hidden><textarea id="rpin" placeholder="Ou écris… (HRP: pour une remarque hors-RP)"></textarea><button class="choice" data-a="send">Envoyer</button></div>
    <div class="rpfoot">
      <button class="rplink" data-a="writetoggle">⌨ écrire</button>
      <button class="rplink" data-a="back">Changer de personne</button>
      <button class="rplink" data-a="memory">Souvenirs</button>
      <button class="rplink" data-a="forget">Oublier</button>
      <button class="rplink" data-a="min">▾ réduire</button>
    </div>`;
  const logEl=$("rplog"); if(logEl) logEl.scrollTop=logEl.scrollHeight;
  C.querySelectorAll('[data-a="min"]').forEach(b=>b.onclick=rpCollapse);
  C.querySelector('[data-a="back"]').onclick=()=>{ rpStopListen(); rpHands=false; rpPicker(); };
  const memB=C.querySelector('[data-a="memory"]'); if(memB) memB.onclick=()=>{ const panel=$("rpMemoryPanel"); if(!panel)return; panel.hidden=!panel.hidden; C.classList.toggle("memory-open",!panel.hidden); if(!panel.hidden) rpLoadMemory(); };
  const fgB=C.querySelector('[data-a="forget"]'); if(fgB) fgB.onclick=async()=>{ rpStopListen(); fgB.disabled=true; const previous=rpMsgs.slice(); try{ const response=await fetch('/api/rp/forget',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company:S.company||'',character:rpChar.id})}); if(!response.ok) throw new Error("Le serveur n'a pas confirmé l'effacement."); rpMsgs=[]; rpSaveMsgs(rpChar.id); rpNotice=""; rpView(); toast("Conversation et souvenirs oubliés","ok"); }catch(error){ rpMsgs=previous; rpNotice=error.message||"Impossible de confirmer l'effacement auprès du serveur."; rpView(); toast("Effacement non confirmé","bad"); } };
  const sB=C.querySelector('[data-a="send"]'); if(sB) sB.onclick=()=>{ const ta=$("rpin"); rpDoSend(ta?ta.value:""); };
  const wt=C.querySelector('[data-a="writetoggle"]'); if(wt) wt.onclick=()=>{ const w=$("rpwrite"); if(w){ w.hidden=!w.hidden; if(!w.hidden){ const ta=$("rpin"); if(ta)ta.focus(); } } };
  const micB=C.querySelector('[data-a="mic"]'); if(micB) micB.onclick=()=>{ if(rpListening)rpStopListen(true); else rpStartListen(); };
  rpSyncMic();
}

/* ===== sauvegarde : transfert ===== */
function openSaveMenu(){
  const code = btoa(unescape(encodeURIComponent(JSON.stringify(S))));
  const ghLogin = (window.DTK_CLOUD && window.DTK_CLOUD.login()) || "";
  const ghBlock = ghLogin
    ? `<div class="faint" style="font-size:12px;margin-bottom:8px">Compte GitHub : <b style="color:var(--good)">connecté — ${esc(ghLogin)}</b>. Ta partie se range dans un Gist privé ; reprends-la sur n'importe quel appareil.</div>
       <div class="choices">
         <button class="choice" data-a="ghpush">Sauver sur GitHub</button>
         <button class="choice" data-a="ghpull">Charger depuis GitHub</button>
         <button class="choice" data-a="ghout" style="color:var(--dim)">Se déconnecter</button>
       </div>`
    : `<div class="faint" style="font-size:12px;margin-bottom:8px">Compte GitHub : lie ta sauvegarde à ton compte (gratuit, sans serveur). Crée un <a href="https://github.com/settings/tokens/new?scopes=gist&description=DTK%20Enterprise" target="_blank" rel="noopener" style="color:var(--accent)">jeton perso (scope « gist »)</a>, colle-le ci-dessous. Il reste dans CE navigateur.</div>
       <input id="ghtok" type="password" spellcheck="false" placeholder="jeton GitHub (ghp_…)" autocomplete="off" style="width:100%;background:var(--panel2);border:1px solid var(--line);border-radius:9px;color:var(--ink);font:13px ui-monospace,Menlo,monospace;padding:9px;margin-bottom:9px">
       <div class="choices"><button class="choice" data-a="ghconnect">Connecter GitHub</button></div>`;
  openModal(`<div class="tag" style="color:var(--gold)">Sauvegarde</div>
    <h2>Transférer ta partie</h2>
    <p>Ton profil (entreprise, directeur, secrétaire, équipe) est enregistré dans ce navigateur. Les données de jeu, elles, vivent dans ta partie KSP. Pour reprendre ton profil ailleurs : copie ce code et restaure-le là-bas.</p>
    <textarea id="savecode" spellcheck="false" style="width:100%;height:84px;resize:vertical;background:var(--panel2);border:1px solid var(--line);border-radius:9px;color:var(--ink);font:12px/1.4 ui-monospace,Menlo,Consolas,monospace;padding:9px;margin-bottom:12px">${code}</textarea>
    <div class="choices">
      <button class="choice" data-a="copy">Copier le code</button>
      <button class="choice" data-a="restore">Restaurer depuis le code ci-dessus</button>
      <button class="choice" data-a="dl">Télécharger un fichier de sauvegarde</button>
    </div>
    <div style="margin-top:14px;border-top:1px solid var(--line);padding-top:12px">
      <div class="faint" style="font-size:12px;margin-bottom:8px">Serveur de sauvegarde (auto-hébergé) : reprends ton profil sur n'importe quel appareil avec une clé. Actif quand le jeu est servi par ton serveur local.</div>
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
    if(a==="dl"){ try{ const blob=new Blob([ta.value],{type:"text/plain"}); const u=URL.createObjectURL(blob); const link=document.createElement("a"); link.href=u; link.download="dtk-profil.txt"; document.body.appendChild(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(u),1000); b.textContent="Téléchargé ✓"; }catch(e){ b.textContent="Indisponible ici"; } return; }
    if(a==="restore"){ try{ const o=migrate(JSON.parse(decodeURIComponent(escape(atob(ta.value.trim()))))); if(o){ S=o; closeModal(); save(); render(); startTicker(); toast("Profil restauré ✓","ok"); } else b.textContent="Code invalide"; }catch(e){ b.textContent="Code illisible"; } return; }
    if(a==="push"){ const key=$("srvkey").value.trim(); if(!key){ b.textContent="Entre une clé"; return; } localStorage.setItem('dtk_key',key); b.textContent="Envoi…"; try{ const r=await fetch('/api/save',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({key,data:S})}); b.textContent=r.ok?"Envoyé ✓":"Serveur indisponible"; }catch(e){ b.textContent="Serveur indisponible"; } return; }
    if(a==="pull"){ const key=$("srvkey").value.trim(); if(!key){ b.textContent="Entre une clé"; return; } localStorage.setItem('dtk_key',key); b.textContent="Chargement…"; try{ const r=await fetch('/api/save?key='+encodeURIComponent(key)); const j=await r.json(); const o=migrate(j&&j.data); if(o){ S=o; closeModal(); save(); render(); startTicker(); toast("Profil chargé du serveur ✓","ok"); } else b.textContent="Aucune sauvegarde pour cette clé"; }catch(e){ b.textContent="Serveur indisponible"; } return; }
    if(a==="ghconnect"){ const tok=($("ghtok").value||"").trim(); if(!tok){ b.textContent="Colle ton jeton"; return; } b.textContent="Connexion…"; b.disabled=true; const res=await window.DTK_CLOUD.connect(tok); if(res.ok){ toast("GitHub connecté — "+res.login+" ✓","ok"); openSaveMenu(); } else { b.disabled=false; b.textContent=res.error||"Échec"; } return; }
    if(a==="ghpush"){ b.textContent="Sauvegarde…"; b.disabled=true; const res=await window.DTK_CLOUD.push(S); b.disabled=false; b.textContent=res.ok?"Sauvé sur GitHub ✓":(res.error||"Échec"); if(res.ok)toast("Profil sauvé sur GitHub ✓","ok"); return; }
    if(a==="ghpull"){ b.textContent="Chargement…"; b.disabled=true; const res=await window.DTK_CLOUD.pull(); if(res.ok){ const o=migrate(res.data); if(o){ S=o; closeModal(); save(); render(); startTicker(); toast("Profil chargé depuis GitHub ✓","ok"); return; } b.disabled=false; b.textContent="Sauvegarde illisible"; } else { b.disabled=false; b.textContent=res.error||"Échec"; } return; }
    if(a==="ghout"){ window.DTK_CLOUD.disconnect(); toast("GitHub déconnecté","ok"); openSaveMenu(); return; }
    closeModal();
  });
}

/* ===== modales ===== */
function openModal(h){ $("card").innerHTML=h; $("modal").classList.add("on"); }
function closeModal(){ $("modal").classList.remove("on"); rpHands=false; try{ rpStopListen(); }catch(e){} }

/* ===== câblage ===== */
$("reset").onclick=()=>{ if(confirm("Nouvelle partie ? Cela repart d'un profil vierge et efface l'historique des conversations.")){
  // Coupe net la voix + le micro de la session en cours avant de repartir.
  try{ if(window.DTK_TTS) window.DTK_TTS.stop(); }catch(e){}
  try{ rpStopListen(); }catch(e){}
  rpHands=false; rpOpen=false; _voiceKicked=false;
  rpForgetAll(); const after=(st)=>{ S=st; rpSeedWelcome(); save(); render(); startTicker(); rpGreetSoon(); }; if(window.DTK_onboarding){ window.DTK_onboarding(after); } else { S=freshState(); rpSeedWelcome(); save(); render(); startTicker(); rpGreetSoon(); } } };
$("savemenu").onclick=openSaveMenu;
$("t-staff").onclick=openStaff;
$("t-rp").onclick=rpPicker;
$("t-aide").onclick=openAide;
$("t-son").onclick=()=>{ S.sfx=!S.sfx; if(S.sfx)beep(660,.12,"sine"); save(); render(); };
$("t-voix").onclick=()=>{ const on=!(window.DTK_TTS&&window.DTK_TTS.enabled()); if(window.DTK_TTS)window.DTK_TTS.setEnabled(on); if(on)beep(660,.1,"sine"); render(); if(on)toast("Voix activée — nécessite le serveur auto-hébergé + une clé TTS","ok"); };
$("modal").onclick=e=>{ if(e.target===$("modal")) closeModal(); };
document.addEventListener('keydown',e=>{ if(e.key==='Escape'){ if($("modal").classList.contains("on")) closeModal(); else if(rpOpen) rpCollapse(); } });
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
const EGG=["DTK : viser haut, aller en orbite.","Ad astra — mais d'abord, la checklist.","Tout vient de ta vraie partie KSP.","Bounty approuve ce lanceur. 🐾"];
$("logo").onclick=()=>{ toast(EGG[eggI%EGG.length],"ok"); eggI++; beep(720,.1,"sine"); };

/* ===== démarrage ===== */
function start(data){
  const m=migrate(data);
  if(m){ S=m; render(); startTicker(); return; }
  const local=loadLocal();
  if(local){ S=local; save(); rpSeedWelcome(); render(); startTicker(); rpGreetSoon(); return; }
  if(window.DTK_onboarding){ window.DTK_onboarding(function(st){ S=st; rpSeedWelcome(); save(); render(); startTicker(); rpGreetSoon(); }); }
  else { S=freshState(); rpSeedWelcome(); render(); startTicker(); rpGreetSoon(); }
}
window.DTK_newState=freshState;
window.claude?.hot?.snapshot?.(()=>S);
if(window.claude?.hot?.ready) window.claude.hot.ready(start); else start(window.claude?.hot?.data);
