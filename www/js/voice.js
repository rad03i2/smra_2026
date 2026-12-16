// الإدخال الصوتي (القسم 9.9): أصليًا Capacitor.Plugins.Voice (SpeechRecognizer: ar-IQ ثم ar-SA)، وفي المتصفح webkitSpeechRecognition إن وُجد.
// start({ onPartial, onFinal, onLevel, onState, onError, onEnd }) ← Promise. stop() ينهي ويُرجع النتيجة. cancel() يلغي.
const Cap = window.Capacitor || null;
const P = (Cap && Cap.Plugins) || {};
const nativeV = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform() && P.Voice);
const webSR = () => window.SpeechRecognition || window.webkitSpeechRecognition || null;

let active = null; // { h, subs[], web }

export function supported() {
  return nativeV || !!webSR();
}
export function listening() { return !!active; }

function finish() {
  const a = active;
  active = null;
  if (!a) return;
  (a.subs || []).forEach((s) => { try { s.remove(); } catch (e) { /* لا شيء */ } });
  if (a.h.onEnd) a.h.onEnd();
}

export async function start(h) {
  h = h || {};
  if (active) cancel();
  if (nativeV) {
    const a = { h, subs: [] };
    active = a;
    const on = async (ev, fn) => { a.subs.push(await P.Voice.addListener(ev, fn)); };
    await on('partial', (e) => { if (active === a && h.onPartial) h.onPartial(e.text || ''); });
    await on('final', (e) => { if (active === a && h.onFinal) h.onFinal(e.text || '', e.alts || []); });
    await on('level', (e) => { if (active === a && h.onLevel) h.onLevel(Math.max(0, Math.min(1, ((e.rms || 0) + 2) / 12))); });
    await on('state', (e) => {
      if (active !== a) return;
      if (h.onState) h.onState(e.state);
      if (e.state === 'end') finish();
    });
    await on('error', (e) => { if (active === a && h.onError) h.onError(e.message || 'خطأ', e.code); });
    try {
      await P.Voice.start({ lang: 'ar-IQ' });
    } catch (e) {
      finish();
      throw e;
    }
    return;
  }
  const WebSR = webSR();
  if (!WebSR) throw Object.assign(new Error('الإدخال الصوتي غير متوفر هنا'), { code: 'UNAVAILABLE' });
  const r = new WebSR();
  r.lang = 'ar-IQ';
  r.interimResults = true;
  r.maxAlternatives = 3;
  r.continuous = false;
  const a = { h, web: r, subs: [] };
  active = a;
  r.onresult = (e) => {
    let txt = '', fin = false;
    for (let i = 0; i < e.results.length; i++) { txt += e.results[i][0].transcript; if (e.results[i].isFinal) fin = true; }
    if (fin) { if (h.onFinal) h.onFinal(txt, []); } else if (h.onPartial) h.onPartial(txt);
  };
  r.onerror = (e) => { if (h.onError) h.onError(e.error === 'not-allowed' ? 'لم يُسمح باستعمال الميكروفون' : 'تعذّر التعرف على الكلام', e.error); };
  r.onstart = () => { if (h.onState) h.onState('ready'); };
  r.onend = () => { if (active === a) finish(); };
  r.start();
}

export function stop() {
  if (!active) return Promise.resolve();
  if (active.web) { active.web.stop(); return Promise.resolve(); }
  return P.Voice.stop().catch(() => {});
}
export function cancel() {
  const a = active;
  if (!a) return;
  if (a.web) { try { a.web.abort(); } catch (e) { /* لا شيء */ } }
  else P.Voice.cancel().catch(() => {});
  a.h = {};
  finish();
}
