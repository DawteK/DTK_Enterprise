"use strict";
/* ===== DTK Enterprise — mises à jour (application Windows) =====
   Prévient sur l'accueil et dans le menu ; tout se passe dans une petite fenêtre, en un clic. */
(function(){
  const h=s=>String(s==null?"":s).replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  let s={version:""}, dlg=null, timer=null, last="";
  const btn=document.getElementById("t-maj"), open=()=>dlg&&dlg.open;
  async function poll(){
    clearTimeout(timer);
    try{ s=await (await fetch("/api/maj",{cache:"no-store"})).json(); }catch(e){}   // pendant l'installation, le programme se ferme : on garde le dernier état
    draw(); timer=setTimeout(poll,open()?700:10000);
  }
  async function send(action){ try{ await fetch("/api/maj",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action})}); }catch(e){} setTimeout(poll,150); }
  const notes=()=>s.notes&&s.notes.length?`<h3 class="hm-h">Ce qui change</h3><ul>${s.notes.map(n=>`<li>${h(n)}</li>`).join("")}</ul>`:"";
  function html(){
    const wait=t=>`<p role="status"><span class="spin"></span> ${t}</p>`, later='<button class="hm-text" data-maj="fermer">Plus tard</button>', shut='<button class="hm-text" data-maj="fermer">Fermer</button>';
    const go=l=>`<button class="ob-next" data-maj="installer">${l}</button>`;
    let b="";
    if(s.etat==="cherche") b=wait("Recherche d'une mise à jour…");
    else if(s.etat==="dispo") b=`<p>La version ${h(s.nouvelle)} est disponible. Son téléchargement sécurisé démarre automatiquement ; tu peux continuer à travailler.</p>${notes()}${later}`;
    else if(s.etat==="telecharge") b=wait(`Téléchargement automatique : ${s.pct||0} %`)+`<progress max="100" value="${s.pct||0}" aria-label="Téléchargement"></progress>${later}`;
    else if(s.etat==="installe") b=wait("Installation. DTK va se fermer, puis se rouvrir.");
    else if(s.etat==="prete") b=`<p>La mise à jour ${h(s.nouvelle)} a été téléchargée et vérifiée. Elle s'installera automatiquement à la fermeture de DTK.</p>${notes()}<div class="hm-actions">${go("Redémarrer maintenant")}${later}</div>`;
    else b=`<p role="status">${s.etat==="a-jour"?"Tu as la dernière version.":"Aucune mise à jour trouvée pour l'instant."}</p><div class="hm-actions"><button class="hm-btn" data-maj="chercher">Rechercher à nouveau</button>${shut}</div>`;
    return `<h2 class="hm-title">${s.etat==="dispo"?"Nouvelle version de DTK":"Mise à jour de DTK"}</h2><p class="majV">Version installée : ${h(s.version)} (essai)</p>${b}`;
  }
  function draw(){
    if(btn){ btn.hidden=!s.version; btn.textContent=s.etat==="prete"?"Redémarrer pour mettre à jour":s.etat==="dispo"||s.etat==="telecharge"?"Téléchargement de la mise à jour":"Rechercher une mise à jour"; btn.classList.toggle("hot",s.etat==="prete"); }
    if(!open()) return;
    const t=html(); if(t!==last){ last=t; dlg.innerHTML=t; }
  }
  function show(){
    if(!dlg){ dlg=document.createElement("dialog"); dlg.className="maj"; dlg.setAttribute("aria-label","Mise à jour de DTK"); document.body.appendChild(dlg); }
    if(!dlg.open) dlg.showModal(); last=""; draw(); poll();
  }
  document.addEventListener("click",e=>{
    const b=e.target.closest("[data-maj]"); if(!b) return;
    const a=b.dataset.maj;
    if(a==="fermer") dlg.close();
    else if(a==="voir") show();
    else send(a);
  });
  if(btn) btn.onclick=()=>{ show(); if(s.etat!=="dispo") send("chercher"); };
  // Ligne affichée en haut de l'accueil.
  const note=()=>["dispo","telecharge","prete"].includes(s.etat)?`<div class="majNote"><span><b>${s.etat==="prete"?"La mise à jour "+h(s.nouvelle)+" est prête.":s.etat==="telecharge"?"Téléchargement de DTK : "+(s.pct||0)+" %":"La version "+h(s.nouvelle)+" est disponible. Téléchargement automatique."}</b> Tes données sont conservées.</span><button class="hm-btn" data-maj="voir">Voir</button></div>`:"";
  const foot=()=>s.version?`<p class="majV">DTK ${h(s.version)}, version d'essai. <button class="hm-text" data-maj="voir">Mise à jour</button></p>`:"";
  window.DTK_MAJ={note,foot};
  poll();
})();
