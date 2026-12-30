"use strict";
/* ===== DTK Enterprise : les images du bureau =====
   Équipe et astronautes : illustrations rangées dans css/equipe (« nom.webp » pour le buste, « nom-tete.webp » pour la vignette).
   Les visages sont inventés : rien dans les fiches du personnel ne décrit leur physique. Les fusées sont tracées en SVG. */
(function(){
  const PEOPLE=["noemie","helene","dimitri","rafael","clara","lea","sofia","yara","soren","priya","ingrid","amara","marco","viktor","tomas","julien"];
  const sum=t=>{ let n=0; for(const c of String(t||"")) n=(n*31+c.charCodeAt(0))%997; return n; };
  // Qui montrer : la personne elle-même ; pour une recrue d'une ancienne version, un visage stable qui suit son prénom.
  function look(id,man){
    if(man) return "n2";             // secrétaire homme
    if(PEOPLE.includes(id)) return id;
    let first="", p=null; try{ p=seedById(id); first=((p||{}).name||"").split(" ")[0]; }catch(e){}
    if(p&&/^n[1-4]$/.test(p.face)) return p.face;   // choisi à l'embauche
    return (/^(Léna|Inès|Jade|Lina|Zoé|Maya|Ambre|Nora|Alba)$/.test(first)?["n1","n3"]:["n2","n4"])[sum(id)%2];
  }
  const url=n=>"css/equipe/"+n+".webp";
  const head=n=>`<img src="${url(n+"-tete")}" alt="" width="224" height="224" decoding="async">`;
  const portrait=(id,man)=>head(look(id,man));
  // Un buste : le milieu en x = 0, le bas en y = 0 (posé sur le plateau par js/bureau.js).
  const person=(id,man)=>`<image href="${url(look(id,man))}" x="-211" y="-560" width="422" height="560"/>`;
  // Les quatre premiers astronautes de KSP ont leur portrait ; les autres prennent celui de leur métier.
  function helmet(trait,name){
    const f=String(name||"").split(" ")[0], own={Jebediah:"jeb",Bill:"bill",Bob:"bob",Valentina:"val"}[f];
    return head(own||(trait==="Pilot"?(/a$/.test(f)?"val":"jeb"):trait==="Engineer"?"bill":"bob"));
  }

  /* Une fusée d'essai : capsule, parachute et corps de h mètres (1 m = 60 unités, origine en bas). */
  function rocket(r){
    const H=Math.max(.6,r.h)*60, liquid=r.kind==="liquid", seg=liquid?(r.tanks||1):0;
    let o=`<path d="M-15 0L-22 16L22 16L15 0Z" fill="#33393c"/><path d="M4 0L6 16L22 16L15 0Z" fill="#1b2022"/>
      <rect x="-37" y="${-H}" width="74" height="${H}" fill="#c4c5c0"/><rect x="6" y="${-H}" width="31" height="${H}" fill="#7a8082"/><rect x="-37" y="${-H}" width="9" height="${H}" fill="#e6e5df"/>`;
    if(liquid) for(let i=1;i<=seg;i++) o+=`<rect x="-38" y="${-H*i/(seg+1)}" width="76" height="4" fill="#4a5154"/>`;
    else o+=`<rect x="-37" y="${-H*.62}" width="74" height="${H*.12}" fill="#a65f3a"/><rect x="6" y="${-H*.62}" width="31" height="${H*.12}" fill="#6b3b24"/>`;
    return o+`<rect x="-38" y="-7" width="76" height="7" fill="#4a5154"/><rect x="-38" y="${-H}" width="76" height="6" fill="#4a5154"/>
      <g transform="translate(0 ${-H})"><path d="M-37 0L-19 -62L19 -62L37 0Z" fill="#8f9596"/><path d="M6 0L4 -62L19 -62L37 0Z" fill="#53595b"/><path d="M-37 0L-19 -62L-14 -62L-28 0Z" fill="#c9cbc8"/>
      <path d="M-15 -22L-10 -44L6 -44L8 -22Z" fill="#141b1f"/><path d="M-12 -26L-8 -41L-2 -41L-6 -26Z" fill="#8fa9b2" opacity=".6"/>
      <path d="M-18 -62C-18 -84 18 -84 18 -62Z" fill="#b0693f"/><path d="M4 -78C14 -76 18 -70 18 -62L4 -62Z" fill="#6f3f26"/></g>`;
  }
  window.DTK_ART={person,portrait,helmet,rocket};
})();
