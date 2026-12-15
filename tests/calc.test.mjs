// اختبارات محرّك الحسابات (القسم 21.2): الأرصدة، الأمانة، التسديد الزائد، المعامل، التسوية، الحذف،
// ثبات «كل ما أملكه»، أعمار الديون FIFO، التسعير بالفترات.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compute, effect, planPeriod, priceFor, costFor, activePeriod, dayBefore, ageBucket, groupByDay } from '../www/js/calc.js';

const D = (s, h) => new Date(s + 'T' + (h || '10') + ':00:00').getTime();
let seq = 0;
const mv = (o) => Object.assign({ id: 'm' + (++seq), createdAt: ++seq, at: D('2026-12-10'), typeId: 't1' }, o);
const base = (extra) => Object.assign({
  customers: [{ id: 'c1', name: 'أحمد' }, { id: 'c2', name: 'علي' }],
  factories: [{ id: 'f1', name: 'الرشيد' }],
  settings: { stockOpening: { full: 20, empty: 5 }, cashOpening: 100000, debtAgeAlertDays: 30 },
  movements: [],
}, extra);
const NOW = D('2026-12-15', '12');

test('بيع تبديل كامل نقدًا: ممتلئ −3، قشر +3، النقد +30000', () => {
  const r = compute(base({ movements: [mv({ kind: 'sale', customerId: 'c1', full: 3, empty: 3, unitPrice: 10000, amount: 30000, paid: 30000 })] }), { now: NOW });
  assert.equal(r.F, 17); assert.equal(r.E, 8); assert.equal(r.cash, 130000);
  assert.equal(r.cust.c1.B, 0); assert.equal(r.cust.c1.H, 0);
  assert.equal(r.owned, 25); assert.equal(r.expectedOwned, 25);
  assert.equal(r.today.sold, 0); // ليس اليوم
  assert.equal(r.days['2026-12-10'].sold, 3);
});

test('بيع 2 بقشر واحد ودين: أمانة 1، دين 20000', () => {
  const r = compute(base({ movements: [mv({ kind: 'sale', customerId: 'c1', full: 2, empty: 1, unitPrice: 10000, amount: 20000, paid: 0 })] }), { now: NOW });
  assert.equal(r.cust.c1.H, 1); assert.equal(r.cust.c1.B, 20000);
  assert.equal(r.F, 18); assert.equal(r.E, 6); assert.equal(r.H, 1);
  assert.equal(r.owned, 25, 'كل القناني ثابتة');
  assert.equal(r.debtTotal, 20000); assert.equal(r.debtors, 1); assert.equal(r.heldCount, 1);
});

test('تسديد زائد يجعل الرصيد سالبًا (له علينا) والبيع اللاحق يخصمه', () => {
  const ms = [
    mv({ kind: 'sale', customerId: 'c1', full: 2, empty: 2, amount: 20000, paid: 0, at: D('2026-12-01') }),
    mv({ kind: 'payment', customerId: 'c1', amount: 25000, at: D('2026-12-02') }),
  ];
  let r = compute(base({ movements: ms }), { now: NOW });
  assert.equal(r.cust.c1.B, -5000); assert.equal(r.cust.c1.status, 'credit');
  assert.equal(r.creditTotal, 5000); assert.equal(r.debtTotal, 0);
  // بيع 1 بـ10000 مع خصم الرصيد: يدفع 5000 فقط
  ms.push(mv({ kind: 'sale', customerId: 'c1', full: 1, empty: 1, amount: 10000, paid: 5000, at: D('2026-12-03') }));
  r = compute(base({ movements: ms }), { now: NOW });
  assert.equal(r.cust.c1.B, 0); assert.equal(r.cust.c1.status, 'clear');
  assert.equal(r.cash, 100000 + 25000 + 5000);
});

test('له علينا: قيد فقط (cashless) لا يمس النقد، ونقدًا يزيده', () => {
  const r = compute(base({ movements: [
    mv({ kind: 'credit', customerId: 'c1', amount: 5000, cashless: true }),
    mv({ kind: 'credit', customerId: 'c2', amount: 3000 }),
    mv({ kind: 'refund', customerId: 'c2', amount: 1000 }),
  ] }), { now: NOW });
  assert.equal(r.cust.c1.B, -5000); assert.equal(r.cust.c2.B, -2000);
  assert.equal(r.cash, 100000 + 3000 - 1000);
});

test('إرجاع قشر وبيع بلا قشر', () => {
  const r = compute(base({ movements: [
    mv({ kind: 'sale_noempty', customerId: 'c1', full: 2, amount: 50000, paid: 50000 }),
    mv({ kind: 'empty_return', customerId: 'c1', empty: 1 }),
  ] }), { now: NOW });
  assert.equal(r.cust.c1.H, 1); assert.equal(r.F, 18); assert.equal(r.E, 6); assert.equal(r.owned, 25);
});

test('بيع 1 مع إرجاع قشرتين يُنقص الأمانة القديمة', () => {
  const r = compute(base({ movements: [
    mv({ kind: 'sale', customerId: 'c1', full: 2, empty: 0, amount: 20000, paid: 20000, at: D('2026-12-01') }),
    mv({ kind: 'sale', customerId: 'c1', full: 1, empty: 2, amount: 10000, paid: 10000, at: D('2026-12-02') }),
  ] }), { now: NOW });
  assert.equal(r.cust.c1.H, 1); assert.equal(r.owned, 25);
});

test('المعمل: إرسال 40، استلام 38، تلف 2 ← المخزون صحيح ودين المعمل = 38 × سعر التعبئة', () => {
  const s = { stockOpening: { full: 0, empty: 50 }, cashOpening: 0 };
  const r = compute(base({ settings: s, movements: [
    mv({ kind: 'fac_send', factoryId: 'f1', empty: 40 }),
    mv({ kind: 'fac_recv', factoryId: 'f1', full: 38, unitPrice: 6000, amount: 228000, paid: 0 }),
    mv({ kind: 'damage', full: 0, empty: 2 }),
  ] }), { now: NOW });
  assert.equal(r.F, 38); assert.equal(r.E, 8); assert.equal(r.AF, 2);
  assert.equal(r.fac.f1.AF, 2); assert.equal(r.fac.f1.FB, 228000); assert.equal(r.facDebt, 228000);
  assert.equal(r.owned, 48); assert.equal(r.expectedOwned, 48);
  assert.deepEqual(r.issues, []);
});

test('تبديل فوري بالمعمل مع دفع جزئي، ثم دفع للمعمل', () => {
  const s = { stockOpening: { full: 0, empty: 40 }, cashOpening: 500000 };
  const r = compute(base({ settings: s, movements: [
    mv({ kind: 'fac_swap', factoryId: 'f1', full: 40, empty: 40, amount: 240000, paid: 200000 }),
    mv({ kind: 'fac_pay', factoryId: 'f1', amount: 40000 }),
  ] }), { now: NOW });
  assert.equal(r.F, 40); assert.equal(r.E, 0); assert.equal(r.fac.f1.FB, 0);
  assert.equal(r.cash, 260000);
});

test('شراء وتسوية الجرد تغيّر «كل ما أملكه» بلا إنذار', () => {
  const r = compute(base({ movements: [
    mv({ kind: 'purchase', full: 0, empty: 10, amount: 350000, paid: 350000 }),
    mv({ kind: 'adjust', full: -2, empty: 1 }),
  ] }), { now: NOW });
  assert.equal(r.F, 18); assert.equal(r.E, 16); assert.equal(r.owned, 34); assert.equal(r.expectedOwned, 34);
  assert.equal(r.cash, 100000 - 350000);
  assert.deepEqual(r.issues.filter((x) => x.code === 'owned'), []);
});

test('الحركات الافتتاحية: تمس الدين والأمانة دون المخزون والنقد', () => {
  const r = compute(base({ movements: [
    mv({ kind: 'debt', customerId: 'c1', amount: 75000, opening: true }),
    mv({ kind: 'sale_noempty', customerId: 'c1', full: 2, amount: 0, paid: 0, opening: true }),
    mv({ kind: 'fac_send', factoryId: 'f1', empty: 30, opening: true }),
  ] }), { now: NOW });
  assert.equal(r.cust.c1.B, 75000); assert.equal(r.cust.c1.H, 2);
  assert.equal(r.F, 20); assert.equal(r.E, 5); assert.equal(r.cash, 100000);
  assert.equal(r.AF, 30); assert.equal(r.owned, 20 + 5 + 30 + 2); assert.equal(r.owned, r.expectedOwned);
  assert.equal(Object.keys(r.days).length, 0, 'الافتتاحي لا يدخل اليوميات');
});

test('الحركة المحذوفة لا تُحسب (التراجع)', () => {
  const r = compute(base({ movements: [
    mv({ kind: 'sale', customerId: 'c1', full: 3, empty: 3, amount: 30000, paid: 30000, deleted: true }),
  ] }), { now: NOW });
  assert.equal(r.F, 20); assert.equal(r.cash, 100000);
});

test('حذف زبون يرجّع المخزون (حركاته خارج الحساب) واسترجاعه يعيدها', () => {
  const movements = [mv({ kind: 'sale', customerId: 'c2', full: 3, empty: 1, amount: 30000, paid: 0 })];
  const gone = compute(base({ customers: [{ id: 'c1', name: 'أحمد' }], movements }), { now: NOW });
  assert.equal(gone.F, 20); assert.equal(gone.E, 5); assert.equal(gone.debtTotal, 0);
  assert.equal(gone.orphans.length, 1);
  const back = compute(base({ movements }), { now: NOW });
  assert.equal(back.F, 17); assert.equal(back.debtTotal, 30000); assert.equal(back.H, 2);
});

test('أعمار الديون FIFO: التسديد يغطي الأقدم أولًا', () => {
  const r = compute(base({ movements: [
    mv({ kind: 'debt', customerId: 'c1', amount: 10000, at: D('2026-10-01') }),
    mv({ kind: 'debt', customerId: 'c1', amount: 20000, at: D('2026-11-20') }),
    mv({ kind: 'payment', customerId: 'c1', amount: 15000, at: D('2026-12-01') }),
  ] }), { now: NOW });
  const c = r.cust.c1;
  assert.equal(c.B, 15000);
  assert.equal(c.oldestUnpaidAt, D('2026-11-20'));
  assert.equal(c.debtDays, 25); assert.equal(c.age, 1); assert.equal(c.status, 'debt');
  assert.equal(c.lastPayAmount, 15000);
  const r2 = compute(base({ movements: [mv({ kind: 'debt', customerId: 'c1', amount: 10000, at: D('2026-10-01') })] }), { now: NOW });
  assert.equal(r2.cust.c1.status, 'late'); assert.equal(r2.late, 1); assert.equal(r2.cust.c1.age, 3);
});

test('الرصيد الجاري بعد كل حركة (كشف البنك)', () => {
  const a = mv({ kind: 'sale', customerId: 'c1', full: 2, empty: 2, amount: 20000, paid: 0, at: D('2026-12-01') });
  const b = mv({ kind: 'payment', customerId: 'c1', amount: 5000, at: D('2026-12-02') });
  const r = compute(base({ movements: [b, a] }), { now: NOW });
  assert.equal(r.after[a.id].B, 20000); assert.equal(r.after[b.id].B, 15000);
  const g = groupByDay(r.moves);
  assert.equal(g[0].day, '2026-12-02'); assert.equal(g.length, 2);
});

test('اليومية والربح بلقطة التكلفة', () => {
  const at = D('2026-12-15', '09');
  const r = compute(base({ movements: [
    mv({ kind: 'sale', customerId: 'c1', full: 3, empty: 3, unitPrice: 10000, unitCost: 7000, amount: 30000, paid: 20000, at }),
    mv({ kind: 'payment', customerId: 'c2', amount: 5000, at }),
    mv({ kind: 'expense', amount: 4000, note: 'بنزين', at }),
  ] }), { now: NOW });
  const t = r.today;
  assert.equal(t.sold, 3); assert.equal(t.sales, 30000); assert.equal(t.cashIn, 25000);
  assert.equal(t.newDebt, 10000); assert.equal(t.expenses, 4000); assert.equal(t.profit, 9000 - 4000);
  assert.equal(t.costMissing, 0);
});

test('توقّع الحاجة بعد 3 شراءات', () => {
  const r = compute(base({ movements: [
    mv({ kind: 'sale', customerId: 'c1', full: 2, empty: 2, amount: 0, paid: 0, at: D('2026-11-01') }),
    mv({ kind: 'sale', customerId: 'c1', full: 2, empty: 2, amount: 0, paid: 0, at: D('2026-11-13') }),
    mv({ kind: 'sale', customerId: 'c1', full: 2, empty: 2, amount: 0, paid: 0, at: D('2026-11-25') }),
  ] }), { now: D('2026-12-05') });
  assert.deepEqual(r.cust.c1.need, { every: 12, qty: 2, since: 10, dueIn: 2 });
  assert.equal(r.cust.c2.need, null);
});

test('effect: كل نوع يحفظ مجموع القناني إلا الشراء والتلف والتسوية', () => {
  const kinds = ['sale', 'sale_noempty', 'empty_return', 'payment', 'debt', 'credit', 'refund', 'fac_send', 'fac_recv', 'fac_swap', 'fac_pay', 'fac_debt', 'expense', 'cash_in', 'cash_out'];
  kinds.forEach((k) => {
    const x = effect({ kind: k, full: 3, empty: 2, amount: 1000, paid: 500 });
    const sum = x.F + x.E + x.AF + x.H;
    // fac_recv: F+n و AF−n؛ fac_swap: F+n و E−e (e=2 هنا) فيتغيّر بالفرق — نختبره بـ e=n
    if (k === 'fac_swap') return;
    assert.equal(sum, 0, k);
  });
  const sw = effect({ kind: 'fac_swap', full: 3, empty: 3, amount: 0, paid: 0 });
  assert.equal(sw.F + sw.E, 0);
});

/* ---------------- التسعير بالفترات ---------------- */
const P = [
  { id: 'p1', typeId: 't1', from: '2026-11-01', to: '2026-11-30', price: 9000 },
  { id: 'p2', typeId: 't1', from: '2026-12-01', price: 10000, priceNoEmpty: 60000, regionPrices: { r2: 11000 } },
];

test('سعر القنينة: خاص ← منطقة ← فترة ← وراثة ← اسأل', () => {
  assert.deepEqual(priceFor(P, { day: '2026-12-10', typeId: 't1', customer: { specialPrice: 9500 } }), { price: 9500, source: 'special' });
  assert.equal(priceFor(P, { day: '2026-12-10', typeId: 't1', customer: { regionId: 'r2' } }).price, 11000);
  assert.equal(priceFor(P, { day: '2026-12-10', typeId: 't1', customer: { regionId: 'r1' } }).price, 10000);
  assert.equal(priceFor(P, { day: '2026-11-15', typeId: 't1' }).price, 9000);
  assert.equal(priceFor(P, { day: '2026-10-15', typeId: 't1' }).price, null, 'قبل أي فترة: اسأل لا صفر');
  const closed = [{ id: 'p1', typeId: 't1', from: '2026-11-01', to: '2026-11-30', price: 9000 }];
  const inh = priceFor(closed, { day: '2026-12-20', typeId: 't1' });
  assert.equal(inh.price, 9000); assert.equal(inh.source, 'inherit');
  assert.equal(priceFor(P, { day: '2026-12-10', typeId: 't1', noEmpty: true }).price, 60000);
  assert.equal(priceFor(P, { day: '2026-11-10', typeId: 't1', noEmpty: true }).price, null, 'بلا قشر بلا سعر: اسأل');
  assert.equal(priceFor([], { day: '2026-12-10' }).price, null);
});

test('فترة جديدة تغلق المفتوحة في اليوم السابق، والتداخل خطأ', () => {
  const a = planPeriod(P, { typeId: 't1', from: '2027-01-01', price: 11000 });
  assert.equal(a.ok, true); assert.deepEqual(a.close, [{ id: 'p2', to: '2026-12-31' }]);
  const b = planPeriod(P, { typeId: 't1', from: '2026-11-15', to: '2026-11-20', price: 1 });
  assert.equal(b.ok, false); assert.match(b.error, /تتداخل/);
  const c = planPeriod(P, { typeId: 't1', from: '2026-12-01', price: 10500 });
  assert.equal(c.ok, true); assert.deepEqual(c.replace, ['p2']);
  const d = planPeriod(P, { typeId: 't1', from: '2026-12-05', to: '2026-12-01', price: 1 });
  assert.equal(d.ok, false);
  const e = planPeriod(P, { id: 'p1', typeId: 't1', from: '2026-11-01', to: '2026-11-29', price: 9000 });
  assert.equal(e.ok, true, 'تعديل الفترة نفسها لا يتداخل مع نفسها');
  const f = planPeriod(P, { typeId: 't1', from: '2026-10-01', price: 1 });
  assert.equal(f.ok, false, 'فترة مفتوحة قبل فترات موجودة تتداخل');
  assert.equal(dayBefore('2027-03-01'), '2027-02-28');
  assert.equal(activePeriod(P, '2026-12-02').period.id, 'p2');
});

test('تكلفة التعبئة: المعمل ← العام', () => {
  const FP = [
    { id: 'a', factoryId: '', from: '2026-12-01', price: 6000 },
    { id: 'b', factoryId: 'f1', from: '2026-12-01', price: 6500 },
  ];
  assert.equal(costFor(FP, { day: '2026-12-10', factoryId: 'f1' }), 6500);
  assert.equal(costFor(FP, { day: '2026-12-10' }), 6000);
  assert.equal(costFor(FP, { day: '2026-11-10' }), null);
  assert.equal(ageBucket(7), 0); assert.equal(ageBucket(8), 1); assert.equal(ageBucket(61), 3);
});

test('الأداء: 50 ألف حركة تحت حد معقول', () => {
  const customers = [];
  for (let k = 0; k < 500; k++) customers.push({ id: 'c' + k, name: 'z' + k });
  const movements = [];
  const t0 = D('2025-01-01');
  for (let k = 0; k < 50000; k++) {
    const kind = k % 3 === 0 ? 'payment' : 'sale';
    movements.push({ id: 'x' + k, createdAt: k, kind, customerId: 'c' + (k % 500), full: 2, empty: 2, amount: kind === 'sale' ? 20000 : 15000, paid: 0, at: t0 + k * 600000 });
  }
  const s = Date.now();
  const r = compute({ customers, factories: [], movements, settings: {} }, { now: NOW });
  const ms = Date.now() - s;
  assert.ok(r.debtTotal > 0);
  // الحد هنا فحص سلامة فقط (أجهزة CI أبطأ)؛ القياس الفعلي يُطبع
  console.log('compute(50k):', ms + 'ms');
  assert.ok(ms < 1500, 'استغرق ' + ms + 'ms');
});

test('«دين جديد» اليومي: ما زاد فعلًا في الدين الموجب فقط', () => {
  const ms = [
    mv({ kind: 'credit', customerId: 'c1', amount: 5000, cashless: true, at: D('2026-12-15', '08') }),
    mv({ kind: 'sale', customerId: 'c1', full: 1, empty: 1, amount: 10000, paid: 5000, at: D('2026-12-15', '09') }), // مخصوم من رصيده: ليس دينًا
    mv({ kind: 'sale', customerId: 'c2', full: 2, empty: 2, amount: 20000, paid: 5000, at: D('2026-12-15', '09') }), // 15000 دين
    mv({ kind: 'debt', customerId: 'c1', amount: 3000, at: D('2026-12-15', '10') }), // 3000 دين
  ];
  const r = compute(base({ movements: ms }), { now: NOW });
  assert.equal(r.today.newDebt, 18000);
  assert.equal(r.cust.c1.B, 3000);
});
