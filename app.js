/* DIFASE v0.9 — Static scientific research showcase; no trained-model inference. */
(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const durationString = t => {const s=Math.max(0,Math.floor(t)); const h=Math.floor(s/3600),m=Math.floor((s%3600)/60),sec=s%60;return h?`${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`:`${String(m).padStart(2,'0')}:${String(sec).padStart(2,'0')}`;};
  const eeg = {mode:'awaiting',channels:[],active:new Set(),start:0,span:30,duration:600,gain:1,file:null,cursor:null,playing:false,playTimer:null};
  let currentView=null, pageTimer=null;

  function fitCanvas(el){if(!el)return null;const box=el.getBoundingClientRect();if(box.width<2||box.height<2)return null;const ratio=Math.min(devicePixelRatio||1,2),iw=Math.round(box.width*ratio),ih=Math.round(box.height*ratio);if(el.width!==iw||el.height!==ih){el.width=iw;el.height=ih;}const ctx=el.getContext('2d');ctx.setTransform(ratio,0,0,ratio,0,0);return{ctx,w:box.width,h:box.height};}
  function routeInfo(){let p=decodeURI(location.hash||'#/');if(!p.startsWith('#/'))return{page:'homeView',segment:null};p=p.slice(2).replace(/\/$/,'');if(p==='about')return{page:'homeView',segment:'aboutSection'};if(p==='objective')return{page:'homeView',segment:'objectiveSection'};if(p==='modules')return{page:'homeView',segment:'moduleSection'};if(p==='eeg')return{page:'eegView'};if(p==='diffusion')return{page:'diffusionView'};if(p==='architecture')return{page:'architectureView'};return{page:'homeView'};}
  function showRoute(initial=false){const info=routeInfo();const sameView=currentView===info.page;
    function activate(){for(const id of ['homeView','eegView','diffusionView','architectureView'])$(id).hidden=(id!==info.page);currentView=info.page;
      document.title=({'homeView':'Signal dynamics, explored','eegView':'EEG Data Explorer','diffusionView':'Diffusion Playground','architectureView':'Architecture Explorer'}[info.page])+' — DIFASE';
      if(info.segment){requestAnimationFrame(()=>$(info.segment).scrollIntoView({behavior:initial||reduceMotion?'instant':'smooth',block:'start'}));}else window.scrollTo({top:0,behavior:'instant'});
      if(info.page==='eegView'){updateSourceUI();}if(info.page==='diffusionView'){updateDiffusion();}
      document.body.dataset.route=info.page;
      revealOnView();if(eeg.playing&&info.page!=='eegView')stopPlayback();if(diffPlaying&&info.page!=='diffusionView')stopDiffusionPlayback();
      updateHeader();
    }
    if(initial){activate();return;}
    clearTimeout(pageTimer);
    if(sameView){activate();return;}
    const veil=$('transitionVeil');veil.classList.remove('switching');void veil.offsetHeight;veil.classList.add('switching');pageTimer=setTimeout(activate,reduceMotion?0:215);setTimeout(()=>veil.classList.remove('switching'),650);
  }
  function bindNavigation(){window.addEventListener('hashchange',()=>showRoute());const menu=$('menuButton');menu.addEventListener('click',()=>{const open=$('mobileMenu').classList.toggle('open');menu.classList.toggle('open',open);menu.setAttribute('aria-expanded',String(open));});for(const a of document.querySelectorAll('.mobile-menu a'))a.addEventListener('click',()=>{menu.classList.remove('open');$('mobileMenu').classList.remove('open');menu.setAttribute('aria-expanded','false');});window.addEventListener('scroll',()=>{updateHeader();updateArtParallax();},{passive:true});}
  function bindCredits(){const toggle=$('creditsToggle'),panel=$('creditsPanel');if(!toggle||!panel)return;toggle.addEventListener('click',()=>{const open=toggle.getAttribute('aria-expanded')==='true';toggle.setAttribute('aria-expanded',String(!open));panel.hidden=open;if(!open){requestAnimationFrame(()=>panel.scrollIntoView({block:'nearest',behavior:reduceMotion?'instant':'smooth'}));}});document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){toggle.click();toggle.focus();}});}
  function updateHeader(){const header=$('siteHeader');const awayFromHero=currentView!=='homeView'||window.scrollY>60;header.classList.toggle('scrolled',window.scrollY>60);header.classList.toggle('hero-top',!awayFromHero);}
  let observer;
  function revealOnView(){if(!observer){observer=new IntersectionObserver(entries=>{entries.forEach(e=>{if(e.isIntersecting){e.target.classList.add('in-view');observer.unobserve(e.target);}});},{threshold:.06,rootMargin:'0px 0px -25px 0px'});}document.querySelectorAll('.reveal:not(.in-view)').forEach(e=>observer.observe(e));}
  function updateArtParallax(){if(reduceMotion||currentView!=='homeView')return;const el=$('aboutSection'),r=el.getBoundingClientRect();if(r.bottom<0||r.top>innerHeight)return;const progress=clamp((innerHeight-r.top)/(innerHeight+r.height),0,1);$('aboutArt').style.translate=`0 ${(0.5-progress)*36}px`;}

  // One CHB-MIT seizure excerpt prepared offline by prepare_recording.py. Every frequency
  // band arrives already filtered (zero-phase, on the whole EDF file) together with its
  // spectra and band powers; the browser only selects and draws. Raw samples stay continuous.
  const DATA_DIR='data/chbmit/';
  const BAND_LABELS={broad:'Broadband',delta:'Delta',theta:'Theta',alpha:'Alpha',beta:'Beta',low_gamma:'Low gamma',high_gamma:'High gamma'};
  const SPECTRAL_KEYS=['delta','theta','alpha','beta','low_gamma','high_gamma'];
  const PERIOD_LABELS={before:'Before onset',seizure:'Seizure',after:'After seizure',whole:'Whole excerpt'};
  const PERIOD_COLORS={before:'#8fa4b3',seizure:'#0098ff',after:'#e3b26b',whole:'#d7e6f0'};
  let activeBand='broad',activePeriod='seizure';
  const eegChannels=()=>eeg.channels.filter(c=>eeg.active.has(c));
  const refData={manifest:null,bands:new Map(),pending:new Map(),error:null};
  const currentBand=()=>refData.bands.get(activeBand)||null;
  const eegMarginLeft=w=>w<460?54:74;
  const seizureEvent=()=>refData.manifest?.events?.[0]||null;

  function updateChannels(){const el=$('channelList');el.replaceChildren();for(const ch of eeg.channels){const b=document.createElement('button');b.type='button';b.className='channel-chip'+(eeg.active.has(ch)?' active':'');b.setAttribute('aria-pressed',String(eeg.active.has(ch)));b.innerHTML='<span></span><span></span>';b.firstChild.textContent=ch;b.lastChild.textContent=eeg.active.has(ch)?'●':'○';b.onclick=()=>{if(eeg.active.has(ch)&&eeg.active.size>1)eeg.active.delete(ch);else eeg.active.add(ch);updateChannels();drawEEG();};el.append(b);} $('channelCount').textContent=`${String(eeg.active.size).padStart(2,'0')} / ${String(eeg.channels.length).padStart(2,'0')}`;}
  // τ = onset − t, the same "time to seizure onset" variable used in the research.
  function getState(t){const e=seizureEvent();if(!e)return refData.manifest?'ONGOING EEG':'RECORDING OVERVIEW';if(t<e.start_s)return`BEFORE ONSET · τ = ${durationString(e.start_s-t)}`;if(t<e.end_s)return`SEIZURE · ${durationString(t-e.start_s)} AFTER ONSET`;return`AFTER SEIZURE · +${durationString(t-e.end_s)}`;}
  function updateTimelineUI(){eeg.span=clamp(eeg.span,Math.min(1,eeg.duration),Math.max(1,eeg.duration));eeg.start=clamp(eeg.start,0,Math.max(0,eeg.duration-eeg.span));$('windowLabel').textContent=`${durationString(eeg.start)} — ${durationString(eeg.start+eeg.span)}`;$('zoomLabel').textContent=eeg.span<60?`${eeg.span.toFixed(eeg.span<10?1:0)}s`:`${Math.round(eeg.span/60)}m`;$('timelineInput').max=String(Math.max(0,eeg.duration-eeg.span));$('timelineInput').value=String(eeg.start);$('currentState').textContent=getState(eeg.start+eeg.span/2);}
  function jumpTo(t){eeg.start=clamp(t,0,Math.max(0,eeg.duration-eeg.span));updateTimelineUI();drawEEG();}
  function renderEvents(){const el=$('segments');el.replaceChildren();const r=refData.manifest,e=seizureEvent();if(!r||!e){el.textContent='Explore continuous activity and its annotated events.';return;}
    const marks=[{type:'before',label:`Before onset · ${durationString(0)}`,t:0,title:'Start of the excerpt, five minutes before the annotated onset'},{type:'ictal',label:`Seizure onset · ${durationString(e.start_s)}`,t:e.start_s-eeg.span*.15,title:e.source||''},{type:'after',label:`After seizure · ${durationString(e.end_s)}`,t:e.end_s-eeg.span*.15,title:'End of the annotated seizure'}];
    for(const m of marks){const b=document.createElement('button');b.type='button';b.dataset.eventType=m.type;b.textContent=m.label;b.title=m.title;b.onclick=()=>{jumpTo(m.t);choosePeriod(m.type==='ictal'?'seizure':m.type);};el.append(b);}}
  function updateSourceUI(){const r=refData.manifest;for(const id of ['timelineInput','gainInput','backWindow','playWindow','forwardWindow','zoomOut','zoomIn','zoomFull','resetChannels','metricChannel'])$(id).disabled=!r;document.querySelectorAll('[data-band],[data-period]').forEach(b=>b.disabled=!r);
    $('datasetTitle').textContent=r?'SCALP EEG · PEDIATRIC EPILEPSY':'EEG REFERENCE RECORDING';$('sourceTag').textContent=r?`${(r.record||'').replace('.edf','').toUpperCase()} · ANNOTATED SEIZURE`:'RESEARCH EEG';
    $('sourceDuration').textContent=r?`${durationString(eeg.duration)} · ${r.n_channels} bipolar channels`:(refData.error?'Recording unavailable':'Loading recording…');$('timelineEnd').textContent=r?durationString(eeg.duration):'—';
    $('recordingMode').textContent=r?'CHB-MIT Scalp EEG Database · microvolts':'EEG research showcase';const e=seizureEvent();$('eventLabel').textContent=e?`Seizure ${durationString(e.start_s)}–${durationString(e.end_s)} · ${Math.round(e.end_s-e.start_s)} s`:'Annotations —';
    $('recordingStatus').textContent=r?`${r.n_channels} channels · ${r.sample_rate_hz} Hz · bipolar 10–20 montage`:(refData.error?'The reference recording could not be loaded.':'Loading the reference recording…');
    updateChannels();updateTimelineUI();renderEvents();updateStats();drawEEG();}

  function loadScript(src){return new Promise((resolve,reject)=>{const s=document.createElement('script');s.src=src;s.onload=resolve;s.onerror=()=>reject(new Error('Could not load '+src));document.head.appendChild(s);});}
  function decodeBase64(text){const bin=atob(text),bytes=new Uint8Array(bin.length);for(let i=0;i<bin.length;i++)bytes[i]=bin.charCodeAt(i);return bytes.buffer;}
  // Over HTTP the binary files are fetched directly. Browsers block fetch() for pages
  // opened from disk (file://), so identical base64 copies are loaded as scripts instead.
  async function fetchManifest(){
    if(location.protocol!=='file:'){try{const resp=await fetch(DATA_DIR+'manifest.json',{cache:'no-cache'});if(resp.ok)return await resp.json();}catch(err){console.warn('EEG manifest fetch failed; using bundled copy.',err);}}
    if(!window.DIFASE_EEG_MANIFEST)await loadScript(DATA_DIR+'manifest.js');
    const m=window.DIFASE_EEG_MANIFEST;delete window.DIFASE_EEG_MANIFEST;return m;
  }
  async function fetchBandBuffer(name,info){
    if(location.protocol!=='file:'){try{const resp=await fetch(DATA_DIR+info.file,{cache:'no-cache'});if(resp.ok)return await resp.arrayBuffer();}catch(err){console.warn(`EEG ${name} fetch failed; using bundled copy.`,err);}}
    window.DIFASE_EEG_BANDS=window.DIFASE_EEG_BANDS||{};
    if(!window.DIFASE_EEG_BANDS[name])await loadScript(DATA_DIR+info.inline);
    const buf=decodeBase64(window.DIFASE_EEG_BANDS[name]);delete window.DIFASE_EEG_BANDS[name];return buf;
  }
  function ensureBand(name){
    if(refData.bands.has(name))return Promise.resolve(refData.bands.get(name));
    if(refData.pending.has(name))return refData.pending.get(name);
    const r=refData.manifest,info=r.bands[name];
    const job=fetchBandBuffer(name,info).then(buf=>{
      if(buf.byteLength!==info.n_samples*r.n_channels*2)throw Error(`EEG ${name} size mismatch`);
      const band={values:new Int16Array(buf),fs:info.sample_rate_hz,lsb:info.lsb_uv,display:info.display_uv,n:info.n_samples,range:info.range_hz};
      refData.bands.set(name,band);refData.pending.delete(name);return band;
    }).catch(err=>{refData.pending.delete(name);throw err;});
    refData.pending.set(name,job);return job;
  }

  function niceMicrovolts(v){const p=10**Math.floor(Math.log10(Math.max(v,1e-6))),m=v/p;return(m>=5?5:m>=2?2:1)*p;}
  function drawEEG(){const s=fitCanvas($('eegCanvas'));if(!s)return;const{ctx,w,h}=s;ctx.fillStyle='#070b0e';ctx.fillRect(0,0,w,h);const r=refData.manifest,band=currentBand();
    if(!r||!band){ctx.fillStyle='#9bb7c7';ctx.font='17px Arial';ctx.textAlign='center';ctx.fillText(refData.error?'The reference EEG could not be loaded':r?`Loading the ${BAND_LABELS[activeBand].toLowerCase()} band…`:'Loading reference EEG…',w/2,h/2-13);ctx.font='13px Arial';ctx.fillStyle='#6b8496';ctx.fillText(refData.error?'Serve the site over HTTP or check the data/chbmit folder.':'Each band is pre-filtered offline; the viewer only draws it.',w/2,h/2+16);ctx.textAlign='start';return;}
    const ml=eegMarginLeft(w),mr=20,mt=27,mb=32,pw=w-ml-mr,ph=h-mt-mb,names=eegChannels(),n=names.length;if(pw<10||ph<10||!n)return;const t0=eeg.start,t1=t0+eeg.span;
    for(const e of r.events||[]){const a=clamp((e.start_s-t0)/eeg.span,0,1),b=clamp((e.end_s-t0)/eeg.span,0,1);if(b>a){ctx.fillStyle='rgba(0,152,255,.15)';ctx.fillRect(ml+a*pw,mt,(b-a)*pw,ph);}for(const [edge,label] of [[e.start_s,'ONSET'],[e.end_s,'END']]){if(edge<t0||edge>t1)continue;const x=ml+(edge-t0)/eeg.span*pw;ctx.strokeStyle=label==='ONSET'?'#0098ff':'rgba(0,152,255,.55)';ctx.setLineDash(label==='ONSET'?[]:[4,4]);ctx.beginPath();ctx.moveTo(x,mt);ctx.lineTo(x,mt+ph);ctx.stroke();ctx.setLineDash([]);ctx.fillStyle='#59bfff';ctx.font='11px Arial';ctx.fillText(label,x+4,17);}}
    ctx.strokeStyle='rgba(255,255,255,.09)';ctx.lineWidth=1;ctx.setLineDash([2,7]);for(let i=0;i<=5;i++){let x=ml+pw*i/5;ctx.beginPath();ctx.moveTo(x,mt);ctx.lineTo(x,h-mb);ctx.stroke();ctx.fillStyle='#829aab';ctx.font='11px Arial';ctx.fillText(durationString(t0+eeg.span*i/5),Math.min(x-14,w-53),h-10);}ctx.setLineDash([]);
    const row=ph/n,fs=band.fs,C=r.n_channels,vals=band.values,lsb=band.lsb,scale=Math.min(row*.40,44)/band.display*eeg.gain;
    for(let j=0;j<n;j++){const ch=names[j],ci=eeg.channels.indexOf(ch),base=mt+(j+.5)*row,top=Math.max(mt,base-row),bottom=Math.min(mt+ph,base+row);ctx.strokeStyle='rgba(255,255,255,.13)';ctx.beginPath();ctx.moveTo(ml,base);ctx.lineTo(w-mr,base);ctx.stroke();ctx.fillStyle=j===0?'#0098ff':'#bdced9';ctx.font=(w<460?'10px':'12px')+' Arial';ctx.fillText(ch,6,base+4);
      const sampleValue=i=>vals[clamp(i,0,band.n-1)*C+ci]*lsb;const lo=Math.floor(t0*fs),hi=Math.min(band.n-1,Math.ceil(t1*fs));ctx.strokeStyle=j===0?'#0098ff':'rgba(230,239,247,.85)';ctx.lineWidth=j===0?1.4:1;const pixels=Math.max(50,Math.floor(pw));
      if(hi-lo>pixels*2){ctx.beginPath();for(let px=0;px<=pixels;px++){const a=lo+Math.floor((hi-lo)*px/pixels),b=Math.min(hi,lo+Math.ceil((hi-lo)*(px+1)/pixels));let mn=Infinity,mx=-Infinity;for(let z=a;z<=b;z++){const v=sampleValue(z);if(v<mn)mn=v;if(v>mx)mx=v;}const x=ml+px/pixels*pw;ctx.moveTo(x,clamp(base-mx*scale,top,bottom));ctx.lineTo(x,clamp(base-mn*scale,top,bottom));}ctx.stroke();}
      else{ctx.beginPath();const points=Math.max(1,Math.min(pixels*2,hi-lo));for(let px=0;px<=points;px++){const tt=t0+eeg.span*px/points,pos=tt*fs,i=Math.floor(pos),f=pos-i,v=sampleValue(i)*(1-f)+sampleValue(i+1)*f,x=ml+px/points*pw,y=clamp(base-v*scale,top,bottom);if(px===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.stroke();}}
    // Amplitude scale bar: every channel shares one µV scale, so the seizure's growth stays visible.
    const barUv=niceMicrovolts(Math.min(row*.8,90)/scale),barPx=barUv*scale,bx=w-mr-6,by=mt+ph-6;ctx.fillStyle='rgba(3,7,9,.78)';ctx.fillRect(bx-62,by-barPx-6,68,barPx+12);ctx.strokeStyle='#cfe3f0';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(bx,by-barPx);ctx.lineTo(bx,by);ctx.stroke();ctx.fillStyle='#cfe3f0';ctx.font='11px Arial';ctx.textAlign='right';ctx.fillText(`${barUv} µV`,bx-6,by-barPx/2+4);ctx.textAlign='start';
    if(eeg.cursor!==null&&eeg.cursor>=t0&&eeg.cursor<=t1){const x=ml+(eeg.cursor-t0)/eeg.span*pw;ctx.strokeStyle='#0098ff';ctx.lineWidth=1;ctx.beginPath();ctx.moveTo(x,mt);ctx.lineTo(x,h-mb);ctx.stroke();}if(eeg.cursor===null)drawEEGOverview();}
  let overviewEnvelope=null;
  function drawEEGOverview(){
    const r=refData.manifest,band=refData.bands.get('broad'),el=$('eegOverviewCanvas');if(!r||!band||!el)return;
    const c=fitCanvas(el);if(!c)return;const {ctx,w,h}=c;
    if(!overviewEnvelope){
      // Envelope of the largest absolute amplitude across all channels, in µV.
      const count=1200,amp=new Float32Array(count),step=Math.ceil(band.n/count),C=r.n_channels;
      for(let i=0;i<count;i++){let mx=0;const s=i*step,e=Math.min(band.n,s+step);for(let j=s;j<e;j++)for(let k=0;k<C;k++){const v=Math.abs(band.values[j*C+k]);if(v>mx)mx=v;}amp[i]=mx*band.lsb;}
      const sorted=[...amp].sort((a,b)=>a-b);overviewEnvelope={amp,count,top:sorted[Math.floor(count*.995)]||1};
    }
    ctx.fillStyle='#061018';ctx.fillRect(0,0,w,h);const ml=9,mr=9,mt=10,mb=12,pw=w-ml-mr,ph=h-mt-mb;
    for(const e of r.events||[]){const a=clamp(e.start_s/eeg.duration,0,1),b=clamp(e.end_s/eeg.duration,0,1);ctx.fillStyle='rgba(0,152,255,.25)';ctx.fillRect(ml+a*pw,mt,(b-a)*pw,ph);}
    ctx.lineWidth=1;ctx.strokeStyle='rgba(198,223,238,.66)';ctx.beginPath();const {amp,count,top}=overviewEnvelope;
    for(let i=0;i<count;i++){const x=ml+i/(count-1)*pw,a=clamp(amp[i]/top,0,1)*ph*.46;ctx.moveTo(x,mt+ph/2-a);ctx.lineTo(x,mt+ph/2+a);}ctx.stroke();
    const a=clamp(eeg.start/eeg.duration,0,1),b=clamp((eeg.start+eeg.span)/eeg.duration,0,1);
    ctx.fillStyle='rgba(0,152,255,.075)';ctx.fillRect(ml+a*pw,mt,Math.max(2,(b-a)*pw),ph);
    ctx.strokeStyle='#0098ff';ctx.lineWidth=2;ctx.strokeRect(ml+a*pw+.5,mt+.5,Math.max(2,(b-a)*pw)-1,ph-1);
    ctx.fillStyle='#94abb8';ctx.font='11px Arial';ctx.fillText('00:00',ml,h-1);ctx.fillText(durationString(r.duration_s),Math.max(ml,w-65),h-1);
  }
  function stopPlayback(){if(eeg.playTimer)clearInterval(eeg.playTimer);eeg.playing=false;eeg.playTimer=null;$('playWindow').textContent='▶';}

  // Precomputed Welch PSD (log10 µV²/Hz) per channel and period. The selected period is
  // drawn on top; the other periods stay visible as thin reference curves.
  function drawPSD(){const c=$('psdCanvas'),s=fitCanvas(c);if(!s)return;const{ctx,w,h}=s;ctx.fillStyle='#08111b';ctx.fillRect(0,0,w,h);const r=refData.manifest,ch=$('metricChannel').value,spec=r?.spectra;if(!spec||!spec.log10_psd_uv2_per_hz?.[activePeriod]?.[ch])return;
    const pl=55,pr=17,pt=34,pb=30,pw=w-pl-pr,ph=h-pt-pb,limit=r.bands.broad.range_hz[1],f=spec.freqs_hz;const order=['before','after','seizure'].filter(k=>k!==activePeriod).concat(activePeriod);
    let lo=Infinity,hi=-Infinity;for(const k of order){for(let i=0;i<f.length;i++){if(f[i]<1)continue;const v=10*spec.log10_psd_uv2_per_hz[k][ch][i];if(v<lo)lo=v;if(v>hi)hi=v;}}
    const min=Math.floor((lo-3)/10)*10,max=Math.ceil((hi+3)/10)*10,yy=v=>pt+ph*(1-(v-min)/Math.max(1,max-min));
    if(BANDS_HZ[activeBand]&&activeBand!=='broad'){const [a,b]=BANDS_HZ[activeBand];ctx.fillStyle='rgba(0,152,255,.12)';ctx.fillRect(pl+a/limit*pw,pt,(Math.min(limit,b)-a)/limit*pw,ph);}
    ctx.strokeStyle='rgba(255,255,255,.1)';ctx.fillStyle='#92a9b8';ctx.font='11px Arial';for(let x=0;x<=limit;x+=limit>50?20:10){const xx=pl+x/limit*pw;ctx.beginPath();ctx.moveTo(xx,pt);ctx.lineTo(xx,pt+ph);ctx.stroke();ctx.fillText(x+' Hz',Math.min(xx-10,w-pr-ctx.measureText(x+' Hz').width),h-8);}for(let v=min;v<=max;v+=10){const y=yy(v);ctx.beginPath();ctx.moveTo(pl,y);ctx.lineTo(w-pr,y);ctx.stroke();ctx.fillText(v+' dB',5,y+4);}
    for(const k of order){const main=k===activePeriod;ctx.strokeStyle=PERIOD_COLORS[k];ctx.globalAlpha=main?1:.5;ctx.lineWidth=main?1.9:1;ctx.beginPath();for(let i=0,m=0;i<f.length&&f[i]<=limit;i++){if(f[i]<.5)continue;const x=pl+f[i]/limit*pw,y=yy(10*spec.log10_psd_uv2_per_hz[k][ch][i]);if(m++===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.stroke();}ctx.globalAlpha=1;
    let lx=pl+8;ctx.font='11px Arial';for(const k of ['before','seizure','after']){ctx.fillStyle=PERIOD_COLORS[k];ctx.globalAlpha=k===activePeriod?1:.6;ctx.fillRect(lx,10,14,3);ctx.fillText(PERIOD_LABELS[k],lx+19,15);lx+=ctx.measureText(PERIOD_LABELS[k]).width+36;}ctx.globalAlpha=1;ctx.fillStyle='#92a9b8';ctx.textAlign='right';ctx.fillText('dB re 1 µV²/Hz',w-pr,15);ctx.textAlign='start';}
  const BANDS_HZ={broad:[.5,100],delta:[.5,4],theta:[4,8],alpha:[8,13],beta:[13,30],low_gamma:[30,45],high_gamma:[45,100]};
  // A scalp map visualizes descriptive channel-space features, not source localization.
  // CHB-MIT channels are bipolar derivations, so each value is drawn at the midpoint of
  // its two electrodes (approximate 10–20 positions).
  const electrodePositions={FP1:[-.33,.81],FP2:[.33,.81],F7:[-.77,.51],F3:[-.35,.48],FZ:[0,.49],F4:[.35,.48],F8:[.77,.51],T7:[-.92,.04],C3:[-.43,.04],CZ:[0,.04],C4:[.43,.04],T8:[.92,.04],P7:[-.76,-.54],P3:[-.36,-.47],PZ:[0,-.49],P4:[.36,-.47],P8:[.76,-.54],O1:[-.33,-.83],O2:[.33,-.83]};
  function derivationGeometry(ch){const [a,b]=ch.split('-');const p=electrodePositions[a],q=electrodePositions[b];if(!p||!q)return null;return{from:p,to:q,mid:[(p[0]+q[0])/2,(p[1]+q[1])/2]};}
  let scalpHitTargets=[];
  const channelFeatures=ch=>refData.manifest?.features?.[activePeriod]?.[ch]||null;
  function featureValue(ch){const f=channelFeatures(ch);if(!f)return null;return activeBand==='broad'?f.centroid_hz:f[activeBand];}
  function scalpScale(){const points=eeg.channels.map(c=>({channel:c,value:featureValue(c),geo:derivationGeometry(c)})).filter(p=>p.geo&&p.value!==null);const vals=points.map(p=>p.value);return{points,min:Math.min(...vals),max:Math.max(...vals)};}
  function spectralColor(t){t=clamp(t,0,1);const a=[10,31,47],b=[0,152,255],c=[218,245,255];const r=t<.72?t/.72:(t-.72)/.28;const v0=t<.72?a:b,v1=t<.72?b:c;return v0.map((n,i)=>Math.round(n+(v1[i]-n)*r));}
  function drawTopomap(){
    const el=$('topomapCanvas'),s=fitCanvas(el);if(!s)return;
    const {ctx,w,h}=s;ctx.clearRect(0,0,w,h);scalpHitTargets=[];
    const r=refData.manifest;if(!r||!eeg.channels.length)return;
    const {points,min,max}=scalpScale();if(!points.length)return;
    const cx=w/2,cy=h*.52,radius=Math.min(w*.37,h*.40,165),xrad=radius*.92;
    const img=document.createElement('canvas');img.width=150;img.height=150;const k=img.getContext('2d');const pix=k.createImageData(150,150);
    for(let j=0;j<150;j++)for(let i=0;i<150;i++){
      const px=(i-74.5)/74.5,py=(74.5-j)/74.5,idx=(j*150+i)*4;if(px*px+py*py>1)continue;
      let num=0,den=0;for(const entry of points){const dx=px-entry.geo.mid[0]*.92,dy=py-entry.geo.mid[1]*.92;const d2=dx*dx+dy*dy;const wt=1/Math.max(.009,d2)**1.25;num+=wt*entry.value;den+=wt;}
      const val=num/Math.max(den,1e-9),t=(val-min)/(max-min||1);const [red,green,blue]=spectralColor(t);
      pix.data[idx]=red;pix.data[idx+1]=green;pix.data[idx+2]=blue;pix.data[idx+3]=255;
    }
    k.putImageData(pix,0,0);
    ctx.save();ctx.beginPath();ctx.arc(cx,cy,radius,0,Math.PI*2);ctx.clip();ctx.fillStyle='#081b2a';ctx.fillRect(cx-radius,cy-radius,radius*2,radius*2);ctx.drawImage(img,cx-radius,cy-radius,2*radius,2*radius);ctx.restore();
    ctx.strokeStyle='rgba(218,239,251,.72)';ctx.lineWidth=1.45;ctx.beginPath();ctx.arc(cx,cy,radius,0,Math.PI*2);ctx.stroke();
    // Stylized nose and ears provide head orientation.
    ctx.beginPath();ctx.moveTo(cx-radius*.18,cy-radius*.985);ctx.lineTo(cx,cy-radius*1.16);ctx.lineTo(cx+radius*.18,cy-radius*.985);ctx.stroke();
    ctx.beginPath();ctx.ellipse(cx-radius*1.025,cy,radius*.095,radius*.27,0,Math.PI/2,Math.PI*1.5);ctx.stroke();ctx.beginPath();ctx.ellipse(cx+radius*1.025,cy,radius*.095,radius*.27,0,-Math.PI/2,Math.PI/2);ctx.stroke();
    const picked=$('metricChannel')?.value,toXY=p=>[cx+p[0]*xrad,cy-p[1]*xrad];
    // Electrodes (small) and the bipolar pair of the selected channel.
    ctx.fillStyle='rgba(218,241,255,.5)';for(const p of Object.values(electrodePositions)){const [x,y]=toXY(p);ctx.beginPath();ctx.arc(x,y,1.6,0,Math.PI*2);ctx.fill();}
    for(const pt of points){const [x,y]=toXY(pt.geo.mid);scalpHitTargets.push({x,y,ch:pt.channel});const selected=pt.channel===picked;
      if(selected){const [x0,y0]=toXY(pt.geo.from),[x1,y1]=toXY(pt.geo.to);ctx.strokeStyle='#fff';ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(x0,y0);ctx.lineTo(x1,y1);ctx.stroke();for(const [ex,ey] of [[x0,y0],[x1,y1]]){ctx.beginPath();ctx.arc(ex,ey,3.2,0,Math.PI*2);ctx.fillStyle='#fff';ctx.fill();}}
      ctx.beginPath();ctx.arc(x,y,selected?6.5:4,0,Math.PI*2);ctx.fillStyle=selected?'#fff':'#091a25';ctx.fill();ctx.strokeStyle=selected?'#fff':'rgba(218,241,255,.85)';ctx.lineWidth=selected?2:1.15;ctx.stroke();}
    const sel=points.find(p=>p.channel===picked);if(sel){const [x,y]=toXY(sel.geo.mid);ctx.font=`bold ${Math.max(10,Math.min(12,radius*.09))}px Arial`;ctx.textAlign='center';ctx.fillStyle='#fff';ctx.shadowColor='rgba(0,0,0,.95)';ctx.shadowBlur=5;ctx.fillText(sel.channel,x,y-12);ctx.shadowBlur=0;}
    ctx.textAlign='center';ctx.fillStyle='#a6c1d2';ctx.font='10px Arial';ctx.fillText('FRONT',cx,cy-radius*1.19-7);ctx.textAlign='start';
    const unit=activeBand==='broad'?' Hz':'%';
    $('topoLegendMin').textContent=min.toFixed(1)+unit;$('topoLegendMax').textContent=max.toFixed(1)+unit;
    $('topoMode').textContent=`${PERIOD_LABELS[activePeriod].toUpperCase()} · ${activeBand==='broad'?'BROADBAND':BAND_LABELS[activeBand].toUpperCase()}`;
    $('topoMetricLabel').textContent=(activeBand==='broad'?'Mean spectral frequency · ':`Relative ${BAND_LABELS[activeBand].toLowerCase()} power · `)+(picked||'');
    $('topoSelectedValue').textContent=sel?sel.value.toFixed(1)+unit:'—';
    $('topoExplanation').textContent=(activeBand==='broad'?'Mean spectral frequency (0.5–100 Hz) of each bipolar channel':`Power in the ${BAND_LABELS[activeBand].toLowerCase()} band as a percentage of 0.5–100 Hz power`)+` during “${PERIOD_LABELS[activePeriod].toLowerCase()}”. Each value sits midway between its two electrodes and is interpolated in electrode space; this is not a map of cortical sources.`;
  }
  function updateStats(){
    const r=refData.manifest,select=$('metricChannel');if(!r){select.replaceChildren();drawPSD();drawTopomap();return;}
    const prev=select.value;select.replaceChildren(...eeg.channels.map(ch=>new Option(ch,ch)));if(eeg.channels.includes(prev))select.value=prev;
    const f=channelFeatures(select.value);
    const bp=$('bandPowerList');bp.replaceChildren();for(const key of SPECTRAL_KEYS){
      const b=document.createElement('button');b.type='button';b.className='power-band'+(activeBand===key?' active':'');
      const label=document.createElement('span');label.textContent=BAND_LABELS[key];
      const amount=document.createElement('strong');amount.textContent=f?f[key].toFixed(1)+'%':'—';b.append(label,amount);b.onclick=()=>chooseBand(key);bp.append(b);
    }
    $('psdPeriodNote').textContent=f?`${PERIOD_LABELS[activePeriod]} · RMS ${f.rms_uv.toFixed(1)} µV · mean frequency ${f.centroid_hz.toFixed(1)} Hz`:'';
    drawPSD();drawTopomap();
  }
  function chooseBand(band){activeBand=band;document.querySelectorAll('[data-band]').forEach(b=>b.classList.toggle('active',b.dataset.band===band));updateStats();drawEEG();
    if(refData.manifest&&!refData.bands.has(band))ensureBand(band).then(()=>{if(activeBand===band)drawEEG();}).catch(err=>{console.error('DIFASE EEG band load:',err);});}
  function choosePeriod(period){activePeriod=period;document.querySelectorAll('[data-period]').forEach(b=>{const on=b.dataset.period===period;b.classList.toggle('active',on);b.setAttribute('aria-pressed',String(on));});updateStats();}
  async function loadReference(){try{
    const r=await fetchManifest();
    if(!r||r.schema_version!==2||!r.bands?.broad||r.n_channels<1)throw Error('Invalid reference EEG metadata');
    refData.manifest=r;await ensureBand('broad');
    eeg.channels=r.channels;eeg.active=new Set(r.channels);eeg.duration=r.duration_s;eeg.span=Math.min(30,r.duration_s);const e=seizureEvent();eeg.start=e?clamp(e.start_s-eeg.span*.4,0,Math.max(0,eeg.duration-eeg.span)):0;eeg.gain=1;eeg.mode='recording';
    $('preprocessingSteps').replaceChildren(...[`${r.sample_rate_hz} samples / second`,'0.5–100 Hz zero-phase band-pass','60 Hz mains and instrumentation lines notched','Bands pre-filtered offline','Amplitude in µV'].map(t=>{const span=document.createElement('span');span.textContent=t;return span;}));
    updateSourceUI();
  }catch(err){console.error('DIFASE EEG data load:',err);refData.manifest=null;refData.error=err;updateSourceUI();}}
  function bindEEG(){const move=()=>{updateTimelineUI();drawEEG();};$('resetChannels').onclick=()=>{eeg.active=new Set(eeg.channels);updateChannels();drawEEG();};$('gainInput').oninput=e=>{eeg.gain=+e.target.value;$('gainValue').textContent=eeg.gain.toFixed(1)+'×';drawEEG();};$('timelineInput').oninput=e=>{eeg.start=+e.target.value;move();};$('backWindow').onclick=()=>{eeg.start-=eeg.span*.5;move();};$('forwardWindow').onclick=()=>{eeg.start+=eeg.span*.5;move();};$('zoomIn').onclick=()=>{const mid=eeg.start+eeg.span/2;eeg.span=Math.max(.25,eeg.span/1.7);eeg.start=mid-eeg.span/2;move();};$('zoomOut').onclick=()=>{const mid=eeg.start+eeg.span/2;eeg.span=Math.min(eeg.duration,eeg.span*1.7);eeg.start=mid-eeg.span/2;move();};$('zoomFull').onclick=()=>{eeg.span=eeg.duration;eeg.start=0;move();};$('playWindow').onclick=()=>{if(eeg.playing){stopPlayback();return;}eeg.playing=true;$('playWindow').textContent='Ⅱ';let last=performance.now();eeg.playTimer=setInterval(()=>{const now=performance.now();eeg.start+=(now-last)*.003;last=now;if(eeg.start+eeg.span>=eeg.duration)eeg.start=0;move();},110);};const overview=$('eegOverviewCanvas');overview.addEventListener('click',e=>{if(!refData.manifest)return;const rect=overview.getBoundingClientRect();const f=clamp((e.clientX-rect.left-9)/(rect.width-18),0,1);eeg.start=clamp(f*eeg.duration-eeg.span/2,0,Math.max(0,eeg.duration-eeg.span));move();});const canvas=$('eegCanvas');canvas.addEventListener('mousemove',e=>{const rect=canvas.getBoundingClientRect(),ml=eegMarginLeft(rect.width),pw=rect.width-ml-20;eeg.cursor=clamp(eeg.start+(e.clientX-rect.left-ml)/pw*eeg.span,eeg.start,eeg.start+eeg.span);const label='Cursor '+durationString(eeg.cursor)+' · '+getState(eeg.cursor).toLowerCase();$('waveformHud').textContent=label;$('cursorTimeLabel').textContent='Cursor '+durationString(eeg.cursor);drawEEG();});canvas.addEventListener('mouseleave',()=>{eeg.cursor=null;drawEEG();});canvas.addEventListener('wheel',e=>{if(!e.ctrlKey)return;e.preventDefault();const mid=eeg.start+eeg.span/2;eeg.span=clamp(eeg.span*(e.deltaY>0?1.2:.83),.25,eeg.duration);eeg.start=mid-eeg.span/2;move();},{passive:false});$('metricChannel').addEventListener('change',()=>updateStats()); const scalp=$('topomapCanvas');scalp.addEventListener('click',e=>{const r=scalp.getBoundingClientRect();const x=e.clientX-r.left,y=e.clientY-r.top;const nearest=scalpHitTargets.map(p=>({...p,d:Math.hypot(p.x-x,p.y-y)})).sort((p,q)=>p.d-q.d)[0];if(nearest&&nearest.d<22){$('metricChannel').value=nearest.ch;updateStats();}});scalp.addEventListener('mousemove',e=>{const r=scalp.getBoundingClientRect();const near=scalpHitTargets.some(p=>Math.hypot(p.x-(e.clientX-r.left),p.y-(e.clientY-r.top))<20);scalp.style.cursor=near?'pointer':'default';});scalp.addEventListener('keydown',e=>{if(!['ArrowRight','ArrowLeft'].includes(e.key)||!eeg.channels.length)return;e.preventDefault();const select=$('metricChannel'),step=e.key==='ArrowRight'?1:-1;select.value=eeg.channels[(eeg.channels.indexOf(select.value)+step+eeg.channels.length)%eeg.channels.length];updateStats();});document.querySelectorAll('[data-band]').forEach(b=>b.onclick=()=>chooseBand(b.dataset.band));document.querySelectorAll('[data-period]').forEach(b=>b.onclick=()=>choosePeriod(b.dataset.period));updateSourceUI();loadReference();}

  // A mathematically valid marginal noising illustration, with a smooth illustrative noise schedule.
  function makeGaussian(n,seed){let s=seed>>>0;const rnd=()=>{s=(1664525*s+1013904223)>>>0;return(s+.5)/4294967296;};const arr=[];for(let i=0;i<n;i++){const a=Math.max(1e-8,rnd()),b=rnd();arr.push(Math.sqrt(-2*Math.log(a))*Math.cos(2*Math.PI*b));}return arr;}
  const N=1000,noiseWhite=makeGaussian(N,25721),noiseOU=(()=>{const a=[],r=.967;let x=0;for(const v of noiseWhite){x=r*x+Math.sqrt(1-r*r)*v;a.push(x);}return a;})();let diffValue=320,diffMode='white';
  function cleanSample(i){const t=i/N*3.2;return .52*Math.sin(2*Math.PI*8.2*t)+.27*Math.sin(2*Math.PI*2.9*t+.2)+.17*Math.sin(2*Math.PI*14.3*t+1.2);}
  function drawDiffusionCanvas(id,noisy){const s=fitCanvas($(id));if(!s)return;const{ctx,w,h}=s;ctx.fillStyle='#070d12';ctx.fillRect(0,0,w,h);const l=7,t=12,pw=w-15,ph=h-25;ctx.strokeStyle='rgba(255,255,255,.1)';ctx.lineWidth=.8;for(let y=t;y<h-5;y+=32){ctx.beginPath();ctx.moveTo(l,y);ctx.lineTo(w-8,y);ctx.stroke();}for(let x=l;x<w-8;x+=60){ctx.beginPath();ctx.moveTo(x,t);ctx.lineTo(x,h-12);ctx.stroke();}
    const progress=diffValue/1000,alpha=clamp(Math.cos(progress*Math.PI/2)**2,0,1),eps=diffMode==='white'?noiseWhite:noiseOU;ctx.strokeStyle=noisy?'#0098ff':'#f5f8fb';ctx.lineWidth=1.5;ctx.beginPath();for(let i=0;i<N;i++){const x=l+pw*i/(N-1),v=cleanSample(i),out=noisy?Math.sqrt(alpha)*v+Math.sqrt(1-alpha)*eps[i]:v,y=t+ph/2-clamp(out,-2.5,2.5)*ph*.3;if(i===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}ctx.stroke();}
  function updateDiffusion(){diffValue=+$('diffusionSlider').value;$('diffusionValue').textContent=String(diffValue);drawDiffusionCanvas('cleanCanvas',false);drawDiffusionCanvas('noisyCanvas',true);}
  let diffPlaying=false,diffRaf=null,diffLast=0,diffHold=0;
  function stopDiffusionPlayback(){diffPlaying=false;if(diffRaf!==null){cancelAnimationFrame(diffRaf);diffRaf=null;}const b=$('diffusionPlay');b.setAttribute('aria-pressed','false');b.setAttribute('aria-label','Play diffusion animation');b.querySelector('.diff-play-icon').textContent='▶';b.querySelector('.diff-play-label').textContent='Play animation';}
  function animateDiffusion(now){
    if(!diffPlaying)return;
    if(!diffLast)diffLast=now;const dt=Math.min(65,now-diffLast);diffLast=now;
    if(diffHold){diffHold+=dt;if(diffHold>=440){diffHold=0;diffValue=0;$('diffusionSlider').value='0';updateDiffusion();}}
    else {diffValue=Math.min(1000,diffValue+dt*.14);$('diffusionSlider').value=String(Math.round(diffValue));updateDiffusion();if(diffValue>=1000)diffHold=1;}
    diffRaf=requestAnimationFrame(animateDiffusion);
  }
  function bindDiffusion(){
    $('diffusionSlider').addEventListener('input',()=>{if(diffPlaying)stopDiffusionPlayback();updateDiffusion();});
    $('diffusionPlay').onclick=()=>{if(diffPlaying){stopDiffusionPlayback();return;}if(+$('diffusionSlider').value>=1000){$('diffusionSlider').value='0';}diffValue=+$('diffusionSlider').value;diffPlaying=true;diffLast=0;diffHold=0;const b=$('diffusionPlay');b.setAttribute('aria-pressed','true');b.setAttribute('aria-label','Pause diffusion animation');b.querySelector('.diff-play-icon').textContent='Ⅱ';b.querySelector('.diff-play-label').textContent='Pause animation';diffRaf=requestAnimationFrame(animateDiffusion);};
    document.querySelectorAll('[data-noise]').forEach(btn=>btn.addEventListener('click',()=>{diffMode=btn.dataset.noise;document.querySelectorAll('[data-noise]').forEach(b=>b.classList.toggle('active',b===btn));updateDiffusion();}));
  }

  // A guided, interactive interpretation of the published Vetter et al. architecture.
  // Each stop in the guided experience corresponds to an actual component or process.
  const architectureGuide = {
    raw: {tag:'THE OBSERVATION',title:'Neural signal · x₀',symbol:'x₀ ∈ ℝ^(C×L)',type:'signal',
      desc:'We begin with an observed segment of multichannel EEG. C describes the channels and L the samples in a training segment. The model learns from many such examples, while the EEG Explorer shows the entire clinical recording.',
      insight:'Every synthetic trace should reproduce features of real recordings — across time, frequency, and channels.'},
    noise: {tag:'VETTER · OPTIONAL ADAPTATION',title:'Choosing the noise',symbol:'ε ∼ 𝒩(0, Σ)',type:'noise',
      desc:'Noise is introduced according to a defined probability distribution. In conventional DDPM implementations, samples are often corrupted with independent Gaussian noise. The published approach also examines temporally correlated Ornstein–Uhlenbeck noise.',
      insight:'The noise model changes what kinds of temporal structures the network has to recover during training.',difference:'Vetter et al. compare white noise with an OU process. OU noise has temporal correlations, so adjacent samples are not independent; these are alternative choices, not two successive stages.'},
    forward: {tag:'CORE DIFFUSION PROCESS',title:'Forward diffusion',symbol:'xₜ = √ᾱₜx₀ + √(1−ᾱₜ)ε',type:'steps',
      desc:'A fixed schedule controls how the observed data is gradually perturbed. Training can sample a diffusion step t and directly form xₜ from the original x₀ and a sampled ε.',
      insight:'The model learns to reverse a controlled corruption process — it never needs a separate neural network for forward noising.'},
    noisy: {tag:'MODEL INPUT',title:'Noisy EEG · xₜ',symbol:'xₜ',type:'signal',
      desc:'This is the EEG segment after noise has been added at a chosen diffusion step. The denoiser receives the noisy segment and its step index, which indicate both the observation and its current corruption level.',
      insight:'Samples with different noise levels force the network to learn structure across a range of difficulties.'},
    time: {tag:'TWO DISTINCT TIME VARIABLES',title:'Step index and conditioning',symbol:'t ≠ τ',type:'time',
      desc:'The diffusion index t measures progress through the model’s noising/denoising procedure. An optional condition c can represent brain state or an experimental label, as demonstrated in the cited research. In this project c is the EEG state (distant pre-seizure baseline or pre-ictal), and τ, the time until seizure onset, is a separate variable studied later.',
      insight:'Changing the diffusion step t is not the same as moving closer to a seizure. They answer different scientific questions.'},
    conv_in: {tag:'INSIDE THE DENOISER',title:'Input projection',symbol:'C → C · d',type:'layers',
      desc:'A one-dimensional convolution maps the EEG channels to a higher-dimensional representation. This first stage prepares the signal for the deeper temporal and cross-channel transformations.',
      insight:'The network expands its internal representation without downsampling the recording’s time axis.'},
    long: {tag:'VETTER · ARCHITECTURE ADAPTATION',title:'Structured long convolutions',symbol:'h ⊛ k   (FFT)',type:'kernel',
      desc:'Structured temporal kernels combine information at multiple scales. Their length can approach the length of the input segment, allowing interactions across much longer periods than short, conventional kernels. FFT-based convolution accelerates their application.',
      insight:'Long-range relationships are essential for oscillatory and other temporally structured neural activity within the training segment.',difference:'Instead of relying on a conventional short-kernel CNN or U-Net-like denoiser, the paper uses long structured convolutions with an efficient multiscale parameterization.'},
    gelu: {tag:'INSIDE THE DENOISER',title:'Activation & normalization',symbol:'GELU  +  Norm',type:'layers',
      desc:'Nonlinear activations allow the representation to encode complex patterns, while normalization stabilizes intermediate activations. These transformations connect the model’s temporal and channel-mixing operations.',
      insight:'Denoising complex physiological dynamics requires more than a purely linear filter.'},
    mix: {tag:'VETTER · ARCHITECTURE ADAPTATION',title:'Cross-channel mixing',symbol:'h′ = W · h',type:'mix',
      desc:'Long convolutions analyze time within hidden channels. Learnable linear layers then exchange information across hidden channels, allowing the denoiser to model relationships across recorded electrodes.',
      insight:'Brain recordings are multivariate: what happens at one electrode may relate to activity at another.',difference:'Vetter et al. sparsify portions of the off-diagonal mixing weights. This reduces parameter growth and can help convergence for recordings with many channels.'},
    conv_out: {tag:'INSIDE THE DENOISER',title:'Predicting the noise',symbol:'εθ(xₜ, t, c)',type:'layers',
      desc:'The output projection maps the hidden features back to the signal dimensions. It estimates the corruption that was added to the noisy EEG, given the diffusion step and optional experimental condition.',
      insight:'This prediction enables the iterative reconstruction steps of the generative model.'},
    loss: {tag:'VETTER · NOISE-DEPENDENT OBJECTIVE',title:'Learning from prediction error',symbol:'(ε−εθ)ᵀΣ⁻¹(ε−εθ)',type:'loss',
      desc:'During training the predicted noise is compared against the noise that was actually injected. Minimizing this error improves the denoiser’s ability to recover structured signals from varied corruption levels.',
      insight:'A loss based on the known noise target provides direct supervision without manually annotating the desired generated waveforms.',difference:'With correlated Gaussian noise the objective can include its inverse covariance Σ⁻¹; this goes beyond the simple isotropic error used with white noise.'},
    prior: {tag:'VETTER · OPTIONAL ADAPTATION',title:'Starting from noise',symbol:'xT ∼ 𝒩(0, Σ)',type:'noise',
      desc:'Once training is complete, sampling begins from a random realization of the chosen prior. The reverse model then gradually turns this noise into a synthetic signal.',
      insight:'Sampling is stochastic: different random seeds lead to different candidate EEG realizations.',difference:'When OU noise is used, the starting distribution is temporally correlated. With conventional white noise, Σ = I.'},
    reverse: {tag:'GENERATIVE PROCESS',title:'Reverse diffusion',symbol:'pθ(xₜ₋₁ | xₜ)',type:'steps',
      desc:'A trained denoiser informs each transition from a noisy sample to a slightly less noisy one. Repeating this process across diffusion steps gradually produces a waveform with learned neural-signal statistics.',
      insight:'The same denoiser is reused iteratively; there is not a separately trained network for every reverse step.'},
    generated: {tag:'GENERATED OUTPUT',title:'Synthetic EEG · x̂₀',symbol:'x̂₀',type:'signal',
      desc:'After the reverse process, the output is a new simulated time series. Scientific quality is assessed using more than its appearance: frequency spectra, temporal structure, channel relationships and sample diversity all matter.',
      insight:'A convincing trace is not automatically a faithful or clinically useful generative model.'},
    applications: {tag:'FROM MODEL TO RESEARCH',title:'What can we investigate?',symbol:'pθ(x | c)',type:'mix',
      desc:'The published work explores generation, missing-channel imputation, conditional synthesis and likelihood-based classification of brain states. This project uses the last idea: compare log pθ(x | pre-ictal) with log pθ(x | baseline) for unseen EEG windows, and then ask how that score evolves as a seizure approaches.',
      insight:'Generative models offer a way to study changing signal distributions, not only to create plausible-looking samples.'}
  };
  const architectureOrder = ['raw','noise','forward','noisy','time','conv_in','long','gelu','mix','conv_out','loss','prior','reverse','generated','applications'];
  function architectureMiniature(type){
    const wave='<path class="mini-white" d="M10 74 Q24 74 31 49 T48 71 T63 51 T85 72 T106 50 T126 66 T154 39 T178 72 T199 47 T231 61 T251 33 T284 71 T317 43 T339 62"/>';
    const smooth='<path class="mini-blue" d="M10 80 C44 80 37 28 76 32 S115 99 153 68 S205 20 235 60 S290 96 339 35"/>';
    const grid='<path d="M10 32H340M10 58H340M10 84H340" class="mini-grid"/>';
    const base='<svg viewBox="0 0 350 114" preserveAspectRatio="none" aria-hidden="true">'+grid;
    if(type==='noise')return `<div class="mini-caption">WHITE NOISE / CORRELATED NOISE</div>${base}<path class="mini-white" d="M10 35 L17 73 25 31 32 66 41 25 50 81 58 35 65 74 73 29 81 61 90 32 97 84 104 45 112 25 120 60 129 32 138 83 146 34 153 68 162 27 170 85 180 34 187 71 197 26 206 85 215 36 225 72 235 30 245 90 256 39 265 68 275 34 284 82 293 42 302 76 315 31 327 75 340 48"/>${smooth}</svg>`;
    if(type==='kernel')return `<div class="mini-caption">MULTISCALE TEMPORAL RECEPTIVE FIELD</div><div class="mini-kernel"><i></i><i></i><i></i><i></i><b>FFT</b></div>`;
    if(type==='mix')return `<div class="mini-caption">CHANNELS EXCHANGING INFORMATION</div><div class="mini-mix">${[0,1,2,3].map(i=>`<span style="--i:${i}"></span>`).join('')}<div class="mini-mix-connect"></div>${[0,1,2,3].map(i=>`<span style="--i:${i}"></span>`).join('')}</div>`;
    if(type==='layers')return `<div class="mini-caption">MULTICHANNEL FEATURE TRANSFORMATION</div><div class="mini-layers"><span></span><span></span><span></span><span></span><span></span></div>`;
    if(type==='loss')return `<div class="mini-caption">NOISE ESTIMATE → TRAINING OBJECTIVE</div>${base}<path class="mini-blue" d="M9 20 C47 42 41 90 73 69 S114 52 133 74 S180 92 199 83 S234 85 258 90 S293 86 342 92"/></svg>`;
    if(type==='time')return `<div class="mini-caption">DIFFUSION STEPS ARE NOT SEIZURE TIME</div><div class="mini-time"><span>t <i></i></span><span>τ <i></i></span></div>`;
    if(type==='steps')return `<div class="mini-caption">ITERATIVE DIFFUSION TRANSITIONS</div><div class="mini-steps"><span>x₀</span><i></i><span>xₜ</span><i></i><span>xT</span></div>`;
    return `<div class="mini-caption">ELECTROPHYSIOLOGICAL TIME SERIES</div>${base}${wave}${smooth}</svg>`;
  }

  function bindArchitecture(){
    const svg=$('architectureSvg'),viewport=$('archViewport'),panel=$('archFocusPanel');
    let view={x:0,y:0,w:1920,h:1160};let selected=null,raf=null;let pointer=null;
    const ease=t=>1-Math.pow(1-t,3);
    function setView(v){view={...v};svg.setAttribute('viewBox',`${view.x} ${view.y} ${view.w} ${view.h}`);}
    function animateTo(target){if(raf)cancelAnimationFrame(raf);if(reduceMotion){setView(target);return;}const start={...view},t0=performance.now();const tick=now=>{const f=ease(Math.min(1,(now-t0)/880));setView({x:start.x+(target.x-start.x)*f,y:start.y+(target.y-start.y)*f,w:start.w+(target.w-start.w)*f,h:start.h+(target.h-start.h)*f});if(f<1)raf=requestAnimationFrame(tick);else raf=null;};raf=requestAnimationFrame(tick);}
    const viewFull=()=>animateTo({x:0,y:0,w:1920,h:1160});
    function focusToNode(n){
      const r=n.querySelector('rect'),loc=/translate\(([-\d.]+)[, ]+([-\d.]+)\)/.exec(n.getAttribute('transform')||'');if(!r||!loc)return;
      const cx=+loc[1]+(+r.getAttribute('width'))/2,cy=+loc[2]+(+r.getAttribute('height'))/2;
      const small=viewport.clientWidth<720,w=small?690:860,h=w*Math.max(0.45,viewport.clientHeight/Math.max(1,viewport.clientWidth));
      const tx=cx-(small?.5:.35)*w,ty=cy-(small?.25:.46)*h;
      const next={x:clamp(tx,-40,1960-w),y:clamp(ty,-60,1220-h),w,h};animateTo(next);
    }
    // Each wire declares its own endpoints (data-from / data-to), so highlighting never
    // depends on the order in which the paths appear in the SVG.
    const wires=[...svg.querySelectorAll('.arch-wire')].map(el=>({el,from:el.dataset.from,to:el.dataset.to}));
    function markNetwork(key){const neighbours=new Set([key]);for(const w of wires)if(w.from===key||w.to===key){neighbours.add(w.from);neighbours.add(w.to);}document.querySelectorAll('[data-arch-node]').forEach(el=>{el.classList.toggle('selected',el.dataset.archNode===key);el.classList.toggle('is-neighbour',key!==null&&neighbours.has(el.dataset.archNode)&&el.dataset.archNode!==key);el.classList.toggle('is-softened',key!==null&&!neighbours.has(el.dataset.archNode));});for(const w of wires)w.el.classList.toggle('wire-active',!!key&&(w.from===key||w.to===key));}
    function showNode(key){const n=svg.querySelector(`[data-arch-node="${key}"]`),g=architectureGuide[key];if(!n||!g)return;selected=key;markNetwork(key);focusToNode(n);
      const i=architectureOrder.indexOf(key),number=String(i+1).padStart(2,'0'),total=architectureOrder.length;
      $('archFocusCategory').textContent=g.tag;$('archFocusTitle').textContent=g.title;$('archFocusStep').textContent=`STAGE ${number} / ${total}`;$('archFocusCount').textContent=`${number} / ${total}`;
      $('archFocusDescription').textContent=g.desc;$('archFocusInsight').textContent=g.insight;const adapted=n.classList.contains('is-adaptation');$('archFocusComparison').hidden=!adapted;$('archFocusDifference').textContent=adapted?g.difference:'';$('archFocusFormula').textContent=g.symbol;
      $('archConceptIllustration').innerHTML=architectureMiniature(g.type);$('archFocusProgressFill').style.width=((i+1)/total*100).toFixed(1)+'%';
      panel.hidden=false;panel.classList.remove('panel-enter');void panel.offsetHeight;panel.classList.add('panel-enter');$('archFocusScroll').scrollTop=0;
      $('archPrevStep').disabled=i<=0;$('archNextStep').disabled=i>=total-1;
    }
    function reset(){selected=null;panel.hidden=true;markNetwork(null);viewFull();}
    function stepBy(delta){if(!selected){showNode(architectureOrder[0]);return;}const i=architectureOrder.indexOf(selected);showNode(architectureOrder[clamp(i+delta,0,architectureOrder.length-1)]);}
    svg.querySelectorAll('[data-arch-node]').forEach(el=>{el.addEventListener('click',()=>showNode(el.dataset.archNode));el.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();showNode(el.dataset.archNode);}});});
    $('archTourStart').onclick=()=>{showNode(architectureOrder[0]);viewport.scrollIntoView({block:'center',behavior:reduceMotion?'instant':'smooth'});};
    $('archFocusClose').onclick=reset;$('archPrevStep').onclick=()=>stepBy(-1);$('archNextStep').onclick=()=>stepBy(1);
    $('archFit').onclick=reset;
    $('archHighlight').onchange=e=>{const on=e.target.checked;viewport.classList.toggle('highlight-adaptations',on);for(const w of wires)if(w.el.classList.contains('arch-wire-adapt'))w.el.setAttribute('marker-end',on?'url(#archArrowBlue)':'url(#archArrow)');};
    // Wheel scrolling behaves like a normal page. Zoom is reserved for focused steps.

    viewport.addEventListener('pointerdown',e=>{if(e.button!==0||!selected||e.target.closest?.('.arch-node,.arch-focus-panel'))return;pointer={x:e.clientX,y:e.clientY,box:viewport.getBoundingClientRect(),vx:view.x,vy:view.y,vw:view.w,vh:view.h};viewport.setPointerCapture(e.pointerId);viewport.classList.add('dragging');});
    viewport.addEventListener('pointermove',e=>{if(!pointer)return;if(raf){cancelAnimationFrame(raf);raf=null;}setView({x:pointer.vx-(e.clientX-pointer.x)/pointer.box.width*pointer.vw,y:pointer.vy-(e.clientY-pointer.y)/pointer.box.height*pointer.vh,w:pointer.vw,h:pointer.vh});});
    const stop=()=>{pointer=null;viewport.classList.remove('dragging');};viewport.addEventListener('pointerup',stop);viewport.addEventListener('pointercancel',stop);
    document.addEventListener('keydown',e=>{if(currentView!=='architectureView')return;if(e.key==='Escape'&&selected){reset();}else if(panel.hidden===false&&e.key==='ArrowRight'&&!e.target.matches('input'))stepBy(1);else if(panel.hidden===false&&e.key==='ArrowLeft'&&!e.target.matches('input'))stepBy(-1);});
    setView(view);
  }

  // The cursor does not translate the waveforms. It locally amplifies their
  // oscillations using a Gaussian envelope that follows the pointer smoothly.
  const heroPointer={x:0,y:0,strength:0,lastFrame:0};
  const heroTarget={x:0,y:0,strength:0};
  let heroTimestamp=0;
  function drawHero(now){
    const el=$('heroCanvas'),s=fitCanvas(el);if(!s)return;
    const {ctx,w,h}=s;
    const elapsed=heroPointer.lastFrame?Math.min(now-heroPointer.lastFrame,120):16;
    heroPointer.lastFrame=now;
    const ease=1-Math.exp(-elapsed/160);
    heroPointer.x+=(heroTarget.x-heroPointer.x)*ease;
    heroPointer.y+=(heroTarget.y-heroPointer.y)*ease;
    heroPointer.strength+=(heroTarget.strength-heroPointer.strength)*ease;
    ctx.clearRect(0,0,w,h);
    const center=h*.50,tm=now*.00023;
    const spreadX=Math.max(75,Math.min(w*.12,175));
    const spreadY=Math.max(100,h*.28);
    for(let j=0;j<15;j++){
      ctx.beginPath();
      const amplitude=clamp(w*.052,24,95)*(1+.13*Math.sin(tm+j*.4));
      const baseline=center+(j-7)*13; // Fixed: pointer never moves the baseline.
      const verticalProximity=Math.exp(-.5*((baseline-heroPointer.y)/spreadY)**2);
      const response=heroPointer.strength*(.19+.17*verticalProximity);
      ctx.lineWidth=j===7?1.5:.85;
      for(let x=0;x<=w;x+=4){
        const u=x/w;
        const envelope=.15+.85*Math.sin(Math.PI*u)**2;
        const oscillation=Math.sin(u*14*Math.PI+tm*.8+j*.36)
          +.42*Math.sin(u*44*Math.PI-tm*1.1+j*.8)
          +.14*Math.sin(u*100*Math.PI+tm+j*.28);
        const dx=(x-heroPointer.x)/spreadX;
        const localBoost=1+response*Math.exp(-.5*dx*dx);
        const y=baseline+oscillation*amplitude*envelope*localBoost;
        if(x===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);
      }
      ctx.strokeStyle=j===7?'rgba(0,152,255,.68)':`rgba(215,233,248,${(.03+(1-Math.abs(j-7)/8)*.077).toFixed(3)})`;
      ctx.stroke();
    }
    const gradient=ctx.createRadialGradient(w*.5,center,0,w*.5,center,w*.6);
    gradient.addColorStop(0,'rgba(0,152,255,.045)');
    gradient.addColorStop(1,'rgba(0,0,0,0)');
    ctx.fillStyle=gradient;ctx.fillRect(0,0,w,h);
  }
  function animationLoop(now){
    if(now-heroTimestamp>33&&currentView==='homeView'&&$('homeHero').getBoundingClientRect().bottom>0){drawHero(now);heroTimestamp=now;}
    if(!reduceMotion)requestAnimationFrame(animationLoop);
  }
  function bindAnimations(){
    const hero=$('homeHero'),canvas=$('heroCanvas');
    hero.addEventListener('pointermove',e=>{
      if(reduceMotion||e.pointerType==='touch')return;
      const bounds=canvas.getBoundingClientRect();
      if(heroTarget.strength===0){heroPointer.x=e.clientX-bounds.left;heroPointer.y=e.clientY-bounds.top;}
      heroTarget.x=clamp(e.clientX-bounds.left,0,bounds.width);
      heroTarget.y=clamp(e.clientY-bounds.top,0,bounds.height);
      heroTarget.strength=1;
    });
    hero.addEventListener('pointerleave',()=>{heroTarget.strength=0;});
    if(reduceMotion)drawHero(200);else requestAnimationFrame(animationLoop);
    let rt;
    window.addEventListener('resize',()=>{
      clearTimeout(rt);
      rt=setTimeout(()=>{
        if(currentView==='eegView')drawEEG();
        if(currentView==='diffusionView')updateDiffusion();
        if(currentView==='homeView')drawHero(performance.now());
      },130);
    });
  }
  bindNavigation();bindCredits();bindEEG();bindDiffusion();bindArchitecture();bindAnimations();showRoute(true);
})();
