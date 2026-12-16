// التحديث داخل التطبيق (القسم 19.3): GET releases/latest من المستودع العام بلا تسجيل دخول، مهلة 15ث و3 محاولات.
// عند الفتح مرة كل 6 ساعات (أصليًا، إن لم يُعطَّل) وشاشة #/update: «ابحث عن تحديث» ← نسخة احتياطية ← تنزيل بشريط تقدّم ← المثبّت.
import * as store from './store.js';
import * as BK from './backup.js';
import { toast } from './ui.js';
import { LATEST_URL, CHECK_EVERY, pickRelease, isNewer, fmtSize, fetchJson } from './update-core.js';

const Cap = window.Capacitor || null;
const P = (Cap && Cap.Plugins) || {};
const native = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform() && P.Droid);
const AT_KEY = 'gas.updAt';

export const state = { info: null, latest: null, checking: false, error: '', checkedAt: 0, result: '', dl: null, path: null, busy: false, mismatch: false };
let ctxRef = null;

/** { build, signed } من build-info.json (يكتبه CI) */
async function buildInfo() {
  if (state.info) return state.info;
  let bi = { build: 0, signed: null };
  try {
    if (!native) throw new Error('web'); // في المتصفح لا يوجد build-info.json (يكتبه CI)
    const r = await fetch('build-info.json', { cache: 'no-store' });
    if (r.ok) bi = await r.json();
  } catch (e) { /* تطوير */ }
  const appB = ctxRef && ctxRef.appInfo && +ctxRef.appInfo.build;
  state.info = { build: appB || +bi.build || 0, signed: bi.signed };
  return state.info;
}

/** ← { available, latest, current } */
export async function check(opts) {
  opts = opts || {};
  if (!opts.manual) {
    let at = 0;
    try { at = +localStorage.getItem(AT_KEY) || 0; } catch (e) { /* لا شيء */ }
    if (Date.now() - at < CHECK_EVERY) return { skipped: true };
  }
  state.checking = true; state.error = '';
  try {
    const cur = await buildInfo();
    const rel = pickRelease(await fetchJson(LATEST_URL, opts.fetchOpts));
    state.latest = rel;
    state.checkedAt = Date.now();
    try { localStorage.setItem(AT_KEY, String(state.checkedAt)); } catch (e) { /* لا شيء */ }
    return { available: isNewer(rel, cur.build), latest: rel, current: cur.build };
  } catch (e) {
    state.error = e.message || String(e);
    throw e;
  } finally {
    state.checking = false;
  }
}

export function auto() { return store.getSettings().updAuto !== false; }

/** عند الإقلاع: فحص صامت (أصليًا فقط، ومرة كل 6 ساعات) */
export function initUpdate(ctx) {
  ctxRef = ctx;
  buildInfo();
  if (!native || !auto()) return;
  setTimeout(() => {
    check({}).then((r) => {
      if (r && r.available) {
        state.result = 'new';
        toast(`تحديث جديد متوفر: الإصدار ${r.latest.n} — اضغط للتنزيل`, { icon: 'cloud-down', ms: 8000, onTap: () => ctx.go('#/update') });
      }
    }).catch(() => {});
  }, 6000);
}

function redraw() { if (ctxRef && ctxRef.schedule) ctxRef.schedule(); }

/** زر «ابحث عن تحديث» في شاشة #/update: النتيجة في state.result ('new'|'same'|'none'|'err') */
export async function checkNow(opts) {
  opts = opts || {};
  state.result = 'checking'; state.dl = null; state.path = null; state.mismatch = false;
  redraw();
  try {
    const r = await check({ manual: true, fetchOpts: opts.fetchOpts });
    state.result = r.available ? 'new' : (r.latest ? 'same' : 'none');
    return r;
  } catch (e) {
    state.result = 'err';
    return null;
  } finally {
    redraw();
  }
}

function paint(pct, text) {
  document.querySelectorAll('[data-upd-bar]').forEach((b) => { b.style.display = ''; b.firstChild.style.width = pct + '%'; });
  if (text != null) document.querySelectorAll('[data-upd-msg]').forEach((m) => { m.textContent = text; });
}

/** نسخة احتياطية ← تنزيل بتقدّم ← فتح المثبّت. يعيد { started | needPermission | mismatch | error } */
export async function install(rel) {
  rel = rel || state.latest;
  if (!rel) return { error: 'لا يوجد إصدار' };
  if (!native) { toast('التحديث يعمل داخل التطبيق على الهاتف', { kind: 'err' }); return { error: 'web' }; }
  if (state.busy) return { error: 'busy' };
  state.busy = true;
  let sub = null;
  try {
    if (!state.path) {
      paint(0, 'نسخة احتياطية قبل التحديث…');
      await BK.makeInternal('update');
      await BK.writeExternal().catch(() => null);
      paint(0, 'جارٍ التنزيل…');
      sub = await P.Droid.addListener('download', (e) => {
        const pct = e.total > 0 ? Math.round((e.loaded / e.total) * 100) : 0;
        state.dl = { pct, loaded: e.loaded, total: e.total };
        paint(pct, `جارٍ التنزيل… ${pct}% (${fmtSize(e.loaded)}${e.total > 0 ? ' من ' + fmtSize(e.total) : ''})`);
      });
      const r = await P.Droid.download({ url: rel.url, name: `gas-agent-${rel.n}.apk` });
      state.path = r.path;
      state.dl = { pct: 100 };
    }
    paint(100, 'اكتمل التنزيل — يُفتح المثبّت…');
    const ins = await P.Droid.installApk({ path: state.path });
    if (ins.mismatch) {
      state.mismatch = true;
      paint(100, 'نسختك الحالية موقّعة بمفتاح مختلف — اتبع خطوات «الانتقال» بالأسفل.');
      redraw();
      return { mismatch: true };
    }
    if (ins.needPermission) {
      paint(100, 'اسمح لـ«وكيل الغاز» بتثبيت التطبيقات من الشاشة التي فُتحت، ثم ارجع واضغط «تثبيت».');
      return { needPermission: true };
    }
    paint(100, 'اتبع خطوات المثبّت (تحديث).');
    return { started: true };
  } catch (e) {
    paint(0, 'تعذّر التحديث: ' + (e.message || e) + ' — حاول مرة أخرى.');
    return { error: e.message || String(e) };
  } finally {
    if (sub && sub.remove) sub.remove();
    state.busy = false;
    redraw();
  }
}

/** الانتقال من نسخة تجريبية: تنزيل الملف بالمتصفح إلى «التنزيلات» (يبقى بعد حذف التطبيق) */
export function openInBrowser(rel) {
  rel = rel || state.latest;
  if (!rel) return;
  if (native && P.Droid.openUrl) P.Droid.openUrl({ url: rel.url });
  else window.open(rel.url, '_blank');
}

/** مختصر قديم: يفتح شاشة التحديث */
export function updateSheet() { if (ctxRef) ctxRef.go('#/update'); }
