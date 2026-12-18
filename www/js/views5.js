// شاشات الحسابات والمزامنة (إصدار 10): تسجيل الدخول (#/login)، التحميل الأول (#/cloud-wait)،
// الحساب والفريق (#/account)، ومؤشر السحابة في الشريط العلوي.
import { icon, toast, openSheet, confirmBox } from './ui.js';
import { esc, fmtNum } from './util.js';
import * as store from './store.js';
import * as SY from './sync.js';
import { sfx, haptic } from './fx.js';
import * as BK from './backup.js';

const q = (el, s) => el.querySelector(s);
const ago = (sec) => {
  if (sec == null) return 'لم يدخل بعد';
  if (sec < 90) return 'نشط الآن';
  if (sec < 3600) return 'قبل ' + Math.round(sec / 60) + ' دقيقة';
  if (sec < 86400) return 'قبل ' + Math.round(sec / 3600) + ' ساعة';
  return 'قبل ' + Math.round(sec / 86400) + ' يوم';
};
const roleName = (r) => (r === 'manager' ? 'المدير' : 'مشرف');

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
  const paint = (el, markup) => { if (el && el._markup !== markup) { el.innerHTML = markup; el._markup = markup; } };
  if (b) paint(b, cloudBtnInner());
  const a = document.getElementById('acc-sync');
  if (a) paint(a, syncCard());
}

function statusLine() {
  const s = SY.status();
  if (s.state === 'sync') return { c: 'c-blue', ic: 'refresh', t: 'جارٍ المزامنة…', sub: '' };
  if (s.state === 'offline') return { c: 'c-amber', ic: 'cloud-off', t: 'بلا إنترنت', sub: 'تعمل عادي، وكل ما تسجّله يُرفع وحده حين يعود الاتصال' };
  if (s.state === 'err') return { c: 'c-red', ic: 'alert', t: 'تعذّرت المزامنة', sub: s.err + ' — ستُعاد المحاولة تلقائيًا' };
  if (s.pending) return { c: 'c-blue', ic: 'cloud-up', t: 'بانتظار الرفع', sub: '' };
  return { c: 'c-green', ic: 'cloud-check', t: 'آخر مزامنة', sub: s.at ? new Date(s.at).toLocaleTimeString('ar-IQ-u-nu-latn', { hour: 'numeric', minute: '2-digit' }) : 'بانتظار المزامنة الأولى' };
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
  const tones = ['#003F34', '#884100', '#76512A', '#11584C', '#A34708', '#39473F'];
  let hue = 17;
  for (let i = 0; i < id.length; i++) hue = (hue * 31 + id.charCodeAt(i)) % 360;
  const initials = (u.display || u.username || 'م').trim().split(/\s+/).slice(0, 2).map((w) => w[0]).join(' ');
  return `<span class="portrait initials" style="background:${tones[hue % tones.length]}">${esc(initials)}</span>`;
}
export function profileCard(u) {
  const manager = !u || u.role === 'manager';
  const name = u && u.display ? u.display : ownerName;
  return `<button type="button" class="profile-card" data-href="#/account">${portrait(u)}` +
    `<span class="profile-name"><b>${esc(name)}</b><span>${manager ? 'مدير' : 'مشرف'}</span></span></button>`;
}

/* ───── الدخول إلى حساب موجود ───── */
function login(p, ctx) {
  const st = ctx.state('login', { err: '', busy: false, username: '' });
  const hero = '<div class="auth-hero"><div class="auth-brand"><span class="auth-mark">' + icon('flame-fill') +
    '</span><span>سمرة<small>وكيل الغاز</small></span></div><div class="auth-welcome"><h1>أهلًا بعودتك</h1></div></div>';
  const err = st.err ? `<div role="alert" class="note bad auth-error">${icon('alert')}<span>${esc(st.err)}</span></div>` : '';
  const body = '<form data-form="sb-login" class="auth-form card" method="post">' +
    '<h2>تسجيل الدخول</h2><p class="auth-sub">حساب المدير أو المشرف</p>' + err +
    '<div class="field"><label for="login-user">اسم المستخدم أو البريد الإلكتروني</label><div class="auth-input">' + icon('user') +
    `<input id="login-user" class="input ltr" name="username" value="${esc(st.username)}" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next" placeholder="اسم المستخدم" dir="ltr" required></div></div>` +
    '<div class="field"><label for="login-password">كلمة المرور</label><div class="pw auth-input">' + icon('lock') +
    '<input id="login-password" class="input ltr" name="password" type="password" autocomplete="current-password" enterkeyhint="go" dir="ltr" placeholder="••••••••" required>' +
    `<button type="button" class="pw-eye" data-act="pw-eye" aria-label="إظهار كلمة المرور">${icon('eye')}</button></div></div>` +
    `<button class="btn primary big block auth-submit" type="submit"${st.busy ? ' disabled aria-busy="true"' : ''}>${st.busy ? 'جارٍ الدخول…' : 'تسجيل الدخول ' + icon('chevron-left', 's')}</button></form>`;
  return { tab: 'home', title: 'تسجيل الدخول', bare: true, tools: '', html: `<div class="auth-page">${hero}${body}</div>` };
}

function cloudWait(p, ctx) {
  const s = SY.status();
  const bad = s.state === 'err' || s.state === 'offline';
  // الرئيسية تظهر منذ توثيق الحساب، والأرقام الحقيقية تُعرض عند اكتمال السحب الأول.
  const cards = [['cash','نقد اليوم'],['debt','ديون الزبائن'],['tank','ممتلئ'],['tank-o','قشر']].map(([ic,label]) =>
    `<div class="stat"><div class="lbl"><span class="si">${icon(ic)}</span>${label}</div><div class="val">—</div><div class="sync-skeleton" aria-hidden="true"></div></div>`).join('');
  const html = `<div class="hero flush"><div class="hero-date">أهلًا ${esc(SY.user() ? SY.user().display : '')}</div><div class="hero-grid">${cards}</div></div>` +
    (bad ? `<div class="note bad">${icon('alert')}<span>${esc(s.err || 'لا يوجد اتصال بالإنترنت')} — نحتاج أول مزامنة لعرض الأرصدة الصحيحة.</span></div>` +
      `<div class="btn-row" style="margin-top:12px"><button class="btn primary big" data-act="sb-sync">${icon('refresh')}أعد المحاولة</button>` +
      '<button class="btn big" data-act="sb-logout">خروج</button></div>' :
      '<div class="sync-placeholder" role="status" aria-label="تحميل البيانات"><div class="sync-skeleton"></div><div class="sync-skeleton"></div><div class="sync-skeleton"></div></div>');
  return { tab: 'home', title: 'وكيل الغاز', tools: '', html };
}

/* ───── الحساب والفريق ───── */
let teamLoading = false, teamError = false;
function account(p, ctx) {
  if (!SY.available()) {
    return { tab: 'more', title: 'الحساب والمزامنة', back: true,
      html: `<div class="note info">${icon('cloud')}<span>المزامنة مع السحابة غير مفعّلة في هذه النسخة. البيانات محفوظة في هذا الجهاز فقط.</span></div>` };
  }
  const u = SY.user() || {};
  const mgr = SY.isManager();
  let html = `<div class="card acc-me"><span class="av">${esc((u.display || '?').charAt(0))}</span>` +
    `<span class="am"><b>${esc(u.display || '')}</b><span dir="ltr">${esc(u.username || '')}</span></span><span class="role-chip${mgr ? ' mgr' : ''}">${roleName(u.role)}</span></div>` +
    `<div class="list" style="margin-top:12px"><div id="acc-sync">${syncCard()}</div></div>` +
    '';
  if (mgr) {
    const team = SY.teamList();
    if (!team && !teamLoading && !teamError) {
      teamLoading = true;
      SY.loadTeam().catch(() => { teamError = true; }).then(() => { teamLoading = false; ctx.schedule(true); });
    }
    html += `<div class="section"><div class="section-h"><h3>الفريق</h3><button class="link" data-act="sb-team-new">${icon('user-plus', 's')}إضافة مشرف</button></div>` +
      (team ? `<div class="list">${team.map((x) => `<div class="row tap" data-act="sb-team-edit" data-id="${esc(x.id)}">` +
        portrait(x) +
        `<span class="rt"><b>${esc(x.display)}${x.active ? '' : ' <small class="t-red">(موقوف)</small>'}</b><span><bdi dir="ltr">${esc(x.username)}</bdi> · ${roleName(x.role)} · ${esc(ago(x.ago))}</span></span>` +
        `${icon('chevron-left', 's faint')}</div>`).join('')}</div>` +
        (team.length < 2 ? '<p class="faint login-hint">أضف مشرفًا ليسجّل من جهازه وترى كل شيء فورًا عندك.</p>' : '')
        : (teamError ? '<div class="card"><p class="faint">تعذّر تحميل الفريق.</p><button class="btn block" data-act="sb-team-retry">حاول مرة أخرى</button></div>' : '<div class="card cloud-wait"><div class="spin"></div></div>')) + '</div>';
  } else {
    html += '<p class="faint login-hint">الأسعار وإعدادات المحل يغيّرها المدير فقط.</p>';
  }
  return { tab: 'more', title: 'الحساب والمزامنة', back: true, html };
}

function teamSheet(x, ctx) {
  const isNew = !x;
  const body = `<div class="field"><label>الاسم (يظهر في السجل)</label><input class="input" name="display" value="${esc(x ? x.display : '')}" placeholder="مثلًا: علي" autocomplete="off"></div>` +
    (isNew ? `<div class="field"><label>اسم المستخدم (إنجليزي)</label><input class="input ltr" name="username" dir="ltr" autocapitalize="none" autocorrect="off" spellcheck="false" placeholder="ali" autocomplete="off"></div>` : '') +
    `<div class="field"><label>${isNew ? 'كلمة المرور' : 'كلمة مرور جديدة (اتركها فارغة لعدم التغيير)'}</label><input class="input ltr" name="password" type="password" dir="ltr" autocomplete="new-password" placeholder="6 أحرف على الأقل"></div>`;
  const helper = x && x.role !== 'manager';
  const foot = `<div class="btn-row"><button class="btn primary big" data-save>${icon('check')}${isNew ? 'إضافة' : 'حفظ'}</button>` +
    (helper ? `<button class="btn big" data-active>${icon(x.active ? 'lock' : 'lock-open')}${x.active ? 'إيقاف' : 'تفعيل'}</button>` : '') + '</div>' +
    (helper ? `<button class="btn ghost block danger-t" style="margin-top:8px" data-del>${icon('trash')}حذف الحساب</button>` : '');
  openSheet({
    title: isNew ? 'مشرف جديد' : x.display, body, foot,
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
  'pw-eye'(el) {
    const inp = el.parentNode.querySelector('input');
    inp.type = inp.type === 'password' ? 'text' : 'password';
    el.setAttribute('aria-label', inp.type === 'password' ? 'إظهار كلمة المرور' : 'إخفاء كلمة المرور');
    el.innerHTML = icon(inp.type === 'password' ? 'eye' : 'eye-off');
  },
  async 'sb-sync'(el, ctx) {
    try { await SY.syncNow({ loud: true }); toast('تمت المزامنة', { kind: 'ok' }); } catch (e) { toast(e.message, { kind: 'err' }); }
    ctx.schedule(true);
  },
  async 'sb-logout'(el, ctx) {
    if (store.pendingCount()) { toast('زامن التغييرات المعلّقة قبل تسجيل الخروج حفاظًا عليها.', { kind: 'err' }); return; }
    const ok = await confirmBox({
      title: 'الخروج من الحساب؟',
      text: 'تُمسح النسخة المتزامنة من هذا الجهاز وتبقى محفوظة في السحابة. ادخل من جديد لتعود.',
      ok: 'خروج',
    });
    if (!ok) return;
    await SY.logout();
    ctx.state('login').busy = false;
    location.replace('#/login');
    ctx.schedule();
  },
  'sb-team-retry'(el, ctx) { teamError = false; ctx.schedule(); },
  'sb-team-new'(el, ctx) { if (SY.isManager()) teamSheet(null, ctx); },
  'sb-team-edit'(el, ctx) {
    if (!SY.isManager()) return;
    const id = el.getAttribute('data-id');
    const x = (SY.teamList() || []).filter((t) => t.id === id)[0];
    if (x) teamSheet(x, ctx);
  },
};

async function submitAuth(ctx, fn, form) {
  const st = ctx.state('login');
  if (st.busy) return;
  st.busy = true; st.err = '';
  // Keep the same form mounted, including the typed credentials, until verification ends.
  const button = form && form.querySelector('[type=submit]');
  if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); button.textContent = 'جارٍ الدخول…'; }
  try {
    await fn();
    st.busy = false; st.username = ''; teamError = false;
    sfx.play('success'); haptic('success');
    if (ctx.go) ctx.go('#/'); else location.replace('#/');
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
    return submitAuth(ctx, () => SY.login(st.username, data.password, { background: true, confirmLegacy: async () => {
      const yes = await confirmBox({title:'بيانات قديمة على الهاتف',text:'قد تكون بيانات تجريبية أو قديمة وتؤثر على حسابات المحل. سنحفظ نسخة احتياطية منفصلة ثم نعتمد دفتر السحابة فقط. لن تُرفع البيانات القديمة.',ok:'اعتماد بيانات السحابة'});
      if (!yes) return false;
      await BK.makeInternal('restore');
      return true;
    } }), form);
  },
};

export const ROUTES5 = { login, 'cloud-wait': cloudWait, account };
