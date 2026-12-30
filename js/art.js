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
  /* Le dessin technique d'un plan (ksp-bridge/plans.py) : chaque pièce à sa taille et à sa place, numérotée comme dans la liste.
     Tout est à la même échelle, en mètres ; seuls les traits et les textes sont en unités d'écran. */
  function blueprint(v){
    const W=400,H=400,T=14,B=34, k=Math.min((H-T-B)/v.height,150/v.width), cx=132, y=m=>H-B-m*k, f=n=>n.toFixed(1), m=n=>Number(n).toLocaleString("fr-CH",{maximumFractionDigits:1})+" m";
    const poly=(p,c)=>`<path d="M${p.map(q=>f(q[0])+" "+f(q[1])).join("L")}Z" fill="${c}"/>`;
    // Un tronc : bas b, haut h, largeurs wb et wt ; la moitié droite est dans l'ombre.
    const body=(b,h,wb,wt,c,d)=>poly([[cx-wb*k/2,y(b)],[cx-wt*k/2,y(h)],[cx+wt*k/2,y(h)],[cx+wb*k/2,y(b)]],c)+poly([[cx+wb*k*.12,y(b)],[cx+wt*k*.12,y(h)],[cx+wt*k/2,y(h)],[cx+wb*k/2,y(b)]],d);
    const DRAW={
      parachute:(p,l)=>`<path d="M${f(cx-p.wb*k/2)} ${f(y(p.lo))}V${f(y(p.lo+l*.3))}Q${f(cx-p.wb*k*.42)} ${f(y(p.hi))} ${cx} ${f(y(p.hi))}Q${f(cx+p.wb*k*.42)} ${f(y(p.hi))} ${f(cx+p.wb*k/2)} ${f(y(p.lo+l*.3))}V${f(y(p.lo))}Z" fill="#b0693f"/>`,
      capsule:(p,l)=>body(p.lo,p.hi,p.wb,Math.min(p.wt,p.wb*.6),"#a9aeae","#5b6163")+poly([[cx-p.wb*k*.2,y(p.lo+l*.35)],[cx-p.wb*k*.13,y(p.lo+l*.7)],[cx+p.wb*k*.05,y(p.lo+l*.7)],[cx+p.wb*k*.07,y(p.lo+l*.35)]],"#141b1f"),
      bouclier:(p,l)=>`<path d="M${f(cx-p.wb*k/2)} ${f(y(p.hi))}H${f(cx+p.wb*k/2)}V${f(y(p.lo+l*.4))}Q${cx} ${f(y(p.lo-l*.3))} ${f(cx-p.wb*k/2)} ${f(y(p.lo+l*.4))}Z" fill="#4a3328"/>`,
      separateur:p=>body(p.lo,p.hi,p.wb,p.wt,"#e8b27c","#a8784a"),
      poudre:(p,l)=>poly([[cx-p.wb*k*.18,y(p.lo+l*.14)],[cx-p.wb*k*.3,y(p.lo)],[cx+p.wb*k*.3,y(p.lo)],[cx+p.wb*k*.18,y(p.lo+l*.14)]],"#33393c")+body(p.lo+l*.12,p.hi,p.wb,p.wt,"#c4c5c0","#7a8082")+body(p.lo+l*.66,p.lo+l*.78,p.wb,p.wt,"#a65f3a","#6b3b24"),
      moteur:(p,l)=>body(p.lo+l*.72,p.hi,p.wt*.8,p.wt,"#7a8082","#4a5154")+poly([[cx-p.wt*k*.14,y(p.lo+l*.74)],[cx-p.wt*k*.36,y(p.lo)],[cx+p.wt*k*.36,y(p.lo)],[cx+p.wt*k*.14,y(p.lo+l*.74)]],"#33393c"),
      aileron:p=>[-1,1].map(s=>{ const x=cx+s*p.wt*k/2, o=s*p.out*k; return poly([[x,y(p.hi)],[x+o,y(p.lo+(p.hi-p.lo)*.35)],[x+o,y(p.lo)],[x,y(p.lo)]],s<0?"#7fa3b0":"#557883"); }).join("")+poly([[cx-1.5,y(p.hi)],[cx+1.5,y(p.hi)],[cx+1.5,y(p.lo)],[cx-1.5,y(p.lo)]],"#7fa3b0"),
      reservoir:p=>body(p.lo,p.hi,p.wb,p.wt,"#e6e5df","#9a9f9e")
    };
    const parts=v.draw.map(p=>(DRAW[p.shape]||DRAW.reservoir)(p,p.hi-p.lo)+(p.shape==="aileron"?"":`<path d="M${f(cx-p.wt*k/2)} ${f(y(p.hi))}H${f(cx+p.wt*k/2)}" stroke="#10191d" stroke-width="1.5"/>`)).join("");
    // Une étiquette par ligne de la liste, écartées pour rester lisibles.
    const tags=v.parts.map((x,i)=>{ const l=v.draw.filter(p=>p.k===i+1), lo=Math.min(...l.map(p=>p.lo)), hi=Math.max(...l.map(p=>p.hi)), fin=l[0].shape==="aileron"; return {n:i+1,t:x.role+(x.n>1?" × "+x.n:""),at:y((lo+hi)/2),x:cx+(fin?l[0].wt/2+l[0].out*.6:Math.min(l[0].wt,l[0].wb)/2*.9)*k}; }).sort((a,b)=>a.at-b.at);
    const gap=Math.min(30,(H-T-B)/tags.length); tags.forEach((t,i)=>{ t.y=Math.max(t.at,i?tags[i-1].y+gap:T+8); }); for(let i=tags.length-1,max=H-B-4;i>=0;i--,max=Math.min(max,tags[i+1]?tags[i+1].y-gap:max)) tags[i].y=Math.min(tags[i].y,max);
    const left=Math.max(26,cx-v.width*k/2-22), X=236;
    return `<svg class="blueprint" role="img" aria-label="Dessin de la fusée, ${m(v.height)} de haut : ${v.parts.map((x,i)=>(i+1)+", "+esc(x.title).replace(/&quot;/g,"")).join(" ; ")}" viewBox="0 0 ${W} ${H}">
      <path d="M12 ${H-B}H${W-12}" stroke="#344850" stroke-width="2"/>${parts}
      <path d="M${f(left)} ${f(y(0))}V${f(y(v.height))}M${f(left-5)} ${f(y(0))}h10M${f(left-5)} ${f(y(v.height))}h10" stroke="#8fa3a6" stroke-width="1.5" fill="none"/>
      <text x="${f(left)}" y="${H-11}" text-anchor="middle" font-size="15" fill="#b9cacb">${m(v.height)}</text><text x="${cx+8}" y="${H-11}" text-anchor="middle" font-size="15" fill="#b9cacb">Ø ${Number(Math.max(...v.draw.map(p=>p.wb))).toLocaleString("fr-CH")} m</text>
      ${tags.map(t=>`<path d="M${f(t.x)} ${f(t.at)}L${X-34} ${f(t.y)}H${X-14}" stroke="#8fa3a6" stroke-width="1.2" fill="none"/><circle cx="${f(t.x)}" cy="${f(t.at)}" r="2.5" fill="#f3efe6"/><circle cx="${X}" cy="${f(t.y)}" r="12" fill="#e8b27c"/><text x="${X}" y="${f(t.y+5)}" text-anchor="middle" font-size="14" font-weight="700" fill="#0d1417">${t.n}</text><text x="${X+20}" y="${f(t.y+5)}" font-size="15" fill="#f3efe6">${t.t}</text>`).join("")}</svg>`;
  }
  window.DTK_ART={person,portrait,helmet,rocket,blueprint};
})();
