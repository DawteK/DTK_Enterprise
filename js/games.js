"use strict";
/* ===== DTK Enterprise — les parties du joueur =====
   Plusieurs parties dans ce navigateur, chacune avec son identité (entreprise, directeur,
   secrétaire, équipe, journal), sa mémoire de conversations (mem) et sa sauvegarde KSP (ksp).
   Une sauvegarde KSP = une partie, jamais deux. ksp vaut le nom du dossier, "" pour une partie
   d'avant cette règle (rattachée toute seule) et null si le joueur l'a laissée sans sauvegarde.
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
  // Mise à jour du lien KSP seulement : ne compte pas comme « jouée », l'ordre des parties ne bouge pas.
  function quiet(s){ const d=all(); if(!d.games[s.id]) return; d.games[s.id]=s; write(d); }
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

  /* ---- lien avec les sauvegardes KSP ---- */
  const local=(k,v)=>{ try{ if(v===undefined) return JSON.parse(localStorage.getItem(k))||{}; localStorage.setItem(k,JSON.stringify(v)); }catch(e){} return v||{}; };
  // Parties décochées : propre à cet ordinateur, rien n'est supprimé. Clés "s:dossier" ou "g:partie".
  const hidden=k=>!!local("dtk_hidden")[k];
  function hide(k,on){ const d=local("dtk_hidden"); if(on) d[k]=1; else delete d[k]; local("dtk_hidden",d); }
  // Date de création du dossier KSP, elle aussi propre à cet ordinateur : une partie effacée puis recréée en change.
  function link(g,s,silent){
    g.ksp=s?s.name:null; if(!silent) delete g.auto;
    if(s){ g.kspTitle=s.title||""; const b=local("dtk_born"); b[g.id]={s:s.name,at:s.born||0}; local("dtk_born",b); }
    if(silent) quiet(g); else put(g);
  }
  // ksp : la liste publiée par le pont. Rend { rows:[{save,game,reborn}], loose:[{game,renamed}] }.
  function pair(ksp){
    const saves=(ksp&&ksp.bridge&&ksp.saves)||[];
    if(!saves.length) return {rows:[],loose:list().map(game=>({game}))};
    const find=n=>saves.find(s=>s.name===n), taken=n=>list().some(g=>g.ksp===n);
    // Parties d'avant : la dernière jouée reprend la sauvegarde que l'assistant suivait, les autres attendent un choix.
    list().filter(g=>g.ksp===""||g.ksp===undefined).forEach((g,i)=>{
      const s=i===0&&ksp.current&&!taken(ksp.current)&&!hidden("s:"+ksp.current)&&find(ksp.current);
      if(s){ g.auto=true; link(g,s,true); } else { g.ksp=null; quiet(g); }
    });
    const born=local("dtk_born"), used={}, loose=[]; let learnt=false;
    const games=list();
    games.forEach(g=>{
      const s=g.ksp&&find(g.ksp);
      if(!s||used[s.name]) return loose.push({game:g});
      const b=born[g.id], known=b&&b.s===s.name&&b.at;
      if(!known&&s.born){ born[g.id]={s:s.name,at:s.born}; learnt=true; }
      const reborn=!!(known&&s.born&&Math.abs(b.at-s.born)>2000);
      if(!reborn&&s.title&&g.kspTitle!==s.title){ g.kspTitle=s.title; quiet(g); }
      used[s.name]={game:g,reborn};
    });
    if(learnt) local("dtk_born",born);
    // Dossier renommé : même date de création, ou même titre interne (KSP garde le titre d'origine).
    loose.forEach(l=>{
      const g=l.game, b=born[g.id]; if(!g.ksp||find(g.ksp)) return;
      const free=saves.filter(s=>!used[s.name]);
      const c=free.filter(s=>b&&b.at&&s.born===b.at), t=free.filter(s=>g.kspTitle&&s.title===g.kspTitle);
      if(loose.some(x=>x!==l&&x.game.ksp&&x.game.kspTitle===g.kspTitle)) t.length=0;   // une copie porte le même titre : au joueur de dire laquelle
      l.renamed=(c.length===1?c:t.length===1?t:[])[0];
    });
    const rows=saves.map(save=>Object.assign({save},used[save.name]));
    rows.sort((x,y)=>(y.game?1:0)-(x.game?1:0)||(x.game?(y.game.updated||0)-(x.game.updated||0):(y.save.at||0)-(x.save.at||0)));
    return {rows,loose};
  }
  // Données reprises d'un autre navigateur du même ordinateur (application Windows). Ce qui est déjà ici gagne.
  function importAll(d){
    const parse=k=>{ try{ return JSON.parse(d[k])||null; }catch(e){ return null; } };
    let inc=parse("dtk_games");
    if(!inc||!inc.games){
      inc=blank();
      const old=["dtk_save_v4","dtk_save_v3","dtk_save_v2"].map(parse).find(Boolean), s=old&&window.DTK_migrate&&window.DTK_migrate(old);
      if(s){ adopt(s); inc.games[s.id]=s; }
    }
    const before=all(), n=Object.keys(inc.games).filter(id=>!before.games[id]).length;
    if(!write(merge(before,inc))) return -1;
    ["dtk_born","dtk_hidden"].forEach(k=>{ const v=parse(k); if(v) local(k,Object.assign(v,local(k))); });
    Object.keys(d).forEach(k=>{ try{ if(k!=="dtk_games"&&localStorage.getItem(k)===null) localStorage.setItem(k,d[k]); }catch(e){} });
    return n;
  }
  window.DTK_GAMES={importAll,link,pair,hidden,hide,list,put,create,remove,sync,merge};
})();
