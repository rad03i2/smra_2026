// النسخ الاحتياطي (الجزء النقي): تصدير ← استعادة = نفس البيانات، كشف التلف، الضغط، خطة الدمج.
import test from 'node:test';
import assert from 'node:assert/strict';
import { pack, unpack, mergePlan, encode, decode, counts, toB64, fromB64, isGzip } from '../www/js/backup-core.js';

const T = 1765000000000;
const rec = (id, extra) => Object.assign({ id, createdAt: T, updatedAt: T, deleted: false }, extra);
function sample() {
  return {
    app: 'gas-agent', schemaVer: 1, at: T,
    data: {
      regions: [rec('r1', { name: 'الزهراء', order: 1 })],
      customers: [rec('c1', { name: 'أحمد محمود', phone: '07701234567', regionId: 'r1' }), rec('c2', { name: 'قديم', deleted: true })],
      factories: [rec('f1', { name: 'معمل الرشيد' })],
      cylTypes: [rec('t1', { name: 'قنينة منزلية' })],
      prices: [rec('p1', { price: 10000, from: '2026-12-01' })],
      fillPrices: [], orders: [], notes: [],
      movements: [rec('m1', { kind: 'sale', customerId: 'c1', full: 3, empty: 2, unitPrice: 10000, amount: 30000, paid: 20000, at: T, note: 'ملاحظة "مقتبسة" \\ وسطر\nجديد' })],
      log: [rec('l1', { text: 'بيع 3 قناني', at: T })],
      settings: { shopName: 'أبو علي', theme: 'dark' },
    },
  };
}

test('تصدير ← استعادة = البيانات نفسها حرفيًا', async () => {
  const s = sample();
  const text = await pack(s);
  const r = await unpack(text);
  assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.data, s.data);
  assert.equal(r.meta.at, T);
  assert.equal(r.meta.counts.customers, 1); // المحذوف لا يُعد
  assert.equal(r.meta.counts.movements, 1);
});

test('الضغط gzip ذهابًا وإيابًا، وقراءة JSON غير مضغوط أيضًا', async () => {
  const text = await pack(sample());
  const enc = await encode(text);
  assert.equal(enc.gz, true);
  assert.ok(isGzip(enc.bytes));
  assert.ok(enc.bytes.length < text.length);
  assert.equal(await decode(enc.bytes), text);
  assert.equal(await decode(new TextEncoder().encode(text)), text);
  // base64 للجسر الأصلي
  assert.deepEqual(fromB64(toB64(enc.bytes)), enc.bytes);
});

test('كشف التلف: تغيير حرف واحد يرفض الملف', async () => {
  const o = JSON.parse(await pack(sample()));
  o.payload = o.payload.replace('30000', '90000');
  const r = await unpack(JSON.stringify(o));
  assert.equal(r.ok, false);
  assert.match(r.error, /تالف/);
});

test('ملفات غير صالحة برسائل واضحة', async () => {
  assert.equal((await unpack('not json')).ok, false);
  assert.match((await unpack('{"a":1}')).error, /ليس ملف نسخة/);
  const bad = await unpack(JSON.stringify({ app: 'gas-agent', data: { movements: 'x' } }));
  assert.equal(bad.ok, false);
  // لقطة خام من store.snapshot تُقبل
  const raw = await unpack(JSON.stringify(sample()));
  assert.equal(raw.ok, true);
  assert.deepEqual(raw.data.orders, []);
});

test('خطة الدمج: الجديد يُضاف، والأحدث تعديلًا يفوز، والأقدم يُتجاهل', () => {
  const cur = { customers: [rec('c1', { name: 'أحمد', updatedAt: T + 10 }), rec('c3', { name: 'سامر' })], movements: [rec('m1', { amount: 1 })] };
  const inc = {
    customers: [rec('c1', { name: 'أحمد القديم', updatedAt: T + 5 }), rec('c2', { name: 'كريم' })],
    movements: [rec('m1', { amount: 2, updatedAt: T + 99 }), rec('m2', { amount: 3 })],
  };
  const p = mergePlan(cur, inc);
  assert.equal(p.added, 2);
  assert.equal(p.updated, 1);
  const ids = p.changes.map((c) => c.table + ':' + c.rec.id).sort();
  assert.deepEqual(ids, ['customers:c2', 'movements:m1', 'movements:m2']);
  assert.equal(p.changes.find((c) => c.rec.id === 'm1').rec.amount, 2);
});

test('العدّ لكل جدول', () => {
  const c = counts(sample().data);
  assert.equal(c.regions, 1);
  assert.equal(c.fillPrices, 0);
});
