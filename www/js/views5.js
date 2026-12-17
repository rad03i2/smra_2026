// شاشات الحسابات والمزامنة (إصدار 10): الدخول/الإعداد الأول (#/login)، التحميل الأول (#/cloud-wait)،
// الحساب والفريق (#/account)، ومؤشر السحابة في الشريط العلوي.
import { icon, toast, openSheet, confirmBox } from './ui.js';
import { esc, fmtNum } from './util.js';
import * as store from './store.js';
import * as SY from './sync.js';
import { sfx, haptic } from './fx.js';

const q = (el, s) => el.querySelector(s);
const ago = (sec) => {
  if (sec == null) return 'لم يدخل بعد';
  if (sec < 90) return 'نشط الآن';
  if (sec < 3600) return 'قبل ' + Math.round(sec / 60) + ' دقيقة';
  if (sec < 86400) return 'قبل ' + Math.round(sec / 3600) + ' ساعة';
  return 'قبل ' + Math.round(sec / 86400) + ' يوم';
};
const roleName = (r) => (r === 'manager' ? 'المدير' : 'مساعد');

/* ───── مؤشر السحابة في الشريط العلوي ───── */
export function cloudBtnInner() {
  const s = SY.status();
  let ic = 'cloud-check';
  if (s.state === 'offline' || s.state === 'err') ic = 'cloud-off';
  else if (s.state === 'sync' || s.pending) ic = 'cloud-up';
  return icon(ic) + (s.pending ? `<span class="tb-badge${s.state === 'err' || s.state === 'offline' ? ' warn' : ''}">${s.pending > 99 ? '99+' : s.pending}</span>` : '');
}
export function cloudBtn() {
  if (!SY.connected()) return '';
  return `<button class="tb-btn" id="tb-cloud" data-href="#/account" aria-label="المزامنة">${cloudBtnInner()}</button>`;
}
export function paintCloud() {
  const b = document.getElementById('tb-cloud');
  if (b) b.innerHTML = cloudBtnInner();
  const a = document.getElementById('acc-sync');
  if (a) a.innerHTML = syncCard();
}

function statusLine() {
  const s = SY.status();
  if (s.state === 'sync') return { c: 'c-blue', ic: 'refresh', t: 'جارٍ المزامنة…', sub: '' };
  if (s.state === 'offline') return { c: 'c-amber', ic: 'cloud-off', t: 'بلا إنترنت', sub: 'تعمل عادي، وكل ما تسجّله يُرفع وحده حين يعود الاتصال' };
  if (s.state === 'err') return { c: 'c-red', ic: 'alert', t: 'تعذّرت المزامنة', sub: s.err + ' — ستُعاد المحاولة تلقائيًا' };
  if (s.pending) return { c: 'c-blue', ic: 'cloud-up', t: 'بانتظار الرفع', sub: '' };
  return { c: 'c-green', ic: 'cloud-check', t: 'كل شيء محفوظ في السحابة', sub: s.at ? 'آخر مزامنة ' + new Date(s.at).toLocaleTimeString('ar-IQ-u-nu-latn', { hour: 'numeric', minute: '2-digit' }) : '' };
}
function syncCard() {
  const l = statusLine();
  const n = SY.status().pending;
  return `<div class="row"><span class="ri ${l.c}">${icon(l.ic)}</span><span class="rt"><b>${esc(l.t)}</b>` +
    `<span>${esc(l.sub || (n ? '' : 'كل الأجهزة ترى نفس البيانات'))}</span></span>` +
    (n ? `<span class="re"><b class="num">${fmtNum(n)}</b>&nbsp;معلّق</span>` : '') + '</div>';
}

const ownerName = 'أبو سمرة الجبوري';
function portrait(u) {
  if (!u || u.role === 'manager') return '<span class="portrait"><img src="img/manager.webp" alt=""></span>';
  const id = String(u.id || u.username || u.display);
  let hue = 17;
  for (let i = 0; i < id.length; i++) hue = (hue * 31 + id.charCodeAt(i)) % 360;
  const initials = (u.display || u.username || 'م').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join(' ');
  return `<span class="portrait initials" style="background:hsl(${hue},52%,32%)">${esc(initials)}</span>`;
}
export function profileCard(u) {
  const manager = !u || u.role === 'manager';
  const name = u && u.display ? u.display : ownerName;
  const action = SY.available() ? 'data-href="#/account"' : 'data-act="sb-link"';
  return `<button type="button" class="profile-card" ${action}>${portrait(u)}` +
    `<span class="profile-name"><b>${esc(name)}</b><span>${manager ? 'مدير' : 'مساعد'}</span></span></button>`;
}

function linkSheet() {
  if (SY.available()) return;
  openSheet({
    title: 'ربط Supabase',
    body: '<p class="faint">استخدم مشروعك فقط. خذ نسخة احتياطية قبل الربط، وابدأ بهاتف المدير.</p>' +
      '<div class="field"><label for="sb-url">رابط المشروع</label><input class="input" id="sb-url" type="url" dir="ltr" placeholder="https://….supabase.co" autocomplete="off"></div>' +
      '<div class="field"><label for="sb-key">مفتاح النشر العام</label><input class="input" id="sb-key" dir="ltr" placeholder="sb_publishable_…" autocomplete="off" spellcheck="false"></div>' +
      '<p class="faint">لا تُدخل كلمة مرور قاعدة البيانات أو مفتاحًا سريًا.</p><div class="t-red" role="alert" data-link-error></div>',
    foot: '<button class="btn primary block big" data-link-go>تحقق واربط هذا الجهاز</button>',
    onOpen(el) {
      const btn = q(el, '[data-link-go]');
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        q(el, '[data-link-error]').textContent = 'جارٍ التحقق…';
        try {
          await SY.linkProject(q(el, '#sb-url').value, q(el, '#sb-key').value, () => el.classList.contains('in'));
        } catch (e) {
          btn.disabled = false;
          q(el, '[data-link-error]').textContent = e.message;
        }
      });
    },
  });
}

/* ───── الدخول والإعداد الأول ───── */
function login(p, ctx) {
  const st = ctx.state('login', { mode: '', setup: null, checking: false, err: '', busy: false, username: '' });
  const local = !SY.available();
  if (!local && st.setup === null && !st.checking) {
    st.checking = true;
    SY.isSetup().then((v) => { st.setup = v; }).catch((e) => { st.err = e.message; st.setup = true; })
      .then(() => { st.checking = false; ctx.schedule(); });
  }
  const mode = st.mode || (st.setup === false ? 'setup' : 'login');
  const hasLocal = SY.hasLocalData();
  const hero = `<div class="login-hero"><div class="login-mark">${icon('flame-fill')}</div><h2>وكيل الغاز</h2>` +
    `<p>${mode === 'setup' ? 'أنشئ حساب المدير لمزامنة بيانات المحل' : 'أهلًا بك، سجّل الدخول إلى حسابك'}</p></div>`;
  const err = st.err ? `<div class="note bad" style="margin-bottom:12px">${icon('alert')}<span>${esc(st.err)}</span></div>` : '';
  const userF = `<div class="field"><label>اسم المستخدم</label><input class="input ltr" name="username" value="${esc(st.username)}" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="مثلًا: radwan" dir="ltr"></div>`;
  const passF = `<div class="field"><label>كلمة المرور</label><div class="pw"><input class="input ltr" name="password" type="password" autocomplete="${mode === 'setup' ? 'new-password' : 'current-password'}" dir="ltr">` +
    `<button type="button" class="pw-eye" data-act="pw-eye" aria-label="إظهار">${icon('eye')}</button></div></div>`;
  let body;
  if (local) {
    body = `<div class="card"><fieldset class="login-preview" disabled>${userF}${passF}` +
      '<button type="button" class="btn block big" disabled>تسجيل الدخول</button></fieldset>' +
      '<p class="faint login-hint">يتفعّل تسجيل الدخول بعد ربط التطبيق بمشروع Supabase.</p>' +
      '<button type="button" class="btn primary block big" data-act="local-continue">متابعة بدون حساب</button>' +
      '<button type="button" class="btn ghost block" data-act="sb-link">ربط Supabase</button></div>';
  } else if (st.setup === null) {
    body = `<div class="card cloud-wait"><div class="spin"></div><b>جارٍ الاتصال…</b></div>`;
  } else if (mode === 'setup') {
    body = `<form data-form="sb-setup" class="card">` +
      `<div class="field"><label>اسم المحل</label><input class="input" name="shop" value="${esc(store.getSettings().shopName || '')}" placeholder="مثلًا: أبو علي للغاز" autocomplete="off"></div>` +
      `<div class="field"><label>اسمك (يظهر في السجل)</label><input class="input" name="display" value="${ownerName}" autocomplete="off"></div>` +
      userF + passF +
      (hasLocal ? `<label class="chk"><input type="checkbox" name="keepLocal" checked required><span>ارفع البيانات الموجودة في هذا الجهاز للسحابة</span></label>` : '') +
      `<button class="btn primary big block" type="submit"${st.busy ? ' disabled' : ''}>${icon('cloud-up')}${st.busy ? 'جارٍ الإنشاء…' : 'أنشئ الحساب'}</button>` +
      '</form>' +
      (st.setup ? `<button type="button" class="btn ghost block" style="margin-top:10px" data-act="sb-mode" data-m="login">عندي حساب — تسجيل الدخول</button>` : '');
  } else {
    body = `<form data-form="sb-login" class="card">${userF}${passF}` +
      `<button class="btn primary big block" type="submit"${st.busy ? ' disabled' : ''}>${icon('logout')}${st.busy ? 'جارٍ الدخول…' : 'دخول'}</button></form>` +
      (st.setup === false ? `<button type="button" class="btn ghost block" style="margin-top:10px" data-act="sb-mode" data-m="setup">أول مرة؟ إعداد حساب المدير</button>` :
        '<p class="faint login-hint">المساعد: اطلب اسم المستخدم وكلمة المرور من المدير.</p>');
  }
  if (SY.canCancelLink() && !st.busy) body += '<button type="button" class="btn ghost block" data-act="sb-unlink">إلغاء الربط والعودة</button>';
  return { tab: 'home', title: mode === 'setup' ? 'الإعداد الأول' : 'تسجيل الدخول', bare: true, tools: '', html: `<div class="welcome login entrance">${hero}${err}${body}</div>` };
}

function cloudWait(p, ctx) {
  const s = SY.status();
  const bad = s.state === 'err' || s.state === 'offline';
  const html = `<div class="welcome login"><div class="w-hero"><div class="ei">${icon('cloud-down')}</div><h2>جارٍ تحميل بياناتك</h2>` +
    `<p>${SY.user() ? 'أهلًا ' + esc(SY.user().display) + ' — ' : ''}أول مرة على هذا الجهاز تُنزَّل البيانات من السحابة</p></div>` +
    (bad ? `<div class="note bad">${icon('alert')}<span>${esc(s.err || 'لا يوجد اتصال بالإنترنت')}</span></div>` +
      `<div class="btn-row" style="margin-top:12px"><button class="btn primary big" data-act="sb-sync">${icon('refresh')}أعد المحاولة</button>` +
      `<button class="btn big" data-act="sb-logout">${icon('logout')}خروج</button></div>` :
      '<div class="card cloud-wait"><div class="spin"></div><b>لحظات…</b></div>') + '</div>';
  return { tab: 'home', title: 'المزامنة', bare: true, tools: '', html };
}

/* ───── الحساب والفريق ───── */
let teamLoading = false;
function account(p, ctx) {
  if (!SY.available()) {
    return { tab: 'more', title: 'الحساب والمزامنة', back: true,
      html: `<div class="note info">${icon('cloud')}<span>المزامنة مع السحابة غير مفعّلة في هذه النسخة. البيانات محفوظة في هذا الجهاز فقط.</span></div>` };
  }
  const u = SY.user() || {};
  const mgr = SY.isManager();
  let html = `<div class="card acc-me"><span class="av">${esc((u.display || '?').charAt(0))}</span>` +
    `<span class="am"><b>${esc(u.display || '')}</b><span dir="ltr">@${esc(u.username || '')}</span></span><span class="role-chip${mgr ? ' mgr' : ''}">${roleName(u.role)}</span></div>` +
    `<div class="list" style="margin-top:12px"><div id="acc-sync">${syncCard()}</div></div>` +
    `<div class="btn-row" style="margin-top:12px"><button class="btn primary big" data-act="sb-sync">${icon('refresh')}زامن الآن</button>` +
    `<button class="btn big" data-act="sb-logout">${icon('logout')}خروج</button></div>` +
    `<div class="note info" style="margin-top:12px">${icon('shield')}<span>البيانات محفوظة في السحابة. الجهاز يحتفظ بنسخة للعمل بلا إنترنت فقط، وتُمسح عند الخروج.</span></div>`;
  if (mgr) {
    const team = SY.teamList();
    if (!team && !teamLoading) {
      teamLoading = true;
      SY.loadTeam().catch((e) => toast(e.message, { kind: 'err' })).then(() => { teamLoading = false; ctx.schedule(true); });
    }
    html += `<div class="section"><div class="section-h"><h3>الفريق</h3><button class="link" data-act="sb-team-new">${icon('user-plus', 's')}إضافة مساعد</button></div>` +
      (team ? `<div class="list">${team.map((x) => `<div class="row tap" data-act="sb-team-edit" data-id="${esc(x.id)}">` +
        portrait(x) +
        `<span class="rt"><b>${esc(x.display)}${x.active ? '' : ' <small class="t-red">(موقوف)</small>'}</b><span><bdi dir="ltr">@${esc(x.username)}</bdi> · ${roleName(x.role)} · ${esc(ago(x.ago))}</span></span>` +
        `${icon('chevron-left', 's faint')}</div>`).join('')}</div>` +
        (team.length < 2 ? '<p class="faint login-hint">أضف مساعدًا ليسجّل من جهازه وترى كل شيء فورًا عندك.</p>' : '')
        : '<div class="card cloud-wait"><div class="spin"></div></div>') + '</div>';
  } else {
    html += '<p class="faint login-hint">الأسعار وإعدادات المحل يغيّرها المدير فقط.</p>';
  }
  return { tab: 'more', title: 'الحساب والمزامنة', back: true, html };
}

function teamSheet(x, ctx) {
  const isNew = !x;
  const body = `<div class="field"><label>الاسم (يظهر في السجل)</label><input class="input" name="display" value="${esc(x ? x.display : '')}" placeholder="مثلًا: علي" autocomplete="off"></div>` +
    (isNew ? `<div class="field"><label>اسم المستخدم (إنجليزي)</label><input class="input ltr" name="username" dir="ltr" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="ali" autocomplete="off"></div>` : '') +
    `<div class="field"><label>${isNew ? 'كلمة المرور' : 'كلمة مرور جديدة (اتركها فارغة لعدم التغيير)'}</label><input class="input ltr" name="password" dir="ltr" autocomplete="new-password" placeholder="6 أحرف على الأقل"></div>`;
  const helper = x && x.role !== 'manager';
  const foot = `<div class="btn-row"><button class="btn primary big" data-save>${icon('check')}${isNew ? 'إضافة' : 'حفظ'}</button>` +
    (helper ? `<button class="btn big" data-active>${icon(x.active ? 'lock' : 'lock-open')}${x.active ? 'إيقاف' : 'تفعيل'}</button>` : '') + '</div>' +
    (helper ? `<button class="btn ghost block danger-t" style="margin-top:8px" data-del>${icon('trash')}حذف الحساب</button>` : '');
  openSheet({
    title: isNew ? 'مساعد جديد' : x.display, body, foot,
    onOpen(el, sheet) {
      if (isNew) setTimeout(() => q(el, '[name=display]').focus(), 120);
      let busy = false;
      const run = async (fn, okMsg) => {
        if (busy) return;
        busy = true;
        try { await fn(); sheet.close('done'); sfx.play('success'); toast(okMsg, { kind: 'ok' }); ctx.schedule(true); } catch (e) { haptic('error'); toast(e.message, { kind: 'err' }); }
        busy = false;
      };
      el.addEventListener('click', async (e) => {
        const display = q(el, '[name=display]').value.trim();
        const password = q(el, '[name=password]').value;
        if (e.target.closest('[data-save]')) {
          if (isNew) {
            const username = q(el, '[name=username]').value.trim().toLowerCase();
            run(() => SY.createHelper({ display, username, password }), 'أُضيف ' + (display || username) + ' — أعطه اسم المستخدم وكلمة المرور');
          } else {
            run(() => SY.updateUser(x.id, { display, password: password || null }), password ? 'حُفظ — كلمة المرور الجديدة تعمل الآن' : 'حُفظ');
          }
        } else if (e.target.closest('[data-active]')) {
          run(() => SY.updateUser(x.id, { active: !x.active }), x.active ? 'أُوقف الحساب وخرج من أجهزته' : 'فُعّل الحساب');
        } else if (e.target.closest('[data-del]')) {
          const ok = await confirmBox({ title: 'حذف حساب ' + x.display + '؟', text: 'لن يستطيع الدخول بعد الآن. ما سجّله يبقى في البيانات.', ok: 'حذف', danger: true });
          if (ok) run(() => SY.deleteUser(x.id), 'حُذف الحساب');
        }
      });
    },
  });
}

/* ───── الإجراءات والنماذج ───── */
export const actions5 = {
  'local-continue'(el, ctx) {
    if (SY.available()) return;
    ctx.state('firstVisit').continued = true;
    location.replace('#/welcome');
    ctx.schedule();
  },
  'sb-link'() { linkSheet(); },
  'sb-unlink'() { SY.cancelLink(); },
  'sb-mode'(el, ctx) { const st = ctx.state('login'); st.mode = el.getAttribute('data-m'); st.err = ''; ctx.schedule(); },
  'pw-eye'(el) {
    const inp = el.parentNode.querySelector('input');
    inp.type = inp.type === 'password' ? 'text' : 'password';
    el.innerHTML = icon(inp.type === 'password' ? 'eye' : 'eye-off');
  },
  async 'sb-sync'(el, ctx) {
    try { await SY.syncNow({ loud: true }); toast('تمت المزامنة', { kind: 'ok' }); } catch (e) { toast(e.message, { kind: 'err' }); }
    ctx.schedule(true);
  },
  async 'sb-logout'(el, ctx) {
    const n = store.pendingCount();
    const ok = await confirmBox({
      title: 'الخروج من الحساب؟',
      text: n ? `تنبيه: ${n} تغيير لم يُرفع بعد للسحابة وسيضيع! اتصل بالإنترنت وزامن أولًا.` : 'تُمسح البيانات من هذا الجهاز وتبقى محفوظة في السحابة. ادخل من جديد لتعود.',
      ok: 'خروج', danger: !!n,
    });
    if (!ok) return;
    await SY.logout();
    ctx.state('login').busy = false;
    location.replace('#/login');
    ctx.schedule();
  },
  'sb-team-new'(el, ctx) { teamSheet(null, ctx); },
  'sb-team-edit'(el, ctx) {
    const id = el.getAttribute('data-id');
    const x = (SY.teamList() || []).filter((t) => t.id === id)[0];
    if (x) teamSheet(x, ctx);
  },
};

async function submitAuth(ctx, fn) {
  const st = ctx.state('login');
  if (st.busy) return;
  st.busy = true; st.err = '';
  ctx.schedule();
  try {
    await fn();
    st.busy = false; st.setup = true; st.mode = '';
    sfx.play('success'); haptic('success');
    location.replace('#/');
  } catch (e) {
    st.busy = false;
    st.err = e.message;
    haptic('error');
  }
  ctx.schedule();
}
export const forms5 = {
  'sb-login'(data, form, ctx) {
    const st = ctx.state('login');
    st.username = (data.username || '').trim();
    if (!st.username || !data.password) { st.err = 'اكتب اسم المستخدم وكلمة المرور'; ctx.schedule(); return; }
    return submitAuth(ctx, () => SY.login(st.username, data.password));
  },
  'sb-setup'(data, form, ctx) {
    const st = ctx.state('login');
    st.username = (data.username || '').trim().toLowerCase();
    const shop = (data.shop || '').trim();
    return submitAuth(ctx, async () => {
      await SY.setup({ shop, display: (data.display || '').trim(), username: st.username, password: data.password || '', keepLocal: SY.hasLocalData() || !!data.keepLocal });
      if (shop && shop !== store.getSettings().shopName) await store.setSettings({ shopName: shop });
    });
  },
};

export const ROUTES5 = { login, 'cloud-wait': cloudWait, account };
