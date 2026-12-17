// في Android يلتقط الميكروفون محليًا ويحلّل Whisper التسجيل بعد الإيقاف. المتصفح يستخدم Web Speech.
const Cap = window.Capacitor || null;
const P = (Cap && Cap.Plugins) || {};
const nativeV = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform() && P.Voice);
const webSR = () => window.SpeechRecognition || window.webkitSpeechRecognition || null;

let active = null; // { h, web? }
let wired = null;
let seq = 0;

export function supported() {
  return nativeV || !!webSR();
}
export const isNative = () => nativeV;
export function listening() { return !!active; }

function finish() {
  const a = active;
  active = null;
  if (a) clearTimeout(a.stopTimer);
  if (a && a.h.onEnd) a.h.onEnd();
}

// المستمعون الأصليون مرة واحدة لكل التطبيق؛ يوزّعون الأحداث على الجلسة الحالية
function wire() {
  if (wired || !nativeV) return wired || Promise.resolve();
  const on = (ev, fn) => P.Voice.addListener(ev, (e) => {
    if (active && e.id === active.id) fn(e);
  });
  wired = Promise.all([
    on('partial', (e) => { if (active && active.h.onPartial) active.h.onPartial(e.text || ''); }),
    on('final', (e) => { if (active && active.h.onFinal) active.h.onFinal(e.text || '', e.alts || []); }),
    on('level', (e) => { if (active && active.h.onLevel) active.h.onLevel(Math.max(0, Math.min(1, ((e.rms || 0) + 2) / 12))); }),
    on('state', (e) => {
      if (!active) return;
      if (e.state === 'processing') watchEnd(active);
      if (active.h.onState) active.h.onState(e.state);
      if (e.state === 'end') finish();
    }),
    on('error', (e) => { if (active && active.h.onError) active.h.onError(e.message || 'خطأ', e.code); }),
  ]).catch(() => {});
  return wired;
}

/** يجهّز المستمعين والمعرّف مسبقًا (عند الإقلاع وفتح «سجّل») حتى يبدأ الاستماع لحظة الضغط */
export function prepare() {
  if (!nativeV) return Promise.resolve();
  return wire().then(() => (P.Voice.prepare ? P.Voice.prepare() : null)).catch(() => {});
}

export function start(h) {
  h = h || {};
  if (active) cancel();
  if (nativeV) {
    const a = { h, id: String(++seq) };
    active = a;
    if (!wired) wire();
    // لا await قبل البدء: الطلب يُرسل فورًا
    return P.Voice.start({ id: a.id, hints: h.hints || '', hold: !!h.hold }).catch((e) => {
      if (active !== a) return;
      clearTimeout(a.stopTimer);
      active = null;
      throw e;
    });
  }
  const WebSR = webSR();
  if (!WebSR) return Promise.reject(Object.assign(new Error('الإدخال الصوتي غير متوفر هنا'), { code: 'UNAVAILABLE' }));
  const r = new WebSR();
  r.lang = 'ar-IQ';
  r.interimResults = true;
  r.maxAlternatives = 3;
  r.continuous = false;
  const a = { h, web: r, last: '' };
  active = a;
  r.onresult = (e) => {
    if (active !== a) return;
    let txt = '', fin = false;
    for (let i = 0; i < e.results.length; i++) { txt += e.results[i][0].transcript; if (e.results[i].isFinal) fin = true; }
    if (txt) a.last = txt;
    if (fin) { if (h.onFinal) h.onFinal(txt || a.last, []); } else if (h.onPartial) h.onPartial(txt);
  };
  r.onerror = (e) => {
    if (active !== a) return;
    if ((e.error === 'no-speech' || e.error === 'aborted') && a.last) return;
    if (h.onError) h.onError(e.error === 'not-allowed' ? 'لم يُسمح باستعمال الميكروفون' : 'تعذّر التعرف على الكلام', e.error);
  };
  r.onstart = () => { if (h.onState) h.onState('ready'); };
  r.onend = () => { if (active === a) finish(); };
  try { r.start(); } catch (e) { active = null; return Promise.reject(e); }
  return Promise.resolve();
}

function watchEnd(a) {
  clearTimeout(a.stopTimer);
  a.stopTimer = setTimeout(() => {
    if (active !== a) return;
    cancel();
    if (!a.web && a.h.onError) a.h.onError('طال تحليل الصوت. جرّب جملة أقصر.');
    if (a.h.onEnd) a.h.onEnd();
  }, a.web ? 5000 : 90000);
}
export function stop() {
  const a = active;
  if (!a || a.stopTimer) return Promise.resolve();
  watchEnd(a);
  if (a.web) {
    try { a.web.stop(); } catch (e) { finish(); }
    return Promise.resolve();
  }
  return P.Voice.stop().catch(() => { if (active === a) finish(); });
}
export function cancel() {
  const a = active;
  if (!a) return;
  active = null;
  clearTimeout(a.stopTimer);
  if (a.web) { try { a.web.abort(); } catch (e) { /* لا شيء */ } }
  else P.Voice.cancel().catch(() => {});
}
