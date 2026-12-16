// المرحلة 2: المعامل (رفض/حصة/طلبيات) والتقارير (فترة، مقارنة، مناطق، فئات المصروف).
import test from 'node:test';
import assert from 'node:assert/strict';
import { compute, report, daysIn, prevRange, pctChange } from '../www/js/calc.js';

const D = (s, h) => new Date(s + 'T' + (h || '10') + ':00:00').getTime();
let seq = 0;
const mv = (o) => Object.assign({ id: 'm' + (++seq), createdAt: ++seq, at: D('2026-12-10'), typeId: 't1' }, o);
const base = (extra) => Object.assign({
  customers: [{ id: 'c1', name: 'أحمد', regionId: 'r1' }, { id: 'c2', name: 'علي', regionId: 'r2' }, { id: 'w', name: 'زبون عابر', walkIn: true }],
  factories: [{ id: 'f1', name: 'الرشيد', quota: 400 }],
  orders: [],
  settings: { stockOpening: { full: 20, empty: 40 }, cashOpening: 0 },
  movements: [],
}, extra);
const NOW = D('2026-12-15', '12');

test('المعمل: إرسال 40 ← استلام 38 + رفض 2 ← لا شيء عنده، والمجموع ينقص 2 بلا شذوذ', () => {
  const r = compute(base({ movements: [
    mv({ kind: 'fac_send', factoryId: 'f1', empty: 40 }),
    mv({ kind: 'fac_recv', factoryId: 'f1', full: 38, unitPrice: 5000, amount: 190000, paid: 100000 }),
    mv({ kind: 'damage', factoryId: 'f1', empty: 2, fromAF: true }),
  ] }), { now: NOW });
  assert.equal(r.fac.f1.AF, 0); assert.equal(r.AF, 0);
  assert.equal(r.F, 58); assert.equal(r.E, 0);
  assert.equal(r.fac.f1.FB, 90000); assert.equal(r.cash, -100000);
  assert.equal(r.fac.f1.sent, 40); assert.equal(r.fac.f1.recv, 38); assert.equal(r.fac.f1.rejected, 2);
  assert.equal(r.owned, 58); assert.equal(r.expectedOwned, 58);
  assert.equal(r.issues.length, 0);
});

test('الحصة الشهرية: الاستلام والتبديل هذا الشهر فقط', () => {
  const r = compute(base({ movements: [
    mv({ kind: 'fac_swap', factoryId: 'f1', full: 30, empty: 30, amount: 0, at: D('2026-11-28') }),
    mv({ kind: 'fac_swap', factoryId: 'f1', full: 20, empty: 20, amount: 0, at: D('2026-12-02') }),
    mv({ kind: 'fac_send', factoryId: 'f1', empty: 10, at: D('2026-12-03') }),
    mv({ kind: 'fac_recv', factoryId: 'f1', full: 10, amount: 0, at: D('2026-12-04') }),
  ] }), { now: NOW });
  assert.equal(r.fac.f1.recvMonth, 30);
  assert.equal(r.fac.f1.quota, 400);
});

test('الطلبيات: المستلم مشتق من حركات الاستلام المرتبطة', () => {
  const r = compute(base({
    orders: [{ id: 'o1', factoryId: 'f1', qty: 100 }, { id: 'o2', factoryId: 'f1', qty: 50, deleted: true }],
    movements: [
      mv({ kind: 'fac_send', factoryId: 'f1', empty: 40 }),
      mv({ kind: 'fac_recv', factoryId: 'f1', full: 40, amount: 0, orderId: 'o1' }),
      mv({ kind: 'fac_swap', factoryId: 'f1', full: 20, empty: 20, amount: 0, orderId: 'o1' }),
      mv({ kind: 'fac_recv', factoryId: 'f1', full: 5, amount: 0, orderId: 'o1', deleted: true }),
    ],
  }), { now: NOW });
  assert.equal(r.ord.o1.received, 60); assert.equal(r.ord.o1.left, 40);
  assert.equal(r.ord.o2, undefined);
});

test('أدوات الفترات: daysIn وprevRange وpctChange', () => {
  assert.deepEqual(daysIn('2026-12-30', '2027-01-02'), ['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
  assert.deepEqual(prevRange('2026-12-01', '2026-12-31'), { from: '2026-10-31', to: '2026-11-30' });
  assert.deepEqual(prevRange('2026-12-15', '2026-12-15'), { from: '2026-12-14', to: '2026-12-14' });
  assert.equal(pctChange(112, 100), 12);
  assert.equal(pctChange(50, 0), null);
});

test('تقرير فترة: المبيع والربح والزبائن والمناطق وفئات المصروف، ويستثني العابر والافتتاحي', () => {
  const ms = [
    mv({ kind: 'sale', customerId: 'c1', full: 3, empty: 3, unitPrice: 10000, unitCost: 6000, amount: 30000, paid: 30000, at: D('2026-12-10') }),
    mv({ kind: 'sale', customerId: 'c2', full: 2, empty: 2, unitPrice: 10000, unitCost: 6000, amount: 20000, paid: 0, at: D('2026-12-11') }),
    mv({ kind: 'sale', customerId: 'w', full: 1, empty: 1, unitPrice: 10000, unitCost: 6000, amount: 10000, paid: 10000, at: D('2026-12-11') }),
    mv({ kind: 'payment', customerId: 'c2', amount: 5000, at: D('2026-12-12') }),
    mv({ kind: 'expense', amount: 15000, category: 'بنزين', at: D('2026-12-12') }),
    mv({ kind: 'expense', amount: 5000, category: 'أكل', at: D('2026-12-12') }),
    mv({ kind: 'expense', amount: 1000, at: D('2026-12-20') }), // خارج الفترة
    mv({ kind: 'debt', customerId: 'c1', amount: 50000, opening: true, at: D('2026-12-10') }),
    mv({ kind: 'sale', customerId: 'c1', full: 9, empty: 9, amount: 90000, paid: 90000, at: D('2026-11-30') }), // الفترة السابقة
  ];
  const x = compute(base({ movements: ms }), { now: NOW });
  const reg = { c1: 'r1', c2: 'r2', w: '' };
  const r = report(x, '2026-12-01', '2026-12-14', { regionOf: (id) => reg[id], walkInId: 'w' });
  assert.equal(r.t.sold, 6); assert.equal(r.t.sales, 60000);
  assert.equal(r.t.profit, 60000 - 36000 - 20000); // الربح − المصروف
  assert.equal(r.t.newDebt, 20000); assert.equal(r.t.payments, 5000);
  assert.equal(r.realized, 4000 - 20000 + 5000);
  assert.equal(r.series.length, 14);
  assert.equal(r.series[9].sold, 3); // 2026-12-10
  assert.deepEqual(r.byCust.map((c) => c.id), ['c1', 'c2']);
  assert.deepEqual(r.byRegion.r1, { qty: 3, amount: 30000 });
  assert.deepEqual(r.byRegion[''], { qty: 1, amount: 10000 });
  assert.deepEqual(r.byCat, { 'بنزين': 15000, 'أكل': 5000 });
  const p = report(x, '2026-11-17', '2026-11-30', {});
  assert.equal(p.t.sold, 9);
  assert.equal(pctChange(r.t.sales, p.t.sales), -33);
});
