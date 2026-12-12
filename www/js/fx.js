// الأصوات والاهتزاز (القسم 14).
// المرحلة 0: الاهتزاز فقط. الأصوات (ملفات WAV حقيقية محمّلة مسبقًا عبر AudioContext) تأتي في المرحلة 1
// بالواجهة نفسها: sfx.play('sale') — لا توليد بالـoscillator أبدًا.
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

let hushed = false;
export const sfx = {
  enabled: true,
  // يكتم اللمسة التالية (بعد ضغط مطوّل اكتمل) — درس المولدة
  hush() { hushed = true; setTimeout(() => { hushed = false; }, 400); },
  play(name) {
    if (hushed && name === 'tap') return;
    // المرحلة 1: تشغيل AudioBuffer مفكوك مسبقًا
  },
};
