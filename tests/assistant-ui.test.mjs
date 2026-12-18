import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

// Actual gesture handlers and sheets with fake phone bridge; all ledger data is synthetic.
test('سجّل: نقرة تستمع بالمساعد، ضغطة مطوّلة تسجّل، لا اختلاط ولا حفظ بلا تأكيد، اختيار صوت',async()=>{
  class El {
    constructor(){this.listeners={};this.children=[];this.bySel={};this.cls=new Set();this.style={setProperty(){}};this.dataset={};this.attrs={};this.value='';this.hidden=false;this.innerHTML='';this.className='';this.classList={
      add:(...xs)=>xs.forEach(x=>this.cls.add(x)),remove:(...xs)=>xs.forEach(x=>this.cls.delete(x)),toggle:(x,on)=>on?this.cls.add(x):this.cls.delete(x),contains:x=>this.cls.has(x)||this.className.split(' ').includes(x)};
    }
    addEventListener(name,f){(this.listeners[name]||(this.listeners[name]=[])).push(f);}
    async dispatch(name,detail={}){const e={target:this,pointerId:1,isPrimary:true,button:0,detail:1,clientX:20,clientY:20,preventDefault(){},stopPropagation(){},stopImmediatePropagation(){},...detail};for(const f of this.listeners[name]||[])await f(e);return e;}
    querySelector(s){return this.bySel[s]||(this.bySel[s]=new El());}
    closest(s){return s.split(',').some(k=>k.startsWith('[')&&this.hasAttribute(k.slice(1,-1)))?this:null;}
    setPointerCapture(){} setAttribute(k,v){this.attrs[k]=String(v);} hasAttribute(k){return Object.hasOwn(this.attrs,k);} getAttribute(k){return this.attrs[k];}
    focus(){this.focused=true;} blur(){this.focused=false;} contains(){return false;}
    appendChild(e){this.children.push(e);e.parentNode=this;} removeChild(e){this.children=this.children.filter(x=>x!==e);}
  }
  const doc=globalThis.document=new El(), win=globalThis.window=new El();
  doc.documentElement=new El();doc.hidden=false;doc.createElement=()=>new El();
  doc.getElementById=k=>k==='toasts'?null:doc.querySelector('#'+k);
  globalThis.requestAnimationFrame=f=>f();
  const listeners={}, starts=[], speech=[], speakResolvers=[];
  const voiceList=[{id:'ar-standard',country:'السعودية',locale:'ar-SA',quality:300},{id:'ar-hi',country:'العراق',locale:'ar-IQ',quality:500}];
  let prep=0, stopped=0, speechStopped=0, selected='', canceled=0;
  const info=()=>({state:'ready',locale:'ar-IQ',voices:voiceList,selected:selected||'ar-hi',preferred:selected});
  win.Capacitor={isNativePlatform:()=>true,Plugins:{
    Voice:{addListener:async(k,f)=>{listeners[k]=f;},start:async p=>{starts.push(p);},stop:async()=>{stopped++;},cancel:async()=>{canceled++;}},
    AssistantSpeech:{prepare:async()=>{prep++;return info();},selectVoice:async({id})=>{selected=id;return info();},speak:async({text})=>{speech.push(text);return new Promise(resolve=>speakResolvers.push(resolve));},stop:async()=>{speechStopped++;const r=speakResolvers.shift();if(r)r({state:'stopped'});return {state:'stopped'};},settings:async()=>({state:'settings'})}
  }};
  const S=await import('../www/js/store.js'),M=await import('../www/js/model.js'),V=await import('../www/js/voice.js'),
    A=await import('../www/js/assistant.js'),R=await import('../www/js/rec.js'),UI=await import('../www/js/ui.js');
  await S.open(); await M.record({kind:'debt',amount:25000},{newCustomer:{name:'رضوان عبد الهادي'}});
  await S.setSyncCfg({token:'unit',user:{id:'u',role:'manager',display:'مدير'}});await S.setSyncReady(true);
  const before=JSON.stringify(S.snapshot().data);const count=S.all('movements').length;
  const b=doc.querySelector('#tabs .tab-rec');
  R.bindRecButton();A.bindAssistantLifecycle();await V.prepare();
  assert.equal(prep,0);assert.equal(starts.length,0);
  const tap=async()=>{await b.dispatch('pointerdown');await wait(30);await doc.dispatch('pointerup',{target:b});await b.dispatch('click');};
  await tap();
  const sh=UI.topSheet();assert.ok(sh.el.classList.contains('assistant-sheet'));assert.ok(sh.el.classList.contains('rec-floating'));
  assert.equal(starts.length,1);assert.deepEqual(starts[0],{id:starts[0].id}); // identical to the functioning recorder
  assert.equal(prep,0);assert.ok(doc.documentElement.classList.contains('assistant-listening'));assert.equal(sh.el.querySelector('[data-as-entry]').hidden,true);
  const id=starts[0].id;
  listeners.state({id,state:'ready'});await wait(1);assert.equal(prep,1);
  listeners.partial({id,text:'شكد باقي على رضوان'});assert.equal(speech.length,0);
  listeners.state({id,state:'processing'});listeners.final({id,text:'شكد باقي على رضوان عبد الهادي'});listeners.state({id,state:'end'});
  await wait(15);
  assert.match(sh.el.querySelector('[data-as-history]').innerHTML,/25,000/);assert.ok(speech[0].includes('ألف'));
  // Another short tap interrupts the spoken reply and listens while preserving context.
  await tap();await wait(5);assert.equal(starts.length,2);assert.equal(speechStopped,1);assert.equal(UI.topSheet(),sh);
  const id2=starts[1].id;listeners.final({id,text:'قديم'});listeners.final({id:id2,text:'وشكد باقي عليه'});listeners.state({id:id2,state:'end'});
  await wait(15);assert.equal(speech.length,2);assert.match(sh.el.querySelector('[data-as-history]').innerHTML,/25,000/);
  // A long press switches to the original transaction recorder, not another assistant.
  await b.dispatch('pointerdown');await wait(290);const rec=UI.topSheet();assert.ok(rec.el.classList.contains('rec-sheet'));assert.equal(starts.length,3);
  assert.deepEqual(starts[2],{id:starts[2].id});assert.equal(speechStopped,2);
  const id3=starts[2].id;listeners.partial({id:id3,text:'سجل 3000 على رضوان عبد الهادي'});
  await doc.dispatch('pointerup',{target:b});await b.dispatch('click');assert.equal(UI.topSheet(),rec);assert.equal(starts.length,3);assert.equal(stopped,1);
  listeners.final({id:id3,text:'سجل 3000 على رضوان عبد الهادي'});listeners.state({id:id3,state:'end'});
  assert.match(rec.el.querySelector('[data-rec-input]').value,/3000/);
  assert.equal(S.all('movements').length,count);
  // Repeated hold replaces an unconfirmed recording; shorter tap switches back.
  await b.dispatch('pointerdown');await wait(290);assert.equal(starts.length,4);assert.ok(UI.topSheet().el.classList.contains('rec-sheet'));
  await doc.dispatch('pointerup',{target:b});await b.dispatch('click');assert.equal(starts.length,4);
  await tap();assert.equal(starts.length,5);assert.ok(UI.topSheet().el.classList.contains('assistant-sheet'));
  doc.hidden=true;await doc.dispatch('visibilitychange');assert.equal(UI.topSheet(),null);
  assert.equal(JSON.stringify(S.snapshot().data),before);assert.ok(!doc.documentElement.classList.contains('assistant-open'));
  doc.hidden=false;
  // Voice picker enumerates only phone-provided choices; selection + preview is independent of ledger.
  const settings=A.openAssistantVoiceSettings();await wait(5);
  assert.match(settings.el.querySelector('[data-as-voices]').innerHTML,/ar-hi/);assert.match(settings.el.querySelector('[data-as-voices]').innerHTML,/جودة عالية جدًا/);
  const choose=new El();choose.setAttribute('data-as-voice-id','ar-standard');await settings.el.dispatch('click',{target:choose});
  assert.equal(selected,'ar-standard');assert.match(settings.el.querySelector('[data-as-voices]').innerHTML,/يُستخدم الآن/);
  const preview=new El();preview.setAttribute('data-as-preview','');const playing=settings.el.dispatch('click',{target:preview});await wait(2);
  assert.match(speech[speech.length-1],/سَمْرة/);speakResolvers.shift()({state:'done'});await playing;
  settings.close();assert.equal(JSON.stringify(S.snapshot().data),before);
  await wait(250);
});
