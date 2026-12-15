// اختبارات محلّل «سجّل» (القسم 9.10 + 23.1 + الأرقام بالكلمات + التطبيع + المطابقة الضبابية).
// أضف هنا أي جملة يرسلها المستخدم وتفشل قبل إصلاحها (Regression).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parse, wordsToNumber, tokenize, buildIndex, lev } from '../www/js/parser.js';

const customers = [
  { id: 'c1', name: 'أحمد محمود', lastAt: 5 },
  { id: 'c2', name: 'أحمد علي', lastAt: 9 },
  { id: 'c3', name: 'علي' },
  { id: 'c4', name: 'حسين' },
  { id: 'c5', name: 'كريم' },
  { id: 'c6', name: 'أم علي' },
  { id: 'c7', name: 'مطعم الريم' },
  { id: 'c8', name: 'أبو علي' },
  { id: 'c9', name: 'أم حسين' },
  { id: 'c10', name: 'الحاج جاسم' },
  { id: 'c11', name: 'خميس' },
  { id: 'c12', name: 'محمد جاسم', aliases: ['حمودي'] },
];
const factories = [{ id: 'f1', name: 'الرشيد' }, { id: 'f2', name: 'معمل التاجي' }];
const balances = { c5: 40000 };
const ctx = {
  customers, factories,
  custIndex: buildIndex(customers), facIndex: buildIndex(factories, true),
  settings: { smallNumbersAreThousands: true, defaultPayMode: 'full' },
  now: new Date('2026-12-15T12:00:00').getTime(),
  balanceOf: (id) => balances[id] || 0,
};
const P = (t) => parse(t, ctx);

// [الجملة، المتوقع (حقول تُقارن)، وصف]
const TABLE = [
  // القسم 9.10
  ['سجل دين على أحمد محمود بمبلغ 25 ألف', { intent: 'debt', cust: 'c1', amount: 25000 }],
  ['سجل دين على احمد محمود 25', { intent: 'debt', cust: 'c1', amount: 25000, thousands: [25] }],
  ['أحمد محمود أخذ مني 3 قناني', { intent: 'sale', cust: 'c1', qty: 3, empties: 3, payMode: 'full' }],
  ['احمد اخذ ثلاث قناني ودفع عشرين الف', { intent: 'sale', qty: 3, paid: 20000, payMode: 'partial', cands: ['c2', 'c1'] }],
  ['علي أخذ قنينتين بالدين', { intent: 'sale', cust: 'c3', qty: 2, empties: 2, payMode: 'debt' }],
  ['أخذ قنينة بدون قشر حسين', { intent: 'sale_noempty', cust: 'c4', qty: 1 }],
  ['أعطيت قشرتين لمعمل الرشيد', { intent: 'fac_send', fac: 'f1', empties: 2 }],
  ['أعطيت علي قنينة فارغة', { intent: 'ambiguous', cust: 'c3', options: ['empty_lend', 'empty_return', 'sale_noempty'] }],
  ['علي رجع قشرتين', { intent: 'empty_return', cust: 'c3', empties: 2 }],
  ['انطاني علي قشرتين', { intent: 'empty_return', cust: 'c3', empties: 2 }],
  ['انطاني علي خمسين', { intent: 'payment', cust: 'c3', amount: 50000 }],
  ['أطلب حسين', { intent: 'query', cust: 'c4', query: 'balance' }],
  ['أطلب حسين 15 ألف', { intent: 'debt', cust: 'c4', amount: 15000 }],
  ['حسين يطلبني 5 آلاف', { intent: 'credit', cust: 'c4', amount: 5000 }],
  ['سدد كريم ربع مليون', { intent: 'payment', cust: 'c5', amount: 250000 }],
  ['كريم دفع مية وخمسين الف', { intent: 'payment', cust: 'c5', amount: 150000 }],
  ['ارسلت 40 قشر لمعمل الرشيد', { intent: 'fac_send', fac: 'f1', empties: 40 }],
  ['استلمت 38 من معمل الرشيد', { intent: 'fac_recv', fac: 'f1', qty: 38 }],
  ['بدلت 40 بمعمل التاجي ودفعت 200', { intent: 'fac_swap', fac: 'f2', qty: 40, paid: 200000 }],
  ['دفعت للمعمل الرشيد 300 الف', { intent: 'fac_pay', fac: 'f1', amount: 300000 }],
  ['بنزين 15', { intent: 'expense', amount: 15000, note: 'بنزين' }],
  ['أم علي أخذت ٤ قناني', { intent: 'sale', cust: 'c6', qty: 4 }],
  ['مطعم الريم شال خمس غناني', { intent: 'sale', cust: 'c7', qty: 5 }],
  ['شكد يطلبني حسين', { intent: 'query', cust: 'c4', query: 'balance' }],
  ['شكد عندي ممتلئ', { intent: 'query', query: 'stock', what: 'full' }],
  // القسم 23.1
  ['احمد اخذ 2', { intent: 'sale', qty: 2, payMode: 'full' }],
  ['احمد اخذ 2 دين', { intent: 'sale', qty: 2, payMode: 'debt' }],
  ['احمد اخذ 2 ونطاني 10', { intent: 'sale', qty: 2, paid: 10000 }],
  ['احمد اخذ قنينه ورجع قشرتين', { intent: 'sale', qty: 1, empties: 2 }],
  ['ابو علي شال 3 بلا قشر', { intent: 'sale_noempty', cust: 'c8', qty: 3 }],
  ['ام حسين رجعت القنينه', { intent: 'empty_return', cust: 'c9', empties: 1 }],
  ['كريم سدد كل دينه', { intent: 'payment', cust: 'c5', amount: 40000, amountFrom: 'all' }],
  ['كريم دفع نص دينه', { intent: 'payment', cust: 'c5', amount: 20000, amountFrom: 'half' }],
  ['سجل على مطعم الريم 40 الف', { intent: 'debt', cust: 'c7', amount: 40000 }],
  ['الحاج جاسم يطلبني 10', { intent: 'credit', cust: 'c10', amount: 10000 }],
  ['رجعتله لجاسم 5 الاف', { intent: 'refund', cust: 'c10', amount: 5000 }],
  ['دزيت 50 قشر للتاجي', { intent: 'fac_send', fac: 'f2', empties: 50 }],
  ['جبت 50 من التاجي ودفعت 250', { intent: 'fac_recv', fac: 'f2', qty: 50, paid: 250000 }],
  ['اشتريت 10 قناني جديده فارغه بـ 35 الف للوحده', { intent: 'purchase', qty: 10, target: 'empty', unitPrice: 35000, amount: 350000 }],
  ['قنينه تالفه', { intent: 'damage', qty: 1, target: 'full' }],
  ['صرفت 20 تصليح', { intent: 'expense', amount: 20000, note: 'تصليح' }],
  ['شكد عندي قشر', { intent: 'query', query: 'stock', what: 'empty' }],
  ['منو عليه اكثر دين', { intent: 'query', query: 'top_debts' }],
  // إضافية: أسماء تشبه الأرقام، المستعار، الأخطاء الصوتية، الصيغ العراقية
  ['خميس اخذ خمس قناني', { intent: 'sale', cust: 'c11', qty: 5 }],
  ['حمودي اخذ 3', { intent: 'sale', cust: 'c12', qty: 3 }],
  ['حسين رجع كشرتين', { intent: 'empty_return', cust: 'c4', empties: 2 }],
  ['رجع قنينتين واخذ 3 علي', { intent: 'sale', cust: 'c3', qty: 3, empties: 2 }],
  ['علي اخذ 3 ما دفع', { intent: 'sale', cust: 'c3', qty: 3, payMode: 'debt' }],
  ['حسين عليه 15', { intent: 'debt', cust: 'c4', amount: 15000 }],
  ['كريم واصل 25 الف', { intent: 'payment', cust: 'c5', amount: 25000 }],
  ['دفع كريم 2.5 مليون', { intent: 'payment', cust: 'c5', amount: 2500000 }],
  ['حسين دفع 25,000', { intent: 'payment', cust: 'c4', amount: 25000 }],
  ['حسين دفع 500 دينار', { intent: 'payment', cust: 'c4', amount: 500 }],
  ['سجل دين علي حسين 10', { intent: 'debt', cust: 'c4', amount: 10000 }],
  ['علي اخذ 3 على الحساب', { intent: 'sale', cust: 'c3', qty: 3, payMode: 'debt' }],
  ['حسين اله علينا 5', { intent: 'credit', cust: 'c4', amount: 5000 }],
  ['انطيته لعلي 3 قناني', { intent: 'sale', cust: 'c3', qty: 3 }],
  ['كريم انطاني الف ونص', { intent: 'payment', cust: 'c5', amount: 1500 }],
  ['استلمت 40 من المعمل', { intent: 'fac_recv', qty: 40 }],
  ['منو يطلبني', { intent: 'query', query: 'creditors' }],
  ['سامر اخذ 2', { intent: 'sale', newName: 'سامر', qty: 2 }],
  ['سجل على ابو زينب 30 الف', { intent: 'debt', newName: 'ابو زينب', amount: 30000 }],
  ['احمد محمود اخذ اربعطعش قنينه', { intent: 'sale', cust: 'c1', qty: 14 }],
  ['كريم دفع عشره الاف وخمسميه', { intent: 'payment', cust: 'c5', amount: 10500 }],
];

for (const [text, exp] of TABLE) {
  test(text, () => {
    const r = P(text);
    const ctxMsg = JSON.stringify(Object.assign({}, r, { tokens: r.tokens.join(' ') }));
    assert.equal(r.intent, exp.intent, 'intent: ' + ctxMsg);
    if (exp.cust) assert.equal(r.customer && r.customer.id, exp.cust, 'customer: ' + ctxMsg);
    if (exp.cands) assert.deepEqual(r.customer.candidates.map((c) => c.id), exp.cands, 'candidates: ' + ctxMsg);
    if (exp.newName) { assert.equal(r.customer.isNew, true, ctxMsg); assert.equal(r.customer.name, exp.newName, ctxMsg); }
    if (exp.fac) assert.equal(r.factory && r.factory.id, exp.fac, 'factory: ' + ctxMsg);
    ['qty', 'empties', 'amount', 'paid', 'payMode', 'unitPrice', 'target', 'note', 'amountFrom'].forEach((k) => {
      if (exp[k] !== undefined) assert.equal(r[k], exp[k], k + ': ' + ctxMsg);
    });
    if (exp.thousands) assert.deepEqual(r.thousands, exp.thousands);
    if (exp.query) assert.equal(r.query.type, exp.query, 'query: ' + ctxMsg);
    if (exp.what) assert.equal(r.query.what, exp.what);
    if (exp.options) assert.deepEqual(r.options.map((o) => o.intent), exp.options);
  });
}

test('الثقة: كاملة وواضحة ≥ 0.9، وناقصة أقل', () => {
  assert.ok(P('أحمد محمود أخذ مني 3 قناني').confidence >= 0.9);
  assert.ok(P('علي رجع قشرتين').confidence >= 0.9);
  const amb = P('احمد اخذ 2');
  assert.ok(amb.confidence < 0.9);
  assert.deepEqual(amb.missing, ['customer']);
  const noQty = P('علي اخذ');
  assert.ok(noQty.missing.indexOf('qty') >= 0);
  assert.equal(P('').intent, 'unknown');
  assert.equal(P('مرحبا كيف الحال').intent, 'unknown');
});

test('قاعدة الآلاف تتوقف بالإعداد ولا تمس العدد', () => {
  const off = parse('انطاني علي خمسين', Object.assign({}, ctx, { settings: { smallNumbersAreThousands: false } }));
  assert.equal(off.amount, 50);
  assert.equal(P('علي اخذ 3').qty, 3);
  assert.equal(P('حسين دفع 250').amount, 250000);
  assert.equal(P('حسين دفع 1500').amount, 1500);
});

test('الدفع الافتراضي من الإعدادات', () => {
  const r = parse('علي اخذ 2', Object.assign({}, ctx, { settings: { defaultPayMode: 'debt' } }));
  assert.equal(r.payMode, 'debt'); assert.equal(r.payModeDefault, true);
});

test('أمس يغيّر وقت الحركة', () => {
  const r = P('علي اخذ 2 امس');
  assert.equal(r.at, ctx.now - 86400000);
});

test('الأرقام بالكلمات', () => {
  const N = (s) => { const t = tokenize(s); const r = wordsToNumber(t, 0); return r && r.value; };
  const cases = [
    ['خمسة وعشرين ألف', 25000], ['مية وخمسين الف', 150000], ['ربع مليون', 250000], ['نص مليون', 500000],
    ['عشرة آلاف وخمسمية', 10500], ['ألف ونص', 1500], ['25 ألف', 25000], ['25الف', 25000], ['25k', 25000],
    ['2.5 مليون', 2500000], ['الفين', 2000], ['ثلاث', 3], ['ثلطعش', 13], ['ثلاثة عشر', 13], ['احد عشر', 11],
    ['عشرين', 20], ['تلاثين', 30], ['ميتين', 200], ['مئتين', 200], ['ثلاث مية', 300], ['خمسمية', 500], ['مليون', 1000000],
    ['مليون ونص', 1500000], ['اربعين الف', 40000], ['وحده', 1], ['ثنين', 2], ['٢٥', 25], ['٢٥٬٠٠٠', 25000], ['الف', 1000],
    ['سبعطعش', 17], ['تسعين', 90], ['ثمنطعش الف', 18000], ['مليون و200 الف', 1200000],
  ];
  for (const [s, v] of cases) assert.equal(N(s), v, s);
  assert.equal(N('قنينه'), null);
  assert.equal(N('نص'), null, '«نص» وحدها ليست رقمًا (نص دينه)');
});

test('التطبيع وجدول التصحيح', () => {
  assert.deepEqual(tokenize('مطعم الريم شال خمس غناني'), ['مطعم', 'الريم', 'شال', 'خمس', 'قناني']);
  assert.deepEqual(tokenize('أعطيتُ قشرةً'), ['اعطيت', 'قشره']);
  assert.deepEqual(tokenize('سجل على أحمد'), ['سجل', 'ala', 'احمد']);
  assert.deepEqual(tokenize('دفع 25,000 دينار.'), ['دفع', '25000', 'دينار']);
  assert.equal(lev('حسين', 'حسن'), 1);
});

test('المطابقة الضبابية والبادئة', () => {
  const r1 = P('حسن رجع قشرتين'); // حسن ← حسين (Levenshtein 1)
  assert.equal(r1.customer.id, 'c4'); assert.ok(r1.customer.score < 0.9);
  const r2 = P('احمد مح اخذ 2'); // كلمة جزئية؟ لا — ليست آخر كلمة، فيبقى الغموض
  assert.equal(r2.intent, 'sale');
  const r3 = P('اخذ 2 احمد مح'); // آخر كلمة جزئية تكمل الاسم
  assert.equal(r3.customer.id, 'c1');
});

test('الأداء: التحليل أسرع من 5ms مع 3000 زبون', () => {
  const many = [];
  for (let k = 0; k < 3000; k++) many.push({ id: 'z' + k, name: 'زبون ' + k + ' ' + ['احمد', 'علي', 'كريم'][k % 3] });
  const c2 = Object.assign({}, ctx, { customers: many, custIndex: buildIndex(many) });
  parse('احمد اخذ ثلاث قناني ودفع عشرين الف', c2);
  const s = process.hrtime.bigint();
  for (let k = 0; k < 20; k++) parse('احمد اخذ ثلاث قناني ودفع عشرين الف', c2);
  const ms = Number(process.hrtime.bigint() - s) / 1e6 / 20;
  assert.ok(ms < 5, ms.toFixed(2) + 'ms');
});
