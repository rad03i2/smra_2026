// المرحلة 4: تصدير البيانات إلى Excel (.xlsx) وCSV — للقراءة والطباعة والمحاسب. النقل بين الهواتف بالنسخة الاحتياطية.
import * as store from './store.js';
import * as M from './model.js';
import * as BK from './backup.js';
import { describe, kindOf } from './kinds.js';
import { fmtDate, fmtTime, dayKey, now } from './util.js';
import { buildXlsx, toCsv, XLSX_MIME } from './xlsx.js';

const STATUS = { clear: 'صافٍ', debt: 'مدين', late: 'متأخر', credit: 'له علينا' };

/** بداية فترة الحركات: month | 3m | all */
export function rangeStart(range, at) {
  const d = new Date(at || now());
  if (range === 'month') return new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  if (range === '3m') return new Date(d.getFullYear(), d.getMonth() - 2, 1).getTime();
  return 0;
}

function customersRows() {
  const x = M.ix();
  const rows = [['الاسم', 'الهاتف', 'المنطقة', 'الرصيد (+ عليه)', 'الحالة', 'أيام أقدم دين', 'أمانة (قناني)', 'عدد القناني المشتراة', 'مبلغ المبيعات', 'آخر تعامل', 'ملاحظة']];
  let tB = 0, tH = 0;
  M.customers().slice().sort((a, b) => a.name.localeCompare(b.name, 'ar')).forEach((c) => {
    const s = x.cust[c.id] || {};
    tB += s.B || 0; tH += s.H || 0;
    rows.push([c.name, c.phone || '', M.regionName(c.regionId), s.B || 0, STATUS[s.status] || '', s.B > 0 ? s.debtDays || 0 : null, s.H || 0,
      s.qty || 0, s.salesAmount || 0, s.lastAt ? fmtDate(s.lastAt) : '', c.note || '']);
  });
  rows.push([{ v: 'المجموع', b: true }, '', '', { v: tB, b: true }, '', null, { v: tH, b: true }]);
  return rows;
}

function movesRows(from) {
  const multi = M.multi(), wh = M.useWh();
  const head = ['التاريخ', 'الوقت', 'النوع', 'الزبون/المعمل', 'ممتلئة', 'قشر', 'سعر القنينة', 'المبلغ', 'الخصم', 'المدفوع', 'الوصف', 'ملاحظة'];
  if (multi) head.splice(4, 0, 'نوع القنينة');
  if (wh) head.push('الموقع');
  const rows = [head];
  M.ix().moves.filter((m) => m.at >= from).forEach((m) => {
    const who = M.whoOf(m);
    const r = [fmtDate(m.at), fmtTime(m.at), kindOf(m.kind).label, who, m.full || null, m.empty || null, m.unitPrice || null,
      m.amount || null, m.discount || null, m.paid || null, describe(m, who), m.note || ''];
    if (multi) r.splice(4, 0, (m.full || m.empty) ? M.typeName(m.typeId) : '');
    if (wh) r.push(m.full || m.empty ? (m.kind === 'transfer' ? (m.from === 'wh' ? 'المخزن ← السيارة' : 'السيارة ← المخزن') : (m.loc === 'wh' ? 'المخزن' : 'السيارة')) : '');
    rows.push(r);
  });
  return rows;
}

function factoriesRows() {
  const rows = [['المعمل', 'الهاتف', 'رصيده (+ علينا له)', 'قشر عنده', 'أُرسل', 'استُلم', 'تبديل', 'رفضها', 'المدفوع', 'استلام هذا الشهر', 'الحصة الشهرية']];
  M.factories().forEach((f) => {
    const s = M.fstat(f.id);
    rows.push([f.name, f.phone || '', s.FB || 0, s.AF || 0, s.sent || 0, s.recv || 0, s.swapped || 0, s.rejected || 0, s.paid || 0, s.recvMonth || 0, f.quota || null]);
  });
  return rows;
}

function expensesRows(from) {
  const rows = [['التاريخ', 'الفئة', 'المبلغ', 'ملاحظة']];
  let t = 0;
  M.ix().moves.filter((m) => m.kind === 'expense' && m.at >= from).forEach((m) => {
    t += m.amount || 0;
    rows.push([fmtDate(m.at), m.category || 'أخرى', m.amount || 0, m.note && m.note !== m.category ? m.note : '']);
  });
  rows.push([{ v: 'المجموع', b: true }, '', { v: t, b: true }]);
  return rows;
}

function stockRows() {
  const x = M.ix();
  const wh = M.useWh();
  const head = ['النوع', 'ممتلئ', 'قشر', 'عند المعامل', 'أمانة عند الزبائن', 'المجموع'];
  if (wh) head.push('ممتلئ في السيارة', 'قشر في السيارة', 'ممتلئ في المخزن', 'قشر في المخزن');
  const rows = [head];
  M.types().forEach((t) => {
    const s = M.tstat(t.id);
    const r = [t.name, s.F, s.E, s.AF, s.H, s.F + s.E + s.AF + s.H];
    if (wh) r.push(s.car.F, s.car.E, s.wh.F, s.wh.E);
    rows.push(r);
  });
  const tot = [{ v: 'الكل', b: true }, x.F, x.E, x.AF, x.H, { v: x.owned, b: true }];
  if (wh) tot.push(x.locs.car.F, x.locs.car.E, x.locs.wh.F, x.locs.wh.E);
  rows.push(tot);
  return rows;
}

function summaryRows(from) {
  const x = M.ix();
  const s = store.getSettings();
  let sold = 0, sales = 0, cashIn = 0, expenses = 0, profit = 0;
  Object.keys(x.days).forEach((k) => {
    const d = x.days[k];
    const p = k.split('-').map(Number);
    if (new Date(p[0], p[1] - 1, p[2]).getTime() < from) return;
    sold += d.sold; sales += d.sales; cashIn += d.cashIn; expenses += d.expenses; profit += d.profit;
  });
  return [
    ['البند', 'القيمة'],
    ['المحل', s.shopName || ''],
    ['تاريخ التصدير', fmtDate(now()) + ' ' + fmtTime(now())],
    ['الفترة', from ? 'من ' + fmtDate(from) : 'كل الحركات'],
    ['قناني مبيعة في الفترة', sold],
    ['مبلغ المبيعات في الفترة', sales],
    ['النقد المستلم في الفترة', cashIn],
    ['المصروفات في الفترة', expenses],
    ['الربح التقريبي في الفترة', profit],
    ['النقد في اليد الآن', x.cash],
    ['ديون الزبائن الآن', x.debtTotal],
    ['له علينا (للزبائن) الآن', x.creditTotal],
    ['علينا للمعامل الآن', x.facDebt],
    ['ممتلئ', x.F], ['قشر', x.E], ['عند المعامل', x.AF], ['أمانة عند الزبائن', x.H], ['كل القناني', x.owned],
  ];
}

export function workbook(range) {
  const from = rangeStart(range);
  return [
    { name: 'ملخص', cols: [30, 22], rows: summaryRows(from), filter: false },
    { name: 'الزبائن', cols: [24, 15, 14, 16, 10, 12, 12, 14, 15, 12, 24], rows: customersRows() },
    { name: 'الحركات', cols: [12, 8, 16, 22].concat(M.multi() ? [14] : []).concat([9, 9, 11, 12, 10, 12, 44, 22]).concat(M.useWh() ? [16] : []), rows: movesRows(from) },
    { name: 'المعامل', cols: [22, 15, 16, 10, 10, 10, 10, 10, 14, 14, 12], rows: factoriesRows() },
    { name: 'المصروفات', cols: [12, 14, 14, 30], rows: expensesRows(from) },
    { name: 'المخزون', cols: [18, 10, 10, 12, 16, 10, 14, 14, 14, 14], rows: stockRows() },
  ];
}

export async function exportXlsx(range) {
  const bytes = buildXlsx(workbook(range || store.getSettings().exportRange || 'all'));
  const name = `gas-agent-${dayKey(now())}.xlsx`;
  const r = await BK.saveBytes(name, XLSX_MIME, bytes);
  if (r.ok) await store.setSettings({ lastExportAt: now() });
  return Object.assign({ size: bytes.length }, r);
}

const CSV = {
  customers: ['customers', () => customersRows()],
  movements: ['movements', (from) => movesRows(from)],
  factories: ['factories', () => factoriesRows()],
  expenses: ['expenses', (from) => expensesRows(from)],
};
export async function exportCsv(what, range) {
  const d = CSV[what];
  if (!d) return { ok: false };
  const text = toCsv(d[1](rangeStart(range || store.getSettings().exportRange || 'all')));
  const name = `gas-${d[0]}-${dayKey(now())}.csv`;
  const r = await BK.saveBytes(name, 'text/csv', new TextEncoder().encode(text));
  if (r.ok) await store.setSettings({ lastExportAt: now() });
  return r;
}

