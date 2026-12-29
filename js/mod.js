"use strict";
/* ===== DTK Enterprise — validation des actions écrites dans KSP =====
   La secrétaire propose, cette carte montre exactement ce qui va changer,
   et rien ne part dans la partie sans « Valider » (ou un oui à la voix). */
(function(){
  let seen=null, sending=false, lastHtml="";   // seen : action suivie dans cette page, pour n'annoncer son résultat qu'une fois
  const n=v=>(typeof v==="number")?v.toLocaleString("fr-CH",{maximumFractionDigits:2}):"—";
  const NOM={funds:"Fonds",science:"Science",reputation:"Réputation"};

  function show(st){
    const box=document.getElementById("kspAction"); if(!box) return;
    const a=st&&st.action;
    if(a && seen===a.id && ["done","failed","unknown"].includes(a.status)){
      seen=null;
      logAdd(a.status==="done"?"good":"warn", a.result+(a.status==="done"&&a.reason?" Motif : "+a.reason+".":""));
      renderLog(); save();
      toast(a.result, a.status==="done"?"ok":"bad");
    }
    const open=a&&(a.status==="pending"||a.status==="applying");
    if(open) seen=a.id;
    box.hidden=!open;
    const busy=open&&(a.status==="applying"||sending);
    const html=!open?"":`<div class="ka-main">
        <div class="ka-tag">Action dans KSP · ton accord est requis</div>
        <div class="ka-label">${esc(a.label)}</div>
        <div class="ka-calc">${NOM[a.kind]||""} : ${n(a.before)} → ${a.kind==="reputation"?"environ ":""}<b>${n(a.after)}</b></div>
        ${a.reason?`<div class="ka-reason">${esc(a.reason)}</div>`:""}
      </div>
      <div class="ka-btns">
        <button class="ka-yes" ${busy?"disabled":""}>${busy?"Application…":"Valider"}</button>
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
      const r=await fetch("/api/mod/"+what,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id})});
      const j=await r.json(); sending=false; show(j);
      if(what==="cancel"&&j.ok) toast(j.msg,"ok");
    }catch(e){ sending=false; toast("Serveur DTK injoignable : vérifie dans KSP avant de recommencer.","bad"); }
  }
  async function refresh(){
    try{ const r=await fetch("/api/mod",{cache:"no-store"}); if(r.ok) show(await r.json()); }catch(e){}
  }
  async function loop(){ if(!sending) await refresh(); setTimeout(loop,4000); }
  window.DTK_MOD={refresh};
  loop();
})();
