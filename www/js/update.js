// التحديث داخل التطبيق (القسم 19.3): GET releases/latest من المستودع العام بلا تسجيل دخول، مهلة 15ث و3 محاولات.
// عند الفتح مرة كل 6 ساعات (أصليًا) وزر «فحص التحديث». نسخة احتياطية قبل التحديث ← تنزيل بشريط تقدّم ← فتح المثبّت.
import * as store from './store.js';
import * as BK from './backup.js';
import { icon, toast, openSheet } from './ui.js';
import { esc, fmtDate } from './util.js';
import { LATEST_URL, CHECK_EVERY, pickRelease, isNewer, fmtSize, fetchJson } from './update-core.js';

const Cap = window.Capacitor || null;
const P = (Cap && Cap.Plugins) || {};
const native = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform() && P.Droid);
const AT_KEY = 'gas.updAt';

export const state = { info: null, latest: null, checking: false, error: '', checkedAt: 0 };
let ctxRef = null;

/** { build, signed } من build-info.json (يكتبه CI) */
async function buildInfo() {
  if (state.info) return state.info;
  let bi = { build: 0, signed: null };
  try {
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

/** عند الإقلاع: فحص صامت (أصليًا فقط) */
export function initUpdate(ctx) {
  ctxRef = ctx;
  if (!native) return;
  setTimeout(() => {
    check({}).then((r) => {
      if (r && r.available) toast(`تحديث جديد متوفر: الإصدار ${r.latest.n}`, { icon: 'cloud-down', ms: 7000, onTap: () => updateSheet(r.latest) });
    }).catch(() => {});
  }, 6000);
}

/** زر «فحص التحديث» */
export async function checkNow() {
  toast('جارٍ فحص التحديث…', { icon: 'refresh', ms: 1800 });
  try {
    const r = await check({ manual: true });
    if (r.available) updateSheet(r.latest);
    else toast(r.latest ? `لديك آخر إصدار (${r.current || r.latest.n})` : 'لا يوجد إصدار منشور بعد', { kind: 'ok' });
    return r;
  } catch (e) {
    toast('تعذّر الفحص — تأكد من الإنترنت (' + (e.message || e) + ')', { kind: 'err', ms: 5000 });
    return null;
  }
}

export function updateSheet(rel) {
  const info = state.info || { build: 0, signed: null };
  const warn = info.signed === false
    ? `<div class="note warn" style="margin-top:10px">${icon('alert')}<span>نسختك الحالية تجريبية بمفتاح مؤقت: لن يقبل أندرويد التحديث فوقها. صدّر نسخة احتياطية، احذف التطبيق، ثبّت الجديد، ثم استعد النسخة.</span></div>` : '';
  return openSheet({
    title: 'تحديث جديد',
    body: `<div class="upd"><span class="upd-ic">${icon('cloud-down')}</span><b>الإصدار ${rel.n}</b>` +
      `<span>${esc([fmtSize(rel.size), rel.at ? fmtDate(rel.at, true) : ''].filter(Boolean).join(' · '))}${info.build ? ` — المثبّت الآن ${info.build}` : ''}</span></div>` +
      warn +
      '<div class="pbar upd-bar" data-bar style="display:none"><i style="width:0%"></i></div><p class="faint upd-msg" data-msg>تُؤخذ نسخة احتياطية تلقائيًا قبل التحديث.</p>',
    foot: `<button class="btn primary block big" data-go>${icon('download')}تحديث الآن</button>`,
    onOpen(el) {
      let path = null;
      const btn = el.querySelector('[data-go]');
      const bar = el.querySelector('[data-bar]');
      const msg = (t) => { el.querySelector('[data-msg]').textContent = t; };
      btn.addEventListener('click', async () => {
        if (!native) { toast('التحديث يعمل داخل التطبيق على الهاتف', { kind: 'err' }); return; }
        btn.disabled = true;
        let sub = null;
        try {
          if (!path) {
            msg('نسخة احتياطية…');
            await BK.makeInternal('update');
            await BK.writeExternal().catch(() => null);
            bar.style.display = '';
            msg('جارٍ التنزيل…');
            sub = await P.Droid.addListener('download', (e) => {
              const pct = e.total > 0 ? Math.round((e.loaded / e.total) * 100) : 0;
              bar.firstChild.style.width = pct + '%';
              msg(`جارٍ التنزيل… ${pct}% (${fmtSize(e.loaded)}${e.total > 0 ? ' من ' + fmtSize(e.total) : ''})`);
            });
            const r = await P.Droid.download({ url: rel.url, name: `gas-agent-${rel.n}.apk` });
            path = r.path;
            bar.firstChild.style.width = '100%';
          }
          const ins = await P.Droid.installApk({ path });
          if (ins.needPermission) {
            msg('اسمح لـ«وكيل الغاز» بتثبيت التطبيقات من الشاشة التي فُتحت، ثم ارجع واضغط «تثبيت».');
            btn.innerHTML = icon('download') + 'تثبيت';
          } else msg('اتبع خطوات المثبّت.');
        } catch (e) {
          msg('تعذّر التحديث: ' + (e.message || e) + ' — حاول مرة أخرى.');
        } finally {
          if (sub && sub.remove) sub.remove();
          btn.disabled = false;
        }
      });
    },
  });
}
