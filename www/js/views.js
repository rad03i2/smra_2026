// الشاشات: كل شاشة دالة ترجع { tab, title, back?, tools?, bare?, html }. لا مستمعات هنا (كل التفاعل عبر data-act / data-form / data-href).
// الأرقام كلها مشتقة من الحركات عبر M.ix() (calc.js) — لا شيء مخزّن.
import { icon, stepper } from './ui.js';
import { esc, fmtNum, fmtMoney, amountWords, fmtDate, fmtDay, fmtTime, relDays, whenDay, dayKey, now, countWord, DAY_FORMS, iqPhone, WEEKDAYS } from './util.js';
import * as store from './store.js';
import * as SY from './sync.js';
import * as M from './model.js';
import { groupByDay } from './calc.js';
import { kindOf, GROUPS, bottles, empties, saleTotal } from './kinds.js';
import { avatar } from './sheets.js';
import * as BK from './backup.js';
import * as UP from './update.js';
import { profileCard } from './views5.js';
import { locCard } from './views4.js';

const DAY = 86400000;

/* ---------------- أجزاء مشتركة ---------------- */
export function emptyState(ic, title, text, btn) {
  return `<div class="empty"><div class="ei">${icon(ic)}</div><h3>${esc(title)}</h3>` +
    (text ? `<p>${esc(text)}</p>` : '') + (btn || '') + '</div>';
}
export function sectionHead(title, link) {
  return `<div class="section-h"><h3>${esc(title)}</h3>${link || ''}</div>`;
}
export function stat(ic, label, val, sub, attrs, extra) {
  return `<div class="stat" ${attrs || ''}><span class="ghost">${icon(ic)}</span><div class="lbl"><span class="si">${icon(ic)}</span>${esc(label)}</div>` +
    `<div class="val">${val}</div><div class="sub">${sub}</div>${extra || ''}</div>`;
}
export function qaBtn(ic, label, color, act) {
  return `<button class="qa-btn" data-act="${act}"><span class="qi ${color}">${icon(ic)}</span>${esc(label)}</button>`;
}
export const money = (n) => `${fmtNum(n)}<small>د.ع</small>`;
export function dayLabel(ms) {
  const r = relDays(ms);
  return r === 'اليوم' || r === 'أمس' ? r : fmtDate(ms);
}
export const custCount = (n) => countWord(n, ['زبون واحد', 'زبونان', 'زبائن', 'زبونًا']);

/* ---------------- صف الحركة ---------------- */
function mvDetail(m, hide) {
  const n = m.full || 0, e = m.empty || 0, t = saleTotal(m), paid = m.paid || 0;
  const p = [];
  switch (m.kind) {
    case 'sale':
      p.push(bottles(n));
      if (e < n) p.push(`${n - e} أمانة`);
      if (e > n) p.push(`رجّع ${empties(e - n)}`);
      if (paid < t) p.push(paid ? `دفع ${hide ? '****' : fmtNum(paid)}` : 'دين');
      break;
    case 'sale_noempty':
      p.push(bottles(n) + (m.opening ? ' أمانة' : ' بلا قشر'));
      if (!m.opening && paid < t) p.push(paid ? `دفع ${hide ? '****' : fmtNum(paid)}` : 'دين');
      break;
    case 'empty_return': case 'empty_lend': case 'fac_send': p.push(empties(e)); break;
    case 'fac_recv': case 'fac_swap': p.push(bottles(n)); if (paid) p.push('دفع ' + (hide ? '****' : fmtNum(paid))); break;
    case 'purchase': case 'damage': p.push(bottles(n + e) + (e ? ' فارغة' : ' ممتلئة')); break;
    case 'adjust': if (n) p.push(`الممتلئ ${n > 0 ? '+' : ''}${n}`); if (e) p.push(`القشر ${e > 0 ? '+' : ''}${e}`); break;
    default: break;
  }
  if (m.category) p.push(m.category);
  if (m.note && !m.opening && m.note !== m.category) p.push(m.note);
  if (m.opening) p.push('رصيد سابق');
  if (m.source === 'command') p.push('⚡');
  return p.join(' · ');
}
function mvMain(m) {
  const a = m.amount || 0;
  switch (m.kind) {
    case 'sale': case 'sale_noempty': return m.opening ? ['', ''] : [fmtNum(saleTotal(m)), ''];
    case 'payment': return ['+' + fmtNum(a), 't-green'];
    case 'debt': return [fmtNum(a), 't-red'];
    case 'credit': return [fmtNum(a), 't-blue'];
    case 'refund': case 'expense': case 'fac_pay': case 'cash_out': return ['−' + fmtNum(a), 't-red'];
    case 'cash_in': return ['+' + fmtNum(a), 't-green'];
    case 'fac_recv': case 'fac_swap': case 'fac_debt': return a ? [fmtNum(a), ''] : ['', ''];
    default: return ['', ''];
  }
}
// o = { who: false (إخفاء الاسم), bal: true (رصيد الزبون بعد الحركة) }
export function mvRow(m, o) {
  o = o || {};
  const k = kindOf(m.kind);
  const who = o.who === false ? '' : M.whoOf(m);
  const main = mvMain(m);
  let sub = '';
  if (o.bal) {
    const af = M.ix().after[m.id];
    if (af && af.B != null) sub = af.B > 0 ? `<span class="t-red">الرصيد ${fmtNum(af.B)}</span>` : (af.B < 0 ? `<span class="t-blue">له ${fmtNum(-af.B)}</span>` : 'الرصيد 0');
    else if (af && af.FB != null) sub = af.FB > 0 ? `<span class="t-red">علينا ${fmtNum(af.FB)}</span>` : (af.FB < 0 ? `<span class="t-blue">لنا ${fmtNum(-af.FB)}</span>` : 'الرصيد 0');
  } else sub = esc(fmtTime(m.at));
  const det = mvDetail(m, o.hide);
  if (o.hide && main[0]) main[0] = '****';
  return `<div class="mv tap${m.deleted ? ' del' : ''}" data-act="mv" data-id="${m.id}"><span class="ri ${k.c}">${icon(k.icon)}</span>` +
    `<span class="mt"><b>${esc(k.label)}${who ? ' · ' + esc(who) : ''}</b><span>${esc(o.bal ? fmtTime(m.at) + (det ? ' · ' + det : '') : det)}</span></span>` +
    `<span class="me"><b class="${main[1]}">${main[0]}</b><span>${sub}</span></span></div>`;
}
export function timeline(moves, o) {
  return groupByDay(moves).map((g) => {
    return `<div class="day-h">${esc(dayLabel(g.at))}<span>${esc(fmtDate(g.at, true))}</span></div>` +
      `<div class="list">${g.items.map((m) => mvRow(m, o)).join('')}</div>`;
  }).join('');
}

/* ---------------- الرئيسية ---------------- */
function dismissed() {
  try { return JSON.parse(localStorage.getItem('gas.dismiss') || '{}'); } catch (e) { return {}; }
}
const amountText = (s, n, unit) => s.hideAmounts ? '****' : (unit ? money(n) : fmtNum(n));
function homeAlerts(x, s) {
  const out = [];
  const dm = dismissed();
  const today = dayKey(now());
  const add = (id, cls, ic, text, attrs) => {
    if (dm[id] === today) return;
    out.push(`<div class="alert ${cls} tap" ${attrs}>${icon(ic)}<span>${text}</span>` +
      `<button class="ax" data-act="dismiss" data-id="${id}" aria-label="إخفاء">${icon('x')}</button></div>`);
  };
  const hasData = x.moves.length > 0;
  if (x.issues.some((i) => i.code === 'negF' || i.code === 'negE' || i.code === 'owned')) add('issues', 'red', 'alert', 'في الأرقام شيء غير منطقي — اضغط للفحص', 'data-act="check"');
  if (hasData && x.F <= s.lowFullAlert) add('lowF', 'red', 'tank', x.F <= 0 ? 'نفد الممتلئ!' : `الممتلئ قليل: بقي ${fmtNum(x.F)} فقط`, 'data-act="fac-recv"');
  if (s.emptyPileAlert && x.E >= s.emptyPileAlert) add('pileE', 'amber', 'tank-o', `تجمّع ${fmtNum(x.E)} قشرة — وقت الإرسال للمعمل؟`, 'data-act="fac-send"');
  if (x.late) add('late', 'amber', 'clock', `${custCount(x.late)} دينهم متأخر أكثر من ${s.debtAgeAlertDays} يومًا`, 'data-act="go-cust" data-f="late"');
  const due = x.list.filter((c) => c.need && c.need.dueIn <= 0 && c.need.since < c.need.every * 3).length;
  if (due) add('need', 'blue', 'bell', `${custCount(due)} قد يحتاجون غازًا اليوم حسب عادتهم`, 'data-act="go-cust" data-f="need"');
  M.dueNotes().slice(0, 3).forEach((n) => {
    const who = n.customerId ? M.custName(n.customerId) : '';
    add('note:' + n.id, 'blue', 'bell-ring', esc(n.text) + (n.customerId && M.cstat(n.customerId).B > 0 ? ` — عليه ${amountText(s, M.cstat(n.customerId).B)}` : '') + (who && n.text.indexOf(who.split(' ')[0]) < 0 ? ` (${esc(who)})` : ''),
      `data-act="note-edit" data-id="${n.id}"`);
  });
  const tmr = dayKey(now() + DAY);
  M.openOrders().filter((o) => o.dueDate && o.dueDate <= tmr).slice(0, 2).forEach((o) => {
    const left = M.orderState(o).left;
    add('ord:' + o.id, 'amber', 'factory', `${o.dueDate < today ? 'متأخرة' : (o.dueDate === today ? 'اليوم' : 'غدًا')}: ${fmtNum(left)} قنينة من ${esc(M.facName(o.factoryId))}`, `data-href="#/factory/${o.factoryId}"`);
  });
  M.factories().forEach((f) => {
    const fb = M.fstat(f.id).FB;
    if (f.debtAlert && fb > f.debtAlert) add('fdebt:' + f.id, 'red', 'factory', `علينا لـ${esc(f.name)} ${amountText(s, fb)}`, `data-href="#/factory/${f.id}"`);
  });
  const lastBk = Math.max(s.lastExternalBackupAt || 0, 0);
  if (x.moves.length >= 10 && now() - lastBk > 7 * DAY) add('backup', 'blue', 'backup', lastBk ? `آخر نسخة خارج الهاتف ${relDays(lastBk)} — خذ نسخة الآن` : 'لم تأخذ نسخة احتياطية خارج الهاتف بعد', 'data-href="#/backup"');
  return out.length ? `<div class="section" style="margin-top:0;margin-bottom:14px">${out.join('')}</div>` : '';
}
function home() {
  const s = store.getSettings();
  const x = M.ix();
  const t = x.today;
  const lowPct = Math.min(100, Math.round((Math.max(0, x.F) / Math.max(1, s.lowFullAlert * 4)) * 100));
  const last = x.moves.slice(-6).reverse();
  const d0 = new Date(now());
  // الكارد الأخضر ملتصق بالشريط العلوي (يمتد لعرض الشاشة) — ثم التنبيهات والإجراءات
  const html = '<div class="hero flush">' +
    `<div class="hero-date"><span>${WEEKDAYS[d0.getDay()]} ${fmtDate(d0.getTime(), true)}</span>` +
    `<span class="hd-cash">في اليد <b class="amt">${amountText(s, x.cash)}</b></span></div><div class="hero-grid">` +
    stat('cash', 'نقد اليوم', `<span class="amt">${amountText(s, t.cashIn - t.cashOut, true)}</span>`, `دخل <span class="amt">${amountText(s, t.cashIn)}</span> · خرج <span class="amt">${amountText(s, t.cashOut)}</span>`, 'data-act="today"') +
    stat('debt', 'ديون الزبائن', `<span class="amt">${amountText(s, x.debtTotal, true)}</span>`, `على ${custCount(x.debtors)}`, 'data-act="go-cust" data-f="debt"') +
    stat('tank', 'ممتلئ', fmtNum(Math.max(0,x.F)), `حد التنبيه ${s.lowFullAlert}`, 'data-href="#/stock"', `<div class="meter"><i style="width:${lowPct}%"></i></div>`) +
    stat('tank-o', 'قشر', fmtNum(Math.max(0,x.E)), `عند المعامل: ${fmtNum(x.AF)}`, 'data-href="#/stock"') +
    '</div></div>' +
    '<div class="cols"><div class="col-a">' + homeAlerts(x, s).replace('margin-top:0;margin-bottom:14px', 'margin-top:16px;margin-bottom:0') +

    `<div class="section">${sectionHead('إجراءات سريعة')}<div class="qa">` +
    qaBtn('sale', 'بيع', 'c-green', 'sale') + qaBtn('cash', 'تسديد', 'c-blue', 'payment') + qaBtn('debt', 'دين', 'c-red', 'debt') +
    qaBtn('recycle', 'قشر رجع', 'c-gray', 'empty') + qaBtn('truck-send', 'إرسال للمعمل', 'c-amber', 'fac-send') +
    qaBtn('truck-recv', 'استلام من المعمل', 'c-green', 'fac-recv') + '<button class="qa-btn" data-href="#/factories"><span class="qi c-amber">'+icon('factory')+'</span>المعامل</button>' + qaBtn('route', 'جولة اليوم', 'c-blue', 'go-route') +
    '</div></div></div><div class="col-b">' +

    `<div class="section">${sectionHead('اليوم', '<button class="link" data-act="today">التقرير</button>')}<div class="card today tap" data-act="today">` +
    `<div class="cell"><b>${fmtNum(t.sold)}</b><span>بيع (قنينة)</span></div><div class="cell"><b class="amt">${amountText(s, t.profit)}</b><span>ربح</span></div>` +
    `<div class="cell"><b class="amt ${t.newDebt ? 't-red' : ''}">${amountText(s, t.newDebt)}</b><span>دين جديد</span></div><div class="cell"><b class="amt">${amountText(s, t.expenses)}</b><span>مصروف</span></div></div></div>` +

    `<div class="section">${sectionHead('آخر الحركات', last.length ? '<button class="link" data-href="#/log">الكل</button>' : '')}` +
    (last.length ? `<div class="list amt-list">${last.map((m) => mvRow(m, { hide: s.hideAmounts })).join('')}</div>`
      : '<div class="card">' + emptyState('history', 'لا حركات بعد', 'سجّل أول بيع من زر «سجّل» أو من الأزرار السريعة.',
        `<button class="btn primary" data-act="rec">${icon('bolt')}سجّل أول حركة</button>`) + '</div>') +
    '</div></div></div>';
  return { tab: 'home', title: s.shopName || 'وكيل الغاز', wide: true, html };
}

/* ---------------- الزبائن ---------------- */
export const CUST_FILTERS = [
  ['all', 'الكل'], ['debt', 'عليهم دين'], ['need', 'يحتاجون اليوم'], ['credit', 'له علينا'], ['held', 'عندهم أمانة'],
  ['late', 'متأخرون'], ['pinned', 'مهمّون'], ['nophone', 'بلا هاتف'],
];
export const CUST_SORTS = [['debt', 'الأكثر دينًا'], ['oldest', 'الأقدم دينًا'], ['recent', 'آخر تعامل'], ['alpha', 'أبجدي']];
const FILTER_FN = {
  all: () => true,
  debt: (c, s) => s.B > 0,
  credit: (c, s) => s.B < 0,
  held: (c, s) => s.H > 0,
  late: (c, s) => s.status === 'late',
  need: (c, s) => !!(s.need && s.need.dueIn <= 0 && s.need.since < s.need.every * 3),
  pinned: (c) => !!c.pinned,
  nophone: (c) => !c.phone,
};
const arabicSort = typeof Intl !== 'undefined' && Intl.Collator ? new Intl.Collator('ar').compare : (a,b) => a.localeCompare(b);
const SORT_FN = {
  debt: (a, b, sa, sb) => sb.B - sa.B,
  oldest: (a, b, sa, sb) => sb.debtDays - sa.debtDays || sb.B - sa.B,
  recent: (a, b, sa, sb) => sb.lastAt - sa.lastAt,
  alpha: (a, b) => arabicSort(a.name,b.name),
};
export function custRow(c, s) {
  let end;
  if (s.B > 0) end = `<b class="t-red">${amountText(store.getSettings(), s.B)}</b><span>${s.debtDays ? 'منذ ' + countWord(s.debtDays, DAY_FORMS) : 'اليوم'}</span>`;
  else if (s.B < 0) end = `<b class="t-blue">${amountText(store.getSettings(), -s.B)}</b><span>له علينا</span>`;
  else end = '<b class="t-green">✓</b><span>لا شيء</span>';
  if (s.H > 0) end += `<span class="hb">${icon('tank')}${s.H}</span>`;
  const reg = c.regionId ? M.regionName(c.regionId) : '';
  const sub = [reg, s.lastAt ? 'آخر تعامل ' + relDays(s.lastAt) : 'لا تعاملات بعد'].filter(Boolean).join(' · ');
  return `<div class="c-row tap amt-row" data-href="#/customer/${c.id}">${avatar(c.name, s.status)}` +
    `<span class="ct"><b>${esc(c.name)}${c.pinned ? icon('star-fill') : ''}</b><span>${esc(sub)}</span></span>` +
    `<span class="ce">${end}</span></div>`;
}
export function customerList(st) {
  const x = M.ix();
  const z = { B: 0, H: 0, status: 'clear', lastAt: 0, debtDays: 0, need: null };
  const f = FILTER_FN[st.filter] || FILTER_FN.all;
  const sf = SORT_FN[st.sort] || SORT_FN.debt;
  let list = M.searchCustomers(st.q || '');
  list = list.filter((c) => (!st.region || c.regionId === st.region) && f(c, x.cust[c.id] || z));
  list = list.slice().sort((a, b) => {
    if (!!b.pinned !== !!a.pinned) return b.pinned ? 1 : -1;
    return sf(a, b, x.cust[a.id] || z, x.cust[b.id] || z) || arabicSort(a.name,b.name);
  });
  return list;
}
function customers(p, ctx) {
  const st = ctx.state('customers', { filter: 'all', q: '', sort: 'debt', region: '', limit: 60 });
  // من إشعار: #/customers/late أو #/customers/held
  if (p[0] && st.fromRoute !== p[0] && CUST_FILTERS.some((f) => f[0] === p[0])) {
    st.fromRoute = p[0]; st.filter = p[0]; st.q = ''; st.region = '';
    if (p[0] === 'late') st.sort = 'oldest';
  } else if (!p[0]) st.fromRoute = '';
  const all = M.customers();
  if (!all.length) {
    return {
      tab: 'customers', title: 'الزبائن',
      html: '<div class="card">' + emptyState('users', 'لا زبائن بعد', 'أضف أول زبون، أو اكتب اسمه مباشرة في «سجّل» وسيُقترح إنشاؤه.',
        `<button class="btn primary" data-act="cust-new">${icon('user-plus')}أضف أول زبون</button>`) + '</div>',
    };
  }
  const regs = M.regions();
  const chips = CUST_FILTERS.map(([k, l]) =>
    `<button class="chip${st.filter === k ? ' on' : ''}" data-act="cust-filter" data-v="${k}">${esc(l)}</button>`).join('');
  const regChips = regs.length ? `<div class="chips">` +
    `<button class="chip sm${!st.region ? ' on' : ''}" data-act="cust-region" data-v="">${icon('map-pin', 's')}كل المناطق</button>` +
    regs.map((r) => `<button class="chip sm${st.region === r.id ? ' on' : ''}" data-act="cust-region" data-v="${r.id}">${esc(r.name)}</button>`).join('') + '</div>' : '';
  const html =
    '<div class="tools">' +
    `<input class="input" type="search" data-bind="customers.q" data-live="#cust-list" value="${esc(st.q)}" placeholder="ابحث بالاسم أو الهاتف…" autocomplete="off">` +
    `<button class="btn" data-act="cust-sort" aria-label="الترتيب">${icon('sort')}</button></div>` +
    regChips + `<div class="chips">${chips}</div>` +
    `<div id="cust-list">${custListHtml(st)}</div>` +
    `<button class="fab" data-act="cust-new" aria-label="زبون جديد">${icon('user-plus')}</button>`;
  return { tab: 'customers', title: 'الزبائن', html };
}
function custListHtml(st) {
  const list = customerList(st);
  const x = M.ix();
  const sortL = (CUST_SORTS.find((s) => s[0] === st.sort) || CUST_SORTS[0])[1];
  const debt = list.reduce((a, c) => a + Math.max(0, (x.cust[c.id] || { B: 0 }).B), 0);
  if (!list.length) return '<div class="card">' + emptyState('search', 'لا نتائج', st.q ? 'جرّب جزءًا من الاسم أو رقم الهاتف.' : 'لا زبائن في هذا الفلتر.') + '</div>';
  const shown = list.slice(0, st.limit || 60);
  return `<div class="count-l">${esc(custCount(list.length))}${debt ? ' · ديونهم ' + fmtNum(debt) : ''} · ${esc(sortL)}</div>` +
    `<div class="list">${shown.map((c) => custRow(c, x.cust[c.id] || { B: 0, H: 0, status: 'clear', lastAt: 0 })).join('')}</div>` +
    (list.length > shown.length ? `<button class="btn block" style="margin-top:10px" data-act="cust-more">عرض المزيد (${fmtNum(list.length - shown.length)})</button>` : '');
}

/* ---------------- صفحة الزبون ---------------- */
// رقم عراقي 07xx → 9647xx لواتساب
export const waNumber = iqPhone;
const TYPE_L = { home: 'بيت', shop: 'محل', restaurant: 'مطعم', other: '' };
/** « (2 منزلية، 1 صناعية)» */
function heldByType(s) {
  const parts = M.types().filter((t) => (s.Ht || {})[t.id]).map((t) => s.Ht[t.id] + ' ' + (t.short || t.name));
  return parts.length > 1 ? ' (' + parts.join('، ') + ')' : (parts.length ? ' — ' + parts[0].replace(/^\d+ /, '') : '');
}
function customer(p, ctx) {
  const id = p[0];
  const c = store.get('customers', id);
  if (!c || c.deleted) {
    return {
      tab: 'customers', title: 'الزبون', back: true,
      html: '<div class="card">' + emptyState('user', c ? 'هذا الزبون محذوف' : 'الزبون غير موجود', c ? 'يمكنك استرجاعه مع كل حركاته.' : '',
        c ? `<button class="btn primary" data-act="restore" data-t="customers" data-id="${c.id}">${icon('restore')}استرجاع</button>` : '') + '</div>',
    };
  }
  const st = ctx.state('cust:' + id, { limit: 40 });
  const s = M.cstat(id);
  const moves = M.movesOf('customerId', id);
  const sub = [TYPE_L[c.type] || '', c.regionId ? M.regionName(c.regionId) : '', c.address || ''].filter(Boolean).join(' · ');
  const wa = waNumber(c.phone);
  const head = `<div class="c-head">${avatar(c.name, s.status)}<div class="ct"><h2>${esc(c.name)}${c.pinned ? ' ' + icon('star-fill', 's t-amber') : ''}</h2>` +
    `<span>${esc(sub || (c.phone ? '' : 'بلا هاتف'))}${c.phone ? (sub ? ' · ' : '') + '<span class="ltr">' + esc(c.phone) + '</span>' : ''}</span></div>` +
    (c.phone ? `<div class="c-acts"><a class="icon-btn" href="tel:${esc(c.phone)}" aria-label="اتصال">${icon('phone')}</a>` +
      (wa ? `<button class="icon-btn wa" data-act="wa" data-cid="${id}" aria-label="واتساب">${icon('whatsapp')}</button>` : '') + '</div>' : '') + '</div>';
  let bl, bv, bw = '', bs = [];
  if (s.B > 0) { bl = 'عليه'; bv = s.B; bw = amountWords(s.B); bs.push(s.debtDays ? 'أقدم دين غير مسدد منذ ' + countWord(s.debtDays, DAY_FORMS) : 'دين من اليوم'); }
  else if (s.B < 0) { bl = 'له علينا'; bv = -s.B; bw = amountWords(-s.B); bs.push('يُخصم تلقائيًا من مشترياته القادمة'); }
  else { bl = 'الحساب'; bv = 0; bw = 'لا شيء عليه'; }
  if (s.lastPayAt) bs.push(`آخر تسديد ${fmtNum(s.lastPayAmount)} ${relDays(s.lastPayAt)}`);
  if (c.creditLimit && s.B > c.creditLimit) bs.push(`تجاوز حد الدين (${fmtNum(c.creditLimit)})`);
  const bal = `<div class="bal ${s.status === 'clear' ? '' : s.status}"><div class="bl">${bl}</div>` +
    `<div class="bv">${fmtNum(bv)} <small>د.ع</small></div><div class="bw">${esc(bw)}</div>` +
    (bs.length ? `<div class="bs">${esc(bs.join(' · '))}</div>` : '') + '</div>';
  const held = s.H > 0
    ? `<div class="held">${icon('tank')}<span>عنده ${esc(bottles(s.H))} أمانة${M.multi() ? esc(heldByType(s)) : ''}</span><button class="btn" data-act="empty" data-cid="${id}">رجّع قشر</button></div>`
    : (s.H < 0 ? `<div class="held">${icon('alert')}<span>رجّع ${esc(empties(-s.H))} أكثر مما عنده — راجع الحركات</span></div>` : '');
  const act = (ic, l, a, cls) => `<button class="qa-btn" data-act="${a}" data-cid="${id}"><span class="qi ${cls}">${icon(ic)}</span>${l}</button>`;
  const acts = '<div class="acts4">' + act('sale', 'بيع', 'sale', 'c-green') + act('cash', 'تسديد', 'payment', 'c-blue') +
    act('debt', 'دين', 'debt', 'c-red') + act('recycle', 'قشر رجع', 'empty', 'c-gray') + '</div>' +
    `<div class="acts2 two"><button class="btn" data-act="credit" data-cid="${id}">${icon('credit', 's')}له علينا</button>` +
    `<button class="btn" data-act="refund" data-cid="${id}">${icon('undo', 's')}إرجاع مال</button>` +
    `<button class="btn" data-act="empty-lend" data-cid="${id}">${icon('tank-o', 's')}إعارة قشر</button>` +
    `<button class="btn" data-act="note-new" data-cid="${id}">${icon('bell', 's')}ملاحظة/تذكير</button>` +
    `<button class="btn" data-act="statement" data-cid="${id}">${icon('statement', 's')}كشف حساب</button>` +
    (s.B > 0 && wa ? `<button class="btn" data-act="wa" data-cid="${id}">${icon('whatsapp', 's')}تذكير بالدين</button>` : `<button class="btn" data-act="wa" data-cid="${id}"${wa ? '' : ' disabled'}>${icon('whatsapp', 's')}واتساب</button>`) + '</div>';
  const need = s.need ? (s.need.dueIn <= 0 ? `<b class="t-amber">اليوم</b>` : `<b>بعد ${fmtNum(s.need.dueIn)}</b>`) : '<b>—</b>';
  const stats = `<div class="section"><div class="stats"><div><b>${fmtNum(s.qty || 0)}</b><span>قنينة كل الوقت</span></div>` +
    `<div><b>${fmtNum(s.qtyMonth || 0)}</b><span>هذا الشهر</span></div>` +
    `<div>${need}<span>${s.need ? `يأخذ كل ${countWord(s.need.every, DAY_FORMS)}` : 'الحاجة القادمة'}</span></div></div></div>`;
  const nts = M.notes().filter((n) => n.customerId === id && !n.done);
  const note = (c.note ? `<div class="note info" style="margin-top:12px">${icon('notes')}<span>${esc(c.note)}</span></div>` : '') +
    nts.map((n) => `<div class="note ${n.remindAt && n.remindAt < now() ? 'warn' : 'info'} tap" style="margin-top:8px" data-act="note-edit" data-id="${n.id}">${icon(n.remindAt ? 'bell' : 'notes')}` +
      `<span>${esc(n.text)}${n.remindAt ? ` <b>· ${esc(whenDay(n.remindAt))} ${esc(fmtTime(n.remindAt))}</b>` : ''}</span></div>`).join('');
  const shown = moves.slice(-st.limit);
  const tl = moves.length
    ? `<div class="section">${sectionHead('كشف الحساب', `<span class="faint" style="font-size:.8rem">${fmtNum(moves.length)} حركة</span>`)}` +
      timeline(shown, { who: false, bal: true }) +
      (moves.length > shown.length ? `<button class="btn block" style="margin-top:10px" data-act="cust-tl-more" data-id="${id}">حركات أقدم (${fmtNum(moves.length - shown.length)})</button>` : '') + '</div>'
    : `<div class="section"><div class="card">${emptyState('history', 'لا حركات بعد', 'سجّل أول بيع لهذا الزبون.')}</div></div>`;
  return {
    tab: 'customers', title: c.name, back: true,
    tools: `<button class="tb-btn" data-act="cust-menu" data-id="${id}" aria-label="خيارات">${icon('dots-v')}</button>`,
    html: `<div class="customer-detail"><div class="customer-overview">${head}${bal}</div>${held}<div class="customer-actions">${sectionHead('العمليات')}${acts}</div>${stats}${note}${tl}</div>`,
  };
}

/* ---------------- المخزون ---------------- */
function stockCard(ic, color, label, val, sub, attrs) {
  return `<div class="sc tap" ${attrs || ''}><div class="sh"><span class="dot ${color}">${icon(ic)}</span>${esc(label)}</div>` +
    `<div class="sv">${fmtNum(val)}</div><div class="ss">${esc(sub)}</div></div>`;
}
function stock() {
  const x = M.ix();
  const tot = Math.max(1, Math.max(0, x.F) + Math.max(0, x.E) + Math.max(0, x.AF) + Math.max(0, x.H));
  const w = (v) => (Math.max(0, v) / tot * 100).toFixed(1) + '%';
  const facs = M.factories();
  const held = x.list.filter((c) => c.H > 0 && M.cust(c.id) && !M.cust(c.id).walkIn).sort((a, b) => b.H - a.H);
  const issues = x.issues.filter((i) => i.code !== 'orphans');
  const lastCount = Math.max(store.getSettings().lastCountAt || 0, (x.moves.filter((m) => m.kind === 'adjust').pop() || { at: 0 }).at);
  const html =
    (issues.length ? `<div class="alert red tap" data-act="check" style="margin-bottom:12px">${icon('alert')}<span>${esc(issues[0].text)}</span></div>` : '') +
    '<div class="stock-banner"><div><span>المخزون الحالي</span><b>' + fmtNum(Math.max(0,x.F)) + ' <small>قنينة جاهزة للبيع</small></b></div><span class="stock-emblem">' + icon('tank') + '</span></div><div class="stock-grid refreshed">' +
    stockCard('tank', 'c-green', 'ممتلئ', Math.max(0,x.F), 'جاهزة للبيع', 'data-act="stock-adjust"') +
    stockCard('tank-o', 'c-gray', 'قشر', Math.max(0,x.E), 'فارغة في يدي', 'data-act="fac-send"') +
    stockCard('factory', 'c-amber', 'عند المعامل', Math.max(0,x.AF), 'أُرسلت ولم ترجع', 'data-act="fac-recv"') +
    stockCard('users', 'c-blue', 'أمانة عند الزبائن', Math.max(0,x.H), `عند ${custCount(x.heldCount)}`, 'data-act="go-cust" data-f="held"') +
    '</div>' +
    '<div class="card" style="margin-top:12px"><div style="display:flex;align-items:center;justify-content:space-between">' +
    `<b>كل القناني التي أملكها</b><b class="num" style="font-size:1.3rem">${fmtNum(Math.max(0,x.owned))}</b></div>` +
    `<div class="bar4"><i style="width:${w(x.F)};background:var(--primary)"></i><i style="width:${w(x.E)};background:var(--gray)"></i>` +
    `<i style="width:${w(x.AF)};background:var(--amber)"></i><i style="width:${w(x.H)};background:var(--blue)"></i></div>` +
    '<p class="faint" style="font-size:.82rem;margin-top:8px">هذا الرقم ثابت إلا عند الشراء أو التلف أو الجرد.' +
    ` ${lastCount ? 'آخر جرد ' + esc(relDays(lastCount)) + '.' : 'لم تُجرِ جردًا بعد.'}</p></div>` +
    locCard() +
    `<div class="section"><div class="btn-row"><button class="btn" data-act="stock-adjust">${icon('list')}جرد فعلي</button>` +
    `<button class="btn" data-act="stock-purchase">${icon('plus')}شراء قناني</button></div>` +
    `<div class="btn-row" style="margin-top:10px"><button class="btn" data-act="stock-damage">${icon('alert')}تلف/فقد</button>` +
    `<button class="btn" data-act="check">${icon('shield')}فحص الأرقام</button></div>` +
    "</div>" +
    `<div class="section">${sectionHead('المعامل', facs.length ? '<button class="link" data-href="#/factories">الكل</button>' : '')}` +
    (facs.length ? '<div class="list">' + facs.map((f) => {
      const fs = M.fstat(f.id);
      const bal = fs.FB > 0 ? `<span class="t-red">علينا له ${fmtNum(fs.FB)}</span>` : (fs.FB < 0 ? `<span class="t-blue">لنا عنده ${fmtNum(-fs.FB)}</span>` : 'الحساب صافٍ');
      return `<div class="row tap" data-href="#/factory/${f.id}"><span class="ri c-amber">${icon('factory')}</span>` +
        `<span class="rt"><b>${esc(f.name)}</b><span>${bal}</span></span>` +
        `<span class="re"><b class="num">${fmtNum(Math.max(0,fs.AF))}</b>&nbsp;<span class="faint" style="font-size:.75rem">قشرة عنده</span></span></div>`;
    }).join('') + '</div>'
      : `<div class="card">${emptyState('factory', 'لا معامل بعد', 'أضف المعمل عند أول إرسال قشر.', `<button class="btn primary" data-act="fac-send">${icon('truck-send')}إرسال قشر</button>`)}</div>`) + '</div>' +
    (held.length ? `<div class="section">${sectionHead('الأمانات عند الزبائن')}<div class="list">` +
      held.slice(0, 15).map((c) => {
        const cc = M.cust(c.id);
        return `<div class="c-row tap amt-row" data-href="#/customer/${c.id}">${avatar(cc.name, c.status)}<span class="ct"><b>${esc(cc.name)}</b>` +
          `<span>${c.lastAt ? 'آخر تعامل ' + esc(relDays(c.lastAt)) : ''}</span></span><span class="ce"><span class="hb">${icon('tank')}${c.H}</span></span></div>`;
      }).join('') + '</div>' +
      (held.length > 15 ? `<button class="btn block" style="margin-top:10px" data-act="go-cust" data-f="held">الكل (${held.length})</button>` : '') + '</div>' : '');
  return {
    tab: 'stock', title: 'المخزون',
    tools: `<button class="tb-btn" data-act="alerts-set" aria-label="حدود التنبيه">${icon('bell')}</button>`,
    html,
  };
}

/* ---------------- المزيد ---------------- */
export function moreItem(ic, color, title, sub, attrs) {
  return `<div class="set-item tap row" ${attrs}><span class="si ${color}">${icon(ic)}</span>` +
    `<span class="st"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</span>${icon('chevron-left', 's faint')}</div>`;
}
function more(p, ctx) {
  const u = SY.user();
  const html = profileCard(u) +
    (SY.available() ? '<div class="list" style="margin-bottom:12px">' +
      moreItem('cloud', 'c-blue', 'الحساب والمزامنة', u ? u.display + ' · ' + (u.role === 'manager' ? 'المدير' + (SY.teamList() ? ' · الفريق ' + SY.teamList().length : '') : 'مشرف') : '', 'data-href="#/account"') + '</div>' : '') +
    '<div class="list">' +
    moreItem('tag', 'c-green', 'الأسعار', 'سعر القنينة بالفترات وسعر التعبئة', 'data-href="#/prices"') +
    moreItem('map-pin', 'c-blue', 'المناطق', 'ترتيب المناطق وزبائن كل منطقة', 'data-href="#/regions"') +
    moreItem('history', 'c-gray', 'سجل النشاط', 'كل حركة مع التراجع وسلة المحذوفات', 'data-href="#/log"') +
    moreItem('stock', 'c-amber', 'المخزون والجرد', 'شراء، تلف، جرد، فحص الأرقام', 'data-href="#/stock"') +
    '</div><div class="list" style="margin-top:12px">' +
    moreItem('chart', 'c-green', 'التقارير والأرباح', 'يوم، أسبوع، شهر، مخصص', 'data-href="#/reports"') +
    moreItem('factory', 'c-amber', 'المعامل', 'الحساب، القشر عندهم، الطلبيات والحصة', 'data-href="#/factories"') +
    moreItem('expense', 'c-red', 'المصروفات', 'حسب الشهر والفئة', 'data-href="#/expenses"') +
    moreItem('notes', 'c-blue', 'الملاحظات والتذكيرات', notesSub(), 'data-href="#/notes"') +
    moreItem('route', 'c-blue', 'جولة اليوم', 'زبائن المنطقة بالترتيب ومن يحتاج اليوم', 'data-href="#/route"') +
    '</div><div class="list" style="margin-top:12px">' +
    moreItem('backup', 'c-green', 'النسخ الاحتياطي', backupSub(), 'data-href="#/backup"') +
    moreItem('settings', 'c-gray', 'الإعدادات', 'المظهر، الخط، الأصوات، «سجّل»', 'data-href="#/settings"') +
    moreItem('cloud-down', 'c-blue', 'تحديث التطبيق', updSub(ctx), 'data-href="#/update"') +
    '</div>' + versionLine(ctx);
  return { tab: 'more', title: 'المزيد', html };
}
function typesSub() {
  const t = M.types().length;
  return (t > 1 ? t + ' أنواع' : 'نوع واحد') + (M.useWh() ? ' · السيارة والمخزن' : ' · أضف نوعًا أو مخزنًا');
}
function updSub(ctx) {
  const u = UP.state;
  if (u.result === 'new' && u.latest) return 'الإصدار ' + u.latest.n + ' متوفر — اضغط للتنزيل';
  return 'ابحث عن أحدث إصدار ونزّله · المثبّت ' + (ctx.appInfo.build || 'تطوير');
}
function notesSub() {
  const d = M.dueNotes().length;
  return d ? `${d} تذكير مستحق` : 'تذكير بوقت يصل كإشعار';
}
function backupSub() {
  const s = store.getSettings();
  return s.lastExternalBackupAt ? 'آخر نسخة خارجية ' + relDays(s.lastExternalBackupAt) : 'تصدير واستعادة — لم تُؤخذ نسخة خارجية بعد';
}
function versionLine(ctx) {
  const i = ctx.appInfo;
  return `<div class="ver">وكيل الغاز · الإصدار <b class="num">${esc(i.build || 'تطوير')}</b>` +
    `<br>WebView ${esc(String(window.__wv || '?'))} · قاعدة البيانات ${store.status.memOnly ? '<span class="t-red">في الذاكرة فقط!</span>' : 'IndexedDB'}</div>`;
}

/* ---------------- الإعدادات ---------------- */
export function seg(name, cur, opts, type) {
  return `<div class="seg">${opts.map(([v, l, ic]) =>
    `<button class="${String(cur) === String(v) ? 'on' : ''}" data-act="set" data-k="${name}" data-v="${v}"${type ? ` data-type="${type}"` : ''}>${ic ? icon(ic) : ''}${esc(l)}</button>`).join('')}</div>`;
}
function storageItem(per, native) {
  let ic = 'shield', c = 'c-green', t = 'التخزين محمي من المسح التلقائي';
  if (!per && native) { ic = 'database'; c = 'c-blue'; t = 'البيانات محفوظة داخل التطبيق'; }
  else if (per === false) { ic = 'alert'; c = 'c-amber'; t = 'المتصفح قد يمسح البيانات عند امتلاء الذاكرة'; }
  else if (per == null) { ic = 'clock'; c = 'c-gray'; t = 'جارٍ فحص حماية التخزين…'; }
  return `<div class="set-item"><span class="si ${c}">${icon(ic)}</span><span class="st"><b>${t}</b>` +
    '<span>كل حركة تُكتب فورًا مع مرآة احتياطية، ونسخة يومية داخلية تلقائية.</span></span></div>';
}
function settings(p, ctx) {
  const s = store.getSettings();
  const per = store.status.persisted;
  const html =
    (SY.connected() && !SY.isManager() ? `<div class="note info" style="margin-bottom:12px">${icon('cloud')}<span>معلومات المحل والتنبيهات المشتركة يغيّرها المدير فقط — تعديلك هنا يبقى على جهازك.</span></div>` : '') +
    `<div class="list"><div class="set-block"><div class="bl">${icon('user')}معلوماتك (تظهر في الإيصالات لاحقًا)</div>` +
    `<div class="field"><input class="input" data-setting="shopName" value="${esc(s.shopName || '')}" placeholder="اسمك أو اسم المحل" autocomplete="off"></div>` +
    `<div class="field" style="margin:0"><input class="input ltr-in" type="tel" inputmode="tel" data-setting="shopPhone" value="${esc(s.shopPhone || '')}" placeholder="رقم الهاتف" autocomplete="off"></div></div></div>` +

    `<div class="section">${sectionHead('المظهر')}<div class="list">` +
    `<div class="set-block"><div class="bl">${icon('sun-moon')}الثيم</div>` +
    seg('theme', s.theme, [['auto', 'تلقائي', 'device'], ['light', 'فاتح', 'sun'], ['dark', 'داكن', 'moon']]) + '</div>' +
    `<div class="set-block"><div class="bl">${icon('text-size')}حجم الخط</div>` +
    seg('fs', s.fs, [[1, 'عادي'], [2, 'كبير'], [3, 'كبير جدًا']], 'num') + '</div></div></div>' +

    `<div class="section">${sectionHead('الأصوات والاهتزاز')}<div class="list">` +
    `<div class="set-block"><div class="bl">${icon('volume')}الأصوات</div>` +
    seg('sounds', s.sounds ? 1 : 0, [[1, 'مفعّلة'], [0, 'صامتة']], 'bool') + '</div>' +
    (s.sounds ? `<div class="set-block"><div class="bl">${icon('volume')}مستوى الصوت</div>` +
      seg('volume', s.volume, [[0.4, 'منخفض'], [0.7, 'متوسط'], [1, 'عالٍ']], 'num') +
      `<div class="chips wrap" style="margin-top:10px">${[['tap', 'نقرة'], ['success', 'إكمال'], ['error', 'فشل'], ['person', 'إضافة شخص'], ['notify', 'إشعار']]
        .map(([n, l]) => `<button class="chip sm" data-act="snd-test" data-n="${n}">${icon('volume', 's')}${l}</button>`).join('')}</div></div>` : '') +
    `<div class="set-block"><div class="bl">${icon('vibrate')}الاهتزاز</div>` +
    seg('haptics', s.haptics ? 1 : 0, [[1, 'مفعّل'], [0, 'معطّل']], 'bool') + '</div></div></div>' +

    `<div class="section">${sectionHead('«سجّل»')}<div class="list">` +
    moreItem('mic', 'c-green', 'الإدخال الصوتي', 'خدمة الهاتف وتجربة الميكروفون', 'data-href="#/voice"') +
    moreItem('volume', 'c-blue', 'صوت مساعد سمرة', 'اختيار صوت عربي وتجربته', 'data-act="assistant-voices"') +
    `<div class="set-block"><div class="bl">${icon('bolt')}«دفع 25» تعني</div>` +
    seg('smallNumbersAreThousands', s.smallNumbersAreThousands ? 1 : 0, [[1, '25,000 (آلاف)'], [0, '25 دينار']], 'bool') + '</div>' +
    `<div class="set-block"><div class="bl">${icon('cash')}البيع بلا ذكر الدفع يُسجَّل</div>` +
    seg('defaultPayMode', s.defaultPayMode, [['full', 'مدفوع نقدًا'], ['debt', 'دين']]) + '</div></div></div>' +

    `<div class="section">${sectionHead('الحسابات')}<div class="list">` +
    moreItem('tag', 'c-green', 'الأسعار', '', 'data-href="#/prices"') +
    moreItem('bell', 'c-amber', 'حدود التنبيه', `الممتلئ ${s.lowFullAlert} · القشر ${s.emptyPileAlert} · الدين ${s.debtAgeAlertDays} يومًا`, 'data-act="alerts-set"') +
    moreItem('wallet', 'c-blue', 'النقد الافتتاحي', fmtMoney(s.cashOpening || 0), 'data-act="cash-opening"') +
    moreItem('bell-ring', 'c-amber', 'الإشعارات', 'الملخص اليومي، التذكيرات، الديون القديمة…', 'data-href="#/notify"') +
    '</div></div>' +

    `<div class="section">${sectionHead('الوصل والمشاركة والأمان')}<div class="list">` +
    moreItem('printer', 'c-green', 'الوصل والطابعة', s.printer ? 'الطابعة: ' + s.printer.name + (s.autoPrint ? ' · طباعة تلقائية' : '') : 'اختيار طابعة البلوتوث، الطباعة التلقائية', 'data-href="#/printer"') +
    moreItem('whatsapp', 'c-green', 'رسالة تذكير الدين', 'القالب الذي يُرسل بواتساب', 'data-act="wa-template"') +
    moreItem('contacts', 'c-blue', 'تصدير الأرقام إلى جهات الهاتف', 'حتى يفتح واتساب محادثة الزبون مع الوصل', 'data-act="contacts-export"') +
    moreItem('lock', 'c-amber', 'القفل وإخفاء المبالغ', s.lock ? (s.lockMode === 'pin' ? 'مفعّل برمز خاص' : 'مفعّل بالبصمة/رمز الهاتف') : 'غير مفعّل', 'data-href="#/security"') +
    '</div></div>' +

    `<div class="section">${sectionHead('حفظ البيانات')}<div class="list">` +
    storageItem(per, ctx.isNative) +
    moreItem('backup', 'c-green', 'النسخ الاحتياطي', backupSub(), 'data-href="#/backup"') +
    `<div class="set-item"><span class="si c-blue">${icon('database')}</span><span class="st"><b>قاعدة البيانات</b>` +
    `<span>${store.status.memOnly ? 'تعمل في الذاكرة فقط — ' + esc(store.status.error) : 'IndexedDB · نسخة البنية ' + store.SCHEMA_VER}</span></span></div>` +
    '</div></div>' +
    `<div class="section">${sectionHead('عن التطبيق')}<div class="list">` +
    moreItem('cloud-down', 'c-blue', 'تحديث التطبيق', 'الإصدار المثبّت ' + (ctx.appInfo.build || 'تطوير'), 'data-href="#/update"') +
    '</div></div>' + versionLine(ctx);
  return { tab: 'more', title: 'الإعدادات', back: true, html };
}

/* ---------------- المناطق ---------------- */
function regions() {
  const regs = M.regions();
  const x = M.ix();
  const cs = M.customers();
  const html = regs.length
    ? '<div class="list">' + regs.map((r, i) => {
      const mine = cs.filter((c) => c.regionId === r.id);
      const debt = mine.reduce((a, c) => a + Math.max(0, (x.cust[c.id] || { B: 0 }).B), 0);
      return `<div class="row"><span class="ri c-blue tap" data-act="go-region" data-id="${r.id}">${icon('map-pin')}</span>` +
        `<span class="rt tap" data-act="go-region" data-id="${r.id}"><b>${esc(r.name)}</b><span>${esc(custCount(mine.length))}${debt ? ' · ديون ' + fmtNum(debt) : ''}</span></span>` +
        `<button class="tb-btn" style="width:40px;height:40px;color:var(--ink3)" data-act="region-edit" data-id="${r.id}" aria-label="تعديل">${icon('edit', 's')}</button>` +
        `<span class="ord"><button class="up" data-act="region-move" data-id="${r.id}" data-d="-1" aria-label="لأعلى"${i === 0 ? ' disabled' : ''}>${icon('chevron-down', 's')}</button>` +
        `<button data-act="region-move" data-id="${r.id}" data-d="1" aria-label="لأسفل"${i === regs.length - 1 ? ' disabled' : ''}>${icon('chevron-down', 's')}</button></span></div>`;
    }).join('') + '</div><p class="faint" style="font-size:.82rem;margin:10px 6px">الترتيب هنا هو ترتيب جولتك اليومية (يُستعمل في «جولة اليوم» لاحقًا).</p>'
    : '<div class="card">' + emptyState('map-pin', 'لا مناطق بعد', 'قسّم زبائنك حسب الحي أو الشارع لتسهيل الجولة.', `<button class="btn primary" data-act="region-new">${icon('plus')}أضف منطقة</button>`) + '</div>';
  return { tab: 'more', title: 'المناطق', back: true, html: html + (regs.length ? `<button class="fab" data-act="region-new" aria-label="منطقة جديدة">${icon('plus')}</button>` : '') };
}

/* ---------------- الأسعار ---------------- */
function periodRows(table, list, cur) {
  return list.slice().sort((a, b) => (a.from < b.from ? 1 : -1)).map((pp) =>
    `<div class="tl-item tap${cur && cur.id === pp.id ? ' cur' : ''}" data-act="price-edit" data-t="${table}" data-id="${pp.id}"><span class="dot"></span>` +
    `<span class="rt" style="flex:1;min-width:0"><b class="num">${fmtMoney(pp.price)}</b><span class="faint" style="display:block;font-size:.8rem">` +
    `من ${esc(fmtDay(pp.from))} ${pp.to ? '← ' + esc(fmtDay(pp.to)) : '← الآن'}${pp.priceNoEmpty ? ' · بلا قشر ' + fmtNum(pp.priceNoEmpty) : ''}${pp.regionPrices ? ' · أسعار مناطق' : ''}</span></span>` +
    `${icon('chevron-left', 's faint')}</div>`).join('');
}
function prices(params, ctx) {
  // المرحلة 4: الأسعار لكل نوع قنينة (شرائح النوع حين توجد أنواع متعددة)
  const pst = ctx.state('prices', { typeId: '' });
  const defT = M.typeId();
  const multi = M.multi();
  if (!pst.typeId || !store.get('cylTypes', pst.typeId)) pst.typeId = defT;
  const tid = multi ? pst.typeId : defT;
  const ofT = (pp) => !multi || (pp.typeId || defT) === tid;
  const cur = M.currentPeriod('prices', ofT);
  const p = M.priceNow(null, now(), false, tid);
  const fills = store.all('fillPrices').filter((f) => !f.factoryId && ofT(f));
  const fcur = M.currentPeriod('fillPrices', (f) => !f.factoryId && ofT(f));
  const fillNow = M.costNow(now(), null, tid);
  const list = store.all('prices').filter(ofT);
  const tchips = multi ? '<div class="chips wrap" style="margin-bottom:12px">' + M.types().map((t) =>
    `<button class="chip${t.id === tid ? ' on' : ''}" data-act="price-type" data-id="${t.id}">${icon('tank', 's')}${esc(t.name)}</button>`).join('') + '</div>' : '';
  const html = tchips +
    (p.price
      ? `<div class="card pc"><div class="pl">سعر القنينة الآن</div><div class="pv">${fmtNum(p.price)} <small style="font-size:.9rem">د.ع</small></div>` +
        `<div class="faint" style="font-size:.85rem">${esc(amountWords(p.price))}</div>` +
        `<div class="ps">${cur ? 'منذ ' + esc(fmtDay(cur.from)) : 'آخر سعر مسجّل (لا فترة مفتوحة)'}${p.period && p.period.priceNoEmpty ? ' · بلا قشر ' + fmtNum(p.period.priceNoEmpty) : ''}</div></div>`
      : `<div class="note warn">${icon('alert')}<span>لا يوجد سعر للقنينة اليوم — البيع سيطلب السعر كل مرة.</span></div>`) +
    `<div class="section"><button class="btn primary block big" data-act="price-new" data-t="prices" data-type="${tid}">${icon('plus')}تغيير السعر (فترة جديدة)</button>` +
    '<p class="faint" style="font-size:.82rem;margin:8px 6px">الحركات القديمة تحتفظ بسعرها. لسعر زبون معيّن: من صفحة الزبون ← تعديل ← سعر خاص.</p></div>' +
    (list.length ? `<div class="section">${sectionHead('فترات السعر')}<div class="list">${periodRows('prices', list, cur)}</div></div>` : '') +
    `<div class="section">${sectionHead('سعر التعبئة (تكلفة القنينة من المعمل)', `<button class="link" data-act="price-new" data-t="fillPrices" data-type="${tid}">${icon('plus', 's')}جديد</button>`)}` +
    (fillNow != null
      ? `<div class="card pc"><div class="pl">تكلفة التعبئة الآن</div><div class="pv">${fmtNum(fillNow)} <small style="font-size:.9rem">د.ع</small></div>` +
        `<div class="ps">${p.price ? 'ربح القنينة ≈ ' + fmtNum(p.price - fillNow) : ''}</div></div>`
      : `<div class="note info">${icon('info')}<span>بلا سعر تعبئة لا يُحسب الربح بدقة. أضفه مرة واحدة.</span></div>`) +
    (fills.length ? `<div class="list" style="margin-top:10px">${periodRows('fillPrices', fills, fcur)}</div>` : '') + '</div>';
  return { tab: 'more', title: 'الأسعار', back: true, html };
}

/* ---------------- سجل النشاط وسلة المحذوفات ---------------- */
const MOVE_KINDS = {};
GROUPS.forEach((g) => { if (g[2]) g[2].forEach((k) => { MOVE_KINDS[k] = g[0]; }); });
function logList(st) {
  const qn = (st.q || '').trim();
  let list = store.all('log').slice().sort((a, b) => b.at - a.at);
  if (st.group && st.group !== 'all') list = list.filter((l) => (MOVE_KINDS[l.kind] || 'other') === st.group);
  if (qn) list = list.filter((l) => String(l.text || '').indexOf(qn) >= 0);
  if (!list.length) return '<div class="card">' + emptyState('history', 'لا شيء هنا', qn ? 'لا نتائج للبحث.' : 'كل ما تسجّله يظهر هنا.') + '</div>';
  const shown = list.slice(0, st.limit || 100);
  let lastDay = '';
  let h = '';
  shown.forEach((l) => {
    const dk = dayKey(l.at);
    if (dk !== lastDay) {
      if (lastDay) h += '</div>';
      h += `<div class="day-h">${esc(dayLabel(l.at))}<span>${esc(fmtDate(l.at, true))}</span></div><div class="list">`;
      lastDay = dk;
    }
    const k = kindOf(l.kind);
    const m = l.movementId ? store.get('movements', l.movementId) : null;
    h += `<div class="mv${l.undone ? ' del' : ''}${m ? ' tap" data-act="mv" data-id="' + m.id : ''}"><span class="ri ${KINDLESS[l.kind] || k.c}">${icon(KINDLESS_IC[l.kind] || k.icon)}</span>` +
      `<span class="mt"><b>${esc(l.text || '')}</b><span>${esc(fmtTime(l.at))}${l.undone ? ' · تُراجع عنه' : ''}${m && m.deleted && !l.undone ? ' · محذوفة' : ''}</span></span></div>`;
  });
  h += '</div>';
  if (list.length > shown.length) h += `<button class="btn block" style="margin-top:10px" data-act="log-more">المزيد (${fmtNum(list.length - shown.length)})</button>`;
  return h;
}
const KINDLESS = { factory: 'c-amber', customer: 'c-blue', region: 'c-blue', prices: 'c-green', fillPrices: 'c-green', settings: 'c-gray', backup: 'c-green' };
const KINDLESS_IC = { factory: 'factory', customer: 'user', region: 'map-pin', prices: 'tag', fillPrices: 'tag', settings: 'settings', backup: 'backup' };
function trashList() {
  const since = now() - 30 * DAY;
  const items = [];
  store.allRaw('movements').forEach((m) => { if (m.deleted && (m.deletedAt || m.updatedAt) >= since) items.push({ t: 'movements', r: m }); });
  store.allRaw('customers').forEach((c) => { if (c.deleted && !c.walkIn && (c.deletedAt || c.updatedAt) >= since) items.push({ t: 'customers', r: c }); });
  store.allRaw('regions').forEach((r) => { if (r.deleted && (r.deletedAt || r.updatedAt) >= since) items.push({ t: 'regions', r }); });
  items.sort((a, b) => (b.r.deletedAt || b.r.updatedAt) - (a.r.deletedAt || a.r.updatedAt));
  if (!items.length) return '<div class="card">' + emptyState('trash', 'السلة فارغة', 'المحذوفات تبقى هنا 30 يومًا ويمكن استرجاعها.') + '</div>';
  return '<div class="list">' + items.slice(0, 200).map((it) => {
    const r = it.r;
    let ic, c, title, sub;
    if (it.t === 'movements') { const k = kindOf(r.kind); ic = k.icon; c = k.c; title = k.label + (M.whoOf(r) ? ' · ' + M.whoOf(r) : ''); sub = mvDetail(r); }
    else if (it.t === 'customers') { ic = 'user'; c = 'c-blue'; title = 'زبون: ' + r.name; sub = 'مع كل حركاته'; }
    else { ic = 'map-pin'; c = 'c-blue'; title = 'منطقة: ' + r.name; sub = ''; }
    return `<div class="mv"><span class="ri ${c}">${icon(ic)}</span><span class="mt"><b>${esc(title)}</b>` +
      `<span>${esc([sub, 'حُذف ' + relDays(r.deletedAt || r.updatedAt)].filter(Boolean).join(' · '))}</span></span>` +
      `<button class="btn ghost" style="min-height:40px;padding:4px 10px" data-act="restore" data-t="${it.t}" data-id="${r.id}">${icon('restore', 's')}استرجاع</button></div>`;
  }).join('') + '</div>';
}
function log(p, ctx) {
  const st = ctx.state('log', { tab: 'log', group: 'all', q: '', limit: 100 });
  const tabs = `<div class="seg" style="margin-bottom:12px"><button class="${st.tab === 'log' ? 'on' : ''}" data-act="log-tab" data-v="log">${icon('history')}النشاط</button>` +
    `<button class="${st.tab === 'trash' ? 'on' : ''}" data-act="log-tab" data-v="trash">${icon('trash')}المحذوفات</button></div>`;
  const html = st.tab === 'trash' ? tabs + trashList()
    : tabs + `<div class="field" style="margin-bottom:8px"><input class="input" type="search" data-bind="log.q" data-live="#log-list" value="${esc(st.q)}" placeholder="ابحث في السجل…" autocomplete="off"></div>` +
      `<div class="chips">${GROUPS.map((g) => `<button class="chip${st.group === g[0] ? ' on' : ''}" data-act="log-group" data-v="${g[0]}">${esc(g[1])}</button>`).join('')}</div>` +
      `<div id="log-list">${logList(st)}</div>`;
  return { tab: 'more', title: 'سجل النشاط', back: true, html };
}

/* ---------------- الترحيب (أول تشغيل) ---------------- */
function welcome(p, ctx) {
  const st = ctx.state('welcome', { step: 0, shopName: '', price: '', fill: '', full: 0, empty: 0, atFac: 0, facName: '', cash: '' });
  const steps = `<div class="w-steps">${[0, 1, 2, 3].map((i) => `<i class="${i <= st.step ? 'on' : ''}"></i>`).join('')}</div>`;
  const hero = (ic, t, s) => `<div class="w-hero"><div class="ei">${icon(ic)}</div><h2>${esc(t)}</h2>${s ? `<p>${esc(s)}</p>` : ''}</div>`;
  const nav = (next, skip) => `<div class="w-foot">${st.step > 0 && st.step < 4 ? `<button type="button" class="btn big" data-act="w-back">${icon('arrow-right')}رجوع</button>` : ''}` +
    `<button class="btn primary big" type="submit">${next}</button></div>` +
    (skip ? `<button type="button" class="btn ghost block" style="margin-top:8px" data-act="w-skip">${skip}</button>` : '');
  let body;
  if (st.step === 0) {
    body = hero('flame-fill', 'أهلًا بك في وكيل الغاز', 'دفترك في جيبك: البيع والديون والقناني، بلا إنترنت.') +
      `<div class="field"><label>اسمك أو اسم المحل</label><input class="input" name="shopName" value="${esc(st.shopName)}" placeholder="مثلًا: أبو علي للغاز" autocomplete="off"></div>` +
      nav('التالي', 'تخطّي الإعداد — سأضبطه لاحقًا') +
      `<button type="button" class="btn block" style="margin-top:8px" data-act="bk-import">${icon('restore')}عندي نسخة احتياطية — استعادة</button>` +
      '<input type="file" class="file-in" id="bk-file" accept=".gz,.json,application/json,application/gzip,application/octet-stream">';
  } else if (st.step === 1) {
    body = hero('tag', 'كم سعر القنينة؟', 'سعر التبديل (ممتلئة مقابل قشرة). يمكن تغييره بأي وقت.') +
      `<div class="field"><label>سعر القنينة</label><input class="input money big-in" name="price" data-money inputmode="numeric" value="${esc(st.price)}" placeholder="مثلًا 10,000" autocomplete="off"></div>` +
      `<div class="field"><label>كم تدفع للمعمل على تعبئة القنينة؟ (اختياري — لحساب الربح)</label><input class="input money" name="fill" data-money inputmode="numeric" value="${esc(st.fill)}" placeholder="مثلًا 7,000" autocomplete="off"></div>` +
      nav('التالي');
  } else if (st.step === 2) {
    body = hero('stock', 'كم قنينة عندك الآن؟', 'عُدّها كما هي اليوم. هذه نقطة البداية.') +
      `<div class="field"><label>ممتلئة</label>${stepper('full', st.full, { min: 0, max: 9999 })}</div>` +
      `<div class="field"><label>فارغة (قشر)</label>${stepper('empty', st.empty, { min: 0, max: 9999, small: true })}</div>` +
      `<div class="field"><label>عند المعمل الآن (اختياري)</label>${stepper('atFac', st.atFac, { min: 0, max: 9999, small: true })}</div>` +
      `<div class="field"><label>اسم المعمل (اختياري)</label><input class="input" name="facName" value="${esc(st.facName)}" placeholder="مثلًا: معمل الرشيد" autocomplete="off"></div>` +
      '<p class="faint" style="font-size:.82rem;margin:0 6px 10px">الأمانات والديون عند الزبائن تُضاف لكل زبون عند إنشائه.</p>' +
      nav('التالي');
  } else if (st.step === 3) {
    body = hero('wallet', 'كم نقدًا معك الآن؟', 'ليكون «النقد في اليد» صحيحًا من أول يوم.') +
      `<div class="field"><label>النقد الحالي</label><input class="input money big-in" name="cash" data-money inputmode="numeric" value="${esc(st.cash)}" placeholder="0" autocomplete="off"></div>` +
      nav(`${icon('check')}إنهاء الإعداد`);
  } else {
    body = hero('check-circle', 'جاهز!', 'جرّب الآن أهم ميزة: اكتب الجملة كما تقولها.') +
      `<div class="card tap" data-act="w-try" style="margin-bottom:12px"><div class="rc-h"><span class="ri c-green">${icon('bolt')}</span><b>جرّب «سجّل»</b></div>` +
      '<div class="rc-l">أحمد أخذ قنينتين</div><p class="faint" style="font-size:.82rem;margin-top:4px">سيُقترح إنشاء الزبون «أحمد» — وتستطيع التراجع فورًا.</p></div>' +
      `<button type="button" class="btn primary block big" data-act="w-done">${icon('home')}ابدأ العمل</button>`;
  }
  return { tab: 'home', title: 'الإعداد', bare: true, html: `<div class="welcome">${steps}<form data-form="welcome" id="w-form">${body}</form></div>` };
}

/* ---------------- النسخ الاحتياطي ---------------- */
function backup(p, ctx) {
  const st = ctx.state('backup', { list: null, loading: false });
  const s = store.getSettings();
  if (!st.list && !st.loading) setTimeout(() => ctx.run('bk-load'), 0);
  const ext = s.lastExternalBackupAt;
  const html =
    (ext && now() - ext < 7 * DAY ? '' : `<div class="note warn" style="margin-bottom:12px">${icon('alert')}<span>${ext ? 'آخر نسخة خارج الهاتف ' + esc(relDays(ext)) : 'لا توجد نسخة خارج الهاتف بعد'} — لو ضاع الهاتف تضيع البيانات. صدّر نسخة واحفظها في واتساب أو Drive.</span></div>`) +
    `<div class="card bk-big">${icon('cloud-up')}<b>تصدير نسخة كاملة</b><span>ملف واحد مضغوط فيه كل شيء (بلا رمز القفل)</span>` +
    `<button class="btn primary block big" style="margin-top:12px" data-act="bk-export">${icon('download')}تصدير وحفظ</button>` +
    (ext ? `<span style="margin-top:8px">آخر تصدير: ${esc(fmtDate(ext, true) + ' ' + fmtTime(ext))}</span>` : '') + '</div>' +
    `<button class="btn block" style="margin-top:10px" data-act="bk-share">${icon('share')}إرسال النسخة (واتساب، تيليغرام، البريد)</button>` +
    folderCard(s) +
    `<div class="section">${sectionHead('الاستعادة من ملف')}<div class="card">` +
    '<p class="muted" style="font-size:.9rem;margin-bottom:10px">اختر ملف نسخة (.json.gz أو .json). ستُعرض محتوياته قبل أي تغيير، وتُؤخذ نسخة تلقائية من الوضع الحالي أولًا.</p>' +
    `<button class="btn block" data-act="bk-import">${icon('restore')}اختيار ملف…</button>` +
    '<input type="file" class="file-in" id="bk-file" accept=".gz,.json,application/json,application/gzip,application/octet-stream"></div></div>' +
    `<div class="section">${sectionHead('النسخ اليومية داخل الهاتف', `<button class="link" data-act="bk-now">${icon('plus', 's')}نسخة الآن</button>`)}` +
    (st.list == null ? '<div class="card"><p class="faint">جارٍ التحميل…</p></div>'
      : st.list.length ? '<div class="list">' + st.list.map((b) =>
        `<div class="row"><span class="ri c-green">${icon('database')}</span><span class="rt"><b>${esc(b.label)}</b><span>${esc(b.sub)}</span></span>` +
        `<button class="btn ghost" style="min-height:40px;padding:4px 10px" data-act="bk-restore-internal" data-name="${esc(b.name)}">${icon('restore', 's')}استعادة</button></div>`).join('') + '</div>'
        : '<div class="card"><p class="faint">لا نسخ بعد — تُؤخذ نسخة تلقائيًا كل يوم عند فتح التطبيق.</p></div>') +
    `<p class="faint" style="font-size:.82rem;margin:8px 6px">يُحتفظ بآخر ${s.backupKeep || 7} نسخ يومية. هذه تحمي من الخطأ، لا من ضياع الهاتف.</p></div>`;
  return { tab: 'more', title: 'النسخ الاحتياطي', back: true, html };
}

function folderCard(s) {
  const f = s.extFolder;
  let body;
  if (f && f.uri) {
    body = `<div class="row" style="padding:0;margin-bottom:10px"><span class="ri ${f.lost ? 'c-red' : 'c-green'}">${icon(f.lost ? 'alert' : 'folder-check')}</span>` +
      `<span class="rt"><b>${esc(f.name || 'المجلد المختار')}</b><span>${f.lost ? 'انتهى الإذن — اختر المجلد من جديد' : (s.lastFolderBackupAt ? 'آخر نسخة ' + esc(relDays(s.lastFolderBackupAt) + ' ' + fmtTime(s.lastFolderBackupAt)) : 'لم تُكتب نسخة بعد')}</span></span></div>` +
      `<div class="btn-row"><button class="btn" data-act="bk-folder-now">${icon('refresh', 's')}نسخة الآن</button><button class="btn" data-act="bk-folder">${icon('folder', 's')}تغيير</button><button class="btn danger-t" data-act="bk-folder-off">${icon('x', 's')}إيقاف</button></div>`;
  } else {
    body = '<p class="muted" style="font-size:.9rem;margin-bottom:10px">اختر مجلدًا مرة واحدة (مثل Documents أو مجلد Google Drive) فتُكتب فيه نسخة كل يوم تلقائيًا — تبقى حتى لو حُذف التطبيق.</p>' +
      `<button class="btn primary block" data-act="bk-folder"${BK.folderNative ? '' : ' disabled'}>${icon('folder')}اختيار المجلد</button>` +
      (BK.folderNative ? '' : '<p class="faint" style="font-size:.8rem;margin-top:6px">يعمل داخل التطبيق على الهاتف.</p>');
  }
  return `<div class="section">${sectionHead('النسخ التلقائي لمجلد خارجي')}<div class="card">${body}</div></div>`;
}

/* ---------------- تجربة المكوّنات (للمطوّر، مخفية) ---------------- */
function dev(p, ctx) {
  const st = ctx.state('dev', { qty: 3 });
  const n = store.all('notes').length;
  const html =
    `<div class="section">${sectionHead('المُدرِج')}<div class="card">` +
    stepper('qty', st.qty, { min: 0, max: 999 }) + '</div></div>' +
    `<div class="section">${sectionHead('حقل مبلغ (data-money)')}<div class="card"><div class="field" style="margin:0">` +
    '<label>المبلغ</label><input class="input money" data-money inputmode="numeric" placeholder="0" autocomplete="off"></div></div></div>' +
    `<div class="section">${sectionHead('الشيت والتوست والتخزين')}<div class="card">` +
    `<p class="muted" style="margin-bottom:12px">ملاحظات تجريبية محفوظة في IndexedDB: <b class="num" data-test="note-count">${n}</b></p>` +
    `<button class="btn primary block big" data-act="demo-sheet">${icon('plus')}افتح شيت وأضف ملاحظة</button>` +
    `<div class="btn-row" style="margin-top:10px"><button class="btn" data-act="demo-toast">${icon('check-circle')}توست</button>` +
    `<button class="btn" data-act="demo-confirm">${icon('alert')}تأكيد</button></div></div></div>`;
  return { tab: 'more', title: 'تجربة المكوّنات', back: true, html };
}

export const ROUTES = { home, customers, customer, stock, more, settings, regions, prices, log, welcome, backup, dev };
// أجزاء تُحدَّث وحدها أثناء الكتابة في حقل بحث (بلا إعادة رسم الشاشة)
export const LIVE = {
  '#cust-list': (ctx) => custListHtml(ctx.state('customers')),
  '#log-list': (ctx) => logList(ctx.state('log')),
};
