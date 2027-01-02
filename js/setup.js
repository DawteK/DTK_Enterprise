/* ===== DTK Enterprise — checklist de mise en route =====
   Le site est la source de vérité : chaque condition passe au vert toute seule.
   Plus d'erreur d'ordre (lance le projet, puis KSP) ni de mauvais lien. */
(function(){
  function ico(ok){ return ok ? '<span class="su-ok">✓</span>' : '<span class="su-no">○</span>'; }
  const SET='<button class="hm-text" data-set>Ajouter ma clé</button>';
  function micOk(){ return !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder); }

  // Le jeu ne répond pas encore : dans l'application, un bouton suffit.
  function liveHint(st){
    const g=st.game, load="Charge ta partie dans KSP : la liaison se fait toute seule.";
    if(!g) return "Lance KSP et charge ta partie. La liaison se fait toute seule, sinon ouvre kRPC dans le jeu et clique « Start server ».";
    if(g.phase) return g.phase==="install"?"J'installe les mods, laisse KSP fermé…":"KSP se lance…";
    if(g.running) return load+(g.needs.length?" Il reste un réglage à faire : ferme KSP, puis relance-le depuis DTK.":"");
    return (g.error?esc(g.error)+" ":"")+(g.needs.length?'Il manque des mods dans KSP. <button class="hm-text" data-prep>Voir et installer</button>':'<button class="hm-text" data-launch>Lancer KSP</button>');
  }

  function render(st){
    const box=document.getElementById("dtkSetup"); if(!box) return;

    if(!st){ // serveur injoignable = mauvaise adresse ou projet pas lancé
      box.hidden=false; box.className="dtkSetup warn";
      box.innerHTML=`<div class="su-head">⚠️ Mise en route</div>
        <div class="su-item"><span class="su-no">○</span> <b>Le programme DTK ne répond pas.</b> <span class="su-hint">Relance DTK Enterprise.</span></div>`;
      return;
    }

    const items=[
      [true,          "Programme démarré",       ""],
      [!!st.anthropic,"Clé Claude",  SET],
      [!!st.tts,      "Clé OpenAI pour la voix",       SET],
      [micOk(),       "Micro du navigateur",       "Ouvre le jeu dans un Firefox ou Chrome à jour."],
      [!!st.live,     "Connexion à KSP en direct",  liveHint(st)],
      [!!st.mod,      "Mod DTK dans KSP", esc(st.modHint||st.app?"Ferme KSP : DTK installe le mod tout seul. Puis relance KSP.":"Ferme KSP, relance play.bat (il installe le mod), puis relance KSP.")]
    ];
    const left=items.filter(i=>!i[0]).length;

    if(left===0){
      box.hidden=false; box.className="dtkSetup ok";
      box.innerHTML=`<div class="su-head">✓ Tout est prêt, patron — à toi de jouer.</div>`;
      clearTimeout(window.__suHide); window.__suHide=setTimeout(()=>{ const b=document.getElementById("dtkSetup"); if(b) b.hidden=true; }, 6000);
      return;
    }
    clearTimeout(window.__suHide);
    box.hidden=false; box.className="dtkSetup warn";
    const html=`<summary><span class="su-no">○</span> <span>Il reste ${left} étape${left>1?"s":""} : <b>${items.find(i=>!i[0])[1]}</b></span></summary>`+
      items.map(([ok,label,hint])=>`<div class="su-item ${ok?"done":""}">${ico(ok)} <b>${label}</b>${(!ok&&hint)?` <span class="su-hint">${hint}</span>`:""}</div>`).join("");
    if(box.__html===html && box.querySelector("details")) return;   // rien de neuf : on ne referme pas ce qu'il lit
    const was=box.querySelector("details"), open=!!(was&&was.open);
    box.__html=html; box.innerHTML=`<details${open?" open":""}>${html}</details>`;
    box.querySelectorAll("[data-launch]").forEach(b=>b.onclick=()=>{ b.disabled=true; b.textContent="KSP se lance…"; fetch("/api/ksp/launch",{method:"POST",headers:{"Content-Type":"application/json"},body:'{"go":true}'}).catch(()=>{}); });
    box.querySelectorAll("[data-prep]").forEach(b=>b.onclick=()=>window.DTK_openSave(""));
    box.querySelectorAll("[data-set]").forEach(b=>b.onclick=()=>window.DTK_HOME.settings());
  }

  function renderLink(l){
    const box=document.getElementById("kspLink"); if(!box) return;
    const q=s=>"« "+esc(s)+" »", home='<button class="hm-text" data-go="">Choisir une partie</button>';
    const html=!l?"":l.open?`<p><b>${l.sure?"KSP a ouvert ":"KSP semble avoir ouvert "}${q(l.open)}</b>. Ce bureau suit ${l.save?q(l.save):"une autre partie"} : je n'écris rien dans le jeu tant qu'ils diffèrent.</p>${l.known?`<button class="hm-text" data-go="${esc(l.open).replace(/"/g,"&quot;")}">Ouvrir le bureau de ${q(l.open)}</button>`:home}`
      :l.missing?`<p><b>${q(l.save)} n'est plus dans KSP.</b> Elle a été renommée ou supprimée.</p>${home}`
      :l.unlinked?`<p><b>Ce bureau n'est relié à aucune sauvegarde KSP.</b></p>${home}`:"";
    if(box.__html===html) return;
    box.__html=html; box.hidden=!html; box.innerHTML=html;
    const b=box.querySelector("[data-go]"); if(b) b.onclick=()=>window.DTK_openSave(b.dataset.go);
  }

  window.DTK_LINK=renderLink;
  async function poll(){
    let st=null;
    try{ const r=await fetch("/api/status",{cache:"no-store"}); st=await r.json(); }catch(e){ st=null; }
    window.DTK_STATUS=st;
    render(st); renderLink(st&&st.link);
    setTimeout(poll, 4000);
  }
  if(document.readyState==="loading") document.addEventListener("DOMContentLoaded", poll); else poll();
})();
