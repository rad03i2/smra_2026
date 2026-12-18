import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setTimeout as wait} from 'node:timers/promises';

// The actual application sheet/voice modules, with a small DOM + Android bridge harness.
// No connection or live ledger writes.
test('زر البوت: بلا تهيئة عند الإقلاع، ضغط مطوّل وإجابة صوتية، تكرار السؤال والإغلاق',async()=>{
  class El {
    constructor(){this.listeners={};this.children=[];this.bySel={};this.cls=new Set();this.style={};this.value='';this.hidden=false;this.innerHTML='';this.className='';this.classList={
      add:(...xs)=>xs.forEach(x=>this.cls.add(x)),remove:(...xs)=>xs.forEach(x=>this.cls.delete(x)),toggle:(x,on)=>on?this.cls.add(x):this.cls.delete(x),contains:x=>this.cls.has(x)||this.className.split(' ').includes(x)};
    }
    addEventListener(name,f){(this.listeners[name]||(this.listeners[name]=[])).push(f);}
    async dispatch(name,detail={}){const e={target:this,pointerId:1,isPrimary:true,button:0,detail:1,clientX:20,clientY:20,preventDefault(){},stopPropagation(){},...detail};for(const f of this.listeners[name]||[])await f(e);return e;}
    querySelector(s){return this.bySel[s]||(this.bySel[s]=new El());}
    closest(s){return s==='[data-assistant]'&&this.isBot?this:null;}
    setPointerCapture(){} setAttribute(k,v){this[k]=v;} focus(){} blur(){} contains(){return false;}
    appendChild(e){this.children.push(e);e.parentNode=this;} removeChild(e){this.children=this.children.filter(x=>x!==e);}
  }
  const doc=globalThis.document=new El(), win=globalThis.window=new El();
  doc.documentElement=new El();doc.hidden=false;doc.createElement=()=>new El();
  doc.getElementById=k=>k==='toasts'?null:doc.querySelector('#'+k);
  globalThis.requestAnimationFrame=f=>f();
  const listeners={}, starts=[], speech=[], speakResolvers=[];
  let prep=0, stopped=0, speechStopped=0, canceled=0;
  win.Capacitor={isNativePlatform:()=>true,Plugins:{
    Voice:{addListener:async(k,f)=>{listeners[k]=f;},start:async p=>{starts.push(p);},stop:async()=>{stopped++;},cancel:async()=>{canceled++;}},
    AssistantSpeech:{prepare:async()=>{prep++;return {state:'ready',locale:'ar-IQ'};},speak:async({text})=>{speech.push(text);return new Promise(resolve=>speakResolvers.push(resolve));},stop:async()=>{speechStopped++;const r=speakResolvers.shift();if(r)r({state:'stopped'});return {state:'stopped'};},settings:async()=>({state:'settings'})}
  }};
  const S=await import('../www/js/store.js'),M=await import('../www/js/model.js'),V=await import('../www/js/voice.js'),
    A=await import('../www/js/assistant.js'),UI=await import('../www/js/ui.js');
  await S.open(); const r=await M.record({kind:'debt',amount:25000},{newCustomer:{name:'رضوان عبد الهادي'}});
  await S.setSyncCfg({token:'unit',user:{id:'u',role:'manager',display:'مدير'}});await S.setSyncReady(true);
  const before=JSON.stringify(S.snapshot().data);const count=S.all('movements').length;
  const b=new El();b.isBot=true;
  A.bindAssistantButton();await V.prepare();
  assert.equal(prep,0);assert.equal(starts.length,0);
  await doc.dispatch('pointerdown',{target:b});await wait(50);await doc.dispatch('pointerup',{target:b});await doc.dispatch('click',{target:b});
  assert.equal(starts.length,0);assert.ok(UI.topSheet());assert.equal(prep,1);
  UI.closeTopSheet();
  await doc.dispatch('pointerdown',{target:b});await wait(250);
  const sh=UI.topSheet();assert.ok(sh);assert.equal(starts.length,1);
  assert.equal(starts[0].preferOffline,true);
  assert.ok(doc.documentElement.classList.contains('assistant-listening'));
  const id=starts[0].id;
  listeners.partial({id,text:'شكد باقي على رضوان'});assert.equal(speech.length,0);
  await doc.dispatch('pointerup',{target:b});assert.equal(stopped,1);
  listeners.final({id,text:'شكد باقي على رضوان عبد الهادي'});listeners.state({id,state:'end'});
  await wait(15);
  assert.match(sh.el.querySelector('[data-as-history]').innerHTML,/25,000/);
  assert.ok(speech[0].includes('ألف'));assert.equal(S.all('movements').length,count);
  // Interrupt a spoken answer with another long press; conversation stays open.
  await doc.dispatch('pointerdown',{target:b,pointerId:2});await wait(250);assert.equal(starts.length,2);
  assert.equal(speechStopped,1);assert.equal(UI.topSheet(),sh);
  const id2=starts[1].id;
  listeners.final({id,text:'شكد باقي على زبون ثاني'}); // old recognizer callback ignored
  await doc.dispatch('pointerup',{target:b,pointerId:2});
  listeners.final({id:id2,text:'وشكد باقي عليه'});listeners.state({id:id2,state:'end'});
  await wait(20);assert.equal(speech.length,2);
  assert.ok(sh.el.querySelector('[data-as-history]').innerHTML.includes('25,000'));
  // App background closes private conversation, cancels sound, never touches ledger.
  doc.hidden=true;await doc.dispatch('visibilitychange');assert.equal(UI.topSheet(),null);
  assert.equal(JSON.stringify(S.snapshot().data),before);
  assert.ok(!doc.documentElement.classList.contains('assistant-open'));
  await wait(250);
});
