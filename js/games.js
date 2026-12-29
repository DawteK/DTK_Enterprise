"use strict";
/* ===== DTK Enterprise — les parties du joueur =====
   Plusieurs parties dans ce navigateur, chacune avec son identité (entreprise, directeur,
   secrétaire, équipe, journal), sa mémoire de conversations (mem) et sa sauvegarde KSP (ksp).
   Si GitHub est connecté, toutes les parties sont fusionnées avec celles du compte. */
(function(){
  const KEY="dtk_games";
  const blank=()=>({v:5,games:{},deleted:{}});
  function read(){
    try{ const d=JSON.parse(localStorage.getItem(KEY)); if(d&&d.games) return Object.assign(blank(),d); }catch(e){}
    return null;
  }
  function write(d){ try{ localStorage.setItem(KEY,JSON.stringify(d)); return true; }catch(e){ return false; } }
  const newId=()=>"g"+Date.now().toString(36)+Math.random().toString(36).slice(2,6);
  // Une partie d'avant le choix des parties : sa mémoire était rangée sous le nom de l'entreprise.
  function adopt(s,id){ s.id=s.id||id||newId(); s.mem=s.mem||s.company||s.id; s.updated=s.updated||Date.now(); return s; }

  function all(){
    let d=read();
    if(!d){
      d=blank();
      const old=window.DTK_loadLegacy&&window.DTK_loadLegacy();   // l'ancienne sauvegarde reste en place, intacte
      if(old){ adopt(old); d.games[old.id]=old; }
      write(d);
    }
    return d;
  }
  function list(){ return Object.values(all().games).sort((a,b)=>(b.updated||0)-(a.updated||0)); }
  function put(s){ const d=all(); s.updated=Date.now(); adopt(s); d.games[s.id]=s; delete d.deleted[s.id]; write(d); syncSoon(); return s; }
  function create(s){ s.id=newId(); s.mem=s.id; return put(s); }
  function remove(id){
    const d=all(), s=d.games[id]; if(!s) return;
    delete d.games[id]; d.deleted[id]=Date.now(); write(d);
    try{ Object.keys(localStorage).forEach(k=>{ if(k.indexOf("dtk_rp:"+s.mem+":")===0||k==="dtk_greeted:"+s.mem) localStorage.removeItem(k); }); }catch(e){}
    fetch("/api/rp/forget",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({company:s.mem})}).catch(()=>{});
    syncSoon();
  }

  // Fusion : la version la plus récente de chaque partie gagne, une suppression ne ressuscite pas.
  function merge(a,b){
    const out=blank();
    [a,b].forEach(d=>Object.keys(d.deleted||{}).forEach(id=>{ out.deleted[id]=Math.max(out.deleted[id]||0,d.deleted[id]); }));
    [a,b].forEach(d=>Object.keys(d.games||{}).forEach(id=>{
      const g=d.games[id], cur=out.games[id];
      if((out.deleted[id]||0)>=(g.updated||0)) return;
      if(!cur||(g.updated||0)>(cur.updated||0)) out.games[id]=g;
    }));
    Object.keys(out.games).forEach(id=>delete out.deleted[id]);
    return out;
  }
  // Ancien format GitHub : une seule partie, sans liste.
  function fromCloud(data){
    if(data&&data.games) return Object.assign(blank(),data);
    const d=blank(), s=window.DTK_migrate&&window.DTK_migrate(data);
    if(s){ const twin=Object.values(all().games).find(g=>g.mem===(s.mem||s.company)); adopt(s,twin?twin.id:"gcloud"); if(twin) s.updated=0; d.games[s.id]=s; }
    return d;
  }
  let timer=null, running=null;
  const linked=()=>!!(window.DTK_CLOUD&&window.DTK_CLOUD.token());
  function syncSoon(){ if(!linked()) return; clearTimeout(timer); timer=setTimeout(sync,4000); }
  function sync(){
    if(!linked()) return Promise.resolve({ok:false});
    if(running) return running;
    running=(async()=>{
      const r=await window.DTK_CLOUD.pull();
      if(!r.ok&&!r.none) return r;            // lecture impossible : surtout ne rien écraser
      if(r.ok) write(merge(all(),fromCloud(r.data)));
      return window.DTK_CLOUD.push(all());
    })().finally(()=>{ running=null; });
    return running;
  }
  window.DTK_GAMES={list,put,create,remove,sync,merge};
})();
