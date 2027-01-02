"use strict";
const fs=require("fs"),path=require("path"),{DATA}=require("./paths");
const FILE=path.join(DATA,"competences.json"),LEVELS=[0,100,250,450,700,1000],TRAINING_WAIT=6*3600000;
const COMMON=[
{id:"analyse",name:"Analyse & diagnostic",desc:"Lire les données et comparer les hypothèses.",prereq:[]},
{id:"communication",name:"Communication",desc:"Présenter les résultats et transmettre les informations.",prereq:[]},
{id:"collaboration",name:"Travail interservices",desc:"Coordonner plusieurs métiers.",prereq:["communication"]},
{id:"encadrement",name:"Encadrement",desc:"Former, déléguer et accompagner les collègues.",prereq:["collaboration"]},
{id:"expertise",name:"Référent technique",desc:"Valider les méthodes et arbitrer les sujets complexes.",prereq:["analyse","encadrement"]}
];
const SPECIAL=[
["architecture","Architecture système","Architecture et interfaces globales",["analyse"]],
["propulsion","Propulsion","Moteurs, ergols, alimentation et allumage",["analyse"]],
["structures","Structures","Réservoirs, contraintes, étages et séparation",["analyse"]],
["guidage","Guidage & trajectoire","Attitude, trajectoires, orbites et fenêtres de tir",["analyse"]],
["operations","Opérations","Préparation, procédures et conduite de mission",["communication"]],
["charge_utile","Charge utile","Satellites, instruments, énergie et intégration",["architecture"]],
["reseau","Réseaux & télécoms","Liaisons RF, antennes et stations sol",["analyse"]],
["securite","Qualité & sécurité","Revue de conception, fiabilité et maîtrise des risques",["analyse"]],
["finance","Gestion financière","Budgets, coûts, contrats et prévisions",["analyse"]],
["recuperation","Récupération","Rentrée, atterrissage et réutilisation",["structures","guidage"]]
].map(([id,name,desc,prereq])=>({id,name,desc,prereq}));
const DOMAIN={
helene:["architecture","structures","propulsion","guidage","operations","securite"],dimitri:["propulsion","structures","securite"],clara:["structures","architecture","securite"],lea:["finance","analyse","communication"],sofia:["operations","securite","communication"],yara:["guidage","analyse","operations"],soren:["charge_utile","architecture","reseau"],priya:["reseau","communication","securite"],rafael:["recuperation","structures","guidage"],ingrid:["securite","analyse","operations"],amara:["operations","guidage","communication"],marco:["reseau","securite","analyse"],noemie:["communication","collaboration","encadrement"],esteban:["encadrement","analyse","finance","communication"]};
let db=null;const all=()=>{if(!db){try{db=JSON.parse(fs.readFileSync(FILE,"utf8"))}catch(e){db={}}}return db};
const key=(g,id)=>String(g||"")+"\u0000"+String(id||""),get=(g,id)=>all()[key(g,id)]||{xp:{},trained:{}};
const nodes=id=>{const a=new Set(["analyse","communication","collaboration","encadrement","expertise",...(DOMAIN[id]||["analyse","communication"])]);return COMMON.concat(SPECIAL).filter(n=>a.has(n.id))};
const level=x=>{let n=0;for(let i=1;i<LEVELS.length;i++)if(x>=LEVELS[i])n=i;return n};
function save(){fs.mkdirSync(DATA,{recursive:true});const tmp=FILE+".tmp";fs.writeFileSync(tmp,JSON.stringify(all(),null,2));fs.renameSync(tmp,FILE)}
function award(game,id,skill,amount,reason){const n=nodes(id).find(x=>x.id===skill);if(!n)return{ok:false,msg:"Compétence inconnue pour cet employé."};const d=get(game,id),xp=Math.max(0,Math.min(100,Math.round(+amount||0)));if(!xp)return{ok:false,msg:"Aucun XP à attribuer."};d.xp[skill]=Math.min(5000,(+d.xp[skill]||0)+xp);all()[key(game,id)]=d;save();return{ok:true,xp:d.xp[skill],level:level(d.xp[skill]),msg:"+"+xp+" XP en "+n.name+(reason?" — "+String(reason).slice(0,100):"")}}
function view(game,people){return{levels:LEVELS.slice(),employees:(people||[]).filter(p=>p&&p.id&&!p.visitor&&p.status!=="fired").map(p=>{const d=get(game,p.id),skills=nodes(p.id).map(n=>{const xp=Math.max(0,Math.min(5000,+d.xp[n.id]||0)),lv=level(xp),next=LEVELS[Math.min(5,lv+1)];return{...n,xp,level:lv,progress:lv===5?100:Math.round((xp-LEVELS[lv])/(next-LEVELS[lv])*100),nextXp:lv===5?null:next,unlocked:n.prereq.every(k=>level(+d.xp[k]||0)>=1),lastTraining:+d.trained[n.id]||0}});return{id:p.id,name:p.name,role:p.role,skills,totalXp:skills.reduce((a,n)=>a+n.xp,0)}})}}
function train(game,id,skill,people){const p=(people||[]).find(x=>x.id===id&&!x.visitor&&x.status!=="fired"),n=nodes(id).find(x=>x.id===skill);if(!p||!n)return{ok:false,msg:"Employé ou compétence indisponible."};const d=get(game,id),now=Date.now(),last=+d.trained[skill]||0;if(now-last<TRAINING_WAIT)return{ok:false,msg:"Formation déjà suivie. Une nouvelle session sera possible dans "+Math.ceil((TRAINING_WAIT-(now-last))/3600000)+" h."};if(n.prereq.some(k=>level(+d.xp[k]||0)<1))return{ok:false,msg:"Prérequis non validés : "+n.prereq.join(", ")};d.trained[skill]=now;all()[key(game,id)]=d;save();
 const mentor=(people||[]).find(x=>x.id!==id&&!x.visitor&&x.status!=="fired"&&nodes(x.id).some(s=>s.id===skill)&&level(+get(game,x.id).xp[skill]||0)>=2);
 const result=award(game,id,skill,25,mentor?"formation accompagnée par "+mentor.name:"formation");
 if(result.ok&&mentor) award(game,mentor.id,skill,10,"tutorat de "+p.name);
 if(result.ok&&mentor) result.msg+=" · accompagnement de "+mentor.name+" (+10 XP de tutorat)";
 return result;
}
module.exports={LEVELS,view,award,train,nodes,level};
