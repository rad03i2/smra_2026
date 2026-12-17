import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../www/js/store.js';
import * as M from '../www/js/model.js';
import { compute } from '../www/js/calc.js';

test('الفهارس المالية تبقى صالحة عند إعداد خاص أو سجل نشاط أو تذكير، وتتحدث فور تغيير الرصيد والبيانات', async () => {
  await S.open();
  const customers = Array.from({length: 350}, (_, i) => ({id: 'c'+i, name: 'زبون '+i}));
  const at = Date.now();
  const movements = Array.from({length: 7000}, (_, i) => ({id: 'm'+i, kind:'debt', customerId: customers[i%350].id, at: at-i*1000, amount: 1000}));
  await S.replaceAll({customers,movements});
  const ix = M.ix(), rows = S.all('movements'), people = M.customers();
  assert.equal(ix.debtTotal, 7000000);
  await S.setSettings({theme:'dark', lastBackupAt:at, hideAmounts:true});
  await S.put('notes', {text:'تذكير'});
  await S.put('log', {text:'حدث'});
  assert.strictEqual(M.ix(), ix);
  assert.strictEqual(S.all('movements'), rows);
  assert.strictEqual(M.customers(), people);
  await S.setSettings({cashOpening:5000});
  assert.notStrictEqual(M.ix(),ix);
  assert.equal(M.ix().cash,5000);
  const newIx=M.ix();
  await S.put('movements',{kind:'payment', customerId:'c0', at, amount: 3000});
  assert.notStrictEqual(M.ix(),newIx);
  assert.equal(M.ix().debtTotal,6997000);
  await S.remove('customers','c0');
  assert.equal(M.ix().debtTotal,6980000);
  const fresh = compute({ customers:S.all('customers'), factories:S.all('factories'), orders:S.all('orders'),
    cylTypes:S.all('cylTypes'), movements:S.all('movements'), settings:S.getSettings() }, {now:Date.now()});
  assert.deepEqual(M.ix(),fresh);
  await S.wipeAll();
  assert.equal(M.ix().debtTotal,0);
  assert.equal(M.customers().length,0);
});

test('يتحدث حساب اليوم بعد منتصف الليل دون حاجة لأي كتابة', async () => {
  const original=Date.now;
  try {
    const at=new Date(2026,0,1,23,59).getTime();
    Date.now=()=>at;
    await S.put('customers',{id:'day',name:'زبون'});
    await S.put('movements',{kind:'debt',customerId:'day',at,amount:9000});
    assert.equal(M.ix().today.newDebt,9000);
    const yesterday=M.ix();
    Date.now=()=>at+120000;
    assert.notStrictEqual(M.ix(),yesterday);
    assert.equal(M.ix().today.newDebt,0);
    assert.equal(M.ix().debtTotal,9000);
  } finally {Date.now=original;}
});
