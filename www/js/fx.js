// الأصوات والاهتزاز (القسم 14).
// ملفات WAV حقيقية من مستودع صاحب التطبيق (www/sounds/LICENSES.md) تُفكّ مسبقًا بـ AudioContext بعد أول تفاعل،
// وتُشغَّل بـ AudioBufferSourceNode + GainNode. لا توليد بالـoscillator أبدًا.
import { getSettings } from './store.js';

const PATTERNS = { tick: 8, light: 12, medium: 24, success: [14, 40, 14], error: [30, 60, 30] };

export function haptic(kind) {
  const s = getSettings();
  if (s && s.haptics === false) return;
  const p = PATTERNS[kind] || PATTERNS.light;
  try {
    if (navigator.vibrate) navigator.vibrate(p);
  } catch (e) { /* غير مدعوم */ }
}

export const SOUNDS = ['tap', 'success', 'error', 'person', 'notify'];
// الأسماء القديمة ← الأصوات الخمسة (null = بلا صوت، مثل المايك: الاستجابة لحظية والهاتف نفسه ينبّه)
const ALIAS = { sale: 'success', cash: 'success', debt: 'success', empty: 'success', factory: 'success', undo: 'tap', alert: 'error', mic_on: null, mic_off: null };
// مستوى نسبي لكل صوت حتى لا يطغى صوت على آخر
const LEVEL = { tap: 0.6, success: 0.9, error: 0.8, person: 0.9, notify: 0.9 };

let actx = null;
let master = null;
const buffers = {};
let loading = null;
let hushed = false;
let lastPlay = {};

function ctxCtor() { return window.AudioContext || window.webkitAudioContext || null; }

function ensureCtx() {
  if (actx) return actx;
  const C = ctxCtor();
  if (!C) return null;
  try {
    actx = new C();
    master = actx.createGain();
    master.connect(actx.destination);
    applyVolume();
  } catch (e) { actx = null; }
  return actx;
}

function applyVolume() {
  if (!master) return;
  const s = getSettings() || {};
  const v = typeof s.volume === 'number' ? s.volume : 1;
  master.gain.value = Math.max(0, Math.min(1, v));
}

function decode(ab) {
  return new Promise((res, rej) => {
    // الشكل القديم بالـcallback يعمل في WebView القديم أيضًا
    const p = actx.decodeAudioData(ab, res, rej);
    if (p && p.then) p.then(res, rej);
  });
}

function preload() {
  if (loading) return loading;
  if (!ensureCtx()) return Promise.resolve();
  loading = Promise.all(SOUNDS.map((n) =>
    fetch('sounds/' + n + '.wav')
      .then((r) => { if (!r.ok) throw new Error(r.status); return r.arrayBuffer(); })
      .then(decode)
      .then((b) => { buffers[n] = b; })
      .catch(() => { /* صوت ناقص لا يوقف التطبيق */ })
  ));
  return loading;
}

function unlock() {
  if (!ensureCtx()) return;
  if (actx.state === 'suspended') actx.resume().catch(() => {});
  preload();
}

export function initFx() {
  // بعد أول تفاعل فقط (سياسة التشغيل التلقائي)
  const once = () => {
    unlock();
    document.removeEventListener('pointerdown', once, true);
    document.removeEventListener('keydown', once, true);
  };
  document.addEventListener('pointerdown', once, true);
  document.addEventListener('keydown', once, true);
  // أندرويد يعلّق الـAudioContext في الخلفية
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && actx && actx.state !== 'running') actx.resume().catch(() => {});
  });
}

function play(name, force) {
  if (Object.prototype.hasOwnProperty.call(ALIAS, name)) name = ALIAS[name];
  if (!name) return false;
  const s = getSettings() || {};
  if (!force && s.sounds === false) return false;
  if (hushed && name === 'tap') return false;
  if (!ensureCtx()) return false;
  if (actx.state === 'suspended') actx.resume().catch(() => {});
  const buf = buffers[name];
  if (!buf) { preload(); return false; }
  // منع التكرار المزعج لنفس الصوت خلال 40ms
  const t = Date.now();
  if (lastPlay[name] && t - lastPlay[name] < 40) return false;
  lastPlay[name] = t;
  try {
    applyVolume();
    const src = actx.createBufferSource();
    src.buffer = buf;
    const g = actx.createGain();
    g.gain.value = LEVEL[name] || 0.7;
    src.connect(g);
    g.connect(master);
    src.start(0);
    return true;
  } catch (e) { return false; }
}

// صوت نقر موحّد لكل عنصر تفاعلي (كما في تطبيق المولدة)
const TAPPABLE = 'button, [data-href], [data-act], .tab, .chip, .seg button, [data-tid], [data-loc]';
let lastTap = 0;
export function wireTapSounds() {
  document.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest(TAPPABLE);
    if (!t || t.disabled || t.hasAttribute('data-silent')) return;
    const n = Date.now();
    if (n - lastTap < 45) return;
    lastTap = n;
    play('tap', false);
  }, true);
}

export const sfx = {
  get enabled() { const s = getSettings() || {}; return s.sounds !== false; },
  // يكتم اللمسة التالية (بعد ضغط مطوّل اكتمل) — درس المولدة
  hush() { hushed = true; setTimeout(() => { hushed = false; }, 400); },
  play(name) { return play(name, false); },
  preview(name) { unlock(); return preload().then(() => play(name, true)); },
  preload() { unlock(); return preload(); },
  get ready() { return Object.keys(buffers).length; },
  setVolume: applyVolume,
};

// صوت + اهتزاز مناسب لكل نوع حركة بعد التسجيل
const KIND_FX = { damage: 'error' };
// person = أُضيف زبون/معمل جديد مع الحركة
export function fxFor(kind, person) {
  play(person ? 'person' : (KIND_FX[kind] || 'success'), false);
  haptic('medium');
}
