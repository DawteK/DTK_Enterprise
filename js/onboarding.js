"use strict";
/* Démarrage en conversation : pas de menu. Dès l'arrivée, la secrétaire accueille
   le joueur et la configuration essentielle (secrétaire, directeur, entreprise) se
   règle en quelques échanges. Produit l'état initial épuré et le passe au jeu.
   Aucune donnée fictive (monnaie, capital) : tout le reste vient de la partie KSP. */
(function(){
  function h(tag,cls,html){ const e=document.createElement(tag); if(cls)e.className=cls; if(html!=null)e.innerHTML=html; return e; }

  window.DTK_onboarding=function(done){
    const d={ secGender:"f", secName:"", director:"", company:"" };
    const ov=h("div","ob"); const card=h("div","ob-card"); ov.appendChild(card); document.body.appendChild(ov);
    let step=0, lastSpoke="";

    const av=()=> d.secName ? d.secName.slice(0,2).toUpperCase() : "·";
    function line(txt){
      if(window.DTK_TTS && txt!==lastSpoke){ lastSpoke=txt; try{ window.DTK_TTS.speak(txt,"secretary"); }catch(e){} }
      return `<div class="ob-line"><div class="ob-ava">${av()}</div><div class="ob-bubble">${txt}</div></div>`;
    }

    function go(n){ step=n; render(); }
    function finish(){
      const st = window.DTK_newState({
        company: d.company || "Nouvelle Spatiale",
        director: d.director || "Directeur",
        secretary: { name: d.secName || "Secrétaire", gender: d.secGender }
      });
      st.log = [{
        t:"", c:"good",
        m:`Premier jour à la tête de ${st.company}. ${st.secretary.name} vous accueille. Votre bureau est relié à votre partie Kerbal Space Program — lancez le jeu, et tout s'affiche ici.`
      }];
      // Débloque le MICRO et la VOIX PENDANT ce clic (sinon le navigateur bloque l'écoute/la lecture
      // ensuite) : la secrétaire pourra t'accueillir à voix haute et t'écouter direct, sans re-cliquer.
      try{
        if(navigator.mediaDevices && navigator.mediaDevices.getUserMedia){
          navigator.mediaDevices.getUserMedia({audio:true})
            .then(function(s){ try{ s.getTracks().forEach(function(t){ t.stop(); }); }catch(e){} })
            .catch(function(){});
        }
      }catch(e){}
      try{ if(window.DTK_TTS && window.DTK_TTS.unlock) window.DTK_TTS.unlock(); }catch(e){}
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
          line(`Enchanté${d.secGender==='h'?'':'e'}. À qui ai-je l'honneur ? Comment dois-je vous appeler ?`)+
          `<input class="ob-in" id="obDir" placeholder="Votre prénom" value="${d.director||""}" maxlength="24">
           <div class="ob-nav"><button class="ob-back" data-a="back">Retour</button><button class="ob-next" data-a="next">Continuer</button></div>`;
        card.querySelector('[data-a="back"]').onclick=()=>go(0);
        card.querySelector('[data-a="next"]').onclick=()=>{ d.director=(document.getElementById("obDir").value||"").trim()||"Directeur"; go(2); };
        return;
      }
      // Étape 2 : nom de l'entreprise  (dernière étape)
      if(step===2){
        card.innerHTML =
          `<div class="ob-tag">L'entreprise</div>`+
          line(`${d.director}, donc. Parfait. Votre société spatiale est prête — il ne lui manque qu'un nom. Comment l'appelle-t-on ?`)+
          `<input class="ob-in" id="obCo" placeholder="Nom de votre entreprise" value="${d.company||""}" maxlength="34">
           <div class="ob-nav"><button class="ob-back" data-a="back">Retour</button><button class="ob-next" data-a="next">Entrer en fonction</button></div>`;
        card.querySelector('[data-a="back"]').onclick=()=>go(1);
        card.querySelector('[data-a="next"]').onclick=()=>{ d.company=(document.getElementById("obCo").value||"").trim()||"Nouvelle Spatiale"; finish(); };
        return;
      }
    }
    render();
  };
})();
