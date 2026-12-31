"use strict";
(()=>{
let selected=0, zoom=1, last=null;
const $=id=>document.getElementById(id);
const esc=s=>String(s==null?"":s).replace(/[&<>"\']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","\'":"&#39;"}[c]));
const fmt=(n,d)=>n==null?"—":Number(n).toLocaleString("fr-CH",{maximumFractionDigits:d||2});
function render(){
const box=$("study"),data=window.DTK_STUDY_DATA,items=data&&Array.isArray(data.layout)?data.layout:[];
if(!box||!items.length){if(box){const old=box.querySelector(".rocket-inspector");if(old)old.remove();}last=null;return;}
if(last===data&&box.querySelector(".rocket-inspector"))return;last=data;selected=Math.min(selected,items.length-1);
let panel=box.querySelector(".rocket-inspector");if(!panel){panel=document.createElement("section");panel.className="rocket-inspector";panel.setAttribute("aria-label","Inspection détaillée de la fusée");box.appendChild(panel);}
const p=items[selected],hasGeometry=items.length>0&&items.every(x=>Array.isArray(x.position)&&x.position.length>=2),xs=hasGeometry?items.map(x=>x.position[0]):[],ys=hasGeometry?items.map(x=>x.position[1]):[],minX=hasGeometry?Math.min(...xs):0,maxX=hasGeometry?Math.max(...xs):0,minY=hasGeometry?Math.min(...ys):0,maxY=hasGeometry?Math.max(...ys):items.length*43,factor=hasGeometry?Math.max(1,Math.min(12,420/Math.max(1,maxX-minX, maxY-minY))):1,h=hasGeometry?Math.max(220,(maxY-minY)*factor+100):items.length*43+28;
let blocks="";
if(hasGeometry){
 const point=x=>({x:240+(x.position[0]-(minX+maxX)/2)*factor,y:h/2-(x.position[1]-(minY+maxY)/2)*factor});
 const lookup=new Map(items.map(x=>[x.instance,x]));
 items.forEach((x,i)=>{const a=point(x);(x.links||[]).forEach(id=>{const y=lookup.get(id);if(!y)return;const b=point(y);blocks+='<path d="M'+a.x+' '+a.y+'L'+b.x+' '+b.y+'" stroke="#7c969d" stroke-width="2" stroke-dasharray="4 3"/>';});});
 items.forEach((x,i)=>{const a=point(x),fill=x.engine?"#805638":x.command?"#365f70":x.chute?"#48644e":"#34464d";blocks+='<g class="rocket-inspector-part" data-i="'+i+'" tabindex="0" role="button" aria-pressed="'+(i===selected)+'"><rect x="'+(a.x-26)+'" y="'+(a.y-16)+'" width="52" height="32" rx="6" fill="'+fill+'"/><text x="'+a.x+'" y="'+(a.y+4)+'" text-anchor="middle" font-size="10" fill="#f3efe6">'+(i+1)+'</text></g>';});
}else{
 items.forEach((x,i)=>{const y=14+i*43,side=!!x.side,w=side?82:164,xx=side?(i%2?198:20):78,fill=x.engine?"#805638":x.command?"#365f70":x.chute?"#48644e":"#34464d";blocks+='<g class="rocket-inspector-part" data-i="'+i+'" tabindex="0" role="button" aria-pressed="'+(i===selected)+'"><rect x="'+xx+'" y="'+y+'" width="'+w+'" height="32" rx="5" fill="'+fill+'"/><text x="'+(xx+w/2)+'" y="'+(y+20)+'" text-anchor="middle" font-size="10" fill="#f3efe6">'+esc(String(x.title).slice(0,24))+'</text></g>';});
}
const res=Object.entries(p.resources||{}).map(([k,v])=>esc(k)+" : "+fmt(v,3)).join(" · ");
panel.innerHTML='<div class="rocket-inspector-head"><strong>Inspection des pièces · '+items.length+' entrées</strong><div class="rocket-inspector-tools"><button type="button" data-zoom="-1">−</button><button type="button" data-zoom="1">+</button></div></div><div class="rocket-inspector-canvas"><svg viewBox="0 0 '+(hasGeometry?480:300)+' '+h+'" style="width:'+((hasGeometry?480:300)*zoom)+'px;height:'+Math.min(1500,h*zoom)+'px;max-width:none" role="group" aria-label="'+(hasGeometry?"Projection des positions KSP, dimensions schématiques":"Schéma d’inventaire sans coordonnées") + '"><path d="M160 8V'+(h-8)+'" stroke="#61747b" stroke-dasharray="4 5"/>'+blocks+'</svg></div><div class="rocket-inspector-detail"><strong>'+esc(p.title)+'</strong><span>'+(p.count||1)+' exemplaire(s) · '+fmt(p.mass,3)+' t</span><span>'+(p.side?"Montage latéral":"Montage principal")+(p.stage!=null?" · étage KSP "+esc(p.stage):"")+(p.ign!=null?" · activation KSP "+esc(p.ign):"")+(p.drop!=null?" · largage KSP "+esc(p.drop):"") +(p.position?" · position KSP "+p.position.map(v=>fmt(v,2)).join(", "):"") +(p.rotation?" · rotation "+p.rotation.map(v=>fmt(v,2)).join(", "):"") +'</span>'+((p.attach_nodes||[]).length?'<span>Attaches : '+p.attach_nodes.map(esc).join(" · ")+'</span>':"")+(p.surface_attach?'<span>Attache de surface : '+esc(p.surface_attach)+'</span>':"")+(res?'<span>Ressources : '+res+'</span>':"")+(p.variant?'<span class="hot">Variante non résolue.</span>':"")+(p.air_breathing?'<span class="hot">Moteur atmosphérique non simulé.</span>':"")+(p.unknown_engine?'<span class="hot">Courbe moteur invalide ou absente.</span>':"")+'</div><p class="rocket-inspector-notice">'+esc(data.layout_notice||"Inventaire KSP.")+'</p>';
panel.querySelectorAll("[data-i]").forEach(el=>{const fn=()=>{selected=+el.dataset.i;last=null;render();};el.onclick=fn;el.onkeydown=e=>{if(e.key==="Enter"||e.key===" "){e.preventDefault();fn();}};});
panel.querySelectorAll("[data-zoom]").forEach(el=>el.onclick=()=>{zoom=Math.max(.5,Math.min(3,zoom+(+el.dataset.zoom)*.25));last=null;render();});
}

window.setInterval(render,700);
})();