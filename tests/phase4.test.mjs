// المرحلة 4: أنواع القناني، السيارة/المخزن والنقل، السعر/التكلفة لكل نوع، المحلّل بالنوع، xlsx/csv.
import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { compute, priceFor, costFor } from '../www/js/calc.js';
import { parse, buildIndex } from '../www/js/parser.js';
import { crc32, zipStore, colName, buildXlsx, toCsv } from '../www/js/xlsx.js';

const D = (s) => new Date(s + 'T10:00:00').getTime();
let seq = 0;
const mv = (o) => Object.assign({ id: 'm' + (++seq), createdAt: ++seq, at: D('2026-12-10') }, o);
const TYPES = [{ id: 'h', name: 'قنينة منزلية' }, { id: 'i', name: 'صناعية', short: 'صناعي' }];
const base = (moves, s) => ({
  cylTypes: TYPES,
  customers: [{ id: 'c1', name: 'أحمد' }], factories: [{ id: 'f1', name: 'الرشيد' }], orders: [],
  settings: Object.assign({ stockOpening: { full: 20, empty: 10 }, cashOpening: 0, defaultTypeId: 'h' }, s),
  movements: moves,
});

test('الأنواع: الرصيد الافتتاحي للنوع الافتراضي في السيارة، والحركات تُحسب على نوعها', () => {
  const r = compute(base([
    mv({ kind: 'adjust', typeId: 'i', full: 8, empty: 2, loc: 'wh' }),
    mv({ kind: 'sale', typeId: 'i', customerId: 'c1', full: 2, empty: 1, amount: 40000, paid: 40000, loc: 'wh' }),
    mv({ kind: 'sale', customerId: 'c1', full: 3, empty: 3, amount: 30000, paid: 30000 }),
  ]), { now: D('2026-12-15') });
  assert.equal(r.defT, 'h');
  assert.equal(r.types.h.F, 17); assert.equal(r.types.h.car.F, 17); assert.equal(r.types.h.car.E, 13);
  assert.equal(r.types.i.F, 6); assert.equal(r.types.i.wh.F, 6); assert.equal(r.types.i.wh.E, 3); assert.equal(r.types.i.car.F, 0);
  assert.equal(r.F, 23); assert.equal(r.E, 16);
  assert.equal(r.cust.c1.Ht.i, 1); assert.ok(!r.cust.c1.Ht.h);
  assert.equal(r.cust.c1.H, 1);
  assert.equal(r.locs.car.F + r.locs.wh.F, r.F);
  assert.equal(r.locs.car.E + r.locs.wh.E, r.E);
  assert.equal(r.owned, r.expectedOwned); assert.equal(r.issues.length, 0);
});

test('النقل بين السيارة والمخزن: لا يغيّر المجاميع ولا «كل ما أملكه»', () => {
  const before = compute(base([]), { now: D('2026-12-15') });
  const r = compute(base([
    mv({ kind: 'transfer', full: 5, empty: 4, from: 'car', to: 'wh' }),
    mv({ kind: 'transfer', full: 1, empty: 0, from: 'wh' }),
  ]), { now: D('2026-12-15') });
  assert.equal(r.F, before.F); assert.equal(r.E, before.E); assert.equal(r.cash, before.cash);
  assert.equal(r.locs.wh.F, 4); assert.equal(r.locs.wh.E, 4);
  assert.equal(r.locs.car.F, 16); assert.equal(r.locs.car.E, 6);
  assert.equal(r.owned, r.expectedOwned); assert.equal(r.issues.length, 0);
});

test('المعمل: القشر عنده لكل نوع، والاستلام للمخزن', () => {
  const r = compute(base([
    mv({ kind: 'fac_send', factoryId: 'f1', empty: 6 }),
    mv({ kind: 'fac_recv', factoryId: 'f1', full: 6, loc: 'wh', amount: 30000, paid: 0 }),
  ]), { now: D('2026-12-15') });
  assert.equal(r.fac.f1.AF, 0); assert.ok(!r.fac.f1.AFt.h);
  assert.equal(r.types.h.car.E, 4); assert.equal(r.types.h.wh.F, 6); assert.equal(r.types.h.car.F, 20);
  assert.equal(r.fac.f1.FB, 30000);
});

test('السعر لكل نوع: فترة النوع أولًا، والسعر الخاص للنوع الافتراضي فقط', () => {
  const prices = [
    { id: 'p1', from: '2026-12-01', price: 10000 },
    { id: 'p2', from: '2026-12-01', price: 25000, typeId: 'i' },
  ];
  const cust = { id: 'c1', specialPrice: 9000 };
  assert.equal(priceFor(prices, { day: '2026-12-10', typeId: 'i', defT: 'h' }).price, 25000);
  assert.equal(priceFor(prices, { day: '2026-12-10', typeId: 'h', defT: 'h' }).price, 10000);
  assert.equal(priceFor(prices, { customer: cust, day: '2026-12-10', typeId: 'h', defT: 'h' }).price, 9000);
  assert.equal(priceFor(prices, { customer: cust, day: '2026-12-10', typeId: 'i', defT: 'h' }).price, 25000);
});

test('تكلفة التعبئة لكل نوع: نوع بلا سعر تعبئة = null (اسأل لا صفر)', () => {
  const fill = [{ id: 'q1', from: '2026-12-01', price: 5000 }, { id: 'q2', from: '2026-12-01', price: 12000, typeId: 'i' }];
  assert.equal(costFor(fill, { day: '2026-12-10', typeId: 'i', defT: 'h' }), 12000);
  assert.equal(costFor(fill, { day: '2026-12-10', typeId: 'h', defT: 'h' }), 5000);
  assert.equal(costFor([fill[1]], { day: '2026-12-10', typeId: 'x', defT: 'h' }), null);
});

test('المحلّل: اسم النوع في الجملة يحدّد typeId (مفرد وجمع)', () => {
  const customers = [{ id: 'c1', name: 'أحمد محمود' }];
  const ctx = {
    customers, factories: [], types: TYPES,
    custIndex: buildIndex(customers), facIndex: buildIndex([], true),
    settings: { smallNumbersAreThousands: true, defaultPayMode: 'full' },
    now: D('2026-12-15'), balanceOf: () => 0,
  };
  const a = parse('أحمد أخذ 2 صناعية ودفع 20', ctx);
  assert.equal(a.typeId, 'i'); assert.equal(a.customer.id, 'c1'); assert.equal(a.qty, 2); assert.equal(a.paid, 20000);
  assert.equal(parse('احمد اخذ 3 صناعيات', ctx).typeId, 'i');
  assert.ok(!parse('احمد اخذ 3 قناني', ctx).typeId);
  // نوع واحد فقط ← لا يُحدَّد typeId
  assert.ok(!parse('احمد اخذ 2 صناعية', Object.assign({}, ctx, { types: [TYPES[0]] })).typeId);
});

test('crc32 يطابق zlib، وzip بلا ضغط يُقرأ رأسه صحيحًا', () => {
  const b = new TextEncoder().encode('وكيل الغاز 123');
  if (zlib.crc32) assert.equal(crc32(b), zlib.crc32(b));
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xCBF43926);
  const z = zipStore([{ name: 'a.txt', data: b }]);
  const u = z instanceof Uint8Array ? z : new Uint8Array(z);
  assert.equal(u[0], 0x50); assert.equal(u[1], 0x4b); assert.equal(u[2], 3); assert.equal(u[3], 4);
  const dv = new DataView(u.buffer, u.byteOffset);
  assert.equal(dv.getUint32(u.length - 22, true), 0x06054b50); // نهاية الدليل المركزي
  assert.equal(dv.getUint16(u.length - 22 + 10, true), 1);
});

test('xlsx: أسماء الأعمدة، والكتاب فيه الأوراق واتجاه RTL', () => {
  assert.equal(colName(0), 'A'); assert.equal(colName(25), 'Z'); assert.equal(colName(26), 'AA'); assert.equal(colName(701), 'ZZ');
  const out = buildXlsx([{ name: 'الزبائن', rows: [['الاسم', 'الدين'], ['أحمد & <علي>', 15000]] }]);
  const u = out instanceof Uint8Array ? out : new Uint8Array(out);
  const txt = new TextDecoder().decode(u);
  assert.ok(txt.indexOf('xl/worksheets/sheet1.xml') > 0);
  assert.ok(txt.indexOf('rightToLeft="1"') > 0);
  assert.ok(txt.indexOf('أحمد &amp; &lt;علي&gt;') > 0);
  assert.ok(txt.indexOf('<v>15000</v>') > 0);
});

test('CSV: BOM لـExcel وتهريب الفواصل والاقتباس', () => {
  const c = toCsv([['الاسم', 'ملاحظة'], ['أحمد', 'قال "نعم", ثم ذهب'], ['علي', 5]]);
  assert.equal(c.charCodeAt(0), 0xFEFF);
  assert.ok(c.indexOf('"قال ""نعم"", ثم ذهب"') > 0);
  assert.ok(c.indexOf('علي,5') > 0);
});
