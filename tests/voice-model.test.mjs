// خدمة أندرويد قد لا ترسل أي حدث أو قد تنهي التنزيل قبل رجوع الاستدعاء.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createVoiceModel } from '../www/js/voice-model.js';

const available = { state: 'downloadable', model: 'ar-IQ', onDevice: false };
const flush = () => new Promise((resolve) => setImmediate(resolve));

async function setup(t, initial = available) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const calls = [];
  const voice = {
    result: initial,
    checks: 0,
    async langStatus() { this.checks++; return this.result; },
    onDownload(fn) { this.emit = fn; },
    async downloadLang(...args) { calls.push(args); return { started: true }; },
  };
  const ui = createVoiceModel(voice, () => {});
  ui.show(true);
  await flush();
  return { ui, voice, calls, state: ui.state };
}

test('بلا نسب تقدّم: طلب واحد على الخدمة الصحيحة وفحص حتى التثبيت', async (t) => {
  const { ui, voice, calls, state } = await setup(t);
  await Promise.all([ui.download(), ui.download()]);
  assert.deepEqual(calls, [['ar-IQ', false]]);
  voice.emit({ state: 'progress', progress: 0 });
  assert.equal(state.download.state, 'waiting');
  assert.equal(state.download.progress, undefined);
  voice.result = { state: 'installed', lang: 'ar-IQ' };
  t.mock.timers.tick(3000);
  await flush();
  assert.equal(state.info.state, 'installed');
  assert.equal(state.download, null);
  t.mock.timers.tick(30000);
  assert.equal(voice.checks, 2);
});

test('تقدّم فوري قبل ردّ أندرويد لا يُستبدل بصفر ولا يرجع للخلف', async (t) => {
  const { ui, voice, state } = await setup(t);
  voice.downloadLang = async () => {
    voice.emit({ state: 'progress', progress: 46 });
    return { started: true };
  };
  await ui.download();
  voice.emit({ state: 'progress', progress: 12 });
  assert.equal(state.download.progress, 46);
  voice.emit({ state: 'progress', progress: 100 });
  assert.notEqual(state.info.state, 'installed');
  voice.emit({ state: 'done' });
  assert.equal(state.info.lang, 'ar-IQ');
  assert.equal(state.info.offline, true);
});

test('نجاح سريع لا يطغى عليه فحص متأخّر', async (t) => {
  const { ui, voice, state } = await setup(t);
  await ui.download();
  const before = ui.refresh();
  voice.emit({ state: 'done' });
  await before;
  assert.equal(state.info.state, 'installed');
  assert.equal(state.download, null);
});

test('التنزيل المجدول: إيقاف الفحص عند المغادرة واستئنافه عند العودة', async (t) => {
  const { ui, voice, state } = await setup(t, { state: 'pending', model: 'ar-SA', onDevice: true });
  assert.equal(state.download.state, 'scheduled');
  ui.show(false);
  t.mock.timers.tick(90000);
  assert.equal(voice.checks, 1);
  voice.result = { state: 'installed', lang: 'ar-SA' };
  ui.show(true);
  await flush();
  assert.equal(state.info.state, 'installed');
  assert.equal(state.download, null);
});

test('توقّف التقدّم والخطأ يسمحان بإعادة المحاولة، وإعادة الفحص تزيل الخطأ بعد التثبيت', async (t) => {
  const { ui, voice, calls, state } = await setup(t);
  await ui.download();
  voice.emit({ state: 'scheduled' });
  t.mock.timers.tick(45000);
  await flush();
  assert.equal(state.download.slow, true);
  await ui.download();
  voice.emit({ state: 'error', code: 2 });
  assert.equal(state.download.code, 2);
  await ui.download();
  assert.equal(calls.length, 3);
  assert.equal(state.download.state, 'waiting');
  voice.result = { state: 'installed', lang: 'ar-IQ' };
  await ui.refresh();
  assert.equal(state.download, null);
});

test('فتح الإعدادات بدل بدء التنزيل لا يترك مؤشر انتظار', async (t) => {
  const { ui, voice, state } = await setup(t);
  voice.downloadLang = async () => ({ started: false, via: 'settings' });
  await ui.download();
  assert.equal(state.download, null);
  t.mock.timers.tick(30000);
  assert.equal(voice.checks, 1);
});
