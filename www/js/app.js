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
import { bindWidgets } from './widgets.js';
import { bindAssistantLifecycle, closeAssistant, startAssistant } from './assistant.js';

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
  schedule();
}
function back() {
  if (ui.closeTopSheet()) return true;
  if (stack.length) {
    saveScroll();
    location.replace(stack.pop());
    schedule();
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
let lastHash = null;
let lastTop = '';
let lastBody = '';
let hardQueued = false;
let lastDay = '';
function isTyping() {
  const a = document.activeElement;
  return !!(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && $('view').contains(a));
}
// soft: لا ترسم أثناء الكتابة في حقل (حتى لا يضيع النص والتركيز) — تؤجَّل لحين مغادرة الحقل
function schedule(soft) {
  if (soft && isTyping() && !SY.loading()) {
    deferred = true;
    return;
  }
  if (!soft) hardQueued = true;
  if (rafId) return;
  rafId = requestAnimationFrame(() => {
    rafId = 0;
    const softFrame = !hardQueued;
    hardQueued = false;
    if (softFrame && isTyping() && !SY.loading()) { deferred = true; return; }
    render(softFrame);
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
    `<button class="tb-btn" data-act="search" aria-label="بحث شامل">${icon('search')}</button>` +
    bellBtn();
  const markup = `<div class="topbar">${v.bare ? '<span style="width:8px"></span>' : backBtn}<div class="title">${esc(v.title || '')}</div>${tools}</div>`;
  if (markup !== lastTop) { $('top').innerHTML = markup; lastTop = markup; }
}

function tabsHtml() {
  const t = (id, ic, label) => `<button class="tab" data-tab="${id}" data-href="#/${id === 'home' ? '' : id}">${icon(ic)}<span>${label}</span></button>`;
  return t('home', 'home', 'الرئيسية') + t('customers', 'users', 'الزبائن') +
    `<button class="tab tab-rec" data-act="rec" aria-label="سجّل"><span class="rec-dot">${icon('bolt')}</span><span>سجّل</span></button>` +
    t('stock', 'stock', 'المخزون') + t('more', 'more', 'المزيد');
}

// أول تشغيل بلا بيانات ← شاشة الترحيب
function needsWelcome() {
  if (SY.connected()) return false; // الحساب السحابي يدخل مباشرة إلى دفتره
  return !store.getSettings().onboarded && !store.all('movements').length && !store.all('customers').length;
}
function render(soft) {
  let r = parseRoute();
  const loading = SY.loading();
  const auth = SY.gateRequired();
  // Resolve authentication and legacy welcome routes in the same frame as the content.
  // Never display an empty or partial ledger as the real balance during first sync.
  let target = '';
  if (auth) target = 'login';
  else if (loading || r.name === 'login' || r.name === 'cloud-wait' || (SY.connected() && r.name === 'welcome')) target = 'home';
  else if (r.name === 'types') target = 'stock';
  else if (r.name !== 'welcome' && needsWelcome()) target = 'welcome';
  if (target && r.name !== target) {
    stack.length = 0;
    location.replace(target === 'home' ? '#/' : '#/' + target);
    r = { name: target, params: [], key: target };
  }
  lastHash = location.hash;
  lastDay = util.dayKey(util.now());
  let v;
  try {
    v = loading ? ROUTES['cloud-wait']([], ctx) : ROUTES[r.name](r.params, ctx);
  } catch (e) {
    console.error(e);
    v = { tab: 'home', title: 'خطأ', html: `<div class="note warn">${icon('alert')}<span>تعذّر عرض الشاشة: ${esc(e.message)}</span></div>` };
  }
  const changed = r.key !== lastKey;
  topbar(v, r);
  html.classList.toggle('bare', !!v.bare);
  html.classList.toggle('home-top', r.name === 'home');
  html.classList.toggle('auth-screen', r.name === 'login');
  html.classList.remove('booting');
  const view = $('view');
  // التابلت العريض (المرحلة 4): القائمة بجانب التفاصيل للزبائن والمعامل
  const split = wideSplit(r, v);
  const body = split
    ? `<div class="wrap wide"><div class="split"><aside class="pane-list">${split.list}</aside><div class="pane-main">${split.main}</div></div></div>`
    : `<div class="wrap${v.wide ? ' wide' : ''}">${v.html}</div>`;
  // Background sync/backup status must not rebuild unchanged inputs, lists and cards.
  if (!soft || changed || lastBody !== body) {
    view.innerHTML = body;
    lastBody = body;
    if (split && split.sel) {
      Array.prototype.forEach.call(view.querySelectorAll('.pane-list [data-href="' + split.sel + '"]'), (el) => el.classList.add('sel'));
    }
    ui.hydrateMoney(view);
  }
  const rec = $('tabs').querySelector('.tab-rec');
  if (rec) rec.disabled = loading;
  Array.prototype.forEach.call($('tabs').querySelectorAll('[data-tab]'), (b) => { b.disabled = loading && b.getAttribute('data-tab') !== 'home'; });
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
  if (meta) meta.setAttribute('content', '#FFAE20');
  if (Plugins.Droid) {
    Plugins.Droid.setBars({ status: '#FFAE20', nav: t === 'dark' ? '#201F1B' : '#ffffff', lightNav: t !== 'dark' }).catch(() => {});
  }
  schedule(true);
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
  initFx(); wireTapSounds(); bindRecButton(); bindAssistantLifecycle(); V.prepare();
  bindForms(ctx);
  await Promise.all([store.open(), ui.loadSprite()]);
  LK.initLock(ctx);
  store.on((info) => {
    // A page of the initial download is not a complete ledger. Draw only when ready.
    if (SY.loading() && info && info.type !== 'sync' && info.type !== 'wipe') return;
    if (info && info.type === 'sync') {
      if (SY.gateRequired() || SY.loading()) closeAssistant();
      if (SY.gateRequired() || SY.loading() || parseRoute().name === 'login' || $('tabs').querySelector('.tab-rec').disabled) { schedule(); return; }
    }
    schedule(true);
  });
  let conflictShown = false;
  SY.onStatus(() => {
    paintCloud();
    if (SY.loading()) schedule(true);
    const s=SY.status(), conflict=s.err.indexOf('تعارض في رصيد')===0;
    if(conflict && !conflictShown) toast(s.err,{kind:'err',ms:8000,onTap:()=>ctx.go('#/account')});
    if(conflict || s.state==='ok') conflictShown=conflict;
  });
  SY.onSessionLost(() => { while (ui.closeTopSheet()) {} toast('انتهت الجلسة، سجّل الدخول من جديد', { kind: 'err' }); schedule(); });
  SY.onRemoteLogs((logs) => {
    logs.forEach(l => N.activityLog(l));
    const l = logs[logs.length - 1];
    if (document.hidden) return;
    toast(`${l.by}: ${l.text}` + (logs.length > 1 ? ` (+${logs.length - 1})` : ''), { icon: 'cloud-down', ms: 4000 });
  });
  window.addEventListener('hashchange', () => { if (location.hash !== lastHash) schedule(); });
  applyTheme();
  if (rafId) { cancelAnimationFrame(rafId); rafId = 0; hardQueued = false; }
  render();
  if (isNative && Plugins.GasWidgets) bindWidgets(Plugins.GasWidgets, { ...ctx, topSheet:ui.topSheet }, startAssistant);
  // Let the native WebView paint the local content before optional startup work.
  requestAnimationFrame(() => requestAnimationFrame(() => {
    SY.start();
    N.initNotify(ctx);
    PR.initPrint();
    UP.initUpdate(ctx);
  }));
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && lastDay !== util.dayKey(util.now())) schedule(true);
  });
  if (store.status.memOnly) toast('تحذير: التخزين غير متاح — البيانات لن تُحفظ!', { kind: 'err', ms: 8000 });
  if (store.status.recovered) toast(`استُعيدت ${store.status.recovered} حركة من المرآة بعد انقطاع مفاجئ`, { kind: 'ok', ms: 5000 });
  // النسخة اليومية الداخلية بعد استقرار الواجهة
  setTimeout(() => { BK.autoDaily().catch((e) => console.warn('backup', e)); }, 2500);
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
