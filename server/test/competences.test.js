"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const dir=fs.mkdtempSync(path.join(os.tmpdir(),"dtk-skills-"));process.env.DTK_DATA_DIR=dir;
const skills=require("../competences");
test("arbre individuel : spécialisations adaptées au métier",()=>{
 const data=skills.view("career",[{id:"dimitri",name:"Dimitri",role:"Chef propulsion"},{id:"lea",name:"Léa",role:"Finance"}]);
 const d=data.employees.find(x=>x.id==="dimitri"),l=data.employees.find(x=>x.id==="lea");
 assert.ok(d.skills.some(x=>x.id==="propulsion"));assert.ok(!d.skills.some(x=>x.id==="finance"));
 assert.ok(l.skills.some(x=>x.id==="finance"));assert.ok(!l.skills.some(x=>x.id==="propulsion"));
});
test("XP de terrain : niveau, progression et séparation entre carrières",()=>{
 assert.equal(skills.award("career","dimitri","propulsion",70,"banc moteur").ok,true);
 assert.equal(skills.award("career","dimitri","propulsion",30,"essai validé").level,1);
 const a=skills.view("career",[{id:"dimitri",name:"Dimitri"}]).employees[0];
 const b=skills.view("other",[{id:"dimitri",name:"Dimitri"}]).employees[0];
 assert.equal(a.skills.find(x=>x.id==="propulsion").level,1);
 assert.equal(b.skills.find(x=>x.id==="propulsion").xp,0);
});
test("formation : prérequis, XP et délai anti-farm",()=>{
 const people=[{id:"dimitri",name:"Dimitri",status:"active"}];
 assert.equal(skills.train("training","dimitri","propulsion",people).ok,false);
 skills.award("training","dimitri","analyse",100,"diagnostic");
 const first=skills.train("training","dimitri","propulsion",people);
 assert.equal(first.ok,true);assert.equal(first.xp,25);
 const second=skills.train("training","dimitri","propulsion",people);
 assert.equal(second.ok,false);assert.match(second.msg,/Formation déjà suivie/);
});
test("un collègue expérimenté peut encadrer une formation et gagne du XP de tutorat",()=>{
 const people=[{id:"dimitri",name:"Dimitri",status:"active"},{id:"helene",name:"Hélène",status:"active"}];
 skills.award("mentor","helene","propulsion",100,"expérience 1");
 skills.award("mentor","helene","propulsion",100,"expérience 2");
 skills.award("mentor","helene","propulsion",50,"expérience 3");
 skills.award("mentor","dimitri","analyse",100,"bases");
 const r=skills.train("mentor","dimitri","propulsion",people);
 assert.equal(r.ok,true);assert.match(r.msg,/accompagnement de Hélène/);
 assert.equal(skills.view("mentor",people).employees.find(x=>x.id==="helene").skills.find(x=>x.id==="propulsion").xp,260);
});
test("employé absent ou compétence étrangère : aucune progression",()=>{
 assert.equal(skills.train("career","absent","analyse",[]).ok,false);
 assert.equal(skills.award("career","dimitri","finance",50).ok,false);
});
test.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
