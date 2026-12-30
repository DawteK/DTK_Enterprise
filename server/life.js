"use strict";
// Moteur de vie interne DTK : simulation bornée, persistante et explicable.
// Les entrées sont explicitement des scénarios simulés, pas des conversations réellement générées.
// Il ne modifie jamais KSP, les finances ou les fiches du personnel.
const fs = require("fs");
const path = require("path");
const FILE = path.join(__dirname, "life.json");
const MAX_FEED = 160;
const HOUR = 60 * 60 * 1000;

function readState(){
  let raw;
  try { raw = fs.readFileSync(FILE, "utf8"); }
  catch (error) {
    if (error && error.code === "ENOENT") {
      return { version:1, lastSimulatedAt:Date.now(), nextId:1, feed:[], meetings:[], initiatives:[], stats:{hours:0, interactions:0, meetings:0} };
    }
    throw error;
  }
  let s;
  try { s = JSON.parse(raw); }
  catch (error) { throw new Error("Fichier life.json invalide : " + error.message); }
  if (!s || s.version !== 1 || !Array.isArray(s.feed) || !Array.isArray(s.meetings) || !Array.isArray(s.initiatives) || !s.stats) {
    throw new Error("Structure invalide dans life.json ; fichier conservé pour récupération.");
  }
  return s;
}
let state = readState();
function persist(){
  const tmp = FILE + "." + process.pid + "." + Math.random().toString(36).slice(2) + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), "utf8");
  fs.renameSync(tmp, FILE);
}
const clean = (v,n) => String(v == null ? "" : v).slice(0,n);
function add(kind, title, detail, people, extra){
  const item = Object.assign({
    id:"life-"+(state.nextId++), at:new Date(state.lastSimulatedAt).toISOString(),
    kind, mode:"simulated", title:clean(title,120), detail:clean(detail,600),
    people:Array.isArray(people)?people.slice(0,5):[], read:false
  }, extra || {});
  state.feed.push(item);
  if(state.feed.length>MAX_FEED) state.feed=state.feed.slice(-MAX_FEED);
  return item;
}
function activePeople(staff){
  return (staff && staff.people || []).filter(p=>p.status==="active" && p.id!=="esteban");
}
function choosePair(people, hourIndex){
  if(people.length<2) return people.slice(0,1);
  const a=people[hourIndex%people.length];
  let b=people[(hourIndex*7+3)%people.length];
  if(a.id===b.id) b=people[(hourIndex+1)%people.length];
  return [a,b];
}
function topicFor(a,b,index){
  const depts=[a.dept,b.dept].filter(Boolean).join(" et ");
  const topics=[
    ["Coordination à examiner","Le scénario prévoit un point de coordination sur les dépendances entre les services."],
    ["Revue technique à prévoir","Le scénario signale des contraintes techniques et des vérifications à planifier."],
    ["Préparation opérationnelle","Le scénario fait ressortir des éléments à clarifier avant une prochaine opération."],
    ["Transmission interne","Le scénario identifie un besoin potentiel de transmission entre les services."]
  ];
  const t=topics[index%topics.length];
  return {title:t[0]+" — "+depts,detail:t[1]};
}
function tick(staff, now){
  const target = Number.isFinite(Number(now)) ? Math.min(Number(now),Date.now()+5*60*1000) : Date.now();
  const elapsed = Math.max(0,target-state.lastSimulatedAt);
  // Rattrapage limité à 24 h par appel : pas de rafale infinie après une longue absence.
  const steps = Math.min(24,Math.floor(elapsed/HOUR));
  const people=activePeople(staff);
  for(let i=0;i<steps;i++){
    state.lastSimulatedAt += HOUR;
    state.stats.hours++;
    if(people.length>=2){
      const pair=choosePair(people,state.stats.interactions);
      const t=topicFor(pair[0],pair[1],state.stats.interactions);
      const item=add("scenario",t.title,t.detail,pair.map(p=>p.id));
      state.stats.interactions++;
      if(state.stats.interactions%8===0){
        const meeting={id:"meeting-"+item.id,at:item.at,title:"Réunion à envisager — "+pair.map(p=>p.dept).join(" / "),participants:pair.map(p=>p.id),status:"proposed",summary:"Suggestion issue d'un scénario de coordination. Aucune réunion réelle n'a été organisée."};
        state.meetings.push(meeting);
        add("meeting_suggestion","Suggestion de réunion",meeting.title+" — aucune invitation n'a été envoyée.",pair.map(p=>p.id),{meetingId:meeting.id});
        state.stats.meetings++;
      }
    }
    if(state.stats.hours%24===0 && people.length){
      const lead=people[Math.floor(state.stats.hours/24)%people.length];
      const initiative={id:"initiative-"+state.nextId,at:new Date(state.lastSimulatedAt).toISOString(),owner:lead.id,title:"Revue de suivi — "+lead.dept,detail:"Suggestion de revue interne des points ouverts du service. Cette proposition est simulée ; aucune action externe n'est lancée.",status:"pending",mode:"simulated"};
      state.initiatives.push(initiative);
      add("initiative_suggestion","Suggestion d'initiative",initiative.title+" : "+initiative.detail,[lead.id],{initiativeId:initiative.id});
    }
  }
  if(state.meetings.length>40) state.meetings=state.meetings.slice(-40);
  if(state.initiatives.length>40) state.initiatives=state.initiatives.slice(-40);
  if(steps) persist();
  return snapshot();
}
function snapshot(){
  return {lastSimulatedAt:state.lastSimulatedAt,stats:state.stats,
    feed:state.feed.slice(-60).reverse(),
    meetings:state.meetings.slice(-20).reverse(),
    initiatives:state.initiatives.slice(-20).reverse(),
    unread:state.feed.filter(x=>!x.read).length,
    pendingInitiatives:state.initiatives.filter(x=>x.status==="pending").length};
}
function markRead(ids){
  const set=new Set((Array.isArray(ids)?ids:[]).map(String));
  state.feed.forEach(x=>{if(set.has(x.id))x.read=true;});
  persist(); return snapshot();
}
function decideInitiative(id,decision){
  const item=state.initiatives.find(x=>x.id===String(id));
  if(!item) return null;
  if(item.status!=="pending") return item;
  if(decision!=="approved" && decision!=="declined") return null;
  item.status=decision; item.decidedAt=new Date().toISOString();
  add("decision",decision==="approved"?"Suggestion retenue":"Suggestion refusée",item.title+" — décision du directeur. La validation n'exécute aucune action KSP.",[item.owner],{initiativeId:item.id});
  persist(); return item;
}
module.exports={tick,snapshot,markRead,decideInitiative};
