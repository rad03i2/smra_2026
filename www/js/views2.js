// شاشات المرحلة 2: المعامل وصفحة المعمل، التقارير، المصروفات، الملاحظات والتذكيرات، جولة اليوم.
// نفس عقد views.js: كل شاشة (params, ctx) ← { tab, title, back?, tools?, html }. لا مستمعات هنا.
import { icon } from './ui.js';
import { esc, fmtNum, fmtMoney, fmtDate, fmtDay, fmtTime, relDays, whenDay, dayKey, now, startOfDay, countWord, DAY_FORMS } from './util.js';
import * as store from './store.js';
import * as M from './model.js';
import { report, prevRange, pctChange, sumDays } from './calc.js';
import { bottles } from './kinds.js';
import { avatar, EXP_CATS } from './sheets.js';
import { emptyState, sectionHead, timeline, mvRow, money, custCount, custRow } from './views.js';
import * as N from './notify.js';
import { NOTIF_TYPES } from './notify-plan.js';

const DAY = 86400000;
const shift = (dk, n) => { const p = dk.split('-').map(Number); return dayKey(new Date(p[0], p[1] - 1, p[2] + n).getTime()); };
const pctTag = (p, inverse) => {
  if (p == null) return '';
  const good = inverse ? p <= 0 : p >= 0;
  return `<span class="pct ${p === 0 ? '' : (good ? 'up' : 'down')}">${p > 0 ? '+' : ''}${p}%</span>`;
};
const FAC_ACT = (ic, l, a, cls, fid) => `<button class="qa-btn" data-act="${a}" data-fid="${fid}"><span class="qi ${cls}">${icon(ic)}</span>${l}</button>`;

export function facBal(FB) {
  if (FB > 0) return `<span class="t-red">علينا له ${fmtNum(FB)}</span>`;
  if (FB < 0) return `<span class="t-blue">لنا عنده ${fmtNum(-FB)}</span>`;
  return '<span class="t-green">الحساب صافٍ</span>';
}

/* ---------------- المعامل ---------------- */
function factories() {
  const fs = M.factories();
  const x = M.ix();
  const html = fs.length
    ? `<div class="card sum-card"><div><b class="${x.facDebt ? 't-red' : ''}">${fmtNum(x.facDebt)}</b><span>علينا للمعامل</span></div>` +
      `<div><b>${fmtNum(x.AF)}</b><span>قشرة عند المعامل</span></div>` +
      `<div><b>${fmtNum(M.openOrders().length)}</b><span>طلبية مفتوحة</span></div></div>` +
      '<div class="list" style="margin-top:12px">' + fs.map((f) => {
        const s = M.fstat(f.id);
        const sub = [`عنده ${fmtNum(s.AF)} قشرة`, s.lastAt ? 'آخر تعامل ' + relDays(s.lastAt) : 'لا تعاملات بعد'].join(' · ');
        return `<div class="row tap" data-href="#/factory/${f.id}"><span class="ri c-amber">${icon('factory')}</span>` +
          `<span class="rt"><b>${esc(f.name)}</b><span>${esc(sub)}</span></span><span class="re">${facBal(s.FB)}</span></div>`;
      }).join('') + '</div>'
    : '<div class="card">' + emptyState('factory', 'لا معامل بعد', 'أضف معمل التعبئة لتتابع القشر عنده وحسابه.', `<button class="btn primary" data-act="fac-new">${icon('plus')}أضف معملًا</button>`) + '</div>';
  return { tab: 'stock', title: 'المعامل', back: true, html: html + (fs.length ? `<button class="fab" data-act="fac-new" aria-label="معمل جديد">${icon('plus')}</button>` : '') };
}

function orderRow(o, withFac) {
  const s = M.orderState(o);
  const pct = Math.min(100, Math.round((s.received / Math.max(1, o.qty)) * 100));
  const lbl = { planned: 'مخطّطة', partial: 'جزئية', done: 'مكتملة', cancelled: 'ملغاة' }[s.status];
  const due = o.dueDate ? (o.dueDate === dayKey(now()) ? 'اليوم' : (o.dueDate === shift(dayKey(now()), 1) ? 'غدًا' : fmtDay(o.dueDate, false))) : 'بلا موعد';
  return `<div class="ord-row tap${s.status === 'done' || s.status === 'cancelled' ? ' dim' : ''}" data-act="order-edit" data-id="${o.id}">` +
    `<div class="or-h"><b>${fmtNum(o.qty)} قنينة${withFac ? ' · ' + esc(M.facName(o.factoryId)) : ''}</b><span class="tag ${s.status}">${lbl}</span></div>` +
    `<div class="or-s">${esc(due)} · استلمت ${fmtNum(s.received)} — بقي <b>${fmtNum(s.left)}</b>${o.note ? ' · ' + esc(o.note) : ''}</div>` +
    `<div class="pbar"><i style="width:${pct}%"></i></div></div>`;
}

function noteRows(list) {
  return list.map((n) => {
    const late = n.remindAt && !n.done && n.remindAt < now();
    const who = n.customerId ? M.custName(n.customerId) : (n.factoryId ? M.facName(n.factoryId) : '');
    const when = n.remindAt ? `${icon('bell', 's')}${esc(whenDay(n.remindAt))} ${esc(fmtTime(n.remindAt))}` : '';
    return `<div class="note-row${n.done ? ' done' : ''}"><button class="nchk${n.done ? ' on' : ''}" data-act="note-done" data-id="${n.id}" aria-label="تم">${icon('check')}</button>` +
      `<span class="nt tap" data-act="note-edit" data-id="${n.id}"><b>${esc(n.text)}</b>` +
      `<span>${who ? esc(who) + (when ? ' · ' : '') : ''}<span class="${late ? 't-red' : ''}">${when}</span></span></span></div>`;
  }).join('');
}

function factory(p, ctx) {
  const id = p[0];
  const f = store.get('factories', id);
  if (!f || f.deleted) {
    return {
      tab: 'stock', title: 'المعمل', back: true,
      html: '<div class="card">' + emptyState('factory', f ? 'هذا المعمل محذوف' : 'المعمل غير موجود', f ? 'يمكنك استرجاعه مع كل حركاته.' : '',
        f ? `<button class="btn primary" data-act="restore" data-t="factories" data-id="${f.id}">${icon('restore')}استرجاع</button>` : '') + '</div>',
    };
  }
  const st = ctx.state('fac:' + id, { limit: 40 });
  const s = M.fstat(id);
  const fill = M.costNow(now(), id);
  const own = M.currentPeriod('fillPrices', (pp) => pp.factoryId === id);
  const head = `<div class="c-head"><span class="av c-amber">${icon('factory')}</span><div class="ct"><h2>${esc(f.name)}</h2>` +
    `<span>${esc([f.place || '', f.phone ? '' : ''].filter(Boolean).join(' · '))}${f.phone ? (f.place ? ' · ' : '') + '<span class="ltr">' + esc(f.phone) + '</span>' : ''}</span></div>` +
    (f.phone ? `<div class="c-acts"><a class="icon-btn" href="tel:${esc(f.phone)}" aria-label="اتصال">${icon('phone')}</a></div>` : '') + '</div>';
  const cls = s.FB > 0 ? 'debt' : (s.FB < 0 ? 'credit' : '');
  const bs = [`عنده ${fmtNum(s.AF)} قشرة لنا`];
  if (f.debtAlert && s.FB > f.debtAlert) bs.push(`تجاوز حد التنبيه (${fmtNum(f.debtAlert)})`);
  const bal = `<div class="bal ${cls}"><div class="bl">${s.FB > 0 ? 'علينا للمعمل' : (s.FB < 0 ? 'لنا عند المعمل (دفعة مقدّمة)' : 'الحساب')}</div>` +
    `<div class="bv">${fmtNum(Math.abs(s.FB))} <small>د.ع</small></div><div class="bs">${esc(bs.join(' · '))}</div></div>`;
  const acts = '<div class="acts4" style="margin-top:12px">' + FAC_ACT('truck-send', 'إرسال قشر', 'fac-send', 'c-amber', id) +
    FAC_ACT('truck-recv', 'استلام', 'fac-recv', 'c-green', id) + FAC_ACT('refresh', 'تبديل', 'fac-swap', 'c-green', id) +
    FAC_ACT('cash', 'دفع', 'fac-pay', 'c-blue', id) + '</div>' +
    `<div class="acts2"><button class="btn" data-act="fac-debt" data-fid="${id}">${icon('debt', 's')}دين يدوي</button>` +
    `<button class="btn" data-act="fill-price" data-fid="${id}">${icon('tag', 's')}سعر تعبئة</button>` +
    `<button class="btn" data-act="order-new" data-fid="${id}">${icon('calendar', 's')}طلبية</button></div>`;
  const stats = `<div class="section"><div class="stats"><div><b>${fmtNum(s.sent)}</b><span>قشرة أرسلت</span></div>` +
    `<div><b>${fmtNum(s.recv + s.swapped)}</b><span>ممتلئة استلمت</span></div>` +
    `<div class="tap" data-act="fill-price" data-fid="${id}"><b>${fill != null ? fmtNum(fill) : '—'}</b><span>${own ? 'سعر التعبئة' : (fill != null ? 'سعر التعبئة (عام)' : 'بلا سعر تعبئة')}</span></div></div>` +
    (s.rejected ? `<p class="faint" style="font-size:.8rem;margin:6px 4px">رفض المعمل ${esc(bottles(s.rejected))} تالفة</p>` : '') + '</div>';
  let quota = '';
  if (f.quota) {
    const left = Math.max(0, f.quota - s.recvMonth);
    const pct = Math.min(100, Math.round((s.recvMonth / f.quota) * 100));
    quota = `<div class="section"><div class="card"><div class="lbl-row"><b>الحصة الشهرية</b><span class="faint">${pct}%</span></div>` +
      `<div style="margin:6px 0 2px">أخذت هذا الشهر <b>${fmtNum(s.recvMonth)}</b> من ${fmtNum(f.quota)} — بقي <b class="${left ? '' : 't-green'}">${fmtNum(left)}</b></div>` +
      `<div class="pbar big"><i style="width:${pct}%"></i></div></div></div>`;
  }
  const ords = M.orders(id);
  const open = ords.filter((o) => { const x = M.orderState(o).status; return x === 'planned' || x === 'partial'; });
  const closed = ords.filter((o) => open.indexOf(o) < 0).slice(-3).reverse();
  const orders = `<div class="section">${sectionHead('ماذا سآخذ (الطلبيات)', `<button class="link" data-act="order-new" data-fid="${id}">${icon('plus', 's')}طلبية</button>`)}` +
    (ords.length ? `<div class="list">${open.map((o) => orderRow(o)).join('')}${closed.map((o) => orderRow(o)).join('')}</div>`
      : '<p class="faint" style="font-size:.85rem;margin:0 6px">سجّل ما تنوي أخذه («سآخذ 100 يوم السبت») ويتحدّث التقدّم تلقائيًا مع كل استلام.</p>') + '</div>';
  const nts = M.notes().filter((n) => n.factoryId === id && !n.done);
  const notes = nts.length ? `<div class="section">${sectionHead('ملاحظات')}<div class="list">${noteRows(nts)}</div></div>` : '';
  const moves = M.movesOf('factoryId', id);
  const shown = moves.slice(-st.limit);
  const tl = moves.length
    ? `<div class="section">${sectionHead('كشف حساب المعمل', `<span class="faint" style="font-size:.8rem">${fmtNum(moves.length)} حركة</span>`)}` +
      timeline(shown, { who: false, bal: true }) +
      (moves.length > shown.length ? `<button class="btn block" style="margin-top:10px" data-act="fac-tl-more" data-id="${id}">حركات أقدم (${fmtNum(moves.length - shown.length)})</button>` : '') + '</div>'
    : `<div class="section"><div class="card">${emptyState('history', 'لا حركات بعد', 'سجّل أول إرسال قشر أو استلام.')}</div></div>`;
  return {
    tab: 'stock', title: f.name, back: true,
    tools: `<button class="tb-btn" data-act="fac-menu" data-id="${id}" aria-label="خيارات">${icon('dots-v')}</button>`,
    html: head + bal + acts + stats + quota + orders + notes + tl,
  };
}

/* ---------------- التقارير ---------------- */
export const REP_TABS = [['day', 'اليوم'], ['week', 'الأسبوع'], ['month', 'الشهر'], ['custom', 'مخصص']];
const MONTHS = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
export function monthRange(off) {
  const d = new Date(now());
  const a = new Date(d.getFullYear(), d.getMonth() + off, 1);
  const b = new Date(d.getFullYear(), d.getMonth() + off + 1, 0);
  return { from: dayKey(a.getTime()), to: dayKey(b.getTime()), label: MONTHS[a.getMonth()] + ' ' + a.getFullYear() };
}
/** الفترة من حالة الشاشة: يوم/أسبوع (يبدأ السبت)/شهر + إزاحة، أو مخصص */
export function repRange(st) {
  const today = dayKey(now());
  if (st.tab === 'week') {
    const d = new Date(now());
    const back = (d.getDay() + 1) % 7; // السبت = 0
    const from = shift(today, -back + st.off * 7);
    const to = shift(from, 6);
    return { from, to, label: st.off === 0 ? 'هذا الأسبوع' : (st.off === -1 ? 'الأسبوع الماضي' : `${fmtDay(from, false)} ← ${fmtDay(to, false)}`) };
  }
  if (st.tab === 'month') {
    const r = monthRange(st.off);
    if (st.off === 0) r.label = 'هذا الشهر · ' + r.label;
    return r;
  }
  if (st.tab === 'custom') {
    let from = st.from || shift(today, -29), to = st.to || today;
    if (to < from) { const t = from; from = to; to = t; }
    return { from, to, label: `${fmtDay(from)} ← ${fmtDay(to)}` };
  }
  const day = shift(today, st.off);
  return { from: day, to: day, label: st.off === 0 ? 'اليوم' : (st.off === -1 ? 'أمس' : fmtDay(day)) };
}
function walkInId() {
  const w = store.allRaw('customers').find((c) => c.walkIn && !c.deleted);
  return w ? w.id : '';
}
export function runReport(rg) {
  const x = M.ix();
  return report(x, rg.from, rg.to, { regionOf: (id) => { const c = M.cust(id); return c ? c.regionId || '' : ''; }, walkInId: walkInId() });
}
function bars(series, key) {
  if (series.length < 2) return '';
  const max = Math.max.apply(null, series.map((d) => d[key]).concat([1]));
  const today = dayKey(now());
  return '<div class="bars">' + series.map((d) => {
    const h = Math.round((d[key] / max) * 100);
    return `<i class="${d.day === today ? 'now' : ''}" style="height:${Math.max(d[key] ? 4 : 1, h)}%" title="${esc(fmtDay(d.day))}: ${d[key]}"></i>`;
  }).join('') + `</div><div class="bars-l"><span>${esc(fmtDay(series[0].day, false))}</span><span>${esc(fmtDay(series[series.length - 1].day, false))}</span></div>`;
}
function rankList(rows, emptyText) {
  if (!rows.length) return `<p class="faint" style="font-size:.85rem;margin:0 6px">${esc(emptyText)}</p>`;
  return '<div class="list">' + rows.map((r, i) => `<div class="rk tap" ${r.attrs || ''}><span class="rn">${i + 1}</span>` +
    `<span class="rt"><b>${esc(r.name)}</b>${r.sub ? `<span>${esc(r.sub)}</span>` : ''}</span><span class="rv ${r.cls || ''}">${r.val}</span></div>`).join('') + '</div>';
}
function reports(p, ctx) {
  const st = ctx.state('reports', { tab: 'day', off: 0, from: '', to: '' });
  const rg = repRange(st);
  const r = runReport(rg);
  const t = r.t;
  const x = M.ix();
  const pr = prevRange(rg.from, rg.to);
  const pt = sumDays(x.days, pr.from, pr.to);
  const prevName = { day: 'اليوم السابق', week: 'الأسبوع السابق', month: 'الشهر السابق' }[st.tab] || 'الفترة السابقة';
  const tabs = `<div class="seg">${REP_TABS.map(([k, l]) => `<button class="${st.tab === k ? 'on' : ''}" data-act="rep-tab" data-v="${k}">${l}</button>`).join('')}</div>`;
  const nav = st.tab === 'custom'
    ? `<div class="row2" style="margin-top:10px"><div class="field" style="margin:0"><label>من</label><input class="input" type="date" data-bind="reports.from" data-render value="${rg.from}"></div>` +
      `<div class="field" style="margin:0"><label>إلى</label><input class="input" type="date" data-bind="reports.to" data-render value="${rg.to}"></div></div>`
    : `<div class="per-nav"><button class="icon-btn" data-act="rep-shift" data-d="-1" aria-label="السابق">${icon('chevron-right')}</button>` +
      `<b>${esc(rg.label)}</b><button class="icon-btn" data-act="rep-shift" data-d="1" aria-label="التالي"${st.off >= 0 ? ' disabled' : ''}>${icon('chevron-left')}</button></div>`;
  const kv = (l, v, c) => `<div class="kv"><span>${esc(l)}</span><b class="${c || ''}">${v}</b></div>`;
  const hero = `<div class="hero rep-hero"><div class="hero-grid">` +
    `<div class="stat"><div class="lbl">${icon('sale')}المبيع</div><div class="val">${fmtNum(t.sold)}<small>قنينة</small></div><div class="sub">${fmtMoney(t.sales)} ${pctTag(pctChange(t.sales, pt.sales))}</div></div>` +
    `<div class="stat"><div class="lbl">${icon('coins')}الربح</div><div class="val">${money(t.profit)}</div><div class="sub">محقّق ${fmtNum(r.realized)} ${pctTag(pctChange(t.profit, pt.profit))}</div></div>` +
    '</div></div>';
  const cmp = pt.sales || pt.sold ? `<p class="faint cmp">مقارنة بـ${prevName}: ${fmtNum(pt.sold)} قنينة · ${fmtMoney(pt.sales)}</p>` : '';
  const summary = '<div class="kvs" style="margin-top:12px">' +
    kv('النقد المستلم (بيع + تسديدات)', fmtMoney(t.cashIn), 't-green') + kv('التسديدات', fmtMoney(t.payments)) +
    kv('ديون جديدة', fmtMoney(t.newDebt), t.newDebt ? 't-red' : '') + kv('الخصومات', fmtMoney(t.discount)) +
    kv('المصروفات', fmtMoney(t.expenses), t.expenses ? 't-red' : '') + kv('دفعات المعامل', fmtMoney(t.facPaid)) +
    kv('قشر مستلم', fmtNum(t.emptiesIn)) + kv('أمانات جديدة', fmtNum(t.newHeld)) +
    kv('الربح على الورق (يشمل الدين)', fmtMoney(t.profit), t.profit >= 0 ? 't-green' : 't-red') +
    kv('الربح المحقّق نقدًا', fmtMoney(r.realized), r.realized >= 0 ? 't-green' : 't-red') + '</div>' +
    (t.costMissing ? `<div class="note info" style="margin-top:10px">${icon('info')}<span>${fmtNum(t.costMissing)} بيع بلا سعر تعبئة — ربحها محسوب على كامل السعر. أضف سعر التعبئة من «الأسعار».</span></div>` : '') +
    '<p class="faint" style="font-size:.78rem;margin:8px 6px">الربح = (سعر البيع − تكلفة التعبئة) − الخصم − المصروفات. «المحقّق» يطرح الدين الجديد ويضيف ما سُدّد من ديون.</p>';
  const chart = r.series.length > 1 ? `<div class="section">${sectionHead('المبيع اليومي (قنينة)')}<div class="card">${bars(r.series, 'sold')}</div></div>` : '';
  const top = r.byCust.slice(0, 10).map((c) => ({ name: M.custName(c.id), sub: fmtMoney(c.amount), val: fmtNum(c.qty), attrs: `data-href="#/customer/${c.id}"` }));
  const visible = x.list.filter((c) => c.B > 0 && M.cust(c.id) && !M.cust(c.id).walkIn);
  const debts = visible.slice().sort((a, b) => b.B - a.B).slice(0, 10).map((c) => ({ name: M.custName(c.id), sub: c.debtDays ? 'منذ ' + countWord(c.debtDays, DAY_FORMS) : 'اليوم', val: fmtNum(c.B), cls: 't-red', attrs: `data-href="#/customer/${c.id}"` }));
  const oldest = visible.filter((c) => c.debtDays > 0).sort((a, b) => b.debtDays - a.debtDays).slice(0, 10).map((c) => ({ name: M.custName(c.id), sub: fmtMoney(c.B), val: countWord(c.debtDays, DAY_FORMS), cls: c.status === 'late' ? 't-amber' : '', attrs: `data-href="#/customer/${c.id}"` }));
  const regs = Object.keys(r.byRegion).map((k) => ({ k, v: r.byRegion[k] })).sort((a, b) => b.v.qty - a.v.qty)
    .map((o) => ({ name: o.k ? (M.regionName(o.k) || 'منطقة محذوفة') : 'بلا منطقة', sub: fmtMoney(o.v.amount), val: fmtNum(o.v.qty) }));
  const cats = Object.keys(r.byCat).sort((a, b) => r.byCat[b] - r.byCat[a]).map((k) => ({ name: k, val: fmtNum(r.byCat[k]), cls: 't-red' }));
  const html = tabs + nav + hero + cmp + summary + chart +
    `<div class="section">${sectionHead('أفضل الزبائن شراءً')}${rankList(top, 'لا مبيعات في هذه الفترة')}</div>` +
    (regs.length > 1 || (regs.length === 1 && regs[0].name !== 'بلا منطقة') ? `<div class="section">${sectionHead('مبيع المناطق')}${rankList(regs, '')}</div>` : '') +
    (cats.length ? `<div class="section">${sectionHead('المصروفات حسب الفئة', '<button class="link" data-href="#/expenses">الكل</button>')}${rankList(cats, '')}</div>` : '') +
    `<div class="section">${sectionHead('الأكثر دينًا (الآن)')}${rankList(debts, 'لا ديون 🎉')}</div>` +
    (oldest.length ? `<div class="section">${sectionHead('أقدم الديون')}${rankList(oldest, '')}</div>` : '') +
    `<div class="section"><button class="btn block" data-act="rep-csv">${icon('download')}تصدير التقرير (CSV لـExcel)</button></div>`;
  return { tab: 'more', title: 'التقارير', back: true, html };
}

/** CSV للتقرير: ملخص + المبيع اليومي + الزبائن (BOM لـExcel العربي) */
export function reportCsv(st) {
  const rg = repRange(st);
  const r = runReport(rg);
  const t = r.t;
  const q = (v) => { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; };
  const rows = [['تقرير وكيل الغاز', rg.from, rg.to], [],
    ['البند', 'القيمة'], ['قناني مباعة', t.sold], ['مبلغ المبيعات', t.sales], ['النقد المستلم', t.cashIn], ['التسديدات', t.payments],
    ['ديون جديدة', t.newDebt], ['الخصومات', t.discount], ['المصروفات', t.expenses], ['دفعات المعامل', t.facPaid],
    ['الربح على الورق', t.profit], ['الربح المحقق', r.realized], [],
    ['اليوم', 'قناني', 'المبيعات', 'النقد المستلم', 'الربح']];
  r.series.forEach((d) => rows.push([d.day, d.sold, d.sales, d.cashIn, d.profit]));
  rows.push([], ['الزبون', 'قناني', 'المبلغ']);
  r.byCust.forEach((c) => rows.push([M.custName(c.id), c.qty, c.amount]));
  return { name: `gas-report-${rg.from}_${rg.to}.csv`, text: '﻿' + rows.map((rw) => rw.map(q).join(',')).join('\r\n') };
}

/* ---------------- المصروفات ---------------- */
function expenses(p, ctx) {
  const st = ctx.state('expenses', { off: 0 });
  const rg = monthRange(st.off);
  const r = runReport(rg);
  const prev = runReport(monthRange(st.off - 1));
  const icons = {};
  EXP_CATS.forEach(([l, ic]) => { icons[l] = ic; });
  const cats = Object.keys(r.byCat).sort((a, b) => r.byCat[b] - r.byCat[a]);
  const max = cats.length ? r.byCat[cats[0]] : 1;
  const html =
    `<div class="per-nav"><button class="icon-btn" data-act="exp-shift" data-d="-1" aria-label="الشهر السابق">${icon('chevron-right')}</button>` +
    `<b>${esc(rg.label)}</b><button class="icon-btn" data-act="exp-shift" data-d="1" aria-label="الشهر التالي"${st.off >= 0 ? ' disabled' : ''}>${icon('chevron-left')}</button></div>` +
    `<div class="card pc"><div class="pl">مجموع المصروفات</div><div class="pv t-red">${fmtNum(r.t.expenses)} <small style="font-size:.9rem">د.ع</small></div>` +
    `<div class="ps">${fmtNum(r.expenses.length)} مصروف ${pctTag(pctChange(r.t.expenses, prev.t.expenses), true)}${prev.t.expenses ? ' عن الشهر السابق' : ''}</div></div>` +
    (cats.length ? `<div class="section">${sectionHead('حسب الفئة')}<div class="list">` + cats.map((k) =>
      `<div class="row"><span class="ri c-red">${icon(icons[k] || 'expense')}</span><span class="rt"><b>${esc(k)}</b>` +
      `<span class="cbar"><i style="width:${Math.round((r.byCat[k] / max) * 100)}%"></i></span></span><span class="re"><b class="num">${fmtNum(r.byCat[k])}</b></span></div>`).join('') + '</div></div>' : '') +
    (r.expenses.length ? `<div class="section">${sectionHead('التفاصيل')}${timeline(r.expenses, { who: false })}</div>`
      : `<div class="section"><div class="card">${emptyState('expense', 'لا مصروفات في هذا الشهر', 'بنزين، تصليح، أكل… سجّلها لتعرف ربحك الحقيقي.', `<button class="btn primary" data-act="expense">${icon('plus')}مصروف جديد</button>`)}</div></div>`);
  return { tab: 'more', title: 'المصروفات', back: true, html: html + `<button class="fab" data-act="expense" aria-label="مصروف جديد">${icon('plus')}</button>` };
}

/* ---------------- الملاحظات والتذكيرات ---------------- */
export function noteGroups() {
  const all = M.notes();
  const t = now();
  const byTime = (a, b) => (a.remindAt || 9e15) - (b.remindAt || 9e15) || b.createdAt - a.createdAt;
  return {
    open: all.filter((n) => !n.done && !(n.remindAt && n.remindAt < t)).sort(byTime),
    late: all.filter((n) => !n.done && n.remindAt && n.remindAt < t).sort(byTime),
    done: all.filter((n) => n.done).sort((a, b) => (b.doneAt || b.updatedAt) - (a.doneAt || a.updatedAt)),
  };
}
function notesView(p, ctx) {
  const st = ctx.state('notes', { tab: '' });
  const g = noteGroups();
  const tab = st.tab || (g.late.length ? 'late' : 'open');
  const tabs = [['open', 'القادمة', g.open.length], ['late', 'المتأخرة', g.late.length], ['done', 'المنجزة', g.done.length]];
  const list = g[tab].slice(0, tab === 'done' ? 100 : 500);
  const html = `<div class="seg">${tabs.map(([k, l, n]) => `<button class="${tab === k ? 'on' : ''}" data-act="notes-tab" data-v="${k}">${l}${n ? ` <span class="cnt${k === 'late' ? ' red' : ''}">${n}</span>` : ''}</button>`).join('')}</div>` +
    (list.length ? `<div class="list" style="margin-top:12px">${noteRows(list)}</div>`
      : '<div class="card" style="margin-top:12px">' + emptyState(tab === 'done' ? 'check-circle' : 'notes', tab === 'late' ? 'لا شيء متأخر 🎉' : (tab === 'done' ? 'لا ملاحظات منجزة بعد' : 'لا ملاحظات'),
        tab === 'open' ? 'مثال: «كريم يسدد الخميس» مع تذكير يوم الخميس 9 صباحًا.' : '',
        tab === 'open' ? `<button class="btn primary" data-act="note-new">${icon('plus')}ملاحظة جديدة</button>` : '') + '</div>');
  return { tab: 'more', title: 'الملاحظات والتذكيرات', back: true, html: html + `<button class="fab" data-act="note-new" aria-label="ملاحظة جديدة">${icon('plus')}</button>` };
}

/* ---------------- جولة اليوم (10.6) ---------------- */
function needText(nd) {
  if (!nd) return '';
  const q = nd.qty === 1 ? 'قنينة' : (nd.qty === 2 ? 'قنينتين' : nd.qty + ' قناني');
  if (nd.dueIn <= 0) return `يحتاج غالبًا ${q} اليوم (كل ${countWord(nd.every, DAY_FORMS)} — آخر مرة قبل ${countWord(nd.since, DAY_FORMS)})`;
  if (nd.dueIn === 1) return `يحتاج غالبًا ${q} غدًا`;
  return '';
}
export function routeList() {
  const s = store.getSettings();
  const sel = (s.routeRegions || []).filter((id) => M.regionName(id));
  const regs = M.regions();
  const order = {};
  regs.forEach((r, i) => { order[r.id] = i; });
  const cs = M.customers().filter((c) => !sel.length || sel.indexOf(c.regionId) >= 0);
  return cs.sort((a, b) => ((a.regionId in order ? order[a.regionId] : 999) - (b.regionId in order ? order[b.regionId] : 999)) ||
    (a.routeOrder || 0) - (b.routeOrder || 0) || a.name.localeCompare(b.name, 'ar'));
}
function route(p, ctx) {
  const s = store.getSettings();
  const sel = (s.routeRegions || []).filter((id) => M.regionName(id));
  const st = ctx.state('route', { limit: 80, onlyNeed: false });
  const regs = M.regions();
  const x = M.ix();
  const t0 = startOfDay(now());
  const soldTo = {};
  for (let k = x.moves.length - 1; k >= 0 && x.moves[k].at >= t0; k--) {
    const m = x.moves[k];
    if ((m.kind === 'sale' || m.kind === 'sale_noempty') && m.customerId) soldTo[m.customerId] = (soldTo[m.customerId] || 0) + (m.full || 0);
  }
  let list = routeList();
  const visited = list.filter((c) => x.cust[c.id] && x.cust[c.id].lastAt >= t0).length;
  const sold = list.reduce((a, c) => a + (soldTo[c.id] || 0), 0);
  const needN = list.filter((c) => x.cust[c.id] && x.cust[c.id].need && x.cust[c.id].need.dueIn <= 0).length;
  if (st.onlyNeed) list = list.filter((c) => x.cust[c.id] && x.cust[c.id].need && x.cust[c.id].need.dueIn <= 1);
  const shown = list.slice(0, st.limit);
  const chips = regs.length ? `<div class="chips" style="margin-bottom:10px"><button class="chip${!sel.length ? ' on' : ''}" data-act="route-region" data-id="">كل المناطق</button>` +
    regs.map((r) => `<button class="chip${sel.indexOf(r.id) >= 0 ? ' on' : ''}" data-act="route-region" data-id="${r.id}">${esc(r.name)}</button>`).join('') + '</div>' : '';
  const counter = `<div class="card sum-card"><div><b>${fmtNum(visited)}<small> من ${fmtNum(list.length)}</small></b><span>زرت</span></div>` +
    `<div><b>${fmtNum(sold)}</b><span>بعت (قنينة)</span></div>` +
    `<div class="tap" data-act="route-need"><b class="${needN ? 't-amber' : ''}">${fmtNum(needN)}</b><span>${st.onlyNeed ? 'عرض الكل' : 'يحتاجون اليوم'}</span></div></div>`;
  const rows = shown.map((c) => {
    const cs = x.cust[c.id] || { B: 0, H: 0, status: 'clear', lastAt: 0 };
    const done = cs.lastAt >= t0;
    const bits = [];
    if (cs.B > 0) bits.push(`<span class="t-red">عليه ${fmtNum(cs.B)}</span>`);
    else if (cs.B < 0) bits.push(`<span class="t-blue">له ${fmtNum(-cs.B)}</span>`);
    if (cs.H > 0) bits.push(`${cs.H} أمانة`);
    const nt = needText(cs.need);
    if (nt && !done) bits.push(`<span class="t-amber">${esc(nt)}</span>`);
    if (done) bits.push(`<span class="t-green">${soldTo[c.id] ? 'بعت ' + esc(bottles(soldTo[c.id])) : 'تعاملت معه اليوم'}</span>`);
    if (!sel.length || sel.length > 1) { const rn = M.regionName(c.regionId); if (rn) bits.unshift(esc(rn)); }
    return `<div class="rt-row${done ? ' done' : ''}"><span class="tap" data-href="#/customer/${c.id}">${done ? `<span class="av c-green">${icon('check')}</span>` : avatar(c.name, cs.status)}</span>` +
      `<span class="ct tap" data-href="#/customer/${c.id}"><b>${esc(c.name)}</b><span>${bits.join(' · ')}</span></span>` +
      `<button class="btn sm${done ? '' : ' primary'}" data-act="sale" data-cid="${c.id}">${icon('sale', 's')}بيع</button></div>`;
  }).join('');
  const html = chips + counter +
    (list.length ? `<div class="list" style="margin-top:12px">${rows}</div>` +
      (list.length > shown.length ? `<button class="btn block" style="margin-top:10px" data-act="route-more">المزيد (${fmtNum(list.length - shown.length)})</button>` : '')
      : '<div class="card" style="margin-top:12px">' + emptyState('route', st.onlyNeed ? 'لا أحد يحتاج اليوم حسب عادته' : 'لا زبائن في هذه المنطقة', st.onlyNeed ? '' : 'أضف زبائن وحدّد مناطقهم من صفحة الزبون.', '') + '</div>') +
    (regs.length ? '<p class="faint" style="font-size:.8rem;margin:10px 6px">الترتيب حسب ترتيب المناطق (من «المناطق»). اختيار المناطق يُحفظ لليوم التالي.</p>' : '');
  return { tab: 'home', title: 'جولة اليوم', back: true, html };
}

/* ---------------- إعدادات الإشعارات (13) ---------------- */
const BRANDS = /xiaomi|redmi|poco|oppo|realme|vivo|huawei|honor|tecno|infinix|itel|oneplus|samsung/i;
function notifyView(p, ctx) {
  const s = store.getSettings();
  const pr = N.prefs();
  const st = N.status;
  if (!ctx.state('notify').dev && N.status.native) {
    ctx.state('notify').dev = true;
    N.deviceInfo().then((d) => { ctx.state('notify').info = d; ctx.schedule(true); });
    N.checkExact().then(() => ctx.schedule(true));
  }
  const info = ctx.state('notify').info;
  let permCard = '';
  if (!st.native) permCard = `<div class="note info">${icon('info')}<span>في المتصفح لا تصل إشعارات النظام — تظهر هنا قائمة ما سيُجدول على الهاتف.</span></div>`;
  else if (st.perm !== 'granted') permCard = `<div class="note warn tap" data-act="notif-perm">${icon('bell')}<span><b>الإشعارات غير مسموحة.</b> اضغط للسماح — بدونها لا يصل الملخص ولا التذكيرات.</span></div>`;
  else if (st.exact === 'denied') permCard = `<div class="note warn tap" data-act="notif-exact">${icon('clock')}<span><b>المنبّهات الدقيقة معطّلة:</b> قد يتأخر التذكير دقائق. اضغط للتفعيل.</span></div>`;
  else permCard = `<div class="note ok">${icon('check-circle')}<span>الإشعارات مسموحة · ${fmtNum(st.scheduled)} إشعار مجدول للأيام القادمة.</span></div>`;
  const brand = info && info.manufacturer ? info.manufacturer : '';
  const guide = st.native && !s.batteryGuideDone
    ? `<div class="card guide"><div class="lbl-row"><b>${icon('shield', 's')} حتى تصل الإشعارات والتطبيق مغلق</b></div>` +
      `<p>بعض الهواتف${brand && BRANDS.test(brand) ? ` (مثل ${esc(brand)})` : ''} توقف التطبيقات المغلقة لتوفير البطارية فتضيع التذكيرات. اسمح للتطبيق مرة واحدة:</p>` +
      `<div class="btn-col"><button class="btn" data-act="droid-settings" data-k="battery">${icon('vibrate', 's')}1. إيقاف «تحسين البطارية» للتطبيق${info && info.ignoringBattery ? ' ✓' : ''}</button>` +
      `<button class="btn" data-act="droid-settings" data-k="autostart">${icon('refresh', 's')}2. السماح بالتشغيل التلقائي</button>` +
      `<button class="btn" data-act="droid-settings" data-k="notif">${icon('bell', 's')}3. إعدادات إشعارات التطبيق</button></div>` +
      `<button class="link" data-act="battery-done" style="margin-top:8px">تم، أخفِ هذه البطاقة</button></div>` : '';
  const row = ([k, l, d]) => `<div class="set-item tap row" data-act="notif-toggle" data-k="${k}"><span class="st"><b>${esc(l)}</b><span>${esc(d)}${k === 'summary' ? ' · ' + esc(s.dailySummaryAt || '21:00') : ''}</span></span>` +
    `<span class="sw${pr[k] ? ' on' : ''}"><i></i></span></div>`;
  const up = (st.last && st.last.length ? st.last : N.upcoming()).slice(0, 8);
  const html = permCard + guide +
    `<div class="section">${sectionHead('الأنواع')}<div class="list">${NOTIF_TYPES.map(row).join('')}</div></div>` +
    `<div class="section">${sectionHead('الأوقات')}<div class="list">` +
    `<div class="set-item tap row" data-act="notif-time" data-k="dailySummaryAt"><span class="si c-green">${icon('clock')}</span><span class="st"><b>وقت الملخص اليومي</b><span class="ltr">${esc(s.dailySummaryAt || '21:00')}</span></span>${icon('chevron-left', 's faint')}</div>` +
    `<div class="set-item tap row" data-act="notif-time" data-k="morningAt"><span class="si c-amber">${icon('sun')}</span><span class="st"><b>وقت إشعارات الصباح</b><span class="ltr">${esc(s.morningAt || '08:00')}</span></span>${icon('chevron-left', 's faint')}</div>` +
    `<div class="set-item tap row" data-act="alerts-set"><span class="si c-red">${icon('tank')}</span><span class="st"><b>حدود المخزون والدين</b><span>الممتلئ ${s.lowFullAlert} · القشر ${s.emptyPileAlert} · الدين ${s.debtAgeAlertDays} يومًا</span></span>${icon('chevron-left', 's faint')}</div>` +
    '</div></div>' +
    `<div class="section"><button class="btn block" data-act="notif-test">${icon('bell-ring')}تجربة إشعار وصوته</button></div>` +
    `<div class="section">${sectionHead('القادمة')}` + (up.length ? '<div class="list">' + up.map((n) =>
      `<div class="row"><span class="ri ${n.kind === 'reminder' ? 'c-blue' : 'c-green'}">${icon(n.kind === 'reminder' ? 'bell' : (n.kind === 'summary' ? 'chart' : 'bell-ring'))}</span>` +
      `<span class="rt"><b>${esc(n.title)}</b><span>${esc(n.body)}</span></span><span class="re faint" style="font-size:.78rem;text-align:left">${esc(whenDay(n.at))}<br>${esc(fmtTime(n.at))}</span></div>`).join('') + '</div>'
      : '<p class="faint" style="margin:0 6px;font-size:.85rem">لا إشعارات مجدولة.</p>') + '</div>' +
    (st.error ? `<p class="faint" style="font-size:.75rem;margin:8px 6px">خطأ الجدولة: ${esc(st.error)}</p>` : '');
  return { tab: 'more', title: 'الإشعارات', back: true, html };
}

export const ROUTES2 = { factories, factory, reports, expenses, notes: notesView, route, notify: notifyView };
export { custRow, mvRow };
