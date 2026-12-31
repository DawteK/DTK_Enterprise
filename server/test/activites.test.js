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

test("horaires individuels : validation et calendrier propre à chacun",()=>{
 const custom={days:[1,2,3,4],start:"07:30",lunch:"11:30",resume:"12:15",end:"16:00"};
 assert.equal(activity.validate(custom).ok,true);
 assert.equal(activity.validate({...custom,end:"06:00"}).ok,false);
 assert.equal(activity.validate({...custom,days:[0,6]}).ok,false);
 const date=new Date(2026,0,5,7,45);
 assert.equal(activity.state(date,custom).code,"travail");
 assert.equal(activity.state(date,{days:[2,3,4,5],start:"08:00",lunch:"12:00",resume:"13:00",end:"17:00"}).code,"repos");
});
