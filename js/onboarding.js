"use strict";
/* Démarrage en jeu de rôle : pas de menu. Dès l'arrivée, un(e) secrétaire accueille
   le joueur et toute la configuration (nom, entreprise, monnaie, secrétaire, capital)
   se règle dans la conversation. Produit l'état initial et le passe au jeu. */
(function(){
  function h(tag,cls,html){ const e=document.createElement(tag); if(cls)e.className=cls; if(html!=null)e.innerHTML=html; return e; }

  window.DTK_onboarding=function(done){
    const d={ secGender:"f", secName:"", director:"", company:"", currency:"CHF", fortune:150000, inject:30 };
    const ov=h("div","ob"); const card=h("div","ob-card"); ov.appendChild(card); document.body.appendChild(ov);
    let step=0, lastSpoke="";

    const av=()=> d.secName ? d.secName.slice(0,2).toUpperCase() : "·";
    const she=()=> d.secGender==="h" ? "il" : "elle";
    const secTitle=()=> d.secGender==="h" ? "votre secrétaire" : "votre secrétaire";
    function line(txt){
      if(window.DTK_TTS && txt!==lastSpoke){ lastSpoke=txt; try{ window.DTK_TTS.speak(txt,"secretary"); }catch(e){} }
      return `<div class="ob-line"><div class="ob-ava">${av()}</div><div class="ob-bubble">${txt}</div></div>`;
    }

    function go(n){ step=n; render(); }
    function finish(){
      const injM = d.inject; // en millions
      const st = window.DTK_newState({
        company: d.company || "Nouvelle Spatiale",
        currency: d.currency || "CHF",
        director: d.director || "Directeur",
        secretary: { name: d.secName || "Secrétaire", gender: d.secGender },
        fortunePerso: Math.max(0, d.fortune - injM),
        tresorerie: 2 + injM
      });
      st.log = [{
        t:"Mois 1", c:"good",
        m:`Premier jour à la tête de ${st.company}. ${st.secretary.name} vous accueille. Vous injectez ${injM} M ${st.currency} de votre fortune personnelle pour lancer l'aventure.`
      }];
      ov.classList.add("out");
      setTimeout(()=>{ ov.remove(); done(st); }, 260);
    }

    function render(){
      // Étape 0 : la secrétaire se présente / on la configure
      if(step===0){
        card.innerHTML =
          `<div class="ob-tag">Premier jour</div>`+
          line("Bonjour… vous devez être mon nouveau patron ? On m'a dit de vous accueillir. Avant tout : je suis votre secrétaire. Dites-moi comment vous me voyez.")+
          `<div class="ob-q">Votre secrétaire est…</div>
           <div class="ob-row">
             <button class="ob-opt${d.secGender==='f'?' on':''}" data-g="f">Une femme</button>
             <button class="ob-opt${d.secGender==='h'?' on':''}" data-g="h">Un homme</button>
           </div>
           <input class="ob-in" id="obSec" placeholder="Son prénom (ex : Noémie)" value="${d.secName||""}" maxlength="24">
           <div class="ob-nav"><button class="ob-next" data-a="next">Continuer</button></div>`;
        card.querySelectorAll(".ob-opt").forEach(b=>b.onclick=()=>{ d.secGender=b.dataset.g; render(); });
        card.querySelector('[data-a="next"]').onclick=()=>{ d.secName=(document.getElementById("obSec").value||"").trim()||"Noémie"; go(1); };
        return;
      }
      // Étape 1 : votre prénom
      if(step===1){
        card.innerHTML =
          `<div class="ob-tag">Présentations</div>`+
          line(`Enchanté${d.secGender==='h'?'':'e'}, monsieur. ${she()==='il'?'':''} À qui ai-je l'honneur ? Comment dois-je vous appeler ?`)+
          `<input class="ob-in" id="obDir" placeholder="Votre prénom" value="${d.director||""}" maxlength="24">
           <div class="ob-nav"><button class="ob-back" data-a="back">Retour</button><button class="ob-next" data-a="next">Continuer</button></div>`;
        card.querySelector('[data-a="back"]').onclick=()=>go(0);
        card.querySelector('[data-a="next"]').onclick=()=>{ d.director=(document.getElementById("obDir").value||"").trim()||"Directeur"; go(2); };
        return;
      }
      // Étape 2 : nom de l'entreprise
      if(step===2){
        card.innerHTML =
          `<div class="ob-tag">L'entreprise</div>`+
          line(`${d.director}, donc. Parfait. Votre société spatiale est prête sur le papier — il ne lui manque qu'un nom. Comment l'appelle-t-on ?`)+
          `<input class="ob-in" id="obCo" placeholder="Nom de votre entreprise" value="${d.company||""}" maxlength="34">
           <div class="ob-nav"><button class="ob-back" data-a="back">Retour</button><button class="ob-next" data-a="next">Continuer</button></div>`;
        card.querySelector('[data-a="back"]').onclick=()=>go(1);
        card.querySelector('[data-a="next"]').onclick=()=>{ d.company=(document.getElementById("obCo").value||"").trim()||"Nouvelle Spatiale"; go(3); };
        return;
      }
      // Étape 3 : monnaie
      if(step===3){
        card.innerHTML =
          `<div class="ob-tag">La comptabilité</div>`+
          line(`${d.company}. ${d.secGender==='h'?'Je note':'Je note'}. Dernière formalité côté comptes : dans quelle monnaie tient-on les livres ?`)+
          `<div class="ob-row">
             ${["CHF","€","$","£"].map(c=>`<button class="ob-opt${d.currency===c?' on':''}" data-c="${c}">${c}</button>`).join("")}
           </div>
           <input class="ob-in" id="obCur" placeholder="Autre (ex : crédits, ¥…)" value="" maxlength="8">
           <div class="ob-nav"><button class="ob-back" data-a="back">Retour</button><button class="ob-next" data-a="next">Continuer</button></div>`;
        card.querySelectorAll(".ob-opt").forEach(b=>b.onclick=()=>{ d.currency=b.dataset.c; const inp=document.getElementById("obCur"); if(inp)inp.value=""; render(); });
        card.querySelector('[data-a="back"]').onclick=()=>go(2);
        card.querySelector('[data-a="next"]').onclick=()=>{ const cu=(document.getElementById("obCur").value||"").trim(); if(cu)d.currency=cu; go(4); };
        return;
      }
      // Étape 4 : injection de capital
      if(step===4){
        const opts=[10,30,50,100];
        card.innerHTML =
          `<div class="ob-tag">Le nerf de la guerre</div>`+
          line(`${d.company} n'a pas un sou en caisse, monsieur. Mais vous, oui : votre fortune personnelle est d'environ <b>${d.fortune.toLocaleString('fr-CH')} M ${d.currency}</b>. Combien injectez-vous pour démarrer ?`)+
          `<div class="ob-row">
             ${opts.map(o=>`<button class="ob-opt${d.inject===o?' on':''}" data-i="${o}">${o} M</button>`).join("")}
           </div>
           <div class="ob-nav"><button class="ob-back" data-a="back">Retour</button><button class="ob-next" data-a="next">Verser et commencer</button></div>`;
        card.querySelectorAll(".ob-opt").forEach(b=>b.onclick=()=>{ d.inject=+b.dataset.i; render(); });
        card.querySelector('[data-a="back"]').onclick=()=>go(3);
        card.querySelector('[data-a="next"]').onclick=finish;
        return;
      }
    }
    render();
  };
})();
