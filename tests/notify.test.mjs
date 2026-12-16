// تخطيط الإشعارات (القسم 13.2): الملخص، التذكيرات، الطلبيات، الأسبوعية، التسعيرة، النسخ، العتبات.
import test from 'node:test';
import assert from 'node:assert/strict';
import { plan, thresholds, summaryText, atTime } from '../www/js/notify-plan.js';
import { compute } from '../www/js/calc.js';

const D = (s, h, mi) => new Date(s + 'T' + String(h == null ? 10 : h).padStart(2, '0') + ':' + String(mi || 0).padStart(2, '0') + ':00').getTime();
let seq = 0;
const mv = (o) => Object.assign({ id: 'm' + (++seq), createdAt: ++seq, at: D('2026-12-16', 9), typeId: 't' }, o);
const NOW = D('2026-12-16', 12); // الأربعاء
const base = (extra) => Object.assign({
  customers: [{ id: 'c1', name: 'كريم' }, { id: 'c2', name: 'أحمد' }],
  factories: [{ id: 'f1', name: 'الرشيد' }],
  orders: [], notes: [], prices: [], movements: [],
  settings: { stockOpening: { full: 30, empty: 0 }, debtAgeAlertDays: 30 },
}, extra);

test('الملخص اليومي: اليوم بأرقامه، والأيام القادمة «لا حركات»، بمعرّفات ثابتة', () => {
  const d = base({ movements: [mv({ kind: 'sale', customerId: 'c1', full: 3, empty: 3, amount: 30000, paid: 10000, unitCost: 6000 })] });
  const p = plan(d, NOW).filter((n) => n.kind === 'summary');
  assert.equal(p.length, 7);
  assert.deepEqual(p.map((n) => n.id), [1000, 1001, 1002, 1003, 1004, 1005, 1006]);
  assert.equal(p[0].at, D('2026-12-16', 21));
  assert.equal(p[0].body, 'اليوم: بعت 3 قناني · استلمت 10,000 · دين جديد 20,000 · ربح 12,000');
  assert.match(p[1].body, /لا حركات/);
  assert.equal(p[0].route, '#/reports');
});

test('الملخص بعد وقته اليوم يبدأ من الغد، ويُوقف من الإعدادات', () => {
  const late = plan(base(), D('2026-12-16', 22)).filter((n) => n.kind === 'summary');
  assert.equal(late[0].at, D('2026-12-17', 21));
  const off = plan(base({ settings: { notif: { summary: false } } }), NOW).filter((n) => n.kind === 'summary');
  assert.equal(off.length, 0);
  const t = plan(base({ settings: { dailySummaryAt: '20:30' } }), NOW).filter((n) => n.kind === 'summary');
  assert.equal(t[0].at, D('2026-12-16', 20, 30));
});

test('تذكير الملاحظة: في وقته مع دين الزبون ويفتح صفحته، والمنجز والفائت لا يُجدولان', () => {
  const d = base({
    movements: [mv({ kind: 'debt', customerId: 'c1', amount: 25000 })],
    notes: [
      { id: 'n1', text: 'كريم يسدد الخميس', customerId: 'c1', remindAt: D('2026-12-17', 9), done: false },
      { id: 'n2', text: 'منجز', remindAt: D('2026-12-18', 9), done: true },
      { id: 'n3', text: 'فائت', remindAt: D('2026-12-15', 9), done: false },
      { id: 'n4', text: 'محذوف', remindAt: D('2026-12-18', 9), deleted: true },
    ],
  });
  const r = plan(d, NOW).filter((n) => n.kind === 'reminder');
  assert.equal(r.length, 1);
  assert.equal(r[0].at, D('2026-12-17', 9));
  assert.equal(r[0].body, 'كريم يسدد الخميس — عليه 25,000');
  assert.equal(r[0].title, 'تذكير: كريم');
  assert.equal(r[0].route, '#/customer/c1');
  assert.ok(r[0].id >= 2000 && r[0].id < 3000);
});

test('طلبية معمل: صباح يومها بالباقي، والمكتملة والملغاة لا', () => {
  const d = base({
    orders: [
      { id: 'o1', factoryId: 'f1', qty: 100, dueDate: '2026-12-19' },
      { id: 'o2', factoryId: 'f1', qty: 10, dueDate: '2026-12-19', cancelled: true },
      { id: 'o3', factoryId: 'f1', qty: 5, dueDate: '2026-12-19' },
    ],
    movements: [mv({ kind: 'fac_recv', factoryId: 'f1', full: 40, amount: 0, orderId: 'o1' }), mv({ kind: 'fac_recv', factoryId: 'f1', full: 5, amount: 0, orderId: 'o3' })],
  });
  const r = plan(d, NOW).filter((n) => n.kind === 'order');
  assert.equal(r.length, 1);
  assert.equal(r[0].at, D('2026-12-19', 8));
  assert.equal(r[0].body, 'اليوم: استلام 60 قنينة من الرشيد');
});

test('الديون القديمة أسبوعيًا: محسوبة بتاريخ السبت القادم', () => {
  const d = base({ movements: [mv({ kind: 'debt', customerId: 'c1', amount: 40000, at: D('2026-11-17') }), mv({ kind: 'debt', customerId: 'c2', amount: 5000, at: D('2026-12-15') })] });
  const r = plan(d, NOW).filter((n) => n.kind === 'oldDebts');
  assert.equal(r.length, 1);
  assert.equal(r[0].at, D('2026-12-19', 10));
  assert.equal(r[0].body, 'زبون واحد عليهم دين أكثر من 30 يومًا (المجموع 40,000)');
  assert.equal(r[0].route, '#/customers/late');
});

test('نهاية التسعيرة قبل يومين، إلا إن وُجدت فترة لاحقة', () => {
  const pr = [{ id: 'p1', from: '2026-12-01', to: '2026-12-31', price: 10000 }];
  let r = plan(base({ prices: pr }), NOW).filter((n) => n.kind === 'priceEnd');
  assert.equal(r.length, 1);
  assert.equal(r[0].at, D('2026-12-29', 10));
  r = plan(base({ prices: pr.concat([{ id: 'p2', from: '2027-01-01', price: 11000 }]) }), NOW).filter((n) => n.kind === 'priceEnd');
  assert.equal(r.length, 0);
});

test('تذكير النسخ: بعد 7 أيام من آخر نسخة خارجية، الساعة 7 مساءً', () => {
  const ms = []; for (let k = 0; k < 10; k++) ms.push(mv({ kind: 'cash_in', amount: 1 }));
  let r = plan(base({ movements: ms, settings: { lastExternalBackupAt: D('2026-12-14', 15) } }), NOW).filter((n) => n.kind === 'backup');
  assert.equal(r[0].at, D('2026-12-21', 19));
  r = plan(base({ movements: ms, settings: { lastExternalBackupAt: 0 } }), NOW).filter((n) => n.kind === 'backup');
  assert.equal(r[0].at, D('2026-12-16', 19));
  r = plan(base({ movements: ms.slice(0, 3) }), NOW).filter((n) => n.kind === 'backup');
  assert.equal(r.length, 0, 'لا إزعاج قبل وجود بيانات');
});

test('العتبات: مرة واحدة لكل عبور للحد، ولا شيء في أول فحص', () => {
  const s = { lowFullAlert: 5, emptyPileAlert: 30 };
  const f = [{ id: 'f1', name: 'الرشيد', debtAlert: 100000 }];
  const x1 = compute(base({ movements: [mv({ kind: 'sale', customerId: 'c1', full: 20, empty: 20, amount: 0, paid: 0 })] }), { now: NOW });
  let r = thresholds(x1, s, f, null);
  assert.equal(r.fire.length, 0);
  const x2 = compute(base({ movements: [mv({ kind: 'sale', customerId: 'c1', full: 26, empty: 26, amount: 0, paid: 0 }), mv({ kind: 'fac_debt', factoryId: 'f1', amount: 150000 })] }), { now: NOW });
  r = thresholds(x2, s, f, r.state);
  assert.deepEqual(r.fire.map((n) => n.kind), ['lowF', 'facDebt']);
  assert.match(r.fire[0].body, /4 قناني/);
  r = thresholds(x2, s, f, r.state);
  assert.equal(r.fire.length, 0, 'لا تكرار ما دام تحت الحد');
});

test('نص الملخص بلا حركات، وatTime', () => {
  assert.match(summaryText({ count: 0 }), /لا حركات/);
  assert.equal(atTime(D('2026-12-31', 23), 1, 8, 0), D('2027-01-01', 8));
});
