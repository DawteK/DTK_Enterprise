"use strict";
/* ===== DTK Enterprise : le micro =====
   Écoute mains libres. Il s'adapte au bruit ambiant, transcrit dès la première pause, et n'attend plus longtemps
   que si la phrase n'a pas l'air finie. L'enregistrement est gardé tant qu'il n'est pas transcrit. */
(function(){
  const TICK=40, FFT=2048;
  const PAUSE=250;      // silence avant de transcrire, tout en continuant d'écouter
  const END=850;        // silence qui termine une phrase complète
  const LONG=1900;      // silence qui termine une phrase restée en suspens
  const MAXREC=60000, IDLE=9000;

  // Sépare la voix du bruit : le plancher est le niveau le plus bas des 3 dernières secondes, donc un moteur
  // de fusée régulier finit par compter comme du silence. strict : la voix de l'équipe joue en même temps.
  function detector(strict){
    let levels=[], last=[], spoke=false, quiet=0, top=0;
    const need=strict?6:2, span=strict?12:4;   // assez de pas sonores parmi les derniers : une voix monte et descend sans cesse
    return {
      feed(level,t){
        levels.push([t,level]); while(levels[0][0]<t-3000) levels.shift();
        let floor=Infinity; for(const l of levels) if(l[1]<floor) floor=l[1];
        const loud=level>(spoke?Math.max(3,floor*1.6):strict?Math.max(6,floor*3):Math.max(4,floor*2.2));
        if(!spoke){
          last.push(loud); if(last.length>span) last.shift();
          if(last.filter(Boolean).length>=need){ spoke=true; quiet=0; top=0; }
        } else if(loud) quiet=0; else if(!quiet) quiet=t;
        top=Math.max(top,level);
        if(spoke&&quiet&&top<floor*2){ spoke=false; quiet=0; last=[]; return {spoke,maybe:false,quiet:0,drone:true}; }   // un moteur qui s'allume et tient la note : ce n'était pas une voix
        return {spoke, maybe:last.includes(true), quiet:quiet?t-quiet:0};
      }
    };
  }
  // « Je voudrais que… », « et donc », « le » : il cherche ses mots, on le laisse finir.
  const OPEN=/(^|[\s'’])(et|ou|mais|donc|car|que|qu|si|quand|parce|comme|pour|avec|sans|dans|sur|de|du|des|d|le|la|les|l|un|une|mon|ma|mes|à|au|aux|en|est|euh|heu|hum|alors|puis)$/i;
  function unfinished(t){
    t=String(t||"").trim(); if(!t) return false;
    return /(,|:|;|…|\.\.\.|-)$/.test(t) || (!/[?!]$/.test(t) && OPEN.test(t.replace(/\.$/,"")));
  }

  const warm=()=>{ fetch("/api/voice/warm",{method:"POST"}).catch(()=>{}); };   // connexions prêtes avant la fin de la phrase
  let stream=null, ac=null, an=null, buf=null, opening=null, loop=null, job=null;

  function close(){
    stop();
    if(ac){ try{ ac.close(); }catch(e){} ac=an=null; }
    if(stream){ stream.getTracks().forEach(t=>{ t.onended=null; t.stop(); }); stream=null; }
  }
  // Le micro reste ouvert pendant la conversation : l'écoute reprend sans délai après chaque réplique.
  function open(){
    if(stream) return Promise.resolve();
    return opening=opening||(async()=>{
      try{
        const s=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true,autoGainControl:true}});
        const c=new (window.AudioContext||window.webkitAudioContext)(); if(c.state==="suspended") c.resume().catch(()=>{});
        an=c.createAnalyser(); an.fftSize=FFT; c.createMediaStreamSource(s).connect(an); buf=new Float32Array(FFT);
        ac=c; stream=s; warm();
        s.getTracks().forEach(t=>t.onended=()=>{ const h=job&&job.h; close(); if(h) h.lost(); });   // micro débranché
      } finally { opening=null; }
    })();
  }
  function level(){ an.getFloatTimeDomainData(buf); let s=0; for(let i=0;i<buf.length;i++) s+=buf[i]*buf[i]; return Math.sqrt(s/buf.length)*128; }

  function record(){
    const type=["audio/webm;codecs=opus","audio/webm","audio/ogg"].find(m=>MediaRecorder.isTypeSupported(m));
    const r=new MediaRecorder(stream,Object.assign({audioBitsPerSecond:32000},type?{mimeType:type}:{})), chunks=[]; let wait=[];   // 32 kbit/s : ample pour une voix, et l'envoi est quatre fois plus léger
    r.ondataavailable=e=>{ if(e.data.size) chunks.push(e.data); const w=wait; wait=[]; w.forEach(f=>f(new Blob(chunks,{type:r.mimeType||"audio/webm"}))); };
    r.start();
    return { at:Date.now(), end(){ if(r.state!=="inactive") r.stop(); }, blob(){ return new Promise(ok=>{ if(r.state==="inactive") return ok(new Blob(chunks,{type:r.mimeType||"audio/webm"})); wait.push(ok); r.requestData(); }); } };
  }
  async function transcribe(blob){
    let r=null, j=null;
    try{ r=await fetch("/api/stt",{method:"POST",headers:{"Content-Type":blob.type||"audio/webm"},body:blob}); j=await r.json(); }
    catch(e){ return {error:"Le programme DTK ne répond pas.",blob,network:true}; }
    return r.ok?{text:String(j.text||"").trim()}:{error:j.error||"Transcription indisponible.",network:!!j.network,blob};
  }

  function stop(){ clearInterval(loop); loop=null; if(job){ if(job.rec) job.rec.end(); job.over=true; job=null; } }

  /* h : speech() il parle ; closed() il a fini, on transcrit ; result({text|error,blob},délais) ; lost() micro perdu.
     guard : la voix de l'équipe joue. On ne garde l'enregistrement que s'il parle vraiment par-dessus. */
  function run(h,guard){
    // Il a commencé à parler juste quand la réplique finissait : ses premiers mots sont déjà enregistrés, on les garde.
    let kept=null; if(!guard&&job&&job.guard&&job.rec){ kept=job.rec; job.rec=null; }
    stop();
    const j=job={h,rec:kept,over:false,guard}; let det=detector(guard), told=false, draft=null, asked=false;
    const from=()=>{ if(j.rec) j.rec.end(); j.rec=record(); };
    if(!guard&&!kept) from();
    loop=setInterval(()=>{
      const t=Date.now(), d=det.feed(level(),t);
      if(d.drone&&told){ told=false; draft=null; asked=false; from(); if(guard) h.drone(); return; }
      if(!d.spoke){
        if(guard){ if(d.maybe&&!j.rec) from(); else if(!d.maybe&&j.rec){ j.rec.end(); j.rec=null; } }
        else if(!d.maybe&&t-j.rec.at>IDLE) from();   // pas de silence interminable à transcrire
        return;
      }
      if(!told){ told=true; warm(); h.speech(); if(j.over) return; }
      if(!d.quiet){ draft=null; asked=false; }        // il a repris : ce brouillon ne compte plus
      else if(!asked&&d.quiet>=PAUSE){
        asked=true; const mine=draft={at:t-d.quiet,done:null};
        mine.wait=j.rec.blob().then(transcribe).then(r=>{ mine.done=r; mine.got=Date.now(); return r; });
      }
      // Sans le texte, on ne sait pas encore si la phrase est finie : le micro reste ouvert en attendant.
      const r=draft&&draft.done, need=r&&(r.error||!unfinished(r.text))?END:LONG;
      if((draft&&d.quiet>=need)||t-j.rec.at>MAXREC) finish();
    },TICK);
    async function finish(){
      const d=draft, at=d?d.at:Date.now(), closed=Date.now(); clearInterval(loop); loop=null;
      const p=d?d.wait:j.rec.blob().then(transcribe);
      h.closed();
      let r=await p; j.rec.end();
      if(j.over) return;
      job=null; j.over=true;
      h.result(r,{parole:at,ecoute:closed-at,texte:Math.max(0,Date.now()-closed)});
    }
  }
  window.DTK_MICRO={open,close,stop,listen:h=>run(h,false),guard:h=>run(h,true),transcribe,ready:()=>!!stream,detector,unfinished};
})();
