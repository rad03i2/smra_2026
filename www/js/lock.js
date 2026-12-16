// قفل التطبيق وإخفاء المبالغ (القسم 18.3).
// الوضع «device»: بصمة/نمط/رمز الهاتف عبر BiometricPrompt (Droid.auth). الوضع «pin»: رمز خاص 4–6 أرقام (SHA-256 بملح).
// يُقفل عند الإقلاع (صنف html.locked من سكربت <head> قبل أي رسم) وبعد مهلة من الخروج (فورًا/دقيقة/5 دقائق).
import * as store from './store.js';
import { icon, toast, openSheet } from './ui.js';
import { haptic, sfx } from './fx.js';
import { hashPin, newSalt, validPin, onWrong, waitLeft, shouldLock } from './lock-core.js';

const Cap = window.Capacitor || null;
const P = (Cap && Cap.Plugins) || {};
const native = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform() && P.Droid);
const html = document.documentElement;
const FAIL_KEY = 'gas.lockFail';

const st = { hiddenAt: 0, pin: '', busy: false, deviceOk: null };

function failState() { try { return JSON.parse(localStorage.getItem(FAIL_KEY) || '{}') || {}; } catch (e) { return {}; } }
function setFail(o) { try { localStorage.setItem(FAIL_KEY, JSON.stringify(o)); } catch (e) { /* لا شيء */ } }

export const isLocked = () => html.classList.contains('locked');

/** هل يدعم الهاتف القفل بالبصمة/رمز الهاتف؟ */
export async function deviceAvailable() {
  if (!native || !P.Droid.authAvailable) return { available: false, biometric: false };
  try { return await P.Droid.authAvailable(); } catch (e) { return { available: false, biometric: false }; }
}
export async function deviceAuth(title) {
  if (!native || !P.Droid.auth) return { ok: false };
  try { return await P.Droid.auth({ title: title || 'فتح وكيل الغاز' }); } catch (e) { return { ok: false, message: e.message }; }
}

function box() { return document.getElementById('lock'); }

function paint() {
  const s = store.getSettings();
  const el = box();
  if (!el) return;
  const pinMode = s.lockMode === 'pin' && s.lockHash;
  const wait = waitLeft(failState(), Date.now());
  const len = s.lockLen || 4;
  let h = `<div class="lk-box"><span class="lk-ic">${icon('lock')}</span><h2>${esc(s.shopName || 'وكيل الغاز')}</h2>`;
  if (pinMode) {
    h += '<p class="lk-sub">أدخل الرمز</p>' +
      `<div class="pin-dots" data-dots>${Array.from({ length: len }, (_, i) => `<i class="${i < st.pin.length ? 'on' : ''}"></i>`).join('')}</div>` +
      `<p class="lk-msg" data-msg>${wait ? `محاولات كثيرة — انتظر ${wait} ثانية` : ''}</p>` +
      '<div class="pin-pad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-k="${n}">${n}</button>`).join('') +
      (st.deviceOk ? `<button type="button" data-dev aria-label="البصمة">${icon('fingerprint')}</button>` : '<span></span>') +
      '<button type="button" data-k="0">0</button>' +
      `<button type="button" data-k="del" aria-label="مسح">${icon('backspace')}</button></div>`;
  } else {
    h += '<p class="lk-sub">مقفل</p>' +
      `<button type="button" class="btn primary big lk-open" data-dev>${icon('fingerprint')}افتح بالبصمة أو رمز الهاتف</button>`;
  }
  el.innerHTML = h + '</div>';
}
function esc(t) { return String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

export function lockNow() {
  const s = store.getSettings();
  if (!s.lock) return;
  st.pin = '';
  html.classList.add('locked');
  paint();
  if (s.lockMode !== 'pin') setTimeout(tryDevice, 350);
}

function unlockUi() {
  html.classList.remove('locked');
  setFail({});
  st.pin = '';
  const el = box();
  if (el) el.innerHTML = '';
  haptic('success');
}

async function tryDevice() {
  if (st.busy || !isLocked()) return;
  st.busy = true;
  const r = await deviceAuth();
  st.busy = false;
  if (r.ok) unlockUi();
  else if (!native) toast('القفل بالبصمة يعمل داخل التطبيق على الهاتف', { kind: 'err' });
}

async function pressKey(k) {
  const s = store.getSettings();
  if (waitLeft(failState(), Date.now())) { paint(); return; }
  haptic('light');
  if (k === 'del') st.pin = st.pin.slice(0, -1);
  else if (st.pin.length < 6) st.pin += k;
  paint();
  const len = s.lockLen || 4;
  if (st.pin.length < len) return;
  const h = await hashPin(st.pin, s.lockSalt || '');
  if (h === s.lockHash) { unlockUi(); return; }
  const f = onWrong(failState(), Date.now());
  setFail(f);
  st.pin = '';
  sfx.play('error'); haptic('error');
  paint();
  const m = document.querySelector('#lock [data-msg]');
  if (m && !f.until) m.textContent = `رمز خاطئ — بقيت ${5 - f.n} محاولات`;
  const d = document.querySelector('#lock [data-dots]');
  if (d) { d.classList.remove('shake'); void d.offsetWidth; d.classList.add('shake'); }
  if (f.until) setTimeout(paint, 30500);
}

/** إعداد الحماية: الخصوصية في قائمة التطبيقات الأخيرة */
export function applyPrivacy() {
  const s = store.getSettings();
  if (native && P.Droid.privacy) P.Droid.privacy({ on: !!s.lock }).catch(() => {});
}
export function applyHide() {
  html.classList.toggle('hide-amt', !!store.getSettings().hideAmounts);
}

export function initLock(ctx) {
  const el = box();
  if (el) {
    el.addEventListener('click', (e) => {
      const t = e.target.closest('[data-k],[data-dev]');
      if (!t) return;
      if (t.hasAttribute('data-dev')) tryDevice();
      else pressKey(t.getAttribute('data-k'));
    });
  }
  document.addEventListener('keydown', (e) => {
    if (!isLocked() || store.getSettings().lockMode !== 'pin') return;
    if (/^\d$/.test(e.key)) pressKey(e.key);
    else if (e.key === 'Backspace') pressKey('del');
  });
  const s = store.getSettings();
  if (s.lock) {
    if (s.lockMode === 'pin') deviceAvailable().then((d) => { st.deviceOk = d.available; if (isLocked()) paint(); });
    lockNow();
  } else html.classList.remove('locked');
  applyPrivacy();
  applyHide();
  const hide = () => {
    st.hiddenAt = Date.now();
    const x = store.getSettings();
    if (x.lock && !(x.lockAfter > 0)) lockNow(); // فورًا: الغطاء قبل لقطة قائمة التطبيقات الأخيرة
  };
  const show = () => {
    if (shouldLock(store.getSettings(), st.hiddenAt, Date.now())) lockNow();
    st.hiddenAt = 0;
  };
  if (P.App && native) {
    P.App.addListener('pause', hide);
    P.App.addListener('resume', show);
  } else {
    document.addEventListener('visibilitychange', () => { if (document.hidden) hide(); else show(); });
  }
  ctx.lock = { lockNow, isLocked };
}

/* ---------------- الإعداد ---------------- */
/** شيت تعيين الرمز الخاص (مرتين) ← true عند النجاح */
export function pinSetup() {
  return new Promise((resolve) => {
    const s0 = { step: 0, first: '', pin: '' };
    let done = false;
    const sheet = openSheet({
      title: 'الرمز الخاص',
      body: '<p class="muted" data-t style="text-align:center">اختر رمزًا من 4 إلى 6 أرقام</p>' +
        '<div class="pin-dots set" data-dots></div>' +
        '<div class="pin-pad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button type="button" data-k="${n}">${n}</button>`).join('') +
        '<button type="button" data-ok class="ok">تم</button><button type="button" data-k="0">0</button>' +
        `<button type="button" data-k="del" aria-label="مسح">${icon('backspace')}</button></div>`,
      onClose() { if (!done) resolve(false); },
      onOpen(el) {
        const dots = () => { el.querySelector('[data-dots]').innerHTML = Array.from({ length: Math.max(4, s0.pin.length) }, (_, i) => `<i class="${i < s0.pin.length ? 'on' : ''}"></i>`).join(''); };
        const msg = (t) => { el.querySelector('[data-t]').textContent = t; };
        dots();
        el.addEventListener('click', async (e) => {
          const t = e.target.closest('[data-k],[data-ok]');
          if (!t) return;
          haptic('light');
          if (t.hasAttribute('data-k')) {
            const k = t.getAttribute('data-k');
            if (k === 'del') s0.pin = s0.pin.slice(0, -1);
            else if (s0.pin.length < 6) s0.pin += k;
            dots();
            return;
          }
          if (!validPin(s0.pin)) { msg('الرمز من 4 إلى 6 أرقام'); return; }
          if (s0.step === 0) { s0.first = s0.pin; s0.pin = ''; s0.step = 1; msg('أعد إدخال الرمز للتأكيد'); dots(); return; }
          if (s0.pin !== s0.first) { s0.pin = ''; s0.first = ''; s0.step = 0; msg('غير متطابق — اختر الرمز من جديد'); sfx.play('error'); dots(); return; }
          const salt = newSalt();
          await store.setSettings({ lockHash: await hashPin(s0.pin, salt), lockSalt: salt, lockLen: s0.pin.length, lockMode: 'pin', lock: true });
          done = true;
          resolve(true);
          sheet.close('done');
        });
      },
    });
  });
}

/** تشغيل/إيقاف القفل من الإعدادات */
export async function enable(mode) {
  if (mode === 'device') {
    const d = await deviceAvailable();
    if (!d.available) {
      toast(native ? 'لا يوجد قفل شاشة في الهاتف — استعمل رمزًا خاصًا' : 'البصمة تعمل داخل التطبيق على الهاتف — استعمل رمزًا خاصًا', { kind: 'err', ms: 4500 });
      return false;
    }
    const r = await deviceAuth('تأكيد تفعيل القفل');
    if (!r.ok) return false;
    await store.setSettings({ lock: true, lockMode: 'device' });
  } else {
    const ok = await pinSetup();
    if (!ok) return false;
  }
  applyPrivacy();
  toast('فُعّل القفل', { kind: 'ok', icon: 'lock' });
  return true;
}
export async function disable() {
  const s = store.getSettings();
  // تأكيد الهوية قبل الإيقاف
  if (s.lockMode === 'device') {
    const r = await deviceAuth('تأكيد إيقاف القفل');
    if (!r.ok) return false;
  }
  await store.setSettings({ lock: false });
  applyPrivacy();
  toast('أُوقف القفل', { icon: 'lock-open' });
  return true;
}
