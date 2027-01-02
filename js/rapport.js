"use strict";
/* ===== DTK Enterprise — rapport de dépannage =====
   Le joueur lit tout ce que contient le rapport, le copie en un clic, ou l'envoie automatiquement. */
(function(){
  const h=s=>String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const post=(u,b)=>fetch(u,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)});
  const tell=b=>post("/api/rapport/page",b).catch(()=>{});
  let sent=0;
  function error(t){ if(sent++<30) tell({erreur:String(t).slice(0,300)}); }   // une erreur en boucle ne doit pas inonder le serveur
  window.addEventListener("error",e=>error((e.message||"erreur")+(e.filename?" ("+e.filename.split("/").pop()+":"+e.lineno+")":"")));
  window.addEventListener("unhandledrejection",e=>error((e.reason&&e.reason.message)||e.reason||"promesse refusée"));

  // État du micro sans l'allumer ni donner le nom de l'appareil.
  async function look(){
    let micro="non pris en charge";
    try{
      if(navigator.mediaDevices&&navigator.mediaDevices.getUserMedia){
        const n=(await navigator.mediaDevices.enumerateDevices()).filter(d=>d.kind==="audioinput").length;
        let p="inconnue"; try{ p={granted:"accordée",denied:"refusée",prompt:"pas encore demandée"}[(await navigator.permissions.query({name:"microphone"})).state]||p; }catch(e){}
        micro=(n?"détecté":"aucun micro détecté")+", autorisation "+p;
      }
    }catch(e){ micro="illisible ("+e.name+")"; }
    const b=/(Electron|Edg|Firefox|Chrome)\/(\d+)/.exec(navigator.userAgent);
    await tell({micro,fenetre:innerWidth+" x "+innerHeight+(b?", "+b[1]+" "+b[2]:"")});
  }

  let dlg=null, r=null, msg="", busy=false;
  function draw(){
    const e=r&&r.envoi, wait='<span class="spin"></span> ';
    const auto=!e?"":busy?`<p role="status">${wait}Connexion et envoi. Si une page GitHub s'ouvre, connecte-toi et accepte.</p>`
      :e.on?`<p role="status">Envoi automatique activé${e.at?", dernier envoi à "+new Date(e.at).toLocaleTimeString("fr-CH",{hour:"2-digit",minute:"2-digit"}):""}. <button class="hm-text" data-rap="off">Couper</button></p>`
      :`<p>Envoi automatique : coupé. Il est réservé pour l'instant à l'auteur de DTK, vers son dossier privé sur GitHub. <button class="hm-text" data-rap="on">Activer</button></p>`;
    dlg.innerHTML=`<h2 class="hm-title">Rapport</h2><p>Il aide à trouver un problème. Il ne contient ni tes clés, ni tes conversations, ni le nom de tes parties. Voici tout son contenu :</p>
      ${r?r.text?`<pre class="rapTxt" tabindex="0">${h(r.text)}</pre>`:'<p class="hm-err" role="alert">Le programme DTK ne répond pas. Relance DTK, puis rouvre ce rapport.</p>':`<p role="status">${wait}Préparation…</p>`}
      ${auto}${!busy&&e&&e.error?`<p class="hm-err" role="alert">${h(e.error)} ${e.on?'<button class="hm-text" data-rap="on">Réessayer</button>':""}</p>`:""}
      <div class="hm-actions">${r&&r.text?`<button class="ob-next" data-rap="copy">${h(msg||"Copier le rapport")}</button>`:""}<button class="hm-text" data-rap="close">Fermer</button></div>`;
  }
  async function open(){
    if(!dlg){ dlg=document.createElement("dialog"); dlg.className="maj"; dlg.setAttribute("aria-label","Rapport"); document.body.appendChild(dlg); }
    r=null; msg=""; draw(); if(!dlg.open) dlg.showModal();
    await look();
    try{ r=await (await fetch("/api/rapport",{cache:"no-store"})).json(); }catch(e){ r={}; }
    draw();
  }
  async function copy(){
    try{ await navigator.clipboard.writeText(r.text); msg="Copié"; }
    catch(e){ getSelection().selectAllChildren(dlg.querySelector("pre")); msg="Sélectionné : fais Ctrl+C"; const s=msg; dlg.querySelector('[data-rap="copy"]').textContent=s; return; }   // redessiner perdrait la sélection
    draw();
  }
  async function auto(on){
    if(busy) return; busy=true; draw();
    try{ r.envoi=await (await post("/api/rapport/envoi",{on})).json(); }catch(e){ r.envoi.error="Le programme DTK ne répond pas."; }
    busy=false; draw();
  }
  document.addEventListener("click",e=>{
    const b=e.target.closest("[data-rap]"); if(!b) return;
    const a=b.dataset.rap;
    if(a==="open") open(); else if(a==="close") dlg.close(); else if(a==="copy") copy(); else auto(a==="on");
  });
  window.DTK_RAPPORT={open,error,foot:()=>'<p class="majV">Un souci ? <button class="hm-text" data-rap="open">Ouvrir le rapport</button></p>'};
  look();
})();
