import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voiceHints, cleanTranscript } from '../www/js/voice-model.js';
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

test('تلميحات التعرف لا تضم هواتف أو أرقام أو أكثر من خمسة أسماء', () => {
  const ids = Array.from({ length: 7 }, () => ({ name: 'علي 123 ٤٥٦', phone: '07000000' }));
  assert.equal(voiceHints(ids), 'علي، علي، علي، علي، علي');
});

test('التحليل المحلي يحتفظ بجلسة واحدة ويتجاهل ردود تسجيل ملغى', async () => {
  const f = {}, requests = [], out = [];
  const Voice = {
    addListener(k, cb) { f[k] = cb; },
    async start(opts) { requests.push(opts); },
    async stop() {}, async cancel() {}, async prepare() {},
  };
  globalThis.window = { Capacitor: { Plugins: { Voice }, isNativePlatform: () => true } };
  const V = await import('../www/js/voice.js');
  const h = { hold: true, hints: voiceHints(customers), onFinal: (t) => out.push(t), onState: (s) => out.push(s) };
  await V.prepare();
  await V.start(h);
  V.cancel();
  await V.start(h);
  const id = requests[1].id;
  assert.notEqual(id, requests[0].id);
  assert.deepEqual(requests[1], { id, hold: true, hints: customers[0].name });
  f.final({ id: requests[0].id, text: 'قديم' });
  f.state({ id: requests[0].id, state: 'end' });
  assert.ok(V.listening());
  await V.stop();
  f.state({ id, state: 'processing' });
  f.final({ id, text: 'رضوان أخذ 3' });
  f.state({ id, state: 'end' });
  assert.deepEqual(out, ['processing', 'رضوان أخذ 3', 'end']);
  assert.equal(V.listening(), false);
});
