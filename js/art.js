"use strict";
/* ===== DTK Enterprise : les dessins du bureau (portraits, casques, fusées) =====
   Tout est tracé en SVG, sans image à télécharger. Lumière de côté, plans francs, aucun contour.
   Les visages sont inventés : rien dans les fiches du personnel ne décrit leur physique. */
(function(){
  // Trois mâchoires : ovale, carrée, fine.
  const FACES={ovale:"M69 80C68 50 132 50 131 80C132 94 130 106 125 116C119 127 109 135 100 135C91 135 81 127 75 116C70 106 68 94 69 80Z",
    carree:"M69 80C68 50 132 50 131 80C132 96 132 108 129 117C123 129 111 135 100 135C89 135 77 129 71 117C68 108 68 96 69 80Z",
    fine:"M69 80C68 50 132 50 131 80C132 92 128 104 121 115C114 127 107 136 100 136C93 136 86 127 79 115C72 104 68 92 69 80Z"};
  const dots=(a,r,c)=>a.map(([x,y])=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`).join("");
  // k : la coupe. f : la mâchoire. w, h : largeur et hauteur du visage. b : sourcils (épaisseur, inclinaison). n, bo : nez et bouche. age : rides. beard : barbe, mous ou ombre.
  // l, m, d : peau claire, moyenne, dans l'ombre. hair, hl : cheveux. top, td : vêtement.
  const PEOPLE={
    noemie:{k:"attache",l:"#d3a68c",m:"#b98a71",d:"#6f4a40",hair:"#2e1e1b",hl:"#5c3d33",top:"#25343b",td:"#141d22",sh:"#c9c6bf",shd:"#77787a",lip:"#8f4c47",ey:"#33291f"},
    helene:{k:"carre",f:"fine",h:1.04,b:[.4,-1],bo:.94,age:1,glasses:1,l:"#cfa893",m:"#b48c78",d:"#6b4d46",hair:"#77757a",hl:"#aeabad",top:"#1f242c",td:"#11151a",sh:"#b9bcc0",shd:"#6b6f75",lip:"#8a544d",ey:"#3b4a55"},
    dimitri:{k:"court",f:"carree",w:1.07,b:[2.4,1.5],n:1.16,bo:1.08,beard:"barbe",l:"#b98a6b",m:"#9c7053",d:"#543a2f",hair:"#1d1817",hl:"#4a3f3b",top:"#4a342b",td:"#271b17",sh:"#a9a196",shd:"#5e5851",lip:"#7a4a3e",ey:"#2b211a"},
    clara:{k:"mi",f:"carree",w:1.03,b:[1,0],n:.9,bo:1.1,l:"#dab49d",m:"#c0967e",d:"#77544a",hair:"#8a6a42",hl:"#c5a06a",top:"#3d4a42",td:"#202823",sh:"#3d4a42",shd:"#202823",lip:"#97584f",ey:"#3f5361"},
    rafael:{k:"ras",f:"fine",w:.95,h:1.03,b:[1.9,2],n:1.08,bo:.95,beard:"ombre",l:"#b58463",m:"#956549",d:"#4d3429",hair:"#211a18",hl:"#4b3f3a",top:"#3b4450",td:"#1e242b",sh:"#a9a196",shd:"#5e5851",lip:"#7a4a3e",ey:"#2b211a"},
    lea:{k:"long",w:.97,b:[.3,-1.5],n:.86,bo:1.02,l:"#dab49d",m:"#c0967e",d:"#77544a",hair:"#5a2f22",hl:"#8a5340",top:"#2f2a38",td:"#19161f",sh:"#b9bcc0",shd:"#6b6f75",lip:"#8a544d",ey:"#3b4a55",br:"#5a2f22"},
    sofia:{k:"attache",f:"carree",w:1.05,h:.97,b:[1.2,.5],n:1.12,age:1,l:"#c79a7c",m:"#a87a5d",d:"#5e4034",hair:"#8d8a8a",hl:"#bdbab7",top:"#3a2f2c",td:"#1f1917",sh:"#c9c6bf",shd:"#77787a",lip:"#8f4c47",ey:"#33291f"},
    yara:{k:"boucle",f:"fine",w:.98,b:[1,-1.5],n:1.05,bo:1.12,l:"#6f4a38",m:"#573828",d:"#2b1b15",hair:"#16110f",hl:"#3a2f2b",top:"#5a4030",td:"#32231a",sh:"#c9c6bf",shd:"#77787a",lip:"#6b3a33",ey:"#1f1613"},
    soren:{k:"court",f:"fine",w:.94,h:1.08,b:[.6,1],n:1.1,beard:"barbe",l:"#dab49d",m:"#c0967e",d:"#77544a",hair:"#8a6a42",hl:"#c5a06a",top:"#35474a",td:"#1b2628",sh:"#a9a196",shd:"#5e5851",lip:"#7a4a3e",ey:"#3f5361"},
    priya:{k:"long",f:"fine",w:.96,b:[1.6,-1],n:.95,bo:1.05,l:"#94674a",m:"#774f37",d:"#3c2820",hair:"#14100f",hl:"#3a302d",top:"#3f3547",td:"#221c27",sh:"#b9bcc0",shd:"#6b6f75",lip:"#6b3a33",ey:"#1f1613",br:"#14100f"},
    ingrid:{k:"mi",f:"fine",h:1.05,b:[.2,.5],n:1.02,bo:.9,age:1,glasses:1,l:"#dab49d",m:"#c0967e",d:"#77544a",hair:"#a8a19a",hl:"#d0cbc4",top:"#2c3640",td:"#171d23",sh:"#2c3640",shd:"#171d23",lip:"#97584f",ey:"#4c6a86",pt:"#77726c"},
    amara:{k:"ras",w:1.02,b:[.9,-1],n:1.1,bo:1.14,age:1,l:"#6f4a38",m:"#573828",d:"#2b1b15",hair:"#4a4644",hl:"#77726f",top:"#3d3326",td:"#211b14",sh:"#c9c6bf",shd:"#77787a",lip:"#6b3a33",ey:"#1f1613"},
    marco:{k:"court",f:"carree",w:1.08,h:.95,b:[2,0],n:1.18,beard:"mous",glasses:1,l:"#c79a7c",m:"#a87a5d",d:"#5e4034",hair:"#1c1716",hl:"#443936",top:"#2b2f33",td:"#16191c",sh:"#a9a196",shd:"#5e5851",lip:"#7a4a3e",ey:"#2b211a"},
    n1:{k:"carre",w:1.02,b:[1,0],bo:1.06,l:"#c79a7c",m:"#a87a5d",d:"#5e4034",hair:"#2e1e1b",hl:"#5c3d33",top:"#33424a",td:"#1b242a",sh:"#b9bcc0",shd:"#6b6f75",lip:"#8a544d",ey:"#3b4a55",br:"#2e1e1b"},
    n2:{k:"court",b:[1.4,.5],n:1.04,l:"#dab49d",m:"#c0967e",d:"#77544a",hair:"#5a4030",hl:"#8a6a50",top:"#39454d",td:"#1e262b",sh:"#a9a196",shd:"#5e5851",lip:"#7a4a3e",ey:"#2b211a"},
    n3:{k:"boucle",w:1.03,b:[.8,-.5],l:"#b58463",m:"#956549",d:"#4d3429",hair:"#2b1c15",hl:"#5c4030",top:"#4a4238",td:"#28231d",sh:"#4a4238",shd:"#28231d",lip:"#97584f",ey:"#1f1613",pt:"#1a110c"},
    n4:{k:"ras",f:"carree",w:1.04,b:[2,1],n:1.12,beard:"barbe",l:"#94674a",m:"#774f37",d:"#3c2820",hair:"#16110f",hl:"#3a2f2b",top:"#38423a",td:"#1d231e",sh:"#a9a196",shd:"#5e5851",lip:"#7a4a3e",ey:"#1f1613"}
  };
  const NEW=["n1","n2","n3","n4"];   // recrues : un visage stable tiré de leur identifiant
  function look(id,man){
    if(man) return PEOPLE.n2;        // secrétaire homme
    if(PEOPLE[id]) return PEOPLE[id];
    let n=0; for(const c of String(id)) n=(n*31+c.charCodeAt(0))%997;
    return PEOPLE[NEW[n%NEW.length]];
  }
  let uid=0;
  function person(id,man){
    const p=look(id,man), k=p.k, u="fc"+(++uid); let o="";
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
    o+=`<path d="M69 160C71 178 82 196 96 214L84 218L62 190L70 184L58 168Z" fill="${p.td}"/><path d="M131 160C129 178 118 196 104 214L116 218L138 190L130 184L142 168Z" fill="#0c1013"/>`;
    } else {
    o+=`<path d="M76 150C82 166 118 166 124 150L128 162C120 178 80 178 72 162Z" fill="#53625a"/><path d="M101 162C112 162 120 158 124 150L128 162C122 172 112 174 102 174Z" fill="#2b352f"/>`;
    }
    // oreilles, visage (d'abord une calotte de la couleur des cheveux, pour qu'aucun jour n'apparaisse au front)
    o+=head+`<path d="M69 82C62 40 138 40 131 82Z" fill="${p.hair}"/>`;
    if(k!=="carre") o+=`<path d="M69 84C63 82 63 98 71 102Z" fill="${p.m}"/><path d="M131 84C137 82 137 98 129 102Z" fill="${p.d}"/>`;
    o+=`<clipPath id="${u}"><path d="${f}"/></clipPath><path d="${f}" fill="${p.l}"/><g clip-path="url(#${u})">`;
    o+=`<path d="M66 60C74 84 72 102 88 136L64 136Z" fill="${p.m}" opacity=".7"/>`;
    o+=`<path d="M104 46C106 64 103 74 103 84C105 92 108 99 109 104C108 108 104 109 103 110L103 114C106 117 106 121 103 123C101 127 104 131 102 137L140 137L140 46Z" fill="${p.d}"/>`;
    o+=`<path d="M112 98C120 95 126 96 129 99C126 108 121 114 115 118C117 110 116 104 112 98Z" fill="${p.m}" opacity=".45"/>`;
    if(p.beard==="barbe") o+=`<path d="M66 98C71 108 78 111 86 111C92 109 97 109 100 110C104 109 109 109 115 111C122 111 129 108 134 98L136 140L64 140Z" fill="${p.hair}"/><path d="M71 106C76 113 84 115 90 114C88 124 90 130 94 135C82 131 74 120 71 106Z" fill="${p.hl}" opacity=".55"/>`;
    if(p.beard==="ombre") o+=`<path d="M66 102C74 112 84 113 92 111C98 109 103 109 109 111C118 113 126 112 134 102L136 140L64 140Z" fill="${p.hair}" opacity=".26"/>`;
    if(p.beard==="mous") o+=`<path d="M84 117C88 110 95 108.500 100 110.500C105 108.500 112 110 116 117C110 115 105 115 100 115.500C95 115 90 115 84 117Z" fill="${p.hair}"/>`;
    // orbites
    o+=`<path d="M77 82C84 77 94 78 99 83L98 91C92 94 82 94 78 90Z" fill="${p.m}"/></g>`;
    // yeux
    o+=`<path d="M80 88.4C84 84.6 91.500 84.8 95.500 89C91 91.300 84 91.300 80 88.4Z" fill="#d8cfc6"/><circle cx="88.200" cy="87.900" r="2.900" fill="${p.ey}"/><circle cx="87" cy="86.900" r=".8" fill="#fff"/><path d="M79 88.6C83 83.4 92 83.400 96 89.200C91 86.200 84 86 79 88.600Z" fill="#1c1412"/>`;
    o+=`<path d="M106 89C110 84.800 117 84.600 121 88.400C117 91.300 110 91.300 106 89Z" fill="#93827a"/><circle cx="112.800" cy="87.900" r="2.900" fill="#17100e"/><path d="M105 89.200C109 83.400 118 83.400 122 88.600C117 86 110 86.200 105 89.200Z" fill="#140d0c"/>`;
    const b=p.br||(p.age&&k!=="attache"?"#4e4a4d":p.hair);   // sourcils : bt relève (−) ou fronce (+) le côté du nez
    o+=`<path d="M76.500 ${80.5-bt*.4}C82 ${76-bw} 90 ${76-bw+bt*.6} 97 ${80.5+bt*.7}C90 ${77.5+bw+bt*.6} 83 ${77.5+bw} 76.500 ${80.5-bt*.4}Z" fill="${b}"/><path d="M104 ${80.5+bt*.7}C111 ${76-bw+bt*.6} 119 ${76-bw} 124.500 ${80.5-bt*.4}C118 ${77.5+bw} 111 ${77.5+bw+bt*.6} 104 ${80.5+bt*.7}Z" fill="${b}"/>`;
    o+=at(98,106,p.n,`<path d="M93.500 105.500C95 103.500 97 104.500 98.500 107C100 108.500 102 108.500 104 107.500C101 110.500 96 110 93.500 105.500Z" fill="${p.d}"/>`);
    o+=at(100,118,p.bo,`<path d="M89.500 117.600C94 115.200 97.500 114.700 100 115.800C102.500 114.700 106 115.200 110.500 117.600C105 118.600 95 118.600 89.500 117.600Z" fill="#4c2723"/><path d="M91 118.200C96 119 104 119 109 118.200C105 122.800 95 122.800 91 118.200Z" fill="${p.lip}"/><path d="M102 118.700L109 118.200C107 121.200 104.500 121.700 102 121.700Z" fill="#54302c"/>`);
    if(p.age) o+=`<g fill="none" stroke="${p.d}" stroke-width="1" stroke-linecap="round" opacity=".55"><path d="M82 95C86 97 91 97 95 95"/><path d="M90 107C87 110 86 113 86 116"/><path d="M85 68C92 66 98 66 103 67" opacity=".6"/></g>`;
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

  const TRAIT={Pilot:"#a65f3a",Engineer:"#4c7486",Scientist:"#8b8a55",Tourist:"#6d6478"};
  function helmet(trait){ const c=TRAIT[trait]||"#7f8587"; return `<svg aria-hidden="true" viewBox="0 0 100 100"><path d="M4 100C6 84 22 77 50 77C78 77 94 84 96 100Z" fill="#c9cbc8"/><path d="M56 77C80 78 94 85 96 100L62 100Z" fill="#7f8587"/><path d="M14 100L16 88L26 84L24 100Z" fill="${c}"/><path d="M50 12C76 12 85 28 85 47C85 68 72 81 50 81C28 81 15 68 15 47C15 28 24 12 50 12Z" fill="#d9dad6"/><path d="M58 12.500C78 15 85 29 85 47C85 68 72 81 50 81C70 72 76 40 58 12.500Z" fill="#8d9395"/><path d="M50 25C68 25 75 34 75 47C75 61 66 69 50 69C34 69 25 61 25 47C25 34 32 25 50 25Z" fill="#11191e"/><path d="M26 51C38 46 60 46 74.500 51C73 62 64 69 50 69C35 69 27 62 26 51Z" fill="#8d5a3e"/><path d="M27 55C40 51 60 51 74 55C71 64 63 69 50 69C37 69 29 64 27 55Z" fill="#2c2522"/><path d="M32 42C33 34 39 30 47 29C41 33 37 38 36 45Z" fill="#cfe0e6" opacity=".8"/><path d="M22 78C34 86 66 86 78 78L79 83C66 91 34 91 21 83Z" fill="#555c5f"/></svg>`; }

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
