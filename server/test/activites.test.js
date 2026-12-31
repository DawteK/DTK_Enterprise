"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const activity=require("../activites");
const at=(day,h,m=0)=>new Date(2026,0,day,h,m);
test("horaires : semaine, pause déjeuner et week-end",()=>{
 assert.equal(activity.state(at(5,9)).code,"travail");
 assert.equal(activity.state(at(5,12,30)).code,"pause");
 assert.equal(activity.state(at(5,18)).code,"apres");
 assert.equal(activity.state(at(6,7)).code,"avant");
 assert.equal(activity.state(at(10,10)).code,"repos");
 assert.equal(activity.state(at(4,10)).code,"repos");
});
test("activité déduite des tâches confiées, sans en inventer",()=>{
 const people=[{id:"dimitri",name:"Dimitri",role:"Chef propulsion",dept:"Technique"},{id:"lea",name:"Léa",role:"Directrice financière"}];
 const tasks={dimitri:["Vérifier le moteur et le circuit d'ergols"]};
 const result=activity.view(people,tasks,at(5,9));
 const d=result.employees.find(x=>x.id==="dimitri"),l=result.employees.find(x=>x.id==="lea");
 assert.equal(d.status,"tache");assert.equal(d.location,"Atelier");assert.equal(d.task,tasks.dimitri[0]);
 assert.equal(l.status,"disponible");assert.equal(l.location,"Bureau");assert.equal(l.task,"");
 assert.deepEqual(tasks.dimitri,["Vérifier le moteur et le circuit d'ergols"]);
});
test("hors horaires, les tâches restent enregistrées mais personne n'est déclaré en activité",()=>{
 const result=activity.view([{id:"d",name:"D"}],{d:["Préparer le rapport"]},at(5,12,30));
 assert.equal(result.employees[0].status,"pause");
 assert.equal(result.employees[0].task,"");
 assert.equal(result.employees[0].taskCount,1);
});
