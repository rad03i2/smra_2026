import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {widgetSummary,bindWidgets} from '../www/js/widgets.js';
import * as S from '../www/js/store.js';

test('ملخص الويدجت من الحركات المعتمدة فقط، لا بيانات زبائن، مع احترام الإخفاء والقفل',()=>{
 const time=new Date(2026,11,18,11,30).getTime();
 const x={F:9,E:4,debtTotal:26000,today:{cashIn:10000,cashOut:2500,sold:3},
   moves:['payment','debt','sale','expense'].map((kind,i)=>({kind,at:time-i,customerId:'private',note:'secret',amount:3159})).concat([{kind:'payment',opening:true,at:time}])};
 const raw=widgetSummary(x,{},time),d=JSON.parse(raw);
 assert.equal(d.day,'2026-12-18');assert.equal(d.cash,'7,500');assert.equal(d.sold,'3');assert.equal(d.full,'9');assert.equal(d.empty,'4');
 assert.equal(d.debt,'26,000');assert.match(d.entry0,/مصروف/);assert.match(d.entry2,/دين/);
 assert.doesNotMatch(raw,/private|secret|3159|تسديد/);
 const hidden=JSON.parse(widgetSummary(x,{hideAmounts:true},time));
 assert.equal(hidden.debt,'***');assert.equal(hidden.cash,'***');
 assert.equal(widgetSummary(x,{lock:true},time),'');assert.equal(widgetSummary(null,{},time),'');
});
test('توليد موارد أندرويد قابل للتكرار وشاشة القفل فيها اختصارات فقط',()=>{
 const dir=mkdtempSync(join(tmpdir(),'gas-widget-'));
 try{
  const manifest=join(dir,'AndroidManifest.xml');
  writeFileSync(manifest,'<manifest><application></application></manifest>');
  for(let i=0;i<2;i++)execFileSync(process.execPath,['scripts/widget-res.mjs',dir,manifest]);
  const m=readFileSync(manifest,'utf8');assert.equal((m.match(/<receiver /g)||[]).length,4);
  assert.equal((m.match(/android:exported="false"/g)||[]).length,5);
  const quick=readFileSync(join(dir,'layout/gas_widget_quick.xml'),'utf8');
  assert.match(quick,/gw_ask/);assert.match(quick,/gw_record/);assert.doesNotMatch(quick,/gw_cash|gw_debt|gw_entry|gw_sold|gw_full/);
  for(const key of ['stock','ledger','day'])assert.match(readFileSync(join(dir,'xml/gas_widget_'+key+'.xml'),'utf8'),/@integer\/gas_widget_home/);
  assert.match(readFileSync(join(dir,'values-v36/gas_widget_flags.xml'),'utf8'),/>9</);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('اختصارات الويدجت تنتظر فتح القفل ولا تنفذ أمرًا مجهولًا ولا تتجاوز تسجيل الدخول',async()=>{
 const calls=[],events={};let target='ask',locked=true,changed;
 globalThis.document={hidden:false,documentElement:{classList:{contains:()=>locked}},addEventListener:(k,f)=>{events[k]=f;}};
 globalThis.window={};globalThis.MutationObserver=class{constructor(cb){changed=cb;} observe(){}};
 await S.open();await S.setSyncCfg({token:'test',user:{id:'fixture'}});await S.setSyncReady(true);
 const plugin={takeAction:async()=>({target}),publish:async()=>{}};
 const flush=()=>new Promise(r=>setImmediate(r));
 bindWidgets(plugin,{run:k=>calls.push(k),go:k=>calls.push(k)},()=>calls.push('ask'));await flush();
 assert.deepEqual(calls,[]);locked=false;changed();assert.deepEqual(calls,['ask']);
 for(target of ['stock','record','payment','sale','fake']){events.visibilitychange();await flush();}
 assert.deepEqual(calls,['ask','#/stock','rec-voice','payment','sale']);
 await S.setSyncCfg(null);target='record';events.visibilitychange();await flush();assert.equal(calls.length,5);
});
