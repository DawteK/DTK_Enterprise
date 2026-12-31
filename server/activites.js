"use strict";
/*
 * Situation quotidienne du personnel.
 * Horaires configurables par employé, persistés dans le dossier local du joueur.
 * Une tâche attribuée indique une activité planifiée, jamais un travail accompli.
 */
const fs=require("fs"),path=require("path"),{DATA}=require("./paths");
const FILE=path.join(DATA,"horaires-equipe.json");
const WEEK=["dimanche","lundi","mardi","mercredi","jeudi","vendredi","samedi"];
const DEFAULT={days:[1,2,3,4,5],start:"08:00",lunch:"12:00",resume:"13:00",end:"17:00"};
const plain=s=>String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");
function load(){try{const x=JSON.parse(fs.readFileSync(FILE,"utf8"));return x&&typeof x==="object"&&!Array.isArray(x)?x:{};}catch(e){return {};}}
let schedules=null;
function all(){if(!schedules)schedules=load();return schedules;}
const minutes=s=>{const m=/^(\d{2}):(\d{2})$/.exec(String(s||""));return m&&+m[1]<24&&+m[2]<60?+m[1]*60+ +m[2]:null;};
function validate(value){
 if(!value||typeof value!=="object"||Array.isArray(value))return {ok:false,error:"Horaires invalides."};
 const days=Array.isArray(value.days)?[...new Set(value.days)]:DEFAULT.days;
 if(!days.length||days.some(d=>!Number.isInteger(d)||d<1||d>5))return {ok:false,error:"Les jours doivent être compris entre 1 (lundi) et 5 (vendredi)."};
 const out={days,start:value.start,lunch:value.lunch,resume:value.resume,end:value.end},m=[out.start,out.lunch,out.resume,out.end].map(minutes);
 if(m.some(x=>x===null)||!(m[0]<m[1]&&m[1]<=m[2]&&m[2]<m[3]))return {ok:false,error:"Horaires invalides : début < pause < reprise < fin."};
 return {ok:true,value:out};
}
function set(id,value){
 if(typeof id!=="string"||!id.trim()||id.length>100)return {ok:false,error:"Identifiant employé invalide."};
 const v=validate(value);if(!v.ok)return v;
 const next=Object.assign({},all(),{[id]:v.value}),tmp=FILE+".tmp";
 try{fs.mkdirSync(DATA,{recursive:true});fs.writeFileSync(tmp,JSON.stringify(next,null,2));fs.renameSync(tmp,FILE);schedules=next;return {ok:true,schedule:v.value};}
 catch(e){try{fs.rmSync(tmp,{force:true});}catch(_){}return {ok:false,error:"Impossible d'enregistrer les horaires : "+e.message};}
}
function schedule(id){const v=all()[id];return v&&validate(v).ok?v:DEFAULT;}
function place(task,role){
 const t=plain((task||"")+" "+(role||""));
 if(/moteur|propulsion|ergol|allumage|reservoir|structure|etage|assemblage|boulon/.test(t))return "Atelier";
 if(/budget|finance|facture|contrat|cout|comptab/.test(t))return "Bureau financier";
 if(/antenne|radio|reseau|telecom|liaison/.test(t))return "Laboratoire télécoms";
 if(/orbite|trajectoire|guidage|mission|lancement|tir|procedure/.test(t))return "Centre des opérations";
 if(/satellite|instrument|charge utile|batterie|energie/.test(t))return "Laboratoire systèmes";
 if(/reunion|coordination|compte rendu|planification/.test(t))return "Salle de réunion";
 return "Bureau";
}
function state(date,config){
 const c=validate(config||DEFAULT).ok?(config||DEFAULT):DEFAULT,day=date.getDay(),hour=date.getHours()*60+date.getMinutes(),m=[c.start,c.lunch,c.resume,c.end].map(minutes);
 if(!c.days.includes(day))return {code:"repos",label:"Repos",window:"Jour non travaillé"};
 if(hour<m[0])return {code:"avant",label:"Avant prise de poste",window:c.start+"–"+c.lunch+" · "+c.resume+"–"+c.end};
 if(hour<m[1])return {code:"travail",label:"Matinée de travail",window:c.start+"–"+c.lunch};
 if(hour<m[2])return {code:"pause",label:"Pause",window:c.lunch+"–"+c.resume};
 if(hour<m[3])return {code:"travail",label:"Après-midi de travail",window:c.resume+"–"+c.end};
 return {code:"apres",label:"Fin de journée",window:c.start+"–"+c.lunch+" · "+c.resume+"–"+c.end};
}
function view(people,tasks,now){
 const date=now instanceof Date?now:new Date(now==null?Date.now():now);
 const employees=(people||[]).filter(p=>p&&p.id&&!p.visitor&&p.status!=="fired").map(p=>{
  const config=schedule(p.id),shift=state(date,config),list=Array.isArray(tasks&&tasks[p.id])?tasks[p.id].filter(x=>typeof x==="string"&&x.trim()):[],active=shift.code==="travail"&&list.length>0;
  const status=shift.code!=="travail"?shift:list.length?{code:"tache",label:"Travail attribué",window:shift.window}:{code:"disponible",label:"Disponible",window:shift.window};
  return {id:p.id,name:p.name,status:status.code,statusLabel:status.label,location:active?place(list[0],p.role):shift.code==="travail"?"Bureau":"Hors poste",task:active?list[0]:"",taskCount:list.length,taskSource:"dossier",schedule:shift.window,department:p.dept||p.department||"Non renseigné"};
 });
 const counts=employees.reduce((a,p)=>(a[p.status]=(a[p.status]||0)+1,a),{});
 return {at:date.toISOString(),day:WEEK[date.getDay()],shift:state(date,DEFAULT).code,shiftLabel:"Horaires individuels",schedule:"Horaires configurables par employé",counts,employees};
}
module.exports={view,state,place,SCHEDULE:DEFAULT,schedule,set,validate};
