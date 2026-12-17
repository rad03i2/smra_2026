// محرّك الحسابات (القسم 6) — دوال نقية بلا DOM ولا تخزين، تُختبر في Node.
// كل رقم في التطبيق يُشتق من الحركات غير المحذوفة. لا رصيد مخزّن يُعدَّل يدويًا.
//
// الرموز (6.2): F ممتلئ في يدي، E قشر في يدي، AF عند المعمل، H أمانة عند الزبون،
// B رصيد الزبون (+ = يطلبه المتجول)، FB رصيد المعمل (+ = المعمل يطلبنا)، CASH النقد.
import { dayKey, startOfDay } from './util.js';

const DAY = 86400000;
const i = (v) => (v == null || !isFinite(v) ? 0 : Math.round(+v));

/** أثر حركة واحدة على الأرصدة. الحركات الافتتاحية (opening) لا تمس المخزون ولا النقد. */
export function effect(m) {
  const n = i(m.full), e = i(m.empty), a = i(m.amount), paid = i(m.paid), disc = i(m.discount);
  const x = { F: 0, E: 0, AF: 0, H: 0, B: 0, FB: 0, CASH: 0 };
  switch (m.kind) {
    case 'sale': x.F = -n; x.E = e; x.H = n - e; x.B = a - disc - paid; x.CASH = paid; break;
    case 'sale_noempty': x.F = -n; x.H = n; x.B = a - disc - paid; x.CASH = paid; break;
    case 'empty_return': x.E = e; x.H = -e; break;
    case 'empty_lend': x.E = -e; x.H = e; break; // إعارة قشر للزبون (أمانة قشر عنده)
    case 'payment': x.B = -a; x.CASH = a; break;
    case 'debt': x.B = a; break;
    case 'credit': x.B = -a; x.CASH = m.cashless ? 0 : a; break;
    case 'refund': x.B = a; x.CASH = -a; break;
    case 'fac_send': x.E = -e; x.AF = e; break;
    case 'fac_recv': x.F = n; x.AF = -n; x.FB = a - paid; x.CASH = -paid; break;
    case 'fac_swap': x.F = n; x.E = -(m.empty == null ? n : e); x.FB = a - paid; x.CASH = -paid; break;
    case 'fac_pay': x.FB = -a; x.CASH = -a; break;
    case 'fac_debt': x.FB = a; break;
    case 'purchase': x.F = n; x.E = e; x.CASH = -paid; if (m.factoryId) x.FB = a - paid; break;
    case 'adjust': x.F = n; x.E = e; break; // موقّعة: الفرق بين الجرد والمحسوب
    case 'damage': if (m.fromAF) x.AF = -(n + e); else { x.F = -n; x.E = -e; } break; // fromAF: رفضها المعمل (تالفة عنده)
    case 'expense': case 'cash_out': x.CASH = -a; break;
    case 'cash_in': x.CASH = a; break;
    // transfer: نقل بين السيارة والمخزن — لا أثر على المجاميع (انظر locMove)
    default: break;
  }
  if (m.opening) { x.F = 0; x.E = 0; x.CASH = 0; }
  return x;
}

/** المواقع (المرحلة 4): السيارة car (الافتراضي) والمخزن wh */
export const LOCS = ['car', 'wh'];
const locOf = (v) => (v === 'wh' ? 'wh' : 'car');
function newT() { return { F: 0, E: 0, AF: 0, H: 0, car: { F: 0, E: 0 }, wh: { F: 0, E: 0 } }; }

const SALE_KINDS = { sale: 1, sale_noempty: 1 };
export const isSale = (k) => !!SALE_KINDS[k];

function byTime(a, b) {
  return (a.at - b.at) || ((a.createdAt || 0) - (b.createdAt || 0));
}

function median(arr) {
  if (!arr.length) return 0;
  const s = arr.slice().sort((a, b) => a - b);
  const h = s.length >> 1;
  return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2;
}

/** شريحة عمر الدين: 0 (0–7 أيام)، 1 (8–30)، 2 (31–60)، 3 (أكثر من 60) */
export function ageBucket(days) {
  if (days <= 7) return 0;
  if (days <= 30) return 1;
  if (days <= 60) return 2;
  return 3;
}

function newDay() {
  return { sold: 0, emptiesIn: 0, newHeld: 0, sales: 0, cashIn: 0, cashOut: 0, newDebt: 0, payments: 0,
    discount: 0, expenses: 0, facPaid: 0, profit: 0, costMissing: 0, count: 0, customers: 0 };
}

/**
 * الحساب الكامل في مرور واحد.
 * data = { customers, factories, movements (غير محذوفة), settings }
 * opts = { now }
 */
export function compute(data, opts) {
  const s = data.settings || {};
  const nowMs = (opts && opts.now) || Date.now();
  const lateDays = s.debtAgeAlertDays || 30;
  const todayStart = startOfDay(nowMs);
  const cust = {};
  const fac = {};
  (data.customers || []).forEach((c) => {
    cust[c.id] = {
      id: c.id, B: 0, H: 0, Ht: {}, lastAt: 0, lastSaleAt: 0, lastPayAt: 0, lastPayAmount: 0,
      saleCount: 0, qty: 0, qtyMonth: 0, salesAmount: 0, moveCount: 0,
      lots: [], head: 0, cr: 0, saleDays: [], saleQtys: [],
    };
  });
  (data.factories || []).forEach((f) => {
    fac[f.id] = { id: f.id, FB: 0, AF: 0, AFt: {}, sent: 0, recv: 0, swapped: 0, rejected: 0, paid: 0, lastAt: 0, recvMonth: 0, quota: i(f.quota) };
  });
  const ord = {};
  (data.orders || []).forEach((o) => { if (!o.deleted) ord[o.id] = { id: o.id, qty: i(o.qty), received: 0 }; });

  const moves = (data.movements || []).filter((m) => !m.deleted).sort(byTime);
  const tot = { F: 0, E: 0, AF: 0, H: 0, CASH: 0, AFfree: 0, fbFree: 0 };
  // الأنواع: الحركة بلا typeId تُحسب على النوع الافتراضي
  const defT = s.defaultTypeId || ((data.cylTypes || []).filter((t) => !t.deleted)[0] || {}).id || '';
  const types = {};
  (data.cylTypes || []).forEach((t) => { if (!t.deleted) types[t.id] = newT(); });
  const T = (id) => types[id || defT] || (types[id || defT] = newT());
  const days = {};
  const after = {}; // رصيد الزبون/المعمل بعد كل حركة (للسجل الزمني ككشف البنك)
  const orphans = [];
  let ownedDelta = 0; // تغيّر «كل ما أملكه» المسموح: شراء/تلف/تسوية/افتتاحي
  const monthStart = (() => { const d = new Date(nowMs); return new Date(d.getFullYear(), d.getMonth(), 1).getTime(); })();
  const live = [];
  // الحركات مرتبة زمنيًا: نحسب حدود اليوم مرة لكل يوم بدل إنشاء Date لكل حركة
  let dStart = 0, dEnd = -1, dKey = '';
  const dayOf = (at) => {
    if (at < dStart || at >= dEnd) {
      dStart = startOfDay(at);
      const nx = new Date(dStart); nx.setDate(nx.getDate() + 1);
      dEnd = nx.getTime(); dKey = dayKey(at);
    }
    return dKey;
  };

  for (let k = 0; k < moves.length; k++) {
    const m = moves[k];
    // حركات زبون/معمل محذوف لا تُحسب (حذف الزبون يرجّع المخزون، واسترجاعه يعيده)
    if (m.customerId && !cust[m.customerId]) { orphans.push(m.id); continue; }
    if (m.factoryId && !fac[m.factoryId]) { orphans.push(m.id); continue; }
    live.push(m);
    const x = effect(m);
    tot.F += x.F; tot.E += x.E; tot.AF += x.AF; tot.H += x.H; tot.CASH += x.CASH;
    const tid = m.typeId || defT;
    const ty = T(tid);
    ty.F += x.F; ty.E += x.E; ty.AF += x.AF; ty.H += x.H;
    if (m.kind === 'transfer') {
      const from = locOf(m.from), to = m.to ? locOf(m.to) : (from === 'car' ? 'wh' : 'car');
      const n = i(m.full), e = i(m.empty);
      ty[from].F -= n; ty[from].E -= e; ty[to].F += n; ty[to].E += e;
    } else if (x.F || x.E) {
      const L = ty[locOf(m.loc)];
      L.F += x.F; L.E += x.E;
    }
    if (m.kind === 'purchase' || m.kind === 'damage' || m.kind === 'adjust' || m.opening) {
      ownedDelta += x.F + x.E + x.AF + x.H;
    }

    let debtInc = x.B > 0 ? x.B : 0;
    if (m.customerId) {
      const c = cust[m.customerId];
      const b0 = c.B;
      c.B += x.B; c.H += x.H; c.moveCount++;
      if (x.H) c.Ht[tid] = (c.Ht[tid] || 0) + x.H;
      // «دين جديد» = ما زاد فعلًا في الدين الموجب (البيع المخصوم من رصيده الدائن ليس دينًا جديدًا)
      debtInc = Math.max(0, Math.max(0, c.B) - Math.max(0, b0));
      if (m.at > c.lastAt) c.lastAt = m.at;
      fifo(c, x.B, m.at);
      if (isSale(m.kind) && !m.opening) {
        c.saleCount++; c.qty += i(m.full); c.salesAmount += i(m.amount) - i(m.discount);
        if (m.at >= monthStart) c.qtyMonth += i(m.full);
        if (m.at > c.lastSaleAt) c.lastSaleAt = m.at;
        dayOf(m.at);
        const dk = dStart;
        if (c.saleDays[c.saleDays.length - 1] !== dk) { c.saleDays.push(dk); c.saleQtys.push(i(m.full)); }
        else c.saleQtys[c.saleQtys.length - 1] += i(m.full);
      }
      const paidNow = m.kind === 'payment' ? i(m.amount) : (isSale(m.kind) ? i(m.paid) : 0);
      if (paidNow > 0 && !m.opening && m.at >= c.lastPayAt) { c.lastPayAt = m.at; c.lastPayAmount = paidNow; }
      after[m.id] = { B: c.B, H: c.H };
    }
    if (m.factoryId) {
      const f = fac[m.factoryId];
      f.FB += x.FB; f.AF += x.AF;
      if (x.AF) f.AFt[tid] = (f.AFt[tid] || 0) + x.AF;
      if (m.kind === 'fac_send' && !m.opening) f.sent += i(m.empty);
      if (m.kind === 'fac_recv') f.recv += i(m.full);
      if (m.kind === 'fac_swap') f.swapped += i(m.full);
      if (m.kind === 'damage' && m.fromAF) f.rejected += i(m.full) + i(m.empty);
      if (m.kind === 'fac_pay') f.paid += i(m.amount);
      else if (m.kind === 'fac_recv' || m.kind === 'fac_swap') f.paid += i(m.paid);
      if ((m.kind === 'fac_recv' || m.kind === 'fac_swap') && m.at >= monthStart) f.recvMonth += i(m.full);
      if (m.orderId && ord[m.orderId] && (m.kind === 'fac_recv' || m.kind === 'fac_swap')) ord[m.orderId].received += i(m.full);
      if (m.at > f.lastAt) f.lastAt = m.at;
      after[m.id] = { FB: f.FB, AF: f.AF };
    } else {
      tot.AFfree += x.AF; tot.fbFree += x.FB;
    }

    if (!m.opening) {
      const dk = dayOf(m.at);
      const d = days[dk] || (days[dk] = newDay());
      d.count++;
      dayAdd(d, m, x, debtInc);
    }
  }

  // الزبائن: أعمار الديون والحالة وتوقّع الحاجة
  const list = [];
  let debtTotal = 0, debtors = 0, creditTotal = 0, creditors = 0, heldCount = 0, late = 0, negHeld = [];
  Object.keys(cust).forEach((id) => {
    const c = cust[id];
    c.oldestUnpaidAt = c.B > 0 && c.head < c.lots.length ? c.lots[c.head][0] : 0;
    c.debtDays = c.oldestUnpaidAt ? Math.max(0, Math.round((todayStart - startOfDay(c.oldestUnpaidAt)) / DAY)) : 0;
    c.age = c.B > 0 ? ageBucket(c.debtDays) : -1;
    c.status = c.B > 0 ? (c.debtDays > lateDays ? 'late' : 'debt') : (c.B < 0 ? 'credit' : 'clear');
    if (c.B > 0) { debtTotal += c.B; debtors++; }
    if (c.B < 0) { creditTotal -= c.B; creditors++; }
    if (c.H > 0) heldCount++;
    if (c.H < 0) negHeld.push(id);
    if (c.status === 'late') late++;
    c.need = need(c, todayStart);
    delete c.lots; delete c.head; delete c.cr;
    list.push(c);
  });

  Object.keys(ord).forEach((id) => { const o = ord[id]; o.left = Math.max(0, o.qty - o.received); });

  let facDebt = 0, facCredit = 0;
  const negAF = [];
  Object.keys(fac).forEach((id) => {
    const f = fac[id];
    if (f.FB > 0) facDebt += f.FB; else facCredit -= f.FB;
    if (f.AF < 0) negAF.push(id);
  });

  const op = s.stockOpening || {};
  // الرصيد الافتتاحي للنوع الافتراضي في السيارة
  const t0 = T(s.stockOpeningType || defT);
  t0.F += i(op.full); t0.E += i(op.empty); t0.car.F += i(op.full); t0.car.E += i(op.empty);
  const locs = { car: { F: 0, E: 0 }, wh: { F: 0, E: 0 } };
  Object.keys(types).forEach((id) => { LOCS.forEach((l) => { locs[l].F += types[id][l].F; locs[l].E += types[id][l].E; }); });
  const F = i(op.full) + tot.F;
  const E = i(op.empty) + tot.E;
  const AF = tot.AF;
  const H = tot.H;
  const owned = F + E + AF + H;
  const expectedOwned = i(op.full) + i(op.empty) + ownedDelta;
  const cash = i(s.cashOpening) + tot.CASH;
  const today = days[dayKey(nowMs)] || newDay();

  const issues = [];
  if (F < 0) issues.push({ code: 'negF', text: `الممتلئ بالسالب (${F}) — ربما نسيت تسجيل استلام من المعمل` });
  if (E < 0) issues.push({ code: 'negE', text: `القشر بالسالب (${E})` });
  if (negHeld.length) issues.push({ code: 'negH', text: `${negHeld.length} زبون أمانتهم بالسالب (رجّعوا قشرًا أكثر مما عندهم)`, ids: negHeld });
  if (negAF.length) issues.push({ code: 'negAF', text: `${negAF.length} معمل استلمت منه أكثر مما أرسلت`, ids: negAF });
  if (orphans.length) issues.push({ code: 'orphans', text: `${orphans.length} حركة لزبائن أو معامل محذوفة (لا تدخل في الحساب)` });
  if (owned !== expectedOwned) issues.push({ code: 'owned', text: `مجموع القناني ${owned} لا يساوي المتوقّع ${expectedOwned}` });

  return {
    F, E, AF, H, owned, expectedOwned, cash, cashMoves: tot.CASH,
    AFfree: tot.AFfree,
    debtTotal, debtors, creditTotal, creditors, heldCount, late,
    facDebt, facCredit,
    net: debtTotal - creditTotal - facDebt + facCredit + cash,
    cust, fac, ord, list, days, today, after, issues, orphans,
    types, locs, defT,
    moves: live, // الحركات المحسوبة مرتبة زمنيًا
  };
}

// FIFO: التسديدات تُطبَّق على أقدم الديون أولًا، والزيادة تصير رصيدًا دائنًا يُخصم من الديون اللاحقة
function fifo(c, delta, at) {
  if (delta > 0) {
    if (c.cr > 0) { const u = Math.min(c.cr, delta); c.cr -= u; delta -= u; }
    if (delta > 0) c.lots.push([at, delta]);
  } else if (delta < 0) {
    let r = -delta;
    while (r > 0 && c.head < c.lots.length) {
      const l = c.lots[c.head];
      if (l[1] <= r) { r -= l[1]; c.head++; } else { l[1] -= r; r = 0; }
    }
    if (r > 0) c.cr += r;
  }
}

function dayAdd(d, m, x, debtInc) {
  const n = i(m.full), a = i(m.amount), disc = i(m.discount), paid = i(m.paid);
  switch (m.kind) {
    case 'sale':
    case 'sale_noempty': {
      d.sold += n;
      if (m.kind === 'sale') d.emptiesIn += i(m.empty);
      if (x.H > 0) d.newHeld += x.H;
      d.sales += a - disc; d.discount += disc; d.cashIn += paid;
      d.newDebt += debtInc;
      if (m.unitCost != null && m.unitCost !== '') d.profit += a - disc - i(m.unitCost) * n;
      else { d.costMissing++; d.profit += a - disc; }
      d.customers++;
      break;
    }
    case 'empty_return': d.emptiesIn += i(m.empty); break;
    case 'payment': d.cashIn += a; d.payments += a; break;
    case 'credit': if (!m.cashless) d.cashIn += a; break;
    case 'debt': d.newDebt += debtInc; break;
    case 'refund': d.cashOut += a; break;
    case 'expense': d.expenses += a; d.profit -= a; d.cashOut += a; break;
    case 'fac_pay': d.facPaid += a; d.cashOut += a; break;
    case 'fac_recv': case 'fac_swap': case 'purchase': d.facPaid += paid; d.cashOut += paid; break;
    case 'cash_in': d.cashIn += a; break;
    case 'cash_out': d.cashOut += a; break;
    default: break;
  }
}

// توقّع حاجة الزبون (6.6): وسيط الفترة بين أيام الشراء ومتوسط العدد. يحتاج 3 شراءات على الأقل.
function need(c, todayStart) {
  const ds = c.saleDays;
  if (ds.length < 3) return null;
  const gaps = [];
  for (let k = 1; k < ds.length; k++) gaps.push(Math.round((ds[k] - ds[k - 1]) / DAY));
  const every = Math.max(1, Math.round(median(gaps)));
  const qty = Math.max(1, Math.round(c.saleQtys.reduce((p, q) => p + q, 0) / c.saleQtys.length));
  const since = Math.round((todayStart - ds[ds.length - 1]) / DAY);
  return { every, qty, since, dueIn: every - since };
}

/* ---------------- التسعير بالفترات (القسم 7) ---------------- */
const MAXD = '9999-12-31';

export function dayBefore(day) {
  const p = day.split('-').map(Number);
  return dayKey(new Date(p[0], p[1] - 1, p[2] - 1).getTime());
}

function scopeOf(p) { return (p.factoryId || '') + '|' + (p.typeId || ''); }

/** الفترة الفعّالة في اليوم day (أو آخر فترة سابقة إن inherit) */
export function activePeriod(periods, day, filter, inherit) {
  let best = null, prev = null;
  (periods || []).forEach((p) => {
    if (p.deleted || (filter && !filter(p))) return;
    if (p.from <= day && day <= (p.to || MAXD)) {
      if (!best || p.from > best.from) best = p;
    } else if (p.from <= day && (!prev || p.from > prev.from)) prev = p;
  });
  if (best) return { period: best, inherited: false };
  if (inherit && prev) return { period: prev, inherited: true };
  return null;
}

/**
 * سعر القنينة لحركة (7.1): سعر الزبون الخاص ← سعر المنطقة ← سعر الفترة ← آخر فترة سابقة ← null (اسأل، لا صفر).
 * o = { customer, day, typeId, noEmpty }
 */
export function priceFor(prices, o) {
  const c = o.customer;
  const typeId = o.typeId;
  const f = typeId ? (p) => !p.typeId || p.typeId === typeId : null;
  // السعر الخاص للزبون يخص النوع الافتراضي فقط (o.defT)
  const special = !o.defT || !typeId || typeId === o.defT;
  if (!o.noEmpty && special && c && c.specialPrice > 0) return { price: c.specialPrice, source: 'special' };
  const ap = (typeId && activePeriod(prices, o.day, (p) => p.typeId === typeId, true)) || activePeriod(prices, o.day, f, true);
  if (!ap) return { price: null, source: null };
  const p = ap.period;
  if (o.noEmpty) {
    return p.priceNoEmpty > 0 ? { price: p.priceNoEmpty, source: ap.inherited ? 'inherit' : 'period', period: p } : { price: null, source: null, period: p };
  }
  if (c && c.regionId && p.regionPrices && p.regionPrices[c.regionId] > 0) {
    return { price: p.regionPrices[c.regionId], source: 'region', period: p };
  }
  return { price: p.price > 0 ? p.price : null, source: ap.inherited ? 'inherit' : 'period', period: p };
}

/** تكلفة التعبئة (6.4) لقطة للربح: سعر المعمل المحدد ← السعر العام ← null */
export function costFor(fillPrices, o) {
  const day = o.day;
  const tid = o.typeId;
  // النوع: سعر تعبئة النوع نفسه أولًا، ثم بلا نوع، ثم (للنوع الافتراضي فقط) أي سعر
  const okT = (p, strict) => !tid || p.typeId === tid || (!strict && !p.typeId);
  for (let pass = 0; pass < 2; pass++) {
    const strict = pass === 0;
    if (o.factoryId) {
      const a = activePeriod(fillPrices, day, (p) => p.factoryId === o.factoryId && okT(p, strict), true);
      if (a) return a.period.price;
    }
    const g = activePeriod(fillPrices, day, (p) => !p.factoryId && okT(p, strict), true);
    if (g) return g.period.price;
  }
  if (tid && o.defT && tid !== o.defT) return null;
  const any = activePeriod(fillPrices, day, null, true);
  return any ? any.period.price : null;
}

/**
 * التحقق من فترة سعر جديدة/معدّلة (7.2):
 * - الفترة المفتوحة السابقة تُغلق تلقائيًا في اليوم السابق لبداية الجديدة.
 * - فترة مفتوحة تبدأ في اليوم نفسه تُستبدل.
 * - أي تداخل آخر = خطأ واضح.
 * ترجع { ok, error?, close: [{id, to}], replace: [id] }
 */
export function planPeriod(periods, np) {
  const res = { ok: true, close: [], replace: [] };
  if (!np.from || !/^\d{4}-\d\d-\d\d$/.test(np.from)) return { ok: false, error: 'اختر تاريخ البداية', close: [], replace: [] };
  if (np.to && np.to < np.from) return { ok: false, error: 'تاريخ النهاية قبل البداية', close: [], replace: [] };
  const sc = scopeOf(np);
  const nEnd = np.to || MAXD;
  for (let k = 0; k < (periods || []).length; k++) {
    const p = periods[k];
    if (p.deleted || p.id === np.id || scopeOf(p) !== sc) continue;
    const pEnd = p.to || MAXD;
    if (!(p.from <= nEnd && np.from <= pEnd)) continue;
    if (!p.to && p.from < np.from) { res.close.push({ id: p.id, to: dayBefore(np.from) }); continue; }
    if (!p.to && p.from === np.from && !np.to) { res.replace.push(p.id); continue; }
    return { ok: false, error: `تتداخل مع فترة ${p.from} ← ${p.to || 'الآن'}`, close: [], replace: [] };
  }
  return res;
}

/* ---------------- مساعدات للعرض ---------------- */
/** تجميع حركات (مرتبة زمنيًا) باليوم، الأحدث أولًا */
export function groupByDay(moves) {
  const out = [];
  let cur = null;
  for (let k = moves.length - 1; k >= 0; k--) {
    const m = moves[k];
    const dk = dayKey(m.at);
    if (!cur || cur.day !== dk) { cur = { day: dk, at: m.at, items: [] }; out.push(cur); }
    cur.items.push(m);
  }
  return out;
}

/** ملخص فترة من اليوميات */
export function sumDays(days, fromDay, toDay) {
  const t = newDay();
  Object.keys(days).forEach((k) => {
    if (k < fromDay || k > toDay) return;
    const d = days[k];
    Object.keys(t).forEach((f) => { t[f] += d[f] || 0; });
  });
  return t;
}

/* ---------------- التقارير (10.8) ---------------- */
function lowerBound(moves, at) {
  let lo = 0, hi = moves.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (moves[mid].at < at) lo = mid + 1; else hi = mid; }
  return lo;
}
function dayStartOf(dk) {
  const p = dk.split('-').map(Number);
  return new Date(p[0], p[1] - 1, p[2]).getTime();
}
/** أيام الفترة [from..to] بمفاتيح YYYY-MM-DD */
export function daysIn(from, to) {
  const out = [];
  let t = dayStartOf(from);
  const end = dayStartOf(to);
  let guard = 0;
  while (t <= end && guard++ < 1000) {
    out.push(dayKey(t));
    const d = new Date(t); d.setDate(d.getDate() + 1); t = d.getTime();
  }
  return out;
}
/** الفترة السابقة بنفس الطول (للمقارنة) */
export function prevRange(from, to) {
  const n = daysIn(from, to).length;
  const end = dayBefore(from);
  const s = new Date(dayStartOf(end)); s.setDate(s.getDate() - (n - 1));
  return { from: dayKey(s.getTime()), to: end };
}
/** نسبة التغير بين رقمين (null إن لم يكن هناك أساس للمقارنة) */
export function pctChange(cur, prev) {
  if (!prev) return null;
  return Math.round(((cur - prev) / Math.abs(prev)) * 100);
}

/**
 * تقرير فترة من الحركات المحسوبة (x.moves مرتبة زمنيًا) واليوميات.
 * o = { regionOf: (customerId) => regionId|'' , walkInId }
 * ← { t (مجموع اليوميات), realized, series[{day, sold, sales, profit}], byCust[{id, qty, amount}], byRegion{rid:{qty,amount}}, byCat{cat: amount}, expenses[] }
 */
export function report(x, from, to, o) {
  o = o || {};
  const t = sumDays(x.days, from, to);
  const series = daysIn(from, to).map((dk) => {
    const d = x.days[dk];
    return { day: dk, sold: d ? d.sold : 0, sales: d ? d.sales : 0, profit: d ? d.profit : 0, cashIn: d ? d.cashIn : 0 };
  });
  const start = dayStartOf(from);
  const endD = new Date(dayStartOf(to)); endD.setDate(endD.getDate() + 1);
  const end = endD.getTime();
  const cu = {}, rg = {}, cat = {};
  const expenses = [];
  for (let k = lowerBound(x.moves, start); k < x.moves.length; k++) {
    const m = x.moves[k];
    if (m.at >= end) break;
    if (m.opening) continue;
    if (isSale(m.kind) && m.customerId) {
      const c = cu[m.customerId] || (cu[m.customerId] = { id: m.customerId, qty: 0, amount: 0 });
      c.qty += i(m.full); c.amount += i(m.amount) - i(m.discount);
      const r = (o.regionOf && o.regionOf(m.customerId)) || '';
      const g = rg[r] || (rg[r] = { qty: 0, amount: 0 });
      g.qty += i(m.full); g.amount += i(m.amount) - i(m.discount);
    } else if (m.kind === 'expense') {
      const ck = m.category || 'أخرى';
      cat[ck] = (cat[ck] || 0) + i(m.amount);
      expenses.push(m);
    }
  }
  const byCust = Object.keys(cu).map((k) => cu[k]).filter((c) => c.id !== o.walkInId).sort((a, b) => b.qty - a.qty || b.amount - a.amount);
  // الربح المحقّق: ربح الورق مطروحًا منه الدين الجديد غير المحصّل ومضافًا إليه ما سُدّد من ديون سابقة
  const realized = t.profit - t.newDebt + t.payments;
  return { from, to, t, realized, series, byCust, byRegion: rg, byCat: cat, expenses };
}
