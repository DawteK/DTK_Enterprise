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

  let ov=null, st=null, ksp=null, onPlay=null, onBack=null, view="home", timer=null, asking=null, linking=null, notice="", gh=null, last="";
  function overlay(){
    if(ov) return;
    ov=document.createElement("div"); ov.className="ob home"; ov.innerHTML='<main class="ob-card" aria-label="Accueil"></main>';
    document.body.appendChild(ov);
    document.getElementById("app").inert=true;      // le bureau derrière n'est ni cliquable ni lisible
  }
  function close(){
    clearTimeout(timer); gh=null; if(!ov) return;
    ov.remove(); ov=null; last=""; document.getElementById("app").inert=false; stopVoice();
    const f=onBack; onBack=null; if(f) f();
  }
  const card=()=>ov.firstElementChild;
  // Ne redessine que si l'écran change, et jamais pendant une saisie : on perdrait le texte et le focus.
  function draw(force){
    if(!ov) return;
    const typing=card().contains(document.activeElement)&&/^(INPUT|SELECT)$/.test(document.activeElement.tagName);
    if(typing&&!force) return;
    if(view==="home"&&st) now=window.DTK_GAMES.pair(ksp);
    const any=now.rows.length+now.loose.length>0, html=view==="settings"?settingsHtml():homeHtml();
    card().classList.toggle("wide",view==="home"&&!!st&&any);
    if(html===last&&!force) return;
    const act=card().contains(document.activeElement)&&document.activeElement.dataset.a, id=act&&document.activeElement.dataset.id;
    last=html; card().innerHTML=html;
    if(act){ const b=[...card().querySelectorAll("[data-a]")].find(x=>x.dataset.a===act&&x.dataset.id===id); if(b) b.focus(); }
  }
  async function refresh(){
    clearTimeout(timer);
    [st,ksp]=await Promise.all([api("/api/status"),api("/api/ksp/saves")]);
    if(st&&st.app) await appStep();
    draw(); if(ov) timer=setTimeout(refresh,4000);
  }

  /* ---- Application Windows : reprise des parties du navigateur, lancement de KSP ---- */
  let rep=null, autoKsp=null;   // autoKsp : case cochée ici, pas encore relue du serveur
  async function appStep(){
    rep=await api("/api/reprise");
    if(!rep||!rep.ready) return;
    const r=await api("/api/reprise/take",{}); rep=null;
    if(!r||!r.data) return;
    const n=window.DTK_GAMES.importAll(r.data);
    notice=n<0?"Tes parties n'ont pas pu être enregistrées : il n'y a plus de place.":n?n+" partie"+(n>1?"s reprises":" reprise")+" de ton navigateur, avec leurs conversations.":"Ces parties étaient déjà ici.";
  }
  const repOn=()=>!!(st&&st.app&&rep);
  function repNote(){
    if(!repOn()) return "";
    return rep.empty?'<p class="hm-note" role="status">Aucune partie DTK dans le navigateur qui s\'est ouvert. Tu jouais dans un autre ? Ouvre http://localhost:8787/reprise dedans.</p>'
      :rep.waiting?'<p class="hm-note" role="status"><span class="spin"></span> Je reprends tes parties depuis ton navigateur…</p>':"";
  }
  function repHtml(){
    return st&&st.app?`<section class="hm-field"><label>Parties de l'ancienne version</label><p>Si tu jouais dans ton navigateur, tes parties et tes conversations peuvent revenir ici. Rien n'y est effacé.</p>${repNote()}<div class="hm-actions"><button class="hm-btn" data-a="reprise">Reprendre mes parties</button></div></section>`:"";
  }
  const autoOn=()=>autoKsp!==null?autoKsp:st.game.auto!==false;
  // Tout ce que le bouton va changer dans KSP est écrit ici, avant le clic.
  function gameRow(n){
    const g=st.game, title="Kerbal Space Program", busy=t=>row(false,title,'<span class="spin"></span> '+t);
    if(g.phase==="install") return busy("J'installe les mods. Laisse KSP fermé, cela peut prendre quelques minutes.");
    if(g.phase) return busy("KSP se lance…");
    if(g.running) return row(true,title,st.live?"KSP est ouvert, en liaison directe avec DTK.":"KSP est ouvert. Charge ta partie dans le jeu : la liaison se fait toute seule.");
    const names={kRPC:"kRPC (le vol en direct)",MechJeb2:"MechJeb2 (le pilote automatique)",ContractConfigurator:"Contract Configurator (les missions)"};
    const add=g.needs.filter(x=>x.todo==="install").map(x=>names[x.id]), has=t=>g.needs.some(x=>x.todo===t), say=[];
    if(add.length) say.push("Il manque "+add.join(", ")+".");
    if(has("update")) say.push("Ton kRPC est trop ancien pour DTK : je le mets à jour, et ses compléments avec.");
    if(has("settings")) say.push("kRPC attend un clic à chaque partie : je règle son démarrage automatique.");
    if(add.length||has("update")) say.push("J'utilise CKAN, le gestionnaire de mods de KSP. "+(g.ckan?"Tes autres mods restent en place.":"Rien à télécharger toi-même.")+" Dossier : "+ksp.root);
    if(!say.length) say.push((n?n+" partie"+(n>1?"s":"")+" KSP trouvée"+(n>1?"s":"")+". ":"Crée une Carrière dans le jeu, elle apparaîtra ici. ")+"Tout est prêt.");
    return row(!g.needs.length,title,(g.error?`<em class="hm-err" role="alert">${h(g.error)}</em>`:"")+h(say.join(" ")),`<button class="hm-btn" data-a="launch">${g.needs.length?"Installer et lancer":"Lancer KSP"}</button>`)
      +`<li><label class="hm-pick"><input type="checkbox" data-auto${autoOn()?" checked":""}><span>Ouvrir KSP en même temps que DTK</span></label></li>`;
  }

  /* ---- Accueil ---- */
  const cap=s=>MODES[s.mode]||"Partie KSP";
  const sec=g=>h((g.secretary||{}).name);
  // Une ligne par sauvegarde KSP, avec la partie DTK qui lui appartient (ou pas encore commencée).
  function saveHtml(r,i){
    const s=r.save, g=r.game, n=h(s.name);
    if(r.reborn) return `<li class="hm-game ask"><div class="hm-main"><b>${n}</b><span>Cette sauvegarde a été effacée puis recréée dans KSP. Ton équipe et tes conversations avec ${sec(g)} datent de l'ancienne.</span></div>
      <button class="hm-btn" data-a="keep" data-id="${h(g.id)}">Les garder</button><button class="hm-btn" data-a="fresh" data-id="${h(g.id)}">Repartir à neuf</button></li>`;
    const label=g?(i===0?"Continuer":"Ouvrir"):"Commencer";
    return `<li class="hm-game${i===0?" big":""}"><button class="hm-play" data-a="${g?"play":"start"}" data-id="${h(g?g.id:s.name)}"><span class="hm-t"><b>${n}</b>
        <span>${cap(s)} · jouée ${when(s.at)}${g?"":" · pas encore de bureau"}</span>
        ${g?"<span>"+h(g.company)+", avec "+sec(g)+(g.auto?" · reliée automatiquement, vérifie que c'est la bonne":"")+"</span>":""}</span><span class="hm-go${i===0?" first":""}">${label}</span></button>
      ${g?optBtn(g):""}${optHtml(g)}</li>`;
  }
  // Partie DTK dont la sauvegarde KSP n'est pas (ou plus) là.
  function looseHtml(l){
    const g=l.game, r=l.renamed, live=ksp&&ksp.bridge&&ksp.saves.length;
    const why=!live?(g.ksp?"KSP : "+h(g.ksp):"Pas encore reliée à KSP"):r?`« ${h(g.ksp)} » s'appelle maintenant « ${h(r.name)} » ?`:g.ksp&&!ksp.saves.some(s=>s.name===g.ksp)?`« ${h(g.ksp)} » n'est plus dans KSP. Tes conversations sont gardées.`:"Choisis sa sauvegarde KSP avec « Options ».";
    return `<li class="hm-game"><button class="hm-play" data-a="play" data-id="${h(g.id)}"><span class="hm-t"><b>${h(g.company)}</b><span>${h(g.director)}, avec ${sec(g)}</span><span>${why}</span></span><span class="hm-go">Ouvrir</span></button>
      ${r?`<button class="hm-btn" data-a="rename" data-id="${h(g.id)}">Oui, relier</button>`:""}${optBtn(g)}${optHtml(g)}</li>`;
  }
  const optBtn=g=>`<button class="hm-text" data-a="link" data-id="${h(g.id)}" aria-expanded="${linking===g.id}" aria-label="Options de ${h(g.company)}">Options</button>`;
  function optHtml(g){
    if(!g||(linking!==g.id&&asking!==g.id)) return "";
    if(asking===g.id) return `<div class="hm-link ask"><div class="hm-main"><b>Effacer « ${h(g.company)} » ?</b><span>Son équipe, son journal et ses conversations seront effacés${window.DTK_CLOUD.login()?", ici et sur GitHub":""}. Ta sauvegarde KSP ne bouge pas.</span></div>
      <button class="hm-btn" data-a="nodel">Garder</button><button class="hm-btn bad" data-a="del" data-id="${h(g.id)}">Effacer</button></div>`;
    const free=now.rows.filter(r=>!r.game).map(r=>r.save), cur=now.rows.find(r=>r.game===g);
    return `<div class="hm-link"><label for="hmKsp">Sauvegarde KSP de « ${h(g.company)} »</label><select id="hmKsp" class="ob-in" data-id="${h(g.id)}">
      <option value=""${cur?"":" selected"}>Aucune</option>${(cur?[cur.save]:[]).concat(free).map(s=>`<option value="${h(s.name)}"${cur&&cur.save===s?" selected":""}>${saveLabel(s)}</option>`).join("")}</select>
      <button class="hm-text bad" data-a="askdel" data-id="${h(g.id)}">Effacer cette partie DTK</button></div>`;
  }
  // Décocher masque la partie sur cet ordinateur, sans rien effacer.
  function pickHtml(){
    const line=(k,name,sub)=>`<li><label class="hm-pick"><input type="checkbox" data-k="${h(k)}"${window.DTK_GAMES.hidden(k)?"":" checked"}><span class="hm-main"><b>${h(name)}</b><span>${sub}</span></span></label></li>`;
    return `<p class="hm-sub">Coche celles que tu veux voir ici. Décocher n'efface rien, ni dans KSP ni dans DTK.</p><ul class="hm-games">${now.rows.map(r=>line("s:"+r.save.name,r.save.name,cap(r.save)+" · jouée "+when(r.save.at)+(r.game?" · "+h(r.game.company):""))).join("")}${now.loose.map(l=>line("g:"+l.game.id,l.game.company,"Sans sauvegarde KSP")).join("")}</ul>
      <div class="hm-actions"><button class="ob-next" data-a="picked">Terminé</button></div>`;
  }
  let now={rows:[],loose:[]}, picking=false;
  function gamesHtml(){
    if(picking) return pickHtml();
    const G=window.DTK_GAMES, rows=now.rows.filter(r=>!G.hidden("s:"+r.save.name)), loose=now.loose.filter(l=>!G.hidden("g:"+l.game.id));
    const all=now.rows.length+now.loose.length, off=all-rows.length-loose.length;
    return (rows.length?`<ul class="hm-games">${rows.map(saveHtml).join("")}</ul>`:"")+
      (loose.length?(rows.length?'<h2 class="hm-h">Sans sauvegarde KSP</h2>':"")+`<ul class="hm-games">${loose.map(looseHtml).join("")}</ul>`:"")+
      (off===all?'<p class="hm-sub">Toutes tes parties sont masquées.</p>':"")+
      `<div class="hm-actions"><button class="hm-btn" data-a="pick">Choisir les parties affichées</button>${off?`<span class="hm-count">${off} masquée${off>1?"s":""}</span>`:""}</div>
      ${now.rows.length?'<p class="hm-tip">Pour une nouvelle partie, crée-la dans KSP : elle apparaîtra ici toute seule.</p>':""}`;
  }
  function row(ok,title,text,btn){ return `<li class="hm-row"><span class="${ok?"su-ok":"su-no"}" aria-hidden="true">${ok?"✓":"○"}</span><div class="hm-main"><b>${title}</b><span>${text}</span></div>${btn||""}</li>`; }
  const setBtn=l=>`<button class="hm-btn" data-a="settings">${l}</button>`;
  function kspRow(){
    if(!ksp||!ksp.bridge) return row(false,"Kerbal Space Program",st.app?"Le lien avec KSP démarre…":"Le lien avec KSP n'est pas démarré. Il lui faut Python : installe-le depuis <a href=\"https://www.python.org/downloads/\" target=\"_blank\" rel=\"noopener\">python.org</a>, puis relance play.bat.");
    if(!ksp.root) return row(false,"Kerbal Space Program","KSP n'a pas été trouvé tout seul. Indique où il est installé.",setBtn("Indiquer"));
    const n=ksp.saves.length;
    if(st.game) return gameRow(n);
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
  const adult=()=>{ try{ return localStorage.getItem("dtk_adulte")==="1"; }catch(e){ return true; } };
  function homeHtml(){
    const none=!(now.rows.length+now.loose.length), first=!window.DTK_GAMES.list().length;
    const title=first?"Bienvenue dans DTK Enterprise":"Tes carrières spatiales";
    const subtitle=first
      ?"Ton centre de direction pour Kerbal Space Program. DTK suit tes carrières, ton équipe et les opérations de l'entreprise."
      :"Chaque sauvegarde KSP peut avoir son propre bureau, son équipe et son historique.";
    const intro=`<header class="startIntro">
      <div class="startMark" aria-hidden="true">DTK</div>
      <div class="startIntroText"><span class="startEyebrow">CENTRE DE DIRECTION · APPLICATION LOCALE</span><h1 class="hm-title">${title}</h1><p class="hm-sub">${subtitle}</p></div>
      <span class="startVersion">DTK Enterprise</span>
    </header>`;
    if(!st) return intro+`<section class="startConnection" role="status">${st===null&&refreshed?'<b class="hm-err">Le programme DTK ne répond pas.</b><p>Relance DTK puis reviens ici. La page se met à jour automatiquement.</p>':'<span class="spin"></span><span>Vérification de ton installation…</span>'}</section>`;
    if(!adult()) return intro+window.DTK_MAJ.note()+`<section class="hm-field startAdult"><label>Réservé aux 18 ans et plus</label><p>Tes employés parlent en adultes : humour noir, rivalités, alcool et sujets graves. Cette question ne revient pas.</p><div class="hm-actions"><button class="ob-next" data-a="adulte">J'ai 18 ans ou plus</button></div></section>`;
    const ready=!!st.anthropic;
    const statusBits=[
      `<span class="startStatus ${ksp&&ksp.bridge?"ok":"pending"}">${ksp&&ksp.bridge?"Pont KSP détecté":"Pont KSP en attente"}</span>`,
      `<span class="startStatus ${ready?"ok":"pending"}">${ready?"IA connectée":"IA à configurer"}</span>`
    ].join("");
    const careerContent=none
      ?`<div class="startEmpty">
          <span class="startEmptyIcon" aria-hidden="true">✦</span>
          <h3>Aucune carrière à afficher</h3>
          <p>Crée d'abord une carrière dans Kerbal Space Program. Elle apparaîtra ici automatiquement. Tu pourras ensuite créer son bureau DTK et constituer ton équipe.</p>
          <button class="ob-next" data-a="new">Créer le bureau de ma première carrière</button>
          ${ksp&&ksp.root?'<small>KSP est détecté : lance le jeu pour créer ou charger une carrière.</small>':'<small>Le chemin de KSP doit être configuré dans le panneau de préparation.</small>'}
        </div>`
      :gamesHtml();
    return intro+window.DTK_MAJ.note()+repNote()+(notice?`<p class="hm-note startNotice" role="status">${h(notice)}</p>`:"")+
      `<div class="startStatusLine">${statusBits}</div>
      <div class="startGrid">
        <section class="startCareers">
          <div class="startPanelHead"><div><span class="startEyebrow">ESPACE DE TRAVAIL</span><h2>Mes carrières</h2><p>${none?"Les sauvegardes apparaîtront après le premier lancement de KSP.":"Choisis une sauvegarde pour reprendre ton entreprise."}</p></div>
            <span class="startCount">${now.rows.length+now.loose.length} partie(s)</span></div>
          ${careerContent}
          ${!none?`<div class="startCareerFooter"><button class="hm-text" data-a="pick">Organiser les parties affichées</button><span>Masquer une partie ne supprime aucune donnée.</span></div>`:""}
        </section>
        <aside class="startSetup">
          <div class="startPanelHead"><div><span class="startEyebrow">ÉTAT DU SYSTÈME</span><h2>Préparation</h2><p>Les services nécessaires à ton bureau.</p></div></div>
          <ul class="hm-rows">
            ${row(ready,"Conversation",ready?"Clé Claude enregistrée.":"Configure Claude pour permettre à tes employés de répondre.",setBtn(ready?"Modifier":"Configurer"))}
            ${row(st.tts&&st.openai,"Voix et micro",st.tts&&st.openai?"Clé OpenAI enregistrée.":"La conversation écrite fonctionne sans OpenAI. La voix et le micro nécessitent une clé.",setBtn(st.openai?"Modifier":"Configurer"))}
            ${kspRow()}
          </ul>
          ${ghHtml()}
          ${window.DTK_MAJ.foot()}
          ${window.DTK_RAPPORT.foot()}
        </aside>
      </div>`;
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
    return `<h1 class="hm-title">Réglages</h1><p class="hm-sub">Tes clés restent sur cet ordinateur${s.vault?', chiffrées par Windows':''}. Chaque service te facture directement ce que tu utilises, dans la limite de ${h(s.budget||50)} $ par mois fixée ici. <a href="https://github.com/DawteK/DTK_Enterprise/blob/claude/application-windows/SECURITE.md" target="_blank" rel="noopener">Ce que DTK garde et envoie</a>. Les répliques sont écrites par une IA : <a href="https://github.com/DawteK/DTK_Enterprise/issues/new" target="_blank" rel="noopener">signaler une réponse déplacée</a>.</p>
      ${field("anthropic","Clé Claude","Elle fait réfléchir et répondre ton équipe.","https://console.anthropic.com/settings/keys",s.anthropic)}
      ${field("openai","Clé OpenAI (facultative)","Elle donne la voix et comprend ton micro.","https://platform.openai.com/api-keys",s.openai)}
      ${modelHtml()}
      ${voiceHtml()}
      ${repHtml()}
      <section class="hm-field"><label for="hm-root">Dossier de KSP</label><p>${ksp&&ksp.root?"Trouvé : "+h(ksp.root):"C'est le dossier qui contient GameData. Dans Steam : clic droit sur le jeu, Gérer, Parcourir les fichiers locaux."}</p>
        <div class="hm-in"><input id="hm-root" class="ob-in" spellcheck="false" placeholder="C:\\…\\Kerbal Space Program"><button class="hm-btn" data-a="root">Enregistrer</button></div>
        ${m?`<p role="status" class="${m.ok?"hm-note":"hm-err"}">${m.busy?'<span class="spin"></span> ':""}${h(m.text)}</p>`:""}</section>
      <div class="hm-actions"><button class="ob-next" data-a="back">Terminé</button></div>`;
  }
  /* Modèle qui fait répondre l'équipe. */
  let mc=null;
  async function loadModel(){ mc=await api("/api/model"); draw(); }
  function modelHtml(){
    if(!mc||!mc.choices||!(st&&st.anthropic)) return "";
    const m=setMsg.model;
    return `<section class="hm-field"><label>Réflexion de l'équipe</label><p>Qui écrit les répliques de tes collègues. Le coût part sur ta clé Claude.</p>
      <ul class="hm-rows">${mc.choices.map(c=>`<li class="hm-row"><div class="hm-main"><b>${h(c.name)}${c.id===mc.current?" · utilisé":""}</b><span>${h(c.note)}</span></div>
      <button class="hm-btn" data-a="mset" data-id="${h(c.id)}" aria-label="Choisir ${h(c.name)}"${c.id===mc.current?" disabled":""}>Choisir</button></li>`).join("")}</ul>
      ${m?`<p role="status" class="${m.ok?"hm-note":"hm-err"}">${h(m.text)}</p>`:""}</section>`;
  }
  async function setModel(id){
    const r=await api("/api/model/choose",{id});
    setMsg.model=r&&r.ok?{ok:true,text:"Choix enregistré. Il sert dès la prochaine réplique."}:{text:(r&&r.error)||"Le programme DTK ne répond pas."};
    await loadModel(); draw(true);
  }
  /* Voix de la secrétaire : écouter avec sa propre clé, puis choisir. */
  let vc=null, vaud=null;
  async function loadVoice(){ vc=await api("/api/voice"); draw(); }
  function voiceHtml(){
    if(!vc||!vc.available) return "";
    const m=setMsg.voice, cur=vc.current;
    const name=v=>h(v.id[0].toUpperCase()+v.id.slice(1)), her=vc.voices.filter(v=>v.femme), rest=vc.voices.filter(v=>!v.femme), wait=m&&m.busy;
    const line=v=>`<li class="hm-row"><div class="hm-main"><b>${name(v)}${v.id===cur?" · utilisée":""}</b><span>${h(v.note)}${v.id===vplaying?" · en écoute":""}</span></div>
      <button class="hm-btn" data-a="vplay" data-id="${h(v.id)}" aria-label="Écouter ${name(v)}"${wait?" disabled":""}>Écouter</button><button class="hm-btn" data-a="vset" data-id="${h(v.id)}" aria-label="Choisir ${name(v)}"${v.id===cur?" disabled":""}>Choisir</button></li>`;
    return `<section class="hm-field"><label>Voix de la secrétaire</label><p>Toutes disent la même phrase : écoute, puis choisis. Un extrait coûte moins d'un centime sur ta clé OpenAI, une seule fois.</p>
      <div class="hm-actions"><button class="hm-btn" data-a="vall"${wait?" disabled":""}>Écouter toutes les voix féminines</button>${vplaying?'<button class="hm-text" data-a="vstop">Arrêter</button>':""}</div>
      <ul class="hm-rows">${her.map(line).join("")}</ul>
      <details${rest.some(v=>v.id===cur)?" open":""}><summary>Voix masculines et neutres</summary><ul class="hm-rows">${rest.map(line).join("")}</ul></details>
      ${m?`<p role="status" class="${m.ok?"hm-note":"hm-err"}">${m.busy?'<span class="spin"></span> ':""}${h(m.text)}</p>`:""}</section>`;
  }
  let vplaying="", vrun=0;
  function stopVoice(){ vrun++; vplaying=""; if(vaud){ vaud.pause(); URL.revokeObjectURL(vaud.src); vaud=null; } }
  // Les mêmes mots, une voix après l'autre.
  async function playVoices(ids){
    stopVoice(); window.DTK_TTS.stop(); const mine=vrun;
    try{
      for(const id of ids){
        setMsg.voice={ok:true,busy:true,text:"Préparation de l'extrait…"}; draw(true);
        const r=await fetch("/api/voice/sample",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({voice:id})});
        if(!r.ok) throw new Error((await r.json()).error);
        const son=await r.blob(); if(mine!==vrun||!ov) return;
        const a=vaud=new Audio(URL.createObjectURL(son)), end=new Promise(ok=>a.onended=a.onerror=ok);
        await a.play(); vplaying=id; setMsg.voice=null; draw(true);
        await end; if(mine!==vrun) return;
        URL.revokeObjectURL(a.src); vaud=null; vplaying="";
      }
    }catch(e){ if(mine!==vrun) return; stopVoice(); setMsg.voice={text:e.message||"Écoute impossible."}; }
    draw(true);
  }
  async function setVoice(id){
    const r=await api("/api/voice/choose",{voice:id});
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
    setMsg.root=!ksp||!ksp.bridge?{text:"Dossier noté. Le lien avec KSP n'est pas démarré : relance DTK."}:ksp.error?{text:ksp.error}:{ok:true,text:ksp.saves.length+" partie(s) KSP trouvée(s). "+(st&&st.app?"Le mod DTK s'y installe tout seul dès que KSP est fermé.":"Relance play.bat, KSP fermé, pour y installer le mod.")};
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
  function begin(save){      // premier bureau d'une sauvegarde ; nom et secrétaire repris de la dernière partie
    const last=window.DTK_GAMES.list()[0];
    clearTimeout(timer); ov.hidden=true;
    window.DTK_onboarding(s=>{ const n=window.DTK_GAMES.create(s); if(save) window.DTK_GAMES.link(n,save); close(); onPlay(n); },
      {company:save?save.name:"",who:last,cancel:()=>{ ov.hidden=false; refresh(); }});
  }
  async function act(a,id){
    const g=id&&window.DTK_GAMES.list().find(x=>x.id===id);
    if(a==="play"&&g){ delete g.auto; return play(g); }
    if(a==="new") return begin(null);
    if(a==="adulte"){ try{ localStorage.setItem("dtk_adulte","1"); }catch(e){} return draw(true); }
    if(a==="start"){ const r=now.rows.find(x=>x.save.name===id); return r&&begin(r.save); }
    if(a==="settings"){ view="settings"; setMsg={}; loadVoice(); loadModel(); }
    else if(a==="reprise"){ await api("/api/reprise/start",{}); rep={waiting:true}; window.open("/reprise","_blank"); }
    else if(a==="launch"){ await api("/api/ksp/launch",{go:true,auto:autoOn()}); st.game.phase=st.game.needs.length?"install":"start"; st.game.error=""; }
    else if(a==="vplay") return playVoices([id]);
    else if(a==="vall") return playVoices(vc.voices.filter(v=>v.femme).map(v=>v.id));
    else if(a==="vstop"){ stopVoice(); setMsg.voice=null; return draw(true); }
    else if(a==="vset") return setVoice(id);
    else if(a==="mset") return setModel(id);
    else if(a==="back"){ stopVoice(); if(!onPlay) return close(); view="home"; }
    else if(a==="pick"){ picking=true; linking=asking=null; }
    else if(a==="picked") picking=false;
    else if(a==="keep"&&g) window.DTK_GAMES.link(g,now.rows.find(r=>r.game&&r.game.id===id).save);
    else if(a==="fresh"&&g){ const s=now.rows.find(r=>r.game&&r.game.id===id).save; await api("/api/ksp/fresh",{save:s.name}); window.DTK_GAMES.link(g,null); return begin(s); }
    else if(a==="rename"&&g){ const l=now.loose.find(x=>x.game.id===id); if(l&&l.renamed){ await api("/api/ksp/renamed",{from:g.ksp,to:l.renamed.name}); notice="« "+g.company+" » suit maintenant « "+l.renamed.name+" »."; window.DTK_GAMES.link(g,l.renamed); } }
    else if(a==="askdel"){ asking=id; linking=null; }
    else if(a==="nodel") asking=null;
    else if(a==="del"&&g){ window.DTK_GAMES.remove(id); asking=null; notice="« "+g.company+" » est effacée. Sa sauvegarde KSP est intacte."; }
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
    ov.onchange=e=>{
      if("auto" in e.target.dataset){ autoKsp=e.target.checked; if(st.game.auto!==null) api("/api/ksp/launch",{auto:autoKsp}); return; }
      if(e.target.dataset.k){ window.DTK_GAMES.hide(e.target.dataset.k,!e.target.checked); return; }
      if(e.target.id!=="hmKsp") return;
      const g=window.DTK_GAMES.list().find(x=>x.id===e.target.dataset.id), r=now.rows.find(x=>x.save.name===e.target.value); if(g) window.DTK_GAMES.link(g,r&&r.save); linking=null; draw(true); };
    ov.onkeydown=e=>{ if(e.key==="Enter"&&e.target.tagName==="INPUT"){ const b=e.target.closest("section").querySelector("button"); if(b) b.click(); } };
  }
  async function open(cb){
    onPlay=cb; view="home"; overlay(); wire(); draw(true);
    await refresh(); refreshed=true; draw();
    let want=""; try{ want=sessionStorage.getItem("dtk_open")||""; sessionStorage.removeItem("dtk_open"); }catch(e){}
    const r=want&&now.rows.find(x=>x.save.name===want);   // « Ouvrir la partie X » depuis un autre bureau
    if(r&&!r.reborn){ window.DTK_GAMES.hide("s:"+want,false); return r.game?play(r.game):begin(r.save); }
    if(window.DTK_CLOUD.token()) ghSync();
  }
  // Depuis le bureau : uniquement les réglages, puis retour à la partie.
  function settings(then){ if(ov) return; onPlay=null; onBack=then; view="settings"; setMsg={}; overlay(); wire(); draw(true); refresh(); loadVoice(); loadModel(); }
  window.DTK_HOME={open,settings};
})();
