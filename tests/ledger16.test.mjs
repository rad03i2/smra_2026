import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../www/js/store.js';
import * as M from '../www/js/model.js';
import { validateLedger } from '../www/js/ledger-guard.js';
import { statementBlocks, moveDescription, noteDescription } from '../www/js/receipt.js';

test('منع تجاوز المخزون والكتابات المتزامنة دون زبون يتيم، ومنع تسديد زائد',async()=>{
  await S.open();
  await S.setSettings({stockOpening:{full:1,empty:0}});
  await assert.rejects(M.record({kind:'sale_noempty',full:2,amount:20000,paid:20000},{newCustomer:{name:'لن يحفظ'}}),/العدد غير متاح/);
  assert.equal(S.all('customers').length,0);
  assert.equal(S.all('movements').length,0);
  const outcomes=await Promise.allSettled([
    M.record({kind:'sale_noempty',full:1,amount:10000,paid:10000},{newCustomer:{name:'زبون'}}),
    M.record({kind:'sale_noempty',full:1,amount:10000,paid:10000},{newCustomer:{name:'زبون آخر'}})
  ]);
  assert.equal(outcomes.filter(r=>r.status==='fulfilled').length,1);
  assert.equal(M.ix().F,0);
  const c=S.all('customers')[0], sale=S.all('movements')[0];
  assert.match(moveDescription(sale),/وكيل الغاز \| برمجة رضوان عبد الهادي/);
  await M.record({kind:'debt',amount:3000,customerId:c.id});
  await assert.rejects(M.record({kind:'payment',amount:4000,customerId:c.id}),/أكبر من الدين/);
  assert.equal(M.cstat(c.id).B,3000);
  await M.record({kind:'payment',amount:3000,customerId:c.id});
  assert.equal(M.cstat(c.id).B,0);
  await M.record({kind:'credit',amount:500,customerId:c.id});
  assert.equal(M.ix().creditTotal,500);
  const spec=statementBlocks(c.id,'all');
  assert.equal(spec.rows.length,4);
  assert.match(spec.description,/المدفوع: 10,000/);
  assert.match(spec.description,/برمجة رضوان عبد الهادي/);
  assert.match(noteDescription({customerId:c.id,text:'موعد التوصيل',remindAt:Date.now()}),/موعد التوصيل/);
});

test('الرصيد السلبي القديم لا يُزاد ولا يُمسح تلقائيًا، ويُسمح بالإصلاح',()=>{
  const settings={stockOpening:{full:1,empty:0}};
  const before={settings,customers:[{id:'c'}],movements:[{id:'a',at:1,kind:'sale_noempty',full:2,customerId:'c'}]};
  const record={id:'b',at:2,kind:'purchase',full:1};
  assert.doesNotThrow(()=>validateLedger(before,{...before,movements:[...before.movements,record]},[{table:'movements',rec:record}]));
  const worse={...record,kind:'sale_noempty',customerId:'c'};
  assert.throws(()=>validateLedger(before,{...before,movements:[...before.movements,worse]},[{table:'movements',rec:worse}]),/العدد غير متاح/);
});

test('بعد السحب لا يُرسل بيع معلّق إذا باع جهاز آخر آخر قنينة',async()=>{
  await S.wipeAll();
  await S.setSyncCfg({token:'test',user:{id:'fixture',role:'manager',display:'مدير'}});
  await S.setSyncReady(true);
  await S.setSettings({stockOpening:{full:1,empty:0}});
  await S.markPushed(S.dirtyItems(500));
  const local=await M.record({kind:'sale_noempty',full:1,amount:10000,paid:10000},{newCustomer:{name:'محلي'}});
  assert.doesNotThrow(()=>S.checkPendingLedger());
  const at=Date.now();
  await S.applyRemote([
    {kind:'customers',data:{id:'remote-c',name:'بعيد',createdAt:at,updatedAt:at}},
    {kind:'movements',data:{id:'remote-m',customerId:'remote-c',kind:'sale_noempty',full:1,amount:10000,paid:10000,at,createdAt:at,updatedAt:at}}
  ]);
  assert.throws(()=>S.checkPendingLedger(),/العدد غير متاح/);
  assert.ok(S.pendingCount()>0);
  await M.removeMove(local.rec.id);
  assert.doesNotThrow(()=>S.checkPendingLedger());
});
