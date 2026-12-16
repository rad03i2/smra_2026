// تخطيط الإشعارات المحلية (القسم 13.2) — دالة نقية بلا DOM ولا إضافات، تُختبر في Node.
// تُعاد كاملة عند كل فتح للتطبيق وبعد كل كتابة: تُلغى كل إشعاراتنا المعلّقة وتُجدول القائمة الجديدة.
// المعرّفات ثابتة لكل نوع ونطاق (1000 ملخص، 1100 أسبوعي، 1200 تسعيرة، 2000+ تذكيرات، 4000+ طلبيات).
import { compute } from './calc.js';
import { fmtNum, fmtMoney, dayKey, countWord } from './util.js';

const DAY = 86400000;
export const HORIZON_DAYS = 7;

/** أنواع الإشعارات: [المفتاح، الاسم، الوصف، مفعّل افتراضيًا] */
export const NOTIF_TYPES = [
  ['summary', 'ملخص اليوم', 'كل مساء بوقت تختاره', true],
  ['reminders', 'التذكيرات', 'ملاحظة بوقت: «كريم يسدد الخميس»', true],
  ['orders', 'طلبيات المعامل', 'صباح يوم الطلبية', true],
  ['lowF', 'الممتلئ منخفض', 'عند نزوله عن الحد', true],
  ['pileE', 'القشر متجمّع', 'عند وصوله للحد', true],
  ['facDebt', 'دين المعمل', 'عند تجاوز الحد المحدد للمعمل', true],
  ['oldDebts', 'الديون القديمة', 'أسبوعيًا: السبت 10 صباحًا', true],
  ['oldHeld', 'الأمانات القديمة', 'أسبوعيًا: السبت 10 صباحًا', true],
  ['priceEnd', 'نهاية فترة التسعيرة', 'قبل يومين من نهايتها', true],
  ['backup', 'تذكير النسخ الاحتياطي', 'إن مرّ 7 أيام بلا نسخة خارجية', true],
  ['need', 'زبائن يحتاجون غالبًا', 'كل صباح حسب عاداتهم', false],
  ['count', 'الجرد الأسبوعي', 'تذكير بعدّ الممتلئ والقشر', false],
];
export function defaultPrefs() {
  const o = {};
  NOTIF_TYPES.forEach((t) => { o[t[0]] = t[3]; });
  return o;
}
export function prefsOf(settings) {
  return Object.assign(defaultPrefs(), (settings && settings.notif) || {});
}

function hm(s, def) {
  const m = /^(\d{1,2}):(\d\d)$/.exec(s || '');
  return m ? [+m[1], +m[2]] : def;
}
/** وقت محلي في يوم ما (إزاحة أيام من يوم ref) */
export function atTime(ref, addDays, h, mi) {
  const d = new Date(ref);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() + addDays, h, mi || 0, 0, 0).getTime();
}
function dayStart(dk) {
  const p = dk.split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2]).getTime();
}
/** السبت القادم (أو اليوم إن كان سبتًا ولم يفت الوقت) */
function nextDow(nowMs, dow, h, mi) {
  const d = new Date(nowMs);
  let add = (dow - d.getDay() + 7) % 7;
  let t = atTime(nowMs, add, h, mi);
  if (t <= nowMs) { add += 7; t = atTime(nowMs, add, h, mi); }
  return t;
}
const custN = (n) => countWord(n, ['زبون واحد', 'زبونان', 'زبائن', 'زبونًا']);
const bottleN = (n) => countWord(n, ['قنينة واحدة', 'قنينتان', 'قناني', 'قنينة']);

/** نص الملخص اليومي من يومية (6.7) */
export function summaryText(t) {
  if (!t || !t.count) return 'اليوم: لا حركات مسجّلة — إن بعت شيئًا سجّله الآن';
  const parts = [`بعت ${bottleN(t.sold)}`, `استلمت ${fmtNum(t.cashIn)}`];
  if (t.newDebt) parts.push(`دين جديد ${fmtNum(t.newDebt)}`);
  if (t.expenses) parts.push(`مصروف ${fmtNum(t.expenses)}`);
  parts.push(`ربح ${fmtNum(t.profit)}`);
  return 'اليوم: ' + parts.join(' · ');
}

/**
 * القائمة الكاملة للإشعارات المستقبلية.
 * d = { customers, factories, orders, notes, prices, movements, settings, x (نتيجة compute الآن) }
 * ← [{ id, at, title, body, route, kind, quiet? }]
 */
export function plan(d, nowMs) {
  const s = d.settings || {};
  const pr = prefsOf(s);
  const x = d.x || compute(d, { now: nowMs });
  const out = [];
  const add = (o) => { if (o.at > nowMs + 30000) out.push(o); };
  const cname = {};
  (d.customers || []).forEach((c) => { if (!c.deleted) cname[c.id] = c.name; });
  const fname = {};
  (d.factories || []).forEach((f) => { if (!f.deleted) fname[f.id] = f.name; });
  const morning = hm(s.morningAt, [8, 0]);

  // 1) الملخص اليومي: اليوم بأرقامه الحقيقية، والأيام القادمة «لا حركات» (أي حركة جديدة تعيد الجدولة)
  if (pr.summary) {
    const [h, mi] = hm(s.dailySummaryAt, [21, 0]);
    for (let k = 0; k < HORIZON_DAYS; k++) {
      const at = atTime(nowMs, k, h, mi);
      add({ id: 1000 + k, at, kind: 'summary', title: 'ملخص اليوم', body: summaryText(k === 0 ? x.today : null), route: '#/reports' });
    }
  }

  // 2) التذكيرات (ملاحظات بوقت)
  if (pr.reminders) {
    let n = 0;
    (d.notes || []).filter((nt) => !nt.deleted && !nt.done && nt.remindAt > nowMs && nt.remindAt < nowMs + 60 * DAY)
      .sort((a, b) => a.remindAt - b.remindAt).slice(0, 200).forEach((nt) => {
        const c = nt.customerId && x.cust[nt.customerId];
        let body = nt.text;
        if (c && c.B > 0) body += ` — عليه ${fmtNum(c.B)}`;
        add({
          id: 2000 + (n++), at: nt.remindAt, kind: 'reminder', title: nt.customerId && cname[nt.customerId] ? 'تذكير: ' + cname[nt.customerId] : 'تذكير',
          body, route: nt.customerId ? '#/customer/' + nt.customerId : (nt.factoryId ? '#/factory/' + nt.factoryId : '#/notes'),
        });
      });
  }

  // 3) طلبيات المعامل صباح يومها
  if (pr.orders) {
    let n = 0;
    (d.orders || []).filter((o) => !o.deleted && !o.cancelled && !o.closed && o.dueDate && fname[o.factoryId]).forEach((o) => {
      const p = x.ord && x.ord[o.id];
      const left = p ? p.left : o.qty;
      if (left <= 0) return;
      const at = atTime(dayStart(o.dueDate), 0, morning[0], morning[1]);
      add({ id: 4000 + (n++), at, kind: 'order', title: 'طلبية معمل', body: `اليوم: استلام ${bottleN(left)} من ${fname[o.factoryId]}`, route: '#/factory/' + o.factoryId });
    });
  }

  // 4) أسبوعيًا: الديون القديمة والأمانات القديمة (محسوبة بتاريخ الإرسال نفسه)
  const lateDays = s.debtAgeAlertDays || 30;
  if (pr.oldDebts || pr.oldHeld) {
    const sat = nextDow(nowMs, 6, 10, 0);
    const y = compute(d, { now: sat });
    if (pr.oldDebts) {
      let cnt = 0, sum = 0;
      y.list.forEach((c) => { if (c.B > 0 && c.debtDays > lateDays && cname[c.id]) { cnt++; sum += c.B; } });
      if (cnt) add({ id: 1100, at: sat, kind: 'oldDebts', title: 'ديون قديمة', body: `${custN(cnt)} عليهم دين أكثر من ${lateDays} يومًا (المجموع ${fmtNum(sum)})`, route: '#/customers/late' });
    }
    if (pr.oldHeld) {
      let q = 0, cnt = 0;
      y.list.forEach((c) => { if (c.H > 0 && cname[c.id] && c.lastAt && sat - c.lastAt > 30 * DAY) { q += c.H; cnt++; } });
      if (q) add({ id: 1101, at: sat + 5 * 60000, kind: 'oldHeld', title: 'أمانات قديمة', body: `${bottleN(q)} أمانة عند ${custN(cnt)} لم يتعاملوا منذ أكثر من 30 يومًا`, route: '#/customers/held' });
    }
  }

  // 5) نهاية فترة التسعيرة قبل يومين
  if (pr.priceEnd) {
    const today = dayKey(nowMs);
    const cur = (d.prices || []).filter((p) => !p.deleted && p.to && p.from <= today && p.to >= today).sort((a, b) => (a.to < b.to ? -1 : 1))[0];
    if (cur) {
      const nextOne = (d.prices || []).some((p) => !p.deleted && p.id !== cur.id && p.from > cur.to);
      if (!nextOne) add({ id: 1200, at: atTime(dayStart(cur.to), -2, 10, 0), kind: 'priceEnd', title: 'التسعيرة تنتهي قريبًا', body: `فترة السعر الحالية (${fmtMoney(cur.price)}) تنتهي بعد يومين — حدّد السعر الجديد`, route: '#/prices' });
    }
  }

  // 6) النسخ الاحتياطي: 7 أيام بلا نسخة خارجية
  if (pr.backup && x.moves.length >= 10) {
    const due = (s.lastExternalBackupAt || 0) + 7 * DAY;
    let at = atTime(Math.max(due, nowMs), 0, 19, 0);
    if (at <= nowMs || at < due) at = atTime(Math.max(due, nowMs), 1, 19, 0);
    add({ id: 1103, at, kind: 'backup', title: 'نسخة احتياطية', body: 'صدّر نسخة احتياطية لحماية بياناتك', route: '#/backup' });
  }

  // 7) الجرد الأسبوعي (اختياري)
  if (pr.count) {
    const last = s.lastCountAt || 0;
    let at = atTime(Math.max(last + 7 * DAY, nowMs), 0, 10, 0);
    if (at <= nowMs) at = atTime(nowMs, 1, 10, 0);
    add({ id: 1104, at, kind: 'count', title: 'وقت الجرد', body: 'عدّ الممتلئ والقشر وقارنه بالتطبيق', route: '#/stock', quiet: true });
  }

  // 8) زبائن يحتاجون غالبًا (اختياري): صباح كل يوم من الأيام القادمة
  if (pr.need) {
    for (let k = 0; k < HORIZON_DAYS; k++) {
      const at = atTime(nowMs, k, morning[0], morning[1]);
      if (at <= nowMs + 30000) continue;
      const dayOff = Math.round((atTime(nowMs, k, 0, 0) - atTime(nowMs, 0, 0, 0)) / DAY);
      const due = x.list.filter((c) => c.need && cname[c.id] && c.need.dueIn - dayOff <= 0 && c.need.since + dayOff < c.need.every * 3 && !(c.lastAt >= atTime(nowMs, k, 0, 0)));
      if (!due.length) continue;
      due.sort((a, b) => (a.need.dueIn - b.need.dueIn));
      const names = due.slice(0, 4).map((c) => `${cname[c.id]} (${c.need.qty})`).join('، ') + (due.length > 4 ? '…' : '');
      add({ id: 1110 + k, at, kind: 'need', title: 'اليوم غالبًا يحتاج', body: names, route: '#/route', quiet: true });
    }
  }

  return out.sort((a, b) => a.at - b.at);
}

/**
 * تنبيهات العتبات (الممتلئ/القشر/دين المعمل): مرة واحدة لكل عبور للحد.
 * prev = { lowF, pileE, fd:{fid:true} } من آخر فحص. ← { state, fire: [{kind, title, body, route}] }
 */
export function thresholds(x, settings, factories, prev) {
  const s = settings || {};
  const pr = prefsOf(s);
  const st = { lowF: x.moves.length > 0 && x.F <= (s.lowFullAlert || 0), pileE: !!s.emptyPileAlert && x.E >= s.emptyPileAlert, fd: {} };
  (factories || []).forEach((f) => { if (!f.deleted && f.debtAlert && x.fac[f.id] && x.fac[f.id].FB > f.debtAlert) st.fd[f.id] = true; });
  const p = prev || null;
  const fire = [];
  if (p) {
    if (pr.lowF && st.lowF && !p.lowF) fire.push({ kind: 'lowF', title: 'الممتلئ منخفض', body: x.F <= 0 ? 'نفد الممتلئ — وقت المعمل' : `الممتلئ بقي ${bottleN(x.F)} — وقت المعمل`, route: '#/stock' });
    if (pr.pileE && st.pileE && !p.pileE) fire.push({ kind: 'pileE', title: 'القشر متجمّع', body: `عندك ${fmtNum(x.E)} قشرة — جاهزة للتعبئة`, route: '#/stock' });
    if (pr.facDebt) {
      (factories || []).forEach((f) => {
        if (st.fd[f.id] && !(p.fd || {})[f.id]) fire.push({ kind: 'facDebt', title: 'دين المعمل', body: `علينا لـ${f.name} ${fmtNum(x.fac[f.id].FB)}`, route: '#/factory/' + f.id });
      });
    }
  }
  return { state: st, fire };
}
