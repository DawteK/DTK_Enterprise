"use strict";
/* ===== DTK Enterprise — chargement d'une partie =====
   Montre ce qui se prépare vraiment, et s'efface dès que c'est prêt : aucune attente ajoutée.
   Si KSP tarde, on peut entrer tout de suite, le bureau finit de se remplir tout seul. */
(function(){
  const MAX=15000;
  let until=0;
  const h=s=>String(s||"").replace(/[&<>"]/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  // ready : la promesse de l'entrée dans la partie côté serveur.
  async function run(game,ready){
    const first=((game.secretary||{}).name||"Noémie").split(/\s+/)[0];
    const steps=[["Programme DTK","wait",""],["Ta partie KSP","wait",game.ksp||""],[first,"wait",""],["Voix et micro","wait",""]];
    const set=(i,state,text)=>{ steps[i][1]=state; steps[i][2]=text; draw(); };
    let skip=null; const skipped=new Promise(r=>skip=r);
    const app=document.getElementById("app"), ov=document.createElement("div");
    ov.className="ob load";
    ov.innerHTML=`<main class="ob-card" aria-busy="true"><h1 class="hm-title">${h(game.company)}</h1><p class="hm-sub" role="status">Ouverture de ton bureau</p><ul class="ld"></ul><button class="hm-text" type="button">Entrer sans attendre</button></main>`;
    const ul=ov.querySelector("ul"); ov.querySelector("button").onclick=()=>skip();
    function draw(){ ul.innerHTML=steps.map(([t,s,x])=>`<li class="${s}"><span class="${s==="wait"?"spin":s==="ok"?"su-ok":"su-no"}" aria-hidden="true">${s==="wait"?"":s==="ok"?"✓":"○"}</span><b>${h(t)}</b><span>${h(x)}</span></li>`).join(""); }
    draw(); document.body.appendChild(ov); app.inert=true;
    until=Date.now()+MAX;
    const work=(async()=>{
      const ok=await ready;
      let st=null; try{ st=await (await fetch("/api/status",{cache:"no-store"})).json(); window.DTK_STATUS=st; window.DTK_LINK(st.link); }catch(e){}
      set(0,ok&&st?"ok":"no",ok&&st?"prêt":"ne répond pas, relance play.bat");
      set(2,st&&st.anthropic?"ok":"no",st&&st.anthropic?"à son poste":"clé Claude à ajouter");
      set(3,st&&st.openai&&st.tts?"ok":"no",st&&st.openai&&st.tts?"prêts":"clé OpenAI à ajouter, tu peux écrire");
      if(!st||!st.bridge){ until=0; return set(1,"no","lien avec KSP non démarré"); }
      while(Date.now()<until){
        await window.DTK_KSP.refresh();
        if(window.DTK_KSP.connected) return set(1,"ok",game.ksp||window.DTK_KSP.data.save_name||"lue");
        await wait(400);
      }
      set(1,"no","pas encore lue");
    })();
    await Promise.race([work,skipped]);
    app.inert=false; ov.classList.add("out"); setTimeout(()=>ov.remove(),200);
  }
  window.DTK_LOADING={run,waiting:()=>Date.now()<until&&!(window.DTK_KSP&&window.DTK_KSP.connected)};
})();
