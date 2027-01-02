"use strict";
/* ===== DTK Enterprise — validation des actions dans KSP =====
   L'équipe propose, une carte montre exactement ce qui va se passer, et rien ne part
   dans la partie sans « Valider » (ou un oui à la voix). Quatre cartes : l'écriture dans
   la sauvegarde (fonds, science, réputation), les réglages et le pilotage MechJeb, l'équipe,
   et les contrats de l'entreprise, qui ne touchent pas à KSP. */
(function(){
  const n=v=>(typeof v==="number")?v.toLocaleString("fr-CH",{maximumFractionDigits:2}):"—";
  const amt=(a,v)=>n(v)+(a.kind==="funds"&&typeof v==="number"?"\u00a0$":"");
  const NOM={funds:"Fonds",science:"Science",reputation:"Réputation"};

  function card(o){   // o : { box, url, tag, busyText, open:[états affichés], detail(a), end(a) }
    let seen=null, sending=false, lastHtml="";   // seen : action suivie dans cette page, pour n'annoncer son résultat qu'une fois
    function show(a){
      const box=document.getElementById(o.box); if(!box) return;
      if(a && seen===a.id && ["done","failed","unknown"].includes(a.status)){
        seen=null;
        logAdd(a.status==="done"?"good":"warn", o.end(a)); renderLog(); save();
        toast(a.result, a.status==="done"?"ok":"bad");
        if(o.done) o.done(a); else if(o.late||a.by==="bouton") rpActed(a);   // validé à la voix, le résultat est déjà dans sa réponse
      }
      const open=a&&o.open.includes(a.status);
      if(open) seen=a.id;
      box.hidden=!open;
      const busy=open&&(a.status!=="pending"||sending);
      const html=!open?"":`<div class="ka-main">
          <div class="ka-tag">${o.tag}</div>
          <div class="ka-label">${esc(a.label)}</div>
          ${o.detail(a)}
        </div>
        <div class="ka-btns">
          <button class="ka-yes" ${busy?"disabled":""}>${busy?o.busyText:o.yes||"Valider"}</button>
          <button class="ka-no" ${busy?"disabled":""}>Refuser</button>
        </div>`;
      if(html===lastHtml) return;      // ne pas recréer les boutons sous le curseur
      lastHtml=html; box.innerHTML=html;
      if(open){
        box.querySelector(".ka-yes").onclick=()=>send("confirm",a.id);
        box.querySelector(".ka-no").onclick=()=>send("cancel",a.id);
      }
    }
    async function send(what,id){
      if(sending) return; sending=true;
      try{
        const r=await fetch(o.url+"/"+what,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id})});
        const j=await r.json(); sending=false; show(j.action);
        if(!j.ok&&j.action&&j.action.status==="pending") toast(j.msg,"bad");   // refusé sans rien changer : dire pourquoi
        else if(what==="cancel"&&j.ok) toast(j.msg,"ok");
      }catch(e){ sending=false; toast("Serveur DTK injoignable : vérifie dans KSP avant de recommencer.","bad"); }
    }
    async function refresh(){
      if(sending) return;
      try{ const r=await fetch(o.url,{cache:"no-store"}); if(r.ok&&!sending){ const j=await r.json(); show("action" in j&&typeof j.action!=="string"?j.action:j); } }catch(e){}
    }
    return refresh;
  }

  const cards=[
    card({ box:"kspAction", url:"/api/mod", tag:"Action dans KSP · ton accord est requis", busyText:"Application…", open:["pending","applying"],
      detail:a=>`<div class="ka-calc">${NOM[a.kind]||""} : ${amt(a,a.before)} → ${a.kind==="reputation"?"environ ":""}<b>${amt(a,a.after)}</b></div>${a.reason?`<div class="ka-reason">${esc(a.reason)}</div>`:""}`,
      end:a=>a.result+(a.status==="done"&&a.reason?" Motif : "+a.reason+".":"") }),
    card({ box:"flyAction", late:true, url:"/api/fly", tag:"MechJeb · ton accord est requis", busyText:"Un instant…", open:["pending","confirmed","running"],
      detail:a=>`${a.rows?`<dl class="ka-rows">${a.rows.map(r=>`<div><dt>${esc(r[0])}</dt><dd>${esc(r[1])}</dd></div>`).join("")}</dl>`:""}${(a.notes||[]).map(t=>`<div class="ka-warn">${esc(t)}</div>`).join("")}<div class="ka-reason">${{abort:"Tu reprends les commandes du vaisseau actif.",regler:"Rien ne sera lancé : seuls ces réglages changent dans MechJeb."}[a.action]||"MechJeb prendra les commandes du vaisseau actif."}</div>`,
      end:a=>a.result }),
    card({ box:"teamAction", url:"/api/equipe", tag:"Équipe · ton accord est requis", busyText:"Un instant…", open:["pending"], done:a=>{ if(a.status==="done"&&a.by==="bouton") hrDecided(a); },
      detail:a=>`<div class="ka-reason">${esc([a.detail,a.reason&&"Motif : "+a.reason].filter(Boolean).join(". "))}</div>`,
      end:a=>a.result }),
    card({ box:"firmAction", url:"/api/entreprise", tag:"Contrat · à signer", yes:"Signer", busyText:"Un instant…", open:["pending"],
      detail:a=>`${a.effect?`<div class="ka-calc">${esc(a.effect)}</div>`:""}<ul class="ka-clauses">${a.clauses.map(t=>`<li>${esc(t)}</li>`).join("")}</ul>${a.reason?`<div class="ka-reason">Motif : ${esc(a.reason)}</div>`:""}`,
      end:a=>a.result })
  ];
  const refresh=()=>Promise.all(cards.map(r=>r()));
  async function loop(){ await refresh(); setTimeout(loop,4000); }
  window.DTK_MOD={refresh};
  loop();
})();
