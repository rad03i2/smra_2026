// الموجّه (hash routing)، الرسم المجمّع، الثيم، زر الرجوع في أندرويد، والإقلاع.
import * as store from './store.js';
import * as ui from './ui.js';
import { icon, toast } from './ui.js';
import { esc } from './util.js';
import { ROUTES } from './views.js';
import { ROUTES2 } from './views2.js';
import { ROUTES3 } from './views3.js';
import { ROUTES4 } from './views4.js';
import { ROUTES5, actions5, forms5, cloudBtn, paintCloud } from './views5.js';
import * as SY from './sync.js';
import * as N from './notify.js';
import { bindForms, actions, forms } from './forms.js';
import * as util from './util.js';
import { initFx, sfx, wireTapSounds } from './fx.js';
import * as M from './model.js';
import * as calc from './calc.js';
import * as parser from './parser.js';
import * as sheets from './sheets.js';
import * as BK from './backup.js';
import * as BC from './backup-core.js';
import * as LK from './lock.js';
import * as UP from './update.js';
import * as PR from './print.js';
import * as SH from './share.js';
import * as V from './voice.js';
import * as RC from './receipt.js';
import * as S3 from './sheets3.js';
import { bindRecButton } from './rec.js';

Object.keys(ROUTES2).forEach((k) => { ROUTES[k] = ROUTES2[k]; });
Object.keys(ROUTES3).forEach((k) => { ROUTES[k] = ROUTES3[k]; });
Object.keys(ROUTES4).forEach((k) => { ROUTES[k] = ROUTES4[k]; });
Object.keys(ROUTES5).forEach((k) => { ROUTES[k] = ROUTES5[k]; });
Object.keys(actions5).forEach((k) => { actions[k] = actions5[k]; });
Object.keys(forms5).forEach((k) => { forms[k] = forms5[k]; });
const $ = (id) => document.getElementById(id);
const html = document.documentElement;
const Cap = window.Capacitor || null;
const Plugins = (Cap && Cap.Plugins) || {};
const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());

/* ---------------- حالة الشاشات (تُستعاد عند الرجوع: الفلتر، البحث، التمرير) ---------------- */
const viewState = {};
function state(key, defaults) {
  if (!viewState[key]) viewState[key] = Object.assign({}, defaults || {});
  return viewState[key];
}

/* ---------------- الموجّه ---------------- */
// #/  #/customers  #/customer/<id>  #/stock  #/more  #/settings  #/dev
const ROOTS = ['home', 'customers', 'stock', 'more'];
function parseRoute() {
  const h = (location.hash || '#/').replace(/^#\/?/, '');
  const parts = h.split('/').filter(Boolean).map(decodeURIComponent);
  const name = parts[0] || 'home';
  return { name: ROUTES[name] ? name : 'home', params: parts.slice(1), key: h || 'home' };
}
const stack = []; // مكدّس تنقّل داخلي (لا نعتمد على تاريخ المتصفح)
function go(path, opts) {
  opts = opts || {};
  const cur = location.hash || '#/';
  if (path === cur) return;
  saveScroll();
  const name = path.replace(/^#\/?/, '').split('/')[0] || 'home';
  // على التابلت العريض: التنقل بين تفاصيل زبون وآخر لا يكدّس (القائمة ظاهرة بجانبها)
  const curName = cur.replace(/^#\/?/, '').split('/')[0];
  if (WIDE && WIDE.matches && MASTER[name] && curName === name) opts = Object.assign({}, opts, { replace: true });
  if (ROOTS.indexOf(name) >= 0) stack.length = 0; // التبويبات الرئيسية لا تكدّس
  else if (!opts.replace) stack.push(cur);
  location.replace(path);
}
function back() {
  if (ui.closeTopSheet()) return true;
  if (stack.length) {
    saveScroll();
    location.replace(stack.pop());
    return true;
  }
  if (parseRoute().name !== 'home') {
    saveScroll();
    location.replace('#/');
    return true;
  }
  return false;
}

let exitArmed = 0;
function onBackButton() {
  if (LK.isLocked()) {
    if (Plugins.App && Plugins.App.minimizeApp) Plugins.App.minimizeApp().catch(() => {});
    return;
  }
  if (back()) return;
  const t = Date.now();
  if (t - exitArmed < 2000 && Plugins.App) {
    Plugins.App.exitApp();
    return;
  }
  exitArmed = t;
  toast('اضغط مرة أخرى للخروج', { ms: 2000 });
}

/* ---------------- الرسم ---------------- */
let rafId = 0;
let deferred = false;
let lastKey = null;
function isTyping() {
  const a = document.activeElement;
  return !!(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && $('view').contains(a));
}
// soft: لا ترسم أثناء الكتابة في حقل (حتى لا يضيع النص والتركيز) — تؤجَّل لحين مغادرة الحقل
function schedule(soft) {
  if (soft && isTyping()) {
    deferred = true;
    return;
  }
  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    render();
  });
}
document.addEventListener('focusout', () => {
  if (!deferred) return;
  deferred = false;
  setTimeout(() => schedule(true), 0);
});

function saveScroll() {
  if (lastKey) state('scroll:' + lastKey).y = window.pageYOffset || 0;
}

function bellBtn() {
  const n = M.dueNotes().length;
  return `<button class="tb-btn" data-href="#/notes" aria-label="التذكيرات">${icon('bell')}${n ? `<span class="tb-badge">${n > 9 ? '9+' : n}</span>` : ''}</button>`;
}
function topbar(v, r) {
  const backBtn = v.back || ROOTS.indexOf(r.name) < 0
    ? `<button class="tb-btn" data-act="nav-back" aria-label="رجوع">${icon('arrow-right')}</button>` : '';
  const tools = v.tools != null ? v.tools : v.back || v.bare ? '' :
    (r.name === 'home' ? `<button class="tb-btn" data-act="hide-amt" aria-label="${store.getSettings().hideAmounts ? 'إظهار المبالغ' : 'إخفاء المبالغ'}">${icon(store.getSettings().hideAmounts ? 'eye-off' : 'eye')}</button>` : '') +
    cloudBtn() + `<button class="tb-btn" data-act="search" aria-label="بحث شامل">${icon('search')}</button>` +
    bellBtn();
  $('top').innerHTML = `<div class="topbar">${v.bare ? '<span style="width:8px"></span>' : backBtn}<div class="title">${esc(v.title || '')}</div>${tools}</div>`;
}

function tabsHtml() {
  const t = (id, ic, label) => `<button class="tab" data-tab="${id}" data-href="#/${id === 'home' ? '' : id}">${icon(ic)}<span>${label}</span></button>`;
  return t('home', 'home', 'الرئيسية') + t('customers', 'users', 'الزبائن') +
    `<button class="tab tab-rec" data-act="rec" aria-label="سجّل"><span class="rec-dot">${icon('bolt')}</span><span>سجّل</span></button>` +
    t('stock', 'stock', 'المخزون') + t('more', 'more', 'المزيد');
}

// أول تشغيل بلا بيانات ← شاشة الترحيب
function needsWelcome() {
  if (SY.connected() && !SY.isManager()) return false; // المساعد لا يُعدّ المحل
  return !store.getSettings().onboarded && !store.all('movements').length && !store.all('customers').length;
}
function render() {
  const r = parseRoute();
  // الحسابات (إصدار 10): بلا جلسة ← الدخول؛ قبل أول سحب ← انتظار التحميل
  const first = !SY.available() && needsWelcome() && !state('firstVisit').continued;
  const gate = first || SY.gateRequired() ? 'login' : SY.loading() ? 'cloud-wait' : '';
  if (gate && r.name !== gate) { location.replace('#/' + gate); return; }
  if (!gate && (r.name === 'login' || r.name === 'cloud-wait')) { stack.length = 0; location.replace('#/'); return; }
  if (!gate && r.name !== 'welcome' && needsWelcome()) {
    location.replace('#/welcome');
    return;
  }
  let v;
  try {
    v = ROUTES[r.name](r.params, ctx);
  } catch (e) {
    console.error(e);
    v = { tab: 'home', title: 'خطأ', html: `<div class="note warn">${icon('alert')}<span>تعذّر عرض الشاشة: ${esc(e.message)}</span></div>` };
  }
  const changed = r.key !== lastKey;
  topbar(v, r);
  html.classList.toggle('bare', !!v.bare);
  html.classList.toggle('home-top', r.name === 'home');
  const view = $('view');
  // التابلت العريض (المرحلة 4): القائمة بجانب التفاصيل للزبائن والمعامل
  const split = wideSplit(r, v);
  view.innerHTML = split
    ? `<div class="wrap wide${changed ? ' page-in' : ''}"><div class="split"><aside class="pane-list">${split.list}</aside><div class="pane-main">${split.main}</div></div></div>`
    : `<div class="wrap${v.wide ? ' wide' : ''}${changed ? ' page-in' : ''}">${v.html}</div>`;
  if (split && split.sel) {
    Array.prototype.forEach.call(view.querySelectorAll('.pane-list [data-href="' + split.sel + '"]'), (el) => el.classList.add('sel'));
  }
  ui.hydrateMoney(view);
  Array.prototype.forEach.call(document.querySelectorAll('#tabs [data-tab]'), (b) => {
    b.classList.toggle('on', b.getAttribute('data-tab') === v.tab);
  });
  if (changed) {
    lastKey = r.key;
    const s = viewState['scroll:' + r.key];
    window.scrollTo(0, s ? s.y : 0);
  }
}

/* ---------------- التابلت العريض: قائمة + تفاصيل ---------------- */
const WIDE = window.matchMedia ? window.matchMedia('(min-width: 1100px)') : null;
const MASTER = { customer: 'customers', factory: 'factories' };
function wideSplit(r, v) {
  if (!WIDE || !WIDE.matches || v.bare) return null;
  const master = MASTER[r.name] || ((r.name === 'customers' || r.name === 'factories') ? r.name : null);
  if (!master || !ROUTES[master]) return null;
  if (r.name === master) {
    const what = master === 'customers' ? 'زبونًا' : 'معملًا';
    return { list: v.html, main: `<div class="card pane-empty">${icon(master === 'customers' ? 'users' : 'factory')}<b>اختر ${what} من القائمة</b><span>تظهر تفاصيله هنا</span></div>` };
  }
  let m;
  try { m = ROUTES[master]([], ctx); } catch (e) { return null; }
  return { list: m.html, main: v.html, sel: '#/' + r.name + '/' + (r.params[0] || '') };
}
if (WIDE) {
  const onWide = () => schedule();
  if (WIDE.addEventListener) WIDE.addEventListener('change', onWide);
  else if (WIDE.addListener) WIDE.addListener(onWide);
}

/* ---------------- الثيم وأشرطة النظام ---------------- */
const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
function applyTheme() {
  const s = store.getSettings();
  let t = s.theme || 'auto';
  if (t === 'auto') t = mq && mq.matches ? 'dark' : 'light';
  html.setAttribute('data-theme', t);
  html.setAttribute('data-fs', String(s.fs || 1));
  html.classList.toggle('hide-amt', !!s.hideAmounts);
  const meta = document.querySelector('meta[name=theme-color]');
  if (meta) meta.setAttribute('content', '#065f46');
  if (Plugins.Droid) {
    Plugins.Droid.setBars({ status: '#065f46', nav: t === 'dark' ? '#121c18' : '#ffffff', lightNav: t !== 'dark' }).catch(() => {});
  }
  schedule();
}
if (mq) {
  const onMq = () => { if (store.getSettings().theme === 'auto') applyTheme(); };
  if (mq.addEventListener) mq.addEventListener('change', onMq);
  else if (mq.addListener) mq.addListener(onMq);
}

/* ---------------- السياق المشترك للنماذج والشاشات ---------------- */
const ctx = {
  go, back, schedule, render, state, applyTheme, isNative,
  run(name, el) { return actions[name] ? actions[name](el || null, ctx) : null; },
  appInfo: { build: '', version: '' },
  closeSheetOf(el) {
    const s = ui.topSheet();
    if (s && (!el || s.el === el)) s.close('done');
  },
};
actions['nav-back'] = () => back();

/* ---------------- الإقلاع ---------------- */
async function boot() {
  $('tabs').innerHTML = tabsHtml();
  ui.initUi();
  initFx(); wireTapSounds(); bindRecButton(); V.prepare();
  bindForms(ctx);
  await Promise.all([store.open(), ui.loadSprite()]);
  LK.initLock(ctx);
  store.on(() => schedule(true));
  SY.onStatus(() => { paintCloud(); if (/^#\/(cloud-wait|account)/.test(location.hash)) schedule(true); });
  SY.onSessionLost(() => { toast('انتهت الجلسة، سجّل الدخول من جديد', { kind: 'err' }); schedule(); });
  SY.onRemoteLogs((logs) => {
    const l = logs[logs.length - 1];
    toast(`${l.by}: ${l.text}` + (logs.length > 1 ? ` (+${logs.length - 1})` : ''), { icon: 'cloud-down', ms: 4000 });
  });
  SY.start();
  applyTheme();
  window.addEventListener('hashchange', () => schedule());
  render();
  if (store.status.memOnly) toast('تحذير: التخزين غير متاح — البيانات لن تُحفظ!', { kind: 'err', ms: 8000 });
  if (store.status.recovered) toast(`استُعيدت ${store.status.recovered} حركة من المرآة بعد انقطاع مفاجئ`, { kind: 'ok', ms: 5000 });
  // النسخة اليومية الداخلية بعد استقرار الواجهة
  setTimeout(() => { BK.autoDaily().catch((e) => console.warn('backup', e)); }, 2500);
  N.initNotify(ctx);
  PR.initPrint();
  UP.initUpdate(ctx);

  if (Plugins.App) {
    Plugins.App.addListener('backButton', onBackButton);
    // عند الخروج: النسخة اليومية إن لم تُؤخذ اليوم (+ المجلد الخارجي)
    Plugins.App.addListener('pause', () => { BK.autoDaily().catch(() => {}); });
    Plugins.App.getInfo().then((i) => {
      ctx.appInfo = { build: i.build, version: i.version };
      schedule(true);
    }).catch(() => {});
  }
  // في المتصفح (للاختبار): Escape = زر الرجوع
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') onBackButton();
  });
}

// للاختبار (Playwright): البذر السريع والتحقق من الأرقام
window.__app = { store, ui, util, ctx, actions, forms, isNative, M, calc, parser, sheets, BK, BC, sfx, N, LK, UP, PR, SH, V, RC, S3, SY };

boot().catch((e) => {
  console.error(e);
  $('view').innerHTML = `<div class="note warn" style="margin:80px 16px">تعذّر تشغيل التطبيق: ${esc(e.message || e)}</div>`;
});
