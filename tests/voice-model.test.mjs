import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanTranscript } from '../www/js/voice-model.js';
import { parse } from '../www/js/parser.js';

const customers = [{ id: 'r', name: 'رضوان عبد الهادي' }];

test('أمر الدين باللهجة العراقية مع آلاف ومبالغ مكتوبة واسم مركب', () => {
  for (const phrase of ['سجل 3000 على رضوان عبد الهادي', 'سجّل ثلاث تلاف على رضوان عبدالهادي.',
    'سجّل ٣٬٠٠٠ على رضوان عبد الهادي', 'سجّل ثلاثة آلاف على رضوان عبد الهادي']) {
    const r = parse(cleanTranscript(phrase), { customers });
    assert.deepEqual([r.intent, r.amount, r.customer.id], ['debt', 3000, 'r'], phrase);
  }
});

test('قناني وقشر بالحرف العراقي', () => {
  const r = parse(cleanTranscript('رضوان أخذ ثلاث گناني!'), { customers });
  assert.deepEqual([r.intent, r.qty, r.customer.id], ['sale', 3, 'r']);
  const e = parse(cleanTranscript('رضوان رجّع گشرتين'), { customers });
  assert.equal(e.intent, 'empty_return');
  assert.equal(e.customer.id, 'r');
});

test('لا يستدعي تجهيز الواجهة خدمة الميكروفون أو يطلب تنزيلًا', async () => {
  const calls = [];
  const Voice = {
    addListener(k, cb) { calls.push(k); },
    prepare() { calls.push('prepare'); },
    start() { calls.push('start'); },
  };
  globalThis.window = { Capacitor: { Plugins: { Voice }, isNativePlatform: () => true } };
  const V = await import('../www/js/voice.js?boot');
  await V.prepare();
  await V.prepare();
  assert.deepEqual(calls, ['partial', 'final', 'level', 'state', 'error']);
  assert.equal(V.listening(), false);
});

test('التعرّف من الهاتف يتجاهل التسجيل الملغى ويرسل معرّف الجلسة فقط', async () => {
  const f = {}, requests = [], out = [];
  const Voice = {
    addListener(k, cb) { f[k] = cb; },
    async start(opts) { requests.push(opts); },
    async stop() {}, async cancel() {}, async prepare() {},
  };
  globalThis.window = { Capacitor: { Plugins: { Voice }, isNativePlatform: () => true } };
  const V = await import('../www/js/voice.js');
  const h = { onPartial: (t) => out.push(t), onFinal: (t) => out.push(t), onState: (s) => out.push(s) };
  await V.prepare();
  await V.start(h);
  V.cancel();
  await V.start(h);
  const id = requests[1].id;
  assert.notEqual(id, requests[0].id);
  assert.deepEqual(requests[1], { id });
  f.final({ id: requests[0].id, text: 'قديم' });
  f.state({ id: requests[0].id, state: 'end' });
  assert.ok(V.listening());
  f.partial({ id, text: 'رضوان' });
  await V.stop();
  f.state({ id, state: 'processing' });
  f.final({ id, text: 'رضوان أخذ 3' });
  f.state({ id, state: 'end' });
  assert.deepEqual(out, ['رضوان', 'processing', 'رضوان أخذ 3', 'end']);
  assert.equal(V.listening(), false);
});

test('رفض الإذن أو تعذّر تشغيل خدمة الهاتف لا يترك زر التسجيل عالقًا', async () => {
  let count = 0;
  const Voice = {
    addListener() {},
    async start() { if (!count++) throw Object.assign(new Error('permission'), { code: 'DENIED' }); },
    async cancel() {},
  };
  globalThis.window = { Capacitor: { Plugins: { Voice }, isNativePlatform: () => true } };
  const V = await import('../www/js/voice.js?denied');
  await assert.rejects(V.start(), { code: 'DENIED' });
  assert.equal(V.listening(), false);
  await V.start();
  assert.equal(V.listening(), true);
  V.cancel();
  assert.equal(V.listening(), false);
});
