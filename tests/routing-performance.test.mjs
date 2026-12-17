// Lightweight DOM harness: exercise the actual boot/router with a saved account, without connecting to Supabase.
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('الإقلاع بحساب محفوظ والنوافذ الرئيسية والرسم الخلفي دون إعادة تركيب الصفحة', async () => {
  class Element {
    writes=0; markup=''; disabled=false; attributes={}; classes=new Set();
    classList={add:k=>this.classes.add(k),remove:k=>this.classes.delete(k),toggle:(k,v)=>v?this.classes.add(k):this.classes.delete(k),contains:k=>this.classes.has(k)};
    set innerHTML(v){this.writes++;this.markup=v;}
    get innerHTML(){return this.markup;}
    setAttribute(k,v){this.attributes[k]=v;}
    getAttribute(k){return this.attributes[k]||'';}
    addEventListener(){}
    querySelector(s){return s==='.tab-rec'?rec:null;}
    querySelectorAll(s){return s==='[data-tab]'?tabs:[];}
    contains(){return false;}
  }
  const rec=new Element(), tabs=['home','customers','stock','more'].map(k=>{let e=new Element();e.setAttribute('data-tab',k);return e;});
  const ids=Object.fromEntries(['top','view','tabs','sprite','lock'].map(k=>[k,new Element()]));
  const winListeners={};
  globalThis.window={scrollTo(){},addEventListener:(k,f)=>{winListeners[k]=f;}};
  globalThis.document={documentElement:new Element(),activeElement:null,hidden:false,addEventListener(){},getElementById:k=>ids[k]||null,
    querySelector:s=>s==='#tabs .tab-rec'?rec:null,querySelectorAll:s=>s==='#tabs [data-tab]'?tabs:[]};
  globalThis.location={hash:'#/welcome',replace(v){this.hash=v;}};
  const frames=new Map();
  let seq=0;
  globalThis.requestAnimationFrame=f=>{const id=++seq;frames.set(id,f);return id;};
  globalThis.cancelAnimationFrame=id=>frames.delete(id);
  const tick=()=>{const tasks=[...frames.values()];frames.clear();tasks.forEach(f=>f());};
  globalThis.fetch=async url=>{
    assert.equal(url,'icons/sprite.svg'); // no business network call before first paint
    return {ok:true,text:async()=>'<svg></svg>'};
  };
  const S=await import('../www/js/store.js');
  await S.open();
  // Empty, authenticated account. Unlike the former route, an account is never sent to the setup wizard.
  await S.setSyncCfg({token:'fake',user:{id:'fixture',active:true,role:'manager',display:'مدير',ws:'test'}});
  await S.setSyncReady(true);
  await import('../www/js/app.js');
  for(let i=0;i<20 && !ids.view.markup;i++)await new Promise(r=>setImmediate(r));
  assert.equal(location.hash,'#/');
  assert.match(ids.view.markup,/hero-grid/);
  assert.doesNotMatch(ids.view.markup,/data-form="welcome"/);
  assert.equal(ids.view.writes,1);
  // Ignore deferred optional startup callbacks in this controlled one-frame test.
  frames.clear();
  let writes=ids.view.writes;
  await S.setSettings({volume:.3, lastBackupAt:123});
  tick();
  assert.equal(ids.view.writes,writes);
  // Navigation schedules a single content update in the next frame, even if hashchange also fires.
  const {ctx}=window.__app;
  ctx.go('#/customers');winListeners.hashchange();tick();
  assert.match(ids.view.markup,/لا زبائن بعد/);
  assert.equal(ids.view.writes,++writes);
  ctx.go('#/stock');winListeners.hashchange();tick();
  assert.match(ids.top.markup,/المخزون/);
  assert.equal(ids.view.writes,++writes);
  ctx.go('#/');winListeners.hashchange();tick();
  assert.match(ids.view.markup,/hero-grid/);
  assert.equal(ids.view.writes,++writes);
  // Session gate still protects cached data. 
  await S.setSyncCfg(null);tick();
  assert.equal(location.hash,'#/login');
  assert.match(ids.view.markup,/auth-form/);
  assert.doesNotMatch(ids.view.markup,/hero-grid/);
});
