"use strict";
/* ===== DTK Enterprise — écran d'accueil =====
   Au lancement on choisit sa partie, on en crée une, on connecte GitHub, on règle ses clés.
   Rien à éditer à la main : tout ce qu'il faut à une nouvelle personne est ici. */
(function(){
  const h=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const MODES={CAREER:"Carrière",SCIENCE_SANDBOX:"Science",SANDBOX:"Bac à sable"};
  async function api(path,body){
    try{
      const r=await fetch(path,body?{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{cache:"no-store"});
      return await r.json();
    }catch(e){ return null; }
  }
  function when(t){
    if(!t) return "";
    const d=new Date(t), day=x=>new Date(x).setHours(0,0,0,0), n=Math.round((day(Date.now())-day(t))/864e5);
    const hour=d.toLocaleTimeString("fr-CH",{hour:"2-digit",minute:"2-digit"});
    return n===0?"aujourd'hui à "+hour:n===1?"hier à "+hour:"le "+d.toLocaleDateString("fr-CH");
  }
  const saveLabel=s=>h(s.name)+(MODES[s.mode]?" · "+MODES[s.mode]:"")+" · jouée "+when(s.at);

  let ov=null, st=null, ksp=null, onPlay=null, view="home", timer=null, asking=null, linking=null, notice="", gh=null, last="";
  function overlay(){
    if(ov) return;
    ov=document.createElement("div"); ov.className="ob home"; ov.innerHTML='<main class="ob-card" aria-label="Accueil"></main>';
    document.body.appendChild(ov);
    document.getElementById("app").inert=true;      // le bureau derrière n'est ni cliquable ni lisible
  }
  function close(){
    clearTimeout(timer); gh=null; if(!ov) return;
    ov.remove(); ov=null; last=""; document.getElementById("app").inert=false;
  }
  const card=()=>ov.firstElementChild;
  // Ne redessine que si l'écran change, et jamais pendant une saisie : on perdrait le texte et le focus.
  function draw(force){
    if(!ov) return;
    const typing=card().contains(document.activeElement)&&/^(INPUT|SELECT)$/.test(document.activeElement.tagName);
    if(typing&&!force) return;
    const html=view==="settings"?settingsHtml():homeHtml();
    card().classList.toggle("wide",view==="home"&&!!st&&window.DTK_GAMES.list().length>0);
    if(html===last&&!force) return;
    const act=card().contains(document.activeElement)&&document.activeElement.dataset.a, id=act&&document.activeElement.dataset.id;
    last=html; card().innerHTML=html;
    if(act){ const b=[...card().querySelectorAll("[data-a]")].find(x=>x.dataset.a===act&&x.dataset.id===id); if(b) b.focus(); }
  }
  async function refresh(){
    clearTimeout(timer);
    [st,ksp]=await Promise.all([api("/api/status"),api("/api/ksp/saves")]);
    draw(); if(ov) timer=setTimeout(refresh,4000);
  }

  /* ---- Accueil ---- */
  function gameHtml(g,i){
    if(asking===g.id) return `<li class="hm-game ask"><div class="hm-main"><b>Supprimer « ${h(g.company)} » ?</b><span>Son équipe, son journal et ses conversations seront effacés${window.DTK_CLOUD.login()?", ici et sur GitHub":""}. Ta sauvegarde KSP ne bouge pas.</span></div>
      <button class="hm-btn" data-a="nodel">Garder</button><button class="hm-btn bad" data-a="del" data-id="${h(g.id)}">Supprimer</button></li>`;
    const saves=(ksp&&ksp.saves)||[], recent=saves.slice().sort((a,b)=>(b.at||0)-(a.at||0))[0], gone=g.ksp&&ksp&&ksp.bridge&&!saves.some(s=>s.name===g.ksp);
    const link=linking===g.id?`<div class="hm-link"><label for="hmKsp">Sauvegarde KSP suivie</label><select id="hmKsp" class="ob-in" data-id="${h(g.id)}">${options(g.ksp)}</select></div>`:"";
    return `<li class="hm-game"><button class="hm-play" data-a="play" data-id="${h(g.id)}"><b>${h(g.company)}</b>
        <span>${h(g.director)} · avec ${h((g.secretary||{}).name)}</span>
        <span>KSP : ${g.ksp?h(g.ksp)+(gone?" (introuvable sur cet ordinateur)":""):"la plus récente"+(recent?", "+h(recent.name):"")} · ouverte ${when(g.updated)}</span><span class="hm-go${i===0?" first":""}">${i===0?"Continuer":"Ouvrir"}</span></button>
      <div class="hm-side"><button class="hm-text" data-a="link" data-id="${h(g.id)}" aria-label="Changer la sauvegarde KSP de ${h(g.company)}">Partie KSP</button><button class="hm-text" data-a="askdel" data-id="${h(g.id)}" aria-label="Supprimer ${h(g.company)}">Supprimer</button></div>${link}</li>`;
  }
  function options(cur){
    const saves=((ksp&&ksp.saves)||[]).slice();
    if(cur&&!saves.some(s=>s.name===cur)) saves.push({name:cur,mode:"",at:0,gone:true});
    return `<option value="">La plus récente (automatique)</option>`+saves.map(s=>`<option value="${h(s.name)}"${s.name===cur?" selected":""}>${s.gone?h(s.name)+" · introuvable ici":saveLabel(s)}</option>`).join("");
  }
  function row(ok,title,text,btn){ return `<li class="hm-row"><span class="${ok?"su-ok":"su-no"}" aria-hidden="true">${ok?"✓":"○"}</span><div class="hm-main"><b>${title}</b><span>${text}</span></div>${btn||""}</li>`; }
  const setBtn=l=>`<button class="hm-btn" data-a="settings">${l}</button>`;
  function kspRow(){
    if(!ksp||!ksp.bridge) return row(false,"Kerbal Space Program","Le lien avec KSP n'est pas démarré. Il lui faut Python : installe-le depuis <a href=\"https://www.python.org/downloads/\" target=\"_blank\" rel=\"noopener\">python.org</a>, puis relance play.bat.");
    if(!ksp.root) return row(false,"Kerbal Space Program","KSP n'a pas été trouvé tout seul. Indique où il est installé.",setBtn("Indiquer"));
    const n=ksp.saves.length;
    return row(n>0,"Kerbal Space Program",n?n+" partie"+(n>1?"s":"")+" KSP trouvée"+(n>1?"s":"")+".":"KSP est trouvé, mais sans partie. Crée une Carrière dans le jeu, elle apparaîtra ici.");
  }
  function ghHtml(){
    const who=window.DTK_CLOUD.login();
    if(gh&&gh.code) return `<section class="hm-gh"><b>Connexion à GitHub</b><p>Copie ce code, puis colle-le sur la page GitHub qui s'ouvre.</p><output class="hm-code">${h(gh.code)}</output>
      <div class="hm-actions"><button class="ob-next" data-a="ghopen">Copier le code et ouvrir GitHub</button><button class="hm-text" data-a="ghcancel">Annuler</button></div><p role="status">${h(gh.msg||"J'attends ta validation sur GitHub…")}</p></section>`;
    if(gh&&gh.manual) return `<section class="hm-gh"><b>Connexion à GitHub</b><p>1. <a href="https://github.com/settings/tokens/new?scopes=gist&description=DTK%20Enterprise" target="_blank" rel="noopener">Ouvre cette page GitHub</a> et clique sur « Generate token » en bas.<br>2. Copie le jeton affiché et colle-le ici.</p>
      <label for="hmTok">Jeton GitHub</label><input id="hmTok" class="ob-in" type="password" autocomplete="off" spellcheck="false" placeholder="ghp_…">
      <div class="hm-actions"><button class="ob-next" data-a="ghtoken">Connecter</button><button class="hm-text" data-a="ghcancel">Annuler</button></div>${gh.msg?`<p role="alert" class="hm-err">${h(gh.msg)}</p>`:""}</section>`;
    return `<ul class="hm-rows">${who
      ?row(true,"GitHub : "+h(who),h((gh&&gh.msg)||"Tes parties sont enregistrées sur ton compte."),'<button class="hm-btn" data-a="ghout">Déconnecter</button>')
      :row(false,"GitHub (facultatif)",h((gh&&gh.msg)||"Retrouve tes parties sur tous tes ordinateurs."),'<button class="hm-btn" data-a="gh">Se connecter</button>')}</ul>`;
  }
  function homeHtml(){
    const games=window.DTK_GAMES.list(), first=!games.length;
    const head=`<h1 class="hm-title">DTK Enterprise</h1><p class="hm-sub">${first?"Ta carrière Kerbal Space Program, dirigée comme une vraie entreprise. Une secrétaire t'accueille, suit ta partie et te parle.":"Choisis une partie pour entrer dans ton bureau."}</p>`;
    if(!st) return head+(st===null&&refreshed?`<p class="hm-err" role="alert">Le programme DTK n'est pas démarré. Double-clique sur play.bat, puis reviens ici : la page se mettra à jour toute seule.</p>`:`<p class="hm-wait" role="status"><span class="spin"></span> Vérification de ton installation…</p>`);
    const ready=!!st.anthropic;
    return head+(notice?`<p class="hm-note" role="status">${h(notice)}</p>`:"")+
      `<div class="${first?"":"hm-cols"}"><div>`+(first?"":`<ul class="hm-games">${games.map(gameHtml).join("")}</ul>`)+
      `<div class="hm-actions"><button class="${first?"ob-next":"hm-btn"}" data-a="new">${first?"Créer ma première partie":"Nouvelle partie"}</button></div></div>
      <div><h2 class="hm-h">Préparation</h2><ul class="hm-rows">
      ${row(ready,"Conversation",ready?"Clé Claude enregistrée.":"Ajoute ta clé Claude pour que la secrétaire te réponde.",setBtn(ready?"Modifier":"Ajouter"))}
      ${row(st.tts&&st.openai,"Voix et micro",st.tts&&st.openai?"Clé OpenAI enregistrée.":"Ajoute ta clé OpenAI pour lui parler et l'entendre. Sans elle, tu discutes par écrit.",setBtn(st.openai?"Modifier":"Ajouter"))}
      ${kspRow()}</ul>${ghHtml()}</div></div>`;
  }

  /* ---- Réglages ---- */
  let setMsg={}, refreshed=false;
  function field(name,label,help,url,has){
    const m=setMsg[name];
    return `<section class="hm-field"><label for="hm-${name}">${label}</label><p>${help} <a href="${url}" target="_blank" rel="noopener">Obtenir une clé</a></p>
      <div class="hm-in"><input id="hm-${name}" class="ob-in" type="password" autocomplete="off" spellcheck="false" placeholder="${has?"Clé enregistrée. Colle-en une autre pour la remplacer.":"Colle ta clé ici"}"><button class="hm-btn" data-a="key" data-id="${name}">Enregistrer</button></div>
      ${m?`<p role="status" class="${m.ok?"hm-note":"hm-err"}">${m.busy?'<span class="spin"></span> ':""}${h(m.text)}</p>`:""}</section>`;
  }
  function settingsHtml(){
    const s=st||{}, m=setMsg.root;
    return `<h1 class="hm-title">Réglages</h1><p class="hm-sub">Tes clés restent sur cet ordinateur. Chaque service te facture directement ce que tu utilises, dans la limite de ${h(s.budget||50)} par mois fixée ici.</p>
      ${field("anthropic","Clé Claude","Elle fait réfléchir et répondre ton équipe.","https://console.anthropic.com/settings/keys",s.anthropic)}
      ${field("openai","Clé OpenAI (facultative)","Elle donne la voix et comprend ton micro.","https://platform.openai.com/api-keys",s.openai)}
      ${voiceHtml()}
      <section class="hm-field"><label for="hm-root">Dossier de KSP</label><p>${ksp&&ksp.root?"Trouvé : "+h(ksp.root):"C'est le dossier qui contient GameData. Dans Steam : clic droit sur le jeu, Gérer, Parcourir les fichiers locaux."}</p>
        <div class="hm-in"><input id="hm-root" class="ob-in" spellcheck="false" placeholder="C:\\…\\Kerbal Space Program"><button class="hm-btn" data-a="root">Enregistrer</button></div>
        ${m?`<p role="status" class="${m.ok?"hm-note":"hm-err"}">${m.busy?'<span class="spin"></span> ':""}${h(m.text)}</p>`:""}</section>
      <div class="hm-actions"><button class="ob-next" data-a="back">Terminé</button></div>`;
  }
  /* Voix de la secrétaire : écouter avec sa propre clé, puis choisir. */
  let vc=null, vsel="", vaud=null;
  async function loadVoice(){ vc=await api("/api/voice"); if(vc&&!vsel) vsel=vc.current; draw(); }
  function voiceHtml(){
    if(!vc||!vc.available) return "";
    const m=setMsg.voice, cur=vc.current;
    return `<section class="hm-field"><label for="hmVoice">Voix de la secrétaire</label><p>Écoute avant de choisir. Un extrait coûte moins d'un centime sur ta clé OpenAI.</p>
      <div class="hm-in"><select id="hmVoice" class="ob-in">${vc.voices.map(v=>`<option value="${h(v.id)}"${v.id===vsel?" selected":""}>${h(v.id[0].toUpperCase()+v.id.slice(1))} (${h(v.note)})${v.id===cur?" · utilisée":""}</option>`).join("")}</select>
      <button class="hm-btn" data-a="vplay"${m&&m.busy?" disabled":""}>Écouter</button><button class="hm-btn" data-a="vset"${vsel===cur?" disabled":""}>Utiliser</button></div>
      ${m?`<p role="status" class="${m.ok?"hm-note":"hm-err"}">${m.busy?'<span class="spin"></span> ':""}${h(m.text)}</p>`:""}</section>`;
  }
  async function playVoice(){
    const id=vsel; setMsg.voice={ok:true,busy:true,text:"Préparation de l'extrait…"}; draw(true);
    try{
      const r=await fetch("/api/voice/sample",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({voice:id})});
      if(!r.ok) throw new Error((await r.json()).error);
      if(vaud){ vaud.pause(); URL.revokeObjectURL(vaud.src); }
      try{ window.DTK_TTS.stop(); }catch(e){}
      vaud=new Audio(URL.createObjectURL(await r.blob())); await vaud.play(); setMsg.voice=null;
    }catch(e){ setMsg.voice={text:e.message||"Écoute impossible."}; }
    draw(true);
  }
  async function setVoice(){
    const r=await api("/api/voice/choose",{voice:vsel});
    setMsg.voice=r&&r.ok?{ok:true,text:"Voix enregistrée. Elle sert dès la prochaine réplique."}:{text:(r&&r.error)||"Le programme DTK ne répond pas."};
    await loadVoice(); draw(true);
  }
  async function saveKey(name){
    const v=document.getElementById("hm-"+name).value.trim();
    if(!v){ setMsg[name]={text:"Colle d'abord ta clé."}; return draw(true); }
    setMsg[name]={ok:true,busy:true,text:"Vérification de la clé…"}; draw(true);
    const r=await api("/api/setup/key",{name,key:v});
    setMsg[name]=r&&r.ok?{ok:true,text:r.checked?"Clé valide et enregistrée.":"Clé enregistrée, mais je n'ai pas pu la vérifier."}:{text:(r&&r.error)||"Le programme DTK ne répond pas."};
    st=await api("/api/status")||st; draw(true);
    if(name==="openai") loadVoice();
  }
  async function saveRoot(){
    const root=document.getElementById("hm-root").value.trim();
    setMsg.root={ok:true,busy:true,text:"Recherche de tes parties…"}; draw(true);
    await api("/api/ksp/root",{root});
    await new Promise(r=>setTimeout(r,2500));      // le pont relit le dossier et publie la liste
    ksp=await api("/api/ksp/saves")||ksp;
    setMsg.root=!ksp||!ksp.bridge?{text:"Dossier noté. Le lien avec KSP n'est pas démarré : relance play.bat."}:ksp.error?{text:ksp.error}:{ok:true,text:ksp.saves.length+" partie(s) KSP trouvée(s). Relance play.bat, KSP fermé, pour y installer le mod."};
    draw(true);
  }

  /* ---- GitHub ---- */
  async function ghStart(){
    gh={msg:"Connexion…"}; draw(true);
    const r=await api("/api/github/start",{});
    if(r&&r.code){ const mine=gh={code:r.code,url:r.url,wait:r.interval}; draw(true); return setTimeout(()=>ghPoll(mine),r.interval*1000); }
    gh=r&&!r.unavailable?{msg:r.error||"GitHub ne répond pas."}:{manual:true}; draw(true);
  }
  async function ghPoll(mine){
    if(gh!==mine||!ov) return;
    const r=await api("/api/github/poll",{});
    if(gh!==mine) return;
    if(!r||r.pending){ if(r&&r.interval) mine.wait=r.interval; return setTimeout(()=>ghPoll(mine),mine.wait*1000); }
    if(r.token) return ghLink(r.token);
    gh={msg:r.error}; draw(true);
  }
  async function ghLink(token){
    const manual=!!(gh&&gh.manual), r=await window.DTK_CLOUD.connect(token);
    if(!r.ok){ gh={manual,msg:r.error}; return draw(true); }
    await ghSync();
  }
  async function ghSync(){
    gh={msg:"Synchronisation de tes parties…"}; draw(true);
    const r=await window.DTK_GAMES.sync();
    gh=r.ok?null:{msg:"Synchronisation impossible : "+(r.error||"réessaie plus tard.")}; draw(true);
  }

  /* ---- Actions ---- */
  function play(g){
    try{ window.DTK_TTS.unlock(); }catch(e){}
    close(); onPlay(g);
  }
  async function act(a,id){
    const g=id&&window.DTK_GAMES.list().find(x=>x.id===id);
    if(a==="play"&&g) return play(g);
    if(a==="new"){
      clearTimeout(timer); ov.hidden=true;
      return window.DTK_onboarding(s=>{ const n=window.DTK_GAMES.create(s); close(); onPlay(n); },
        {saves:(ksp&&ksp.saves)||[],label:saveLabel,cancel:()=>{ ov.hidden=false; refresh(); }});
    }
    if(a==="settings"){ view="settings"; setMsg={}; loadVoice(); }
    else if(a==="vplay") return playVoice();
    else if(a==="vset") return setVoice();
    else if(a==="back"){ if(vaud) vaud.pause(); if(!onPlay) return close(); view="home"; }
    else if(a==="askdel"){ asking=id; linking=null; }
    else if(a==="nodel") asking=null;
    else if(a==="del"&&g){ window.DTK_GAMES.remove(id); asking=null; notice="« "+g.company+" » est supprimée."; }
    else if(a==="link"){ linking=linking===id?null:id; asking=null; }
    else if(a==="key") return saveKey(id);
    else if(a==="root") return saveRoot();
    else if(a==="gh") return ghStart();
    else if(a==="ghcancel") gh=null;
    else if(a==="ghout"){ window.DTK_CLOUD.disconnect(); gh=null; }
    else if(a==="ghtoken") return ghLink(document.getElementById("hmTok").value);
    else if(a==="ghopen"){ window.open(gh.url,"_blank","noopener"); try{ await navigator.clipboard.writeText(gh.code); }catch(e){} return; }
    draw(true);
    if(a==="settings"||a==="back") ov.scrollTop=0;
  }
  function wire(){
    ov.onclick=e=>{ const b=e.target.closest("[data-a]"); if(b) act(b.dataset.a,b.dataset.id); };
    ov.onchange=e=>{ if(e.target.id==="hmVoice"){ vsel=e.target.value; setMsg.voice=null; return draw(true); }
      if(e.target.id!=="hmKsp") return;
      const g=window.DTK_GAMES.list().find(x=>x.id===e.target.dataset.id); if(g){ g.ksp=e.target.value; window.DTK_GAMES.put(g); } linking=null; draw(true); };
    ov.onkeydown=e=>{ if(e.key==="Enter"&&e.target.tagName==="INPUT"){ const b=e.target.closest("section").querySelector("button"); if(b) b.click(); } };
  }
  async function open(cb){
    onPlay=cb; view="home"; overlay(); wire(); draw(true);
    await refresh(); refreshed=true; draw();
    if(window.DTK_CLOUD.token()) ghSync();
  }
  // Depuis le bureau : uniquement les réglages, puis retour à la partie.
  function settings(){ if(ov) return; onPlay=null; view="settings"; setMsg={}; overlay(); wire(); draw(true); refresh(); }
  window.DTK_HOME={open,settings};
})();
