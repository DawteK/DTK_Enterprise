"use strict";
/* ===== DTK Enterprise : les dessins du bureau (portraits, casques, fusées) =====
   Tout est tracé en SVG, sans image à télécharger. Lumière chaude de face, une ombre légère sur le côté, aucun contour.
   Les visages sont inventés : rien dans les fiches du personnel ne décrit leur physique. */
(function(){
  // Trois mâchoires : ovale, carrée, fine.
  const FACES={ovale:"M69 80C68 50 132 50 131 80C132 94 130 106 125 116C119 127 109 135 100 135C91 135 81 127 75 116C70 106 68 94 69 80Z",
    carree:"M69 80C68 50 132 50 131 80C132 96 132 108 129 117C123 129 111 135 100 135C89 135 77 129 71 117C68 108 68 96 69 80Z",
    fine:"M69 80C68 50 132 50 131 80C132 92 128 104 121 115C114 127 107 136 100 136C93 136 86 127 79 115C72 104 68 92 69 80Z"};
  const dots=(a,r,c)=>a.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`).join("");
  // k : la coupe. f : la mâchoire. w, h : largeur et hauteur du visage. b : sourcils (épaisseur, inclinaison). n, bo : nez et bouche. age : rides. eyes : taille des yeux. smile : 1 sourire discret, 2 grand sourire. beard : barbe, mous ou ombre.
  // l, m, d : peau claire, moyenne, dans l'ombre. hair, hl : cheveux. top, td : vêtement.
  const PEOPLE={
    noemie:{smile:1,k:"attache",w:.98,b:[.35,-1.8],n:.86,l:"#dcb098",m:"#c4937a",d:"#875a4d",hair:"#2e1e1b",hl:"#5c3d33",top:"#2f7a78",sh:"#efe6d8",lip:"#8f4c47",ey:"#33291f"},
    helene:{smile:1,k:"carre",f:"fine",h:1.04,b:[.4,-1],bo:.94,age:1,glasses:1,l:"#cfa893",m:"#b48c78",d:"#6b4d46",hair:"#77757a",hl:"#aeabad",top:"#4f5f94",sh:"#efe6d8",lip:"#8a544d",ey:"#3b4a55"},
    dimitri:{smile:2,k:"court",f:"carree",w:1.07,b:[2.4,-1],n:1.16,bo:1.08,beard:"barbe",l:"#b98a6b",m:"#9c7053",d:"#543a2f",hair:"#1d1817",hl:"#4a3f3b",top:"#a85a35",sh:"#efe6d8",lip:"#7a4a3e",ey:"#2b211a"},
    clara:{smile:2,k:"mi",f:"carree",w:1.03,b:[1,-1],n:.9,bo:1.1,l:"#dab49d",m:"#c0967e",d:"#77544a",hair:"#8a6a42",hl:"#c5a06a",top:"#5d8f63",sh:"#efe6d8",lip:"#97584f",ey:"#3f5361"},
    rafael:{smile:1,k:"ras",f:"fine",w:.95,h:1.03,b:[1.9,-1],n:1.08,bo:.95,beard:"ombre",l:"#b58463",m:"#956549",d:"#4d3429",hair:"#211a18",hl:"#4b3f3a",top:"#3f77a3",sh:"#efe6d8",lip:"#7a4a3e",ey:"#2b211a"},
    lea:{smile:2,k:"long",w:.97,b:[.3,-1.5],n:.86,bo:1.02,l:"#dab49d",m:"#c0967e",d:"#77544a",hair:"#5a2f22",hl:"#8a5340",top:"#80568f",sh:"#efe6d8",lip:"#8a544d",ey:"#3b4a55",br:"#5a2f22"},
    sofia:{smile:1,k:"attache",f:"carree",w:1.05,h:.97,b:[1.2,-1.5],n:1.12,age:1,l:"#c79a7c",m:"#a87a5d",d:"#5e4034",hair:"#8d8a8a",hl:"#bdbab7",top:"#a0506a",sh:"#efe6d8",lip:"#8f4c47",ey:"#33291f"},
    yara:{smile:2,k:"boucle",f:"fine",w:.98,b:[1,-1.5],n:1.05,bo:1.12,l:"#6f4a38",m:"#573828",d:"#2b1b15",hair:"#16110f",hl:"#3a2f2b",top:"#c07a35",sh:"#efe6d8",lip:"#6b3a33",ey:"#1f1613"},
    soren:{smile:1,k:"court",f:"fine",w:.94,h:1.08,b:[.6,-1],n:1.1,beard:"barbe",l:"#dab49d",m:"#c0967e",d:"#77544a",hair:"#8a6a42",hl:"#c5a06a",top:"#3d8578",sh:"#efe6d8",lip:"#7a4a3e",ey:"#3f5361"},
    priya:{smile:1,k:"long",f:"fine",w:.96,b:[1.6,-1],n:.95,bo:1.05,l:"#94674a",m:"#774f37",d:"#3c2820",hair:"#14100f",hl:"#3a302d",top:"#9a4a86",sh:"#efe6d8",lip:"#6b3a33",ey:"#1f1613",br:"#14100f"},
    ingrid:{smile:1,k:"mi",f:"fine",h:1.05,b:[.2,-1.5],n:1.02,bo:.9,age:1,glasses:1,l:"#dab49d",m:"#c0967e",d:"#77544a",hair:"#a8a19a",hl:"#d0cbc4",top:"#4a7396",sh:"#efe6d8",lip:"#97584f",ey:"#4c6a86",pt:"#77726c"},
    amara:{smile:2,k:"ras",w:1.02,b:[.9,-1],n:1.1,bo:1.14,age:1,l:"#6f4a38",m:"#573828",d:"#2b1b15",hair:"#4a4644",hl:"#77726f",top:"#b88a34",sh:"#efe6d8",lip:"#6b3a33",ey:"#1f1613"},
    marco:{smile:2,k:"court",f:"carree",w:1.08,h:.95,b:[2,-1],n:1.18,beard:"mous",glasses:1,l:"#c79a7c",m:"#a87a5d",d:"#5e4034",hair:"#1c1716",hl:"#443936",top:"#58728a",sh:"#efe6d8",lip:"#7a4a3e",ey:"#2b211a"},
    n1:{smile:1,k:"carre",w:1.02,b:[1,-1],bo:1.06,l:"#c79a7c",m:"#a87a5d",d:"#5e4034",hair:"#2e1e1b",hl:"#5c3d33",top:"#3f7f8a",sh:"#efe6d8",lip:"#8a544d",ey:"#3b4a55",br:"#2e1e1b"},
    n2:{smile:1,k:"court",b:[1.4,-1.5],n:1.04,l:"#dab49d",m:"#c0967e",d:"#77544a",hair:"#5a4030",hl:"#8a6a50",top:"#4f76a0",sh:"#efe6d8",lip:"#7a4a3e",ey:"#2b211a"},
    n3:{smile:2,k:"boucle",w:1.03,b:[.8,-1],l:"#b58463",m:"#956549",d:"#4d3429",hair:"#2b1c15",hl:"#5c4030",top:"#a86a48",sh:"#efe6d8",lip:"#97584f",ey:"#1f1613",pt:"#1a110c"},
    n4:{smile:1,k:"ras",f:"carree",w:1.04,b:[2,-1],n:1.12,beard:"barbe",l:"#94674a",m:"#774f37",d:"#3c2820",hair:"#16110f",hl:"#3a2f2b",top:"#5a8a58",sh:"#efe6d8",lip:"#7a4a3e",ey:"#1f1613"}
  };
  const NEW=["n1","n2","n3","n4"];   // recrues : un visage stable tiré de leur identifiant
  function look(id,man){
    if(man) return PEOPLE.n2;        // secrétaire homme
    if(PEOPLE[id]) return PEOPLE[id];
    let n=0; for(const c of String(id)) n=(n*31+c.charCodeAt(0))%997;
    // Recrues et anciens : l'allure suit le prénom.
    let first=""; try{ first=((seedById(id)||{}).name||"").split(" ")[0]; }catch(e){}
    if(first) return PEOPLE[/^(Léna|Inès|Jade|Lina|Zoé|Maya|Ambre|Nora|Alba)$/.test(first)?["n1","n3"][n%2]:["n2","n4"][n%2]];
    return PEOPLE[NEW[n%NEW.length]];
  }
  // mélange de deux couleurs, pour tirer les ombres et les joues de la teinte de chacun
  const mix=(a,b,t)=>"#"+[1,3,5].map(i=>Math.round(parseInt(a.substr(i,2),16)*(1-t)+parseInt(b.substr(i,2),16)*t).toString(16).padStart(2,"0")).join("");
  function tint(q){
    const l=mix(q.l,"#ffc79a",.16), m=mix(q.m,"#e89a6c",.2);
    return Object.assign({},q,{l,m,d:mix(m,q.d,.42),blush:mix(l,"#e2563f",.42),lip:mix(q.lip,"#d8645c",.42),td:mix(q.top,"#0d1a24",.3),lap:mix(q.top,"#0d1a24",.45),shd:mix(q.sh,"#8a8f9c",.35)});
  }
  let uid=0;
  function person(id,man){
    const p=tint(look(id,man)), k=p.k, u="fc"+(++uid); let o="";
    const f=FACES[p.f||"ovale"], [bw,bt]=p.b||[.7,0], head=`<g transform="translate(100 130) scale(${p.w||1} ${p.h||1}) translate(-100 -130)">`;
    const at=(x,y,s,d)=>s&&s!==1?`<g transform="translate(${x} ${y}) scale(${s}) translate(${-x} ${-y})">${d}</g>`:d;
    o+=head;
    // cheveux arrière
    if(k==="attache") o+=`<path d="M64 92C56 36 144 36 136 92C137 108 134 118 128 124L72 124C66 118 63 108 64 92Z" fill="${p.hair}"/><path d="M118 112C136 108 142 122 132 132C122 140 112 132 114 122Z" fill="${p.hair}"/>`;
    if(k==="carre") o+=`<path d="M61 96C54 34 146 34 139 96C141 116 139 130 134 140C122 146 78 146 66 140C61 130 59 116 61 96Z" fill="${p.hair}"/>`;
    if(k==="mi") o+=`<path d="M65 90C58 36 142 36 135 90L130 118L70 118Z" fill="${p.hair}"/>`;
    if(k==="long") o+=`<path d="M62 96C54 34 146 34 138 96C139 122 150 146 143 170L57 170C50 146 61 122 62 96Z" fill="${p.hair}"/><path d="M62 100C61 124 55 146 60 168L66 168C62 146 66 124 66 104Z" fill="${p.hl}"/>`;
    if(k==="boucle") o+=dots([[64,98],[58,82],[59,66],[68,51],[82,42],[99,38],[116,41],[131,50],[141,65],[142,82],[136,98]],14,p.hair)+`<path d="M62 100C56 46 144 46 138 100Z" fill="${p.hair}"/>`;
    o+="</g>";
    // cou, buste
    o+=`<path d="M83 116L117 116C117 140 119 152 126 160L100 186L74 160C81 152 83 140 83 116Z" fill="${p.m}"/><path d="M83 122C90 134 96 138 101 138L104 186L126 160C119 152 117 140 117 116Z" fill="${p.d}"/><path d="M83 122C90 134 97 138 104 137L104 150C94 148 86 140 83 132Z" fill="${p.d}"/>`;
    o+=`<path d="M0 240C2 200 14 184 44 174C60 169 70 164 76 154C84 172 92 184 100 192C108 184 116 172 124 154C130 164 140 169 156 174C186 184 198 200 200 240Z" fill="${p.top}"/><path d="M100 192C108 184 116 172 124 154C130 164 140 169 156 174C186 184 198 200 200 240L104 240Z" fill="${p.td}"/>`;
    if(k!=="mi"){
    o+=`<path d="M75 153C80 170 90 184 100 193L92 206C80 192 71 176 69 160Z" fill="${p.sh}"/><path d="M125 153C120 170 110 184 100 193L108 206C120 192 129 176 131 160Z" fill="${p.shd}"/>`;
    o+=`<path d="M69 160C71 178 82 196 96 214L84 218L62 190L70 184L58 168Z" fill="${p.td}"/><path d="M131 160C129 178 118 196 104 214L116 218L138 190L130 184L142 168Z" fill="${p.lap}"/>`;
    } else {
    o+=`<path d="M76 150C82 166 118 166 124 150L128 162C120 178 80 178 72 162Z" fill="${mix(p.top,"#ffffff",.22)}"/><path d="M101 162C112 162 120 158 124 150L128 162C122 172 112 174 102 174Z" fill="${p.td}"/>`;
    }
    // oreilles, visage (d'abord une calotte de la couleur des cheveux, pour qu'aucun jour n'apparaisse au front)
    o+=head+`<path d="M69 82C62 40 138 40 131 82Z" fill="${p.hair}"/>`;
    if(k!=="carre") o+=`<path d="M69 84C63 82 63 98 71 102Z" fill="${p.m}"/><path d="M131 84C137 82 137 98 129 102Z" fill="${p.d}"/>`;
    o+=`<clipPath id="${u}"><path d="${f}"/></clipPath><path d="${f}" fill="${p.l}"/><g clip-path="url(#${u})">`;
    o+=`<path d="M64 60C71 84 70 104 84 136L64 136Z" fill="${p.m}" opacity=".45"/><path d="M127 56C122 82 126 106 110 138L140 138L140 46Z" fill="${p.d}" opacity=".6"/>`;
    o+=`<path d="M103 86C105 93 109 100 109.500 104.500C108.500 108.500 104 109.800 100 109.800C104.500 105 104.500 95 103 86Z" fill="${p.m}"/>`;
    o+=`<ellipse cx="81" cy="103" rx="8.500" ry="5" fill="${p.blush}" opacity=".3"/><ellipse cx="119" cy="103" rx="7.500" ry="5" fill="${p.blush}" opacity=".3"/>`;
    if(p.beard==="barbe") o+=`<path d="M66 98C71 108 78 111 86 111C92 109 97 109 100 110C104 109 109 109 115 111C122 111 129 108 134 98L136 140L64 140Z" fill="${p.hair}"/><path d="M71 106C76 113 84 115 90 114C88 124 90 130 94 135C82 131 74 120 71 106Z" fill="${p.hl}" opacity=".55"/>`;
    if(p.beard==="ombre") o+=`<path d="M66 102C74 112 84 113 92 111C98 109 103 109 109 111C118 113 126 112 134 102L136 140L64 140Z" fill="${p.hair}" opacity=".26"/>`;
    if(p.beard==="mous") o+=`<path d="M84 117C88 110 95 108.500 100 110.500C105 108.500 112 110 116 117C110 115 105 115 100 115.500C95 115 90 115 84 117Z" fill="${p.hair}"/>`;
    o+="</g>";
    // yeux ouverts, plissés par le sourire
    const eye=(x,e)=>at(x,88,1.16,`<path d="M${x-8} 88.600C${x-4.500} 83.900 ${x+4.500} 83.900 ${x+8} 88.600C${x+4} 91.500 ${x-4} 91.500 ${x-8} 88.600Z" fill="${e}"/><circle cx="${x}" cy="88.300" r="3.700" fill="${p.ey}"/><circle cx="${x-1.200}" cy="86.700" r="1.150" fill="#fff"/><path d="M${x-9} 89C${x-5} 82.700 ${x+5} 82.700 ${x+9} 89C${x+4.500} 85.700 ${x-4.500} 85.700 ${x-9} 89Z" fill="#1c1412"/><path d="M${x-5} 93.300C${x-2} 94.500 ${x+2} 94.500 ${x+5} 93.300" fill="none" stroke="${p.m}" stroke-width="1" stroke-linecap="round"/>`);
    o+=`<g class="eyes">${eye(88,"#f7f1e8")}${eye(113,"#ece3d8")}</g>`;
    const b=p.br||(p.age&&k!=="attache"?"#4e4a4d":p.hair);   // sourcils : bt relève (−) ou fronce (+) le côté du nez
    o+=`<path d="M76.500 ${80.5-bt*.4}C82 ${76-bw} 90 ${76-bw+bt*.6} 97 ${80.5+bt*.7}C90 ${77.5+bw+bt*.6} 83 ${77.5+bw} 76.500 ${80.5-bt*.4}Z" fill="${b}"/><path d="M104 ${80.5+bt*.7}C111 ${76-bw+bt*.6} 119 ${76-bw} 124.500 ${80.5-bt*.4}C118 ${77.5+bw} 111 ${77.5+bw+bt*.6} 104 ${80.5+bt*.7}Z" fill="${b}"/>`;
    o+=at(98,106,p.n,`<path d="M93.500 105.500C95 103.500 97 104.500 98.500 107C100 108.500 102 108.500 104 107.500C101 110.500 96 110 93.500 105.500Z" fill="${p.d}"/>`);
    if(p.smile===2) o+=at(100,118,p.bo,`<path d="M87.500 114.300C94 116.600 106 116.600 112.500 114.300C111 123 105.500 126 100 126C94.500 126 89 123 87.500 114.300Z" fill="#5a2622"/><path d="M89.300 115.400C95 117.200 105 117.200 110.700 115.400C109.500 119.400 106 120.700 100 120.700C94 120.700 90.500 119.400 89.300 115.400Z" fill="#fbf3ea"/><path d="M91 122C95 126.200 105 126.200 109 122C106 129 94 129 91 122Z" fill="${p.lip}"/>`);
    else o+=at(100,118,p.bo,`<path d="M87.500 114.800C93 116.700 97 116.300 100 117C103 116.300 107 116.700 112.500 114.800C107 120.200 93 120.200 87.500 114.800Z" fill="${mix(p.lip,"#3a1512",.5)}"/><path d="M90.500 117.300C96 119.600 104 119.600 109.500 117.300C105.500 123.800 94.500 123.800 90.500 117.300Z" fill="${p.lip}"/>`);
    if(!p.beard||p.beard==="ombre") o+=`<path d="M85.700 112.500C85.200 114.300 85.700 115.800 86.900 116.600M114.300 112.500C114.800 114.300 114.300 115.800 113.100 116.600" fill="none" stroke="${p.d}" stroke-width="1" stroke-linecap="round" opacity=".7"/>`;
    if(p.age) o+=`<g fill="none" stroke="${p.d}" stroke-width="1" stroke-linecap="round" opacity=".4"><path d="M90 107C87 110 86 113 86 116"/><path d="M85 68C92 66 98 66 103 67" opacity=".6"/></g>`;
    if(p.glasses) o+=`<g fill="none" stroke="#15181c" stroke-width="1.5"><path d="M76.500 83.500L98 83.500C98.500 92 95 95 88 95C80 95 77 91 76.500 83.500Z"/><path d="M103 83.500L124.500 83.500C124 91 121 95 113 95C106 95 102.500 92 103 83.500Z"/><path d="M98 85C100 84 101 84 103 85"/></g>`;
    // cheveux avant
    if(k==="attache") o+=`<path d="M67 96C60 54 80 42 102 42C126 42 140 58 133 98C131 82 128 70 118 60C108 62 84 66 74 78C70 84 68 90 67 96Z" fill="${p.hair}"/><path d="M70 74C78 60 94 54 110 52C94 50 76 56 70 74ZM68 84C74 70 90 62 112 57C92 58 74 66 68 84Z" fill="${p.hl}"/><path d="M69 88C66 100 68 112 73 122C70 110 70 100 72 90Z" fill="${p.hair}"/>`;
    if(k==="carre") o+=`<path d="M66 104C56 54 78 40 104 41C130 42 144 60 134 106C133 88 128 72 112 58C104 66 84 70 75 80C70 88 68 96 66 104Z" fill="${p.hair}"/><path d="M64 88C68 66 84 52 106 50C86 47 66 58 64 88ZM66 100C70 78 84 64 108 57C86 58 68 72 66 100ZM62 110C62 124 64 134 69 140C67 130 66 120 67 110Z" fill="${p.hl}"/>`;
    if(k==="court") o+=`<path d="M67 86C60 50 80 37 104 38C130 39 139 56 132 86C131 74 128 66 122 62C106 64 88 62 78 60C71 66 69 76 67 86Z" fill="${p.hair}"/><path d="M70 66C76 50 90 45 108 45C92 47 80 54 76 60ZM82 57C92 50 104 48 116 50C104 51 94 55 88 59Z" fill="${p.hl}"/>`;
    if(k==="mi") o+=`<path d="M67 90C61 52 80 41 100 41C124 41 139 56 133 90C130 74 122 64 108 58C90 60 72 70 67 90Z" fill="${p.hair}"/><path d="M69 80C72 60 86 49 102 48C88 53 76 64 69 80ZM76 70C84 58 94 53 106 53C96 56 86 62 76 70Z" fill="${p.hl}"/><path d="M108 50C122 54 130 66 132 84C126 70 118 60 106 54Z" fill="${p.pt||"#5e4629"}"/>`;
    if(k==="long") o+=`<path d="M66 100C58 52 78 40 101 40C126 40 142 56 134 100C132 80 126 68 114 58C104 56 98 52 97 52C92 64 78 72 72 84C69 90 67 95 66 100Z" fill="${p.hair}"/><path d="M67 84C70 64 82 54 95 50C80 52 66 64 67 84ZM104 50C118 54 128 66 131 82C130 62 120 52 104 50Z" fill="${p.hl}"/>`;
    if(k==="ras") o+=`<path d="M68 84C63 50 80 40 101 40C122 40 137 50 132 84C131 74 128 66 121 60C107 55 91 55 79 60C72 66 69 74 68 84Z" fill="${p.hair}"/><path d="M72 66C78 52 90 46 104 46C92 49 82 55 78 61Z" fill="${p.hl}" opacity=".7"/>`;
    if(k==="boucle") o+=dots([[70,74],[76,63],[86,56],[98,53],[111,55],[122,62],[130,74]],9.5,p.hair)+dots([[70,60],[80,49],[93,43]],5,p.hl);
    return o+"</g>";
  }
  const portrait=(id,man)=>`<svg aria-hidden="true" viewBox="32 22 136 176" preserveAspectRatio="xMidYMin slice">${person(id,man)}</svg>`;

  const TRAIT={Pilot:"#d9743c",Engineer:"#3f8fb0",Scientist:"#c0a53a",Tourist:"#6d6478"};
  // Le visage est celui d'un Kerbal, traité comme les autres portraits. La coiffure vient du prénom, stable d'une fois à l'autre.
  function helmet(trait,name){ const c=TRAIT[trait]||"#7f8587"; let n=0; for(const x of String(name||"")) n=(n*31+x.charCodeAt(0))%997;
    const w=/^(Valentina|.*a) Kerman$/.test(name||"")&&!/^(Joshua|Luca)/.test(name), hair=["#3a2a22","#6a4428","#22201f","#8a6236"][/^Val/.test(name||"")?0:n%4], big=n%2; return `<svg aria-hidden="true" viewBox="0 0 100 100"><path d="M4 100C6 84 22 77 50 77C78 77 94 84 96 100Z" fill="#c9cbc8"/><path d="M56 77C80 78 94 85 96 100L62 100Z" fill="#7f8587"/><path d="M14 100L16 88L26 84L24 100Z" fill="${c}"/><path d="M50 12C76 12 85 28 85 47C85 68 72 81 50 81C28 81 15 68 15 47C15 28 24 12 50 12Z" fill="#d9dad6"/><path d="M58 12.500C78 15 85 29 85 47C85 68 72 81 50 81C70 72 76 40 58 12.500Z" fill="#8d9395"/><path d="M50 25C68 25 75 34 75 47C75 61 66 69 50 69C34 69 25 61 25 47C25 34 32 25 50 25Z" fill="#11191e"/><clipPath id="kv${++uid}"><path d="M50 25C68 25 75 34 75 47C75 61 66 69 50 69C34 69 25 61 25 47C25 34 32 25 50 25Z"/></clipPath><g clip-path="url(#kv${uid})"><rect x="25" y="25" width="50" height="44" fill="#24444c"/>${w?`<path d="M30 74C27 40 34 27 50 27C66 27 73 40 70 74Z" fill="${hair}"/>`:""}<path d="M33 45C33 32 41 29 50 29C59 29 67 32 67 45C67 60 60 68 50 68C40 68 33 60 33 45Z" fill="#a9c47c"/><path d="M62 32C66 36 67 40 67 45C67 60 60 68 50 68C60 62 64 48 62 32Z" fill="#7f9c58"/><path d="M32 45C31 31 40 26 50 26C61 26 69 31 68 45C66 38 62 35 57 ${w?33:35}C48 ${w?38:36} 38 36 32 45Z" fill="${hair}"/><g class="eyes"><ellipse cx="42.500" cy="46.500" rx="4.600" ry="4" fill="#fbf7ee"/><ellipse cx="57.500" cy="46.500" rx="4.600" ry="4" fill="#f1ecdf"/><circle cx="43" cy="46.700" r="2.200" fill="#1d2420"/><circle cx="57" cy="46.700" r="2.200" fill="#1d2420"/><circle cx="42.300" cy="45.900" r=".7" fill="#fff"/><circle cx="56.300" cy="45.900" r=".7" fill="#fff"/><path d="M37 45.500C39.500 41.600 45 41.600 47.600 45.500M52.400 45.500C55 41.600 60.500 41.600 63 45.500" fill="none" stroke="#33421f" stroke-width="1.200" stroke-linecap="round"/></g>${big?`<path d="M41 55.500C46 57.500 54 57.500 59 55.500C58 62 54 64 50 64C46 64 42 62 41 55.500Z" fill="#4a2a24"/><path d="M42.300 56.400C47 57.900 53 57.900 57.700 56.400C56.500 59.400 53 60 50 60C47 60 43.500 59.400 42.300 56.400Z" fill="#fbf3ea"/>`:`<path d="M41.500 56C46 60.500 54 60.500 58.500 56" fill="none" stroke="#3f4f28" stroke-width="1.700" stroke-linecap="round"/>`}</g><path d="M32 42C33 34 39 30 47 29C41 33 37 38 36 45Z" fill="#fff" opacity=".45"/><path d="M22 78C34 86 66 86 78 78L79 83C66 91 34 91 21 83Z" fill="#555c5f"/></svg>`; }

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
