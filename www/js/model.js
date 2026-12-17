// طبقة المجال: تربط store بـ calc وparser. القراءات مخزّنة مؤقتًا حتى أول كتابة (store.ver()).
// كل تسجيل حركة = كتابة ذرّية واحدة (مع زبون/معمل جديد إن وُجد) + سطر في سجل النشاط + رمز تراجع.
import * as store from './store.js';
import { compute, priceFor, costFor, planPeriod, effect } from './calc.js';
import { buildIndex } from './parser.js';
import { describe } from './kinds.js';
import { dayKey, normAr, now } from './util.js';

export const WALKIN_NAME = 'زبون عابر';

// Cache by the actual inputs, rather than the global revision (which also changes on sound/backup/UI settings).
function memoBy(inputs, fn, calendar) {
  let prev = null, value, revision = -1, minute = -1;
  return () => {
    const v = store.ver(), t = calendar ? Math.floor(now() / 60000) : 0;
    if (prev && revision === v && minute === t) return value;
    const keys = inputs();
    if (!prev || keys.some((key, i) => key !== prev[i])) {
      value = fn();
      prev = keys;
    }
    revision = v; minute = t;
    return value;
  };
}

export const customers = memoBy(() => [store.all('customers')], () => store.all('customers').filter((c) => !c.walkIn));
export const factories = () => store.all('factories');
export const regions = memoBy(() => [store.all('regions')], () => store.all('regions').slice().sort((a, b) => (a.order || 0) - (b.order || 0) || a.name.localeCompare(b.name)));

export const ix = memoBy(() => {
  const s = store.getSettings(), op = s.stockOpening || {};
  return [store.all('customers'), store.all('factories'), store.all('orders'), store.all('cylTypes'), store.all('movements'),
    s.debtAgeAlertDays, s.defaultTypeId, s.stockOpeningType, op.full, op.empty, s.cashOpening, dayKey(now())];
}, () => compute({
  customers: store.all('customers'),
  factories: store.all('factories'),
  orders: store.all('orders'),
  cylTypes: store.all('cylTypes'),
  movements: store.all('movements'),
  settings: store.getSettings(),
}, { now: now() }), true);

export function cust(id) { return id ? store.get('customers', id) : null; }
export function custName(id) {
  const c = cust(id);
  return c ? c.name : '';
}
export function fac(id) { return id ? store.get('factories', id) : null; }
export function facName(id) {
  const f = fac(id);
  return f ? f.name : '';
}
export function regionName(id) {
  const r = id ? store.get('regions', id) : null;
  return r && !r.deleted ? r.name : '';
}
export function whoOf(m) {
  if (m.customerId) { const c = cust(m.customerId); return c ? c.name : ''; }
  if (m.factoryId) return facName(m.factoryId);
  return '';
}
export function cstat(id) {
  const r = ix().cust[id];
  return r || { B: 0, H: 0, status: 'clear', lastAt: 0, lastSaleAt: 0, debtDays: 0, need: null };
}
export function fstat(id) {
  return ix().fac[id] || { FB: 0, AF: 0, sent: 0, recv: 0 };
}

/** آخر الزبائن تعاملًا (لشرائح الاختيار السريع) */
export function recentCustomers(n) {
  const st = ix().cust;
  return customers().filter((c) => st[c.id] && st[c.id].lastAt)
    .sort((a, b) => st[b.id].lastAt - st[a.id].lastAt).slice(0, n || 5);
}

/** بحث الزبائن بالاسم أو الهاتف أو الاسم المستعار */
export function searchCustomers(q, list) {
  const n = normAr(q || '');
  if (!n) return list || customers();
  const digits = n.replace(/\D/g, '');
  return (list || customers()).filter((c) => {
    if (normAr(c.name).indexOf(n) >= 0) return true;
    if (digits.length >= 3 && c.phone && String(c.phone).replace(/\D/g, '').indexOf(digits) >= 0) return true;
    return (c.aliases || []).some((a) => normAr(a).indexOf(n) >= 0);
  });
}

/** سياق المحلّل: الفهارس تُبنى مرة وتُعاد عند تغيّر الزبائن/المعامل فقط */
let pcache = { k: '', custIndex: null, facIndex: null };
export function parseCtx() {
  const cs = customers();
  const st = ix().cust;
  const k = cs.length + ':' + factories().length + ':' + cs.map((c) => c.updatedAt).reduce((a, b) => Math.max(a, b), 0) + ':' + factories().map((f) => f.updatedAt).reduce((a, b) => Math.max(a, b), 0);
  if (pcache.k !== k) {
    pcache = {
      k,
      custIndex: buildIndex(cs.map((c) => ({ id: c.id, name: c.name, aliases: c.aliases, lastAt: (st[c.id] && st[c.id].lastAt) || 0 }))),
      facIndex: buildIndex(factories(), true),
    };
  }
  return {
    customers: cs, factories: factories(), custIndex: pcache.custIndex, facIndex: pcache.facIndex, types: types().filter(t => t.id === typeId()),
    settings: store.getSettings(), now: now(), balanceOf: (id) => cstat(id).B,
  };
}

/* ---------------- الأسعار ---------------- */
/* ---------------- أنواع القناني (المرحلة 4) ---------------- */
/** الأنواع الفعّالة بالترتيب (المؤرشف مخفي) */
export const types = memoBy(() => [store.all('cylTypes')], () => store.all('cylTypes').filter((t) => !t.archived).sort((a, b) => (a.order || 0) - (b.order || 0) || (a.createdAt || 0) - (b.createdAt || 0)));
export function typeId() {
  const d = store.getSettings().defaultTypeId;
  if (d && store.get('cylTypes', d)) return d;
  const t = types()[0];
  return t ? t.id : (d || '');
}
/** هل يُظهر التطبيق اختيار النوع؟ (أكثر من نوع فعّال) */
export function multi() { return false; }
export function typeName(id, short) {
  const t = store.get('cylTypes', id || typeId());
  return t ? (short && t.short ? t.short : t.name) : '';
}
/** أرقام نوع واحد { F, E, AF, H, car, wh } */
export function tstat(id) {
  const t = ix().types[id || typeId()];
  return t || { F: 0, E: 0, AF: 0, H: 0, car: { F: 0, E: 0 }, wh: { F: 0, E: 0 } };
}

/** نوع جديد/تعديل. open = { full, empty } العدد الموجود الآن من النوع الجديد (حركة تسوية «بداية النوع») */
export async function saveType(rec, open) {
  const isNew = !rec.id;
  const t = isNew ? store.stampNew(Object.assign({ order: store.all('cylTypes').length + 1 }, rec)) : Object.assign({}, store.get('cylTypes', rec.id), rec);
  const ch = [{ table: 'cylTypes', rec: t }];
  if (isNew && open && (open.full || open.empty)) {
    ch.push({ table: 'movements', rec: { kind: 'adjust', at: now(), typeId: t.id, full: Math.round(open.full || 0), empty: Math.round(open.empty || 0), note: 'بداية النوع', source: 'form' } });
  }
  const r = await store.write(ch, { log: { text: (isNew ? 'نوع قنينة جديد: ' : (rec.archived ? 'أرشفة نوع: ' : 'تعديل نوع: ')) + t.name, kind: 'cylType' } });
  return { rec: r.recs[0], undo: r.undo };
}
/** النوع الافتراضي: الرصيد الافتتاحي يبقى على النوع الذي أُدخل به (stockOpeningType) */
export async function setDefaultType(id) {
  const s = store.getSettings();
  const patch = { defaultTypeId: id };
  if (!s.stockOpeningType) patch.stockOpeningType = typeId();
  await store.setSettings(patch);
}

/* ---------------- السيارة والمخزن (المرحلة 4) ---------------- */
export function useWh() { return !!store.getSettings().useWarehouse; }
export const LOC_NAME = { car: 'السيارة', wh: 'المخزن' };
/** المتوفر في موقع (ولنوع إن أُعطي) */
export function stockAt(loc, tid) {
  const x = ix();
  if (tid) return tstat(tid)[loc === 'wh' ? 'wh' : 'car'];
  return x.locs[loc === 'wh' ? 'wh' : 'car'];
}

/* ---------------- الأسعار ---------------- */
export function priceNow(customer, at, noEmpty, tid) {
  return priceFor(store.all('prices'), { customer, day: dayKey(at || now()), typeId: tid || typeId(), defT: typeId(), noEmpty: !!noEmpty });
}
export function costNow(at, factoryId, tid) {
  return costFor(store.all('fillPrices'), { day: dayKey(at || now()), factoryId, typeId: tid || typeId(), defT: typeId() });
}
export function currentPeriod(table, filter) {
  const day = dayKey(now());
  const list = store.all(table).filter((p) => !filter || filter(p));
  return list.filter((p) => p.from <= day && (!p.to || day <= p.to)).sort((a, b) => (a.from < b.from ? 1 : -1))[0] || null;
}

/** حفظ فترة سعر: يغلق المفتوحة السابقة، ويرفض التداخل برسالة واضحة */
export async function savePeriod(table, rec, logText) {
  const plan = planPeriod(store.all(table), rec);
  if (!plan.ok) return { error: plan.error };
  const changes = [{ table, rec }];
  plan.close.forEach((c) => changes.push({ table, rec: Object.assign({}, store.get(table, c.id), { to: c.to }) }));
  plan.replace.forEach((id) => changes.push({ table, rec: Object.assign({}, store.get(table, id), { deleted: true, deletedAt: now() }) }));
  const r = await store.write(changes, { log: { text: logText, kind: table } });
  return { rec: r.recs[0], undo: r.undo };
}

/* ---------------- «زبون عابر» الداخلي ---------------- */
function walkInRec() {
  return store.allRaw('customers').find((c) => c.walkIn && !c.deleted) || null;
}

/* ---------------- تسجيل الحركات ---------------- */
const SNAP = ['kind', 'at', 'customerId', 'factoryId', 'typeId', 'full', 'empty', 'unitPrice', 'unitCost', 'amount', 'paid', 'discount',
  'note', 'source', 'cmdText', 'opening', 'cashless', 'category', 'fromAF', 'orderId', 'loc', 'from', 'to'];

function clean(m) {
  const o = {};
  SNAP.forEach((k) => {
    const v = m[k];
    if (v === undefined || v === null || v === '') return;
    o[k] = v;
  });
  ['full', 'empty', 'amount', 'paid', 'discount', 'unitPrice', 'unitCost'].forEach((k) => {
    if (o[k] != null) o[k] = Math.round(+o[k] || 0);
  });
  return o;
}

/**
 * يسجّل حركة جديدة. mv = حقول الحركة. opts = { newCustomer: {name, ...}, newFactory: {name}, walkIn: true }
 * يرجع { rec, undo, who }
 */
// من يريد أن يعرف بكل حركة جديدة (الطباعة التلقائية) — مسار واحد لكل المواضع
const recHooks = [];
export function onRecorded(fn) { recHooks.push(fn); }

export async function record(mv, opts) {
  opts = opts || {};
  const changes = [];
  const m = clean(mv);
  if (!m.at) m.at = now();
  if (!m.typeId) m.typeId = typeId();
  if (!m.source) m.source = 'form';
  let who = '';
  if (opts.newCustomer && opts.newCustomer.name) {
    const c = store.stampNew(Object.assign({ type: 'home' }, opts.newCustomer));
    changes.push({ table: 'customers', rec: c });
    m.customerId = c.id; who = c.name;
  } else if (opts.walkIn) {
    let w = walkInRec();
    if (!w) { w = store.stampNew({ name: WALKIN_NAME, walkIn: true, type: 'other' }); changes.push({ table: 'customers', rec: w }); }
    m.customerId = w.id; who = WALKIN_NAME;
  }
  if (opts.newFactory && opts.newFactory.name) {
    const f = store.stampNew(opts.newFactory);
    changes.push({ table: 'factories', rec: f });
    m.factoryId = f.id; who = f.name;
  }
  if (!who) who = m.customerId ? custName(m.customerId) : (m.factoryId ? facName(m.factoryId) : '');
  changes.unshift({ table: 'movements', rec: m });
  // حركات مرافقة في المعاملة نفسها (مثل قناني رفضها المعمل عند الاستلام)
  (opts.also || []).forEach((a) => {
    const x = clean(a);
    if (!x.at) x.at = m.at;
    if (!x.typeId) x.typeId = m.typeId;
    if (!x.loc && m.loc) x.loc = m.loc;
    if (!x.source) x.source = m.source;
    if (a.factoryId === undefined && m.factoryId) x.factoryId = m.factoryId;
    changes.push({ table: 'movements', rec: x });
  });
  const r = await store.write(changes, { log: { text: describe(m, who) + dimsText(m) + ((opts.also || []).length ? ' + ' + opts.also.map((a) => describe(a, who)).join(' + ') : ''), kind: m.kind } });
  recHooks.forEach((fn) => { try { fn(r.recs[0]); } catch (e) { console.warn(e); } });
  return { rec: r.recs[0], undo: r.undo, who, added: !!((opts.newCustomer && opts.newCustomer.name) || (opts.newFactory && opts.newFactory.name)) };
}

/** « · صناعية · المخزن» حين يكون للنوع/الموقع معنى */
export function dimsText(m) {
  const parts = [];
  if (multi() && (m.full || m.empty) && m.typeId) parts.push(typeName(m.typeId, true));
  if (useWh() && m.loc === 'wh' && m.kind !== 'transfer') parts.push(LOC_NAME.wh);
  return parts.length ? ' · ' + parts.join(' · ') : '';
}

/** تعديل حركة موجودة (كل الأرصدة تُصحَّح تلقائيًا لأنها مشتقة) */
export async function updateMove(id, patch) {
  const cur = store.get('movements', id);
  if (!cur) throw new Error('الحركة غير موجودة');
  const m = Object.assign({}, cur, clean(Object.assign({}, cur, patch)));
  ['unitPrice', 'unitCost', 'discount', 'note', 'cashless', 'orderId'].forEach((k) => {
    if (patch[k] === null || patch[k] === '') delete m[k];
  });
  const who = whoOf(m);
  const r = await store.write([{ table: 'movements', rec: m }], { log: { text: 'تعديل: ' + describe(m, who), kind: m.kind } });
  return { rec: r.recs[0], undo: r.undo, who };
}

export async function removeMove(id) {
  const m = store.get('movements', id);
  if (!m) return null;
  return store.remove('movements', id, { log: { text: 'حذف: ' + describe(m, whoOf(m)), kind: m.kind } });
}

/** أثر الحركة على رصيد الزبون (لحساب «الرصيد قبل» عند تعديل حركة قديمة) */
export function moveEffect(m) { return effect(m); }

/* ---------------- الزبائن ---------------- */
/**
 * إنشاء/تعديل زبون. openings (عند الإنشاء فقط) = { debt, credit, held } ← حركات افتتاحية (5.3).
 */
export async function saveCustomer(rec, openings) {
  const isNew = !rec.id;
  const c = isNew ? store.stampNew(rec) : Object.assign({}, store.get('customers', rec.id), rec);
  const changes = [{ table: 'customers', rec: c }];
  const o = openings || {};
  const at = now();
  const base = { at, customerId: c.id, typeId: typeId(), opening: true, source: 'form' };
  if (o.debt > 0) changes.push({ table: 'movements', rec: Object.assign({ kind: 'debt', amount: o.debt, note: 'دين سابق' }, base) });
  if (o.credit > 0) changes.push({ table: 'movements', rec: Object.assign({ kind: 'credit', amount: o.credit, cashless: true, note: 'له علينا سابقًا' }, base) });
  if (o.held > 0) changes.push({ table: 'movements', rec: Object.assign({ kind: 'sale_noempty', full: o.held, amount: 0, paid: 0, note: 'أمانة سابقة' }, base) });
  const r = await store.write(changes, { log: { text: (isNew ? 'زبون جديد: ' : 'تعديل زبون: ') + c.name, kind: 'customer' } });
  return { rec: r.recs[0], undo: r.undo };
}

export async function deleteCustomer(id) {
  const c = store.get('customers', id);
  return store.remove('customers', id, { log: { text: 'حذف زبون: ' + (c ? c.name : ''), kind: 'customer' } });
}

/** الحركات (المحسوبة) لزبون أو معمل، مرتبة زمنيًا */
// One index per ledger revision instead of scanning the full history on every profile visit.
const byWho = memoBy(() => [ix().moves], () => {
  const index = {customerId:new Map(),factoryId:new Map()};
  ix().moves.forEach(m => {
    for (const k of ['customerId','factoryId']) if (m[k]) {
      const list = index[k].get(m[k]);
      if (list) list.push(m); else index[k].set(m[k],[m]);
    }
  });
  return index;
});
export function movesOf(field, id) {
  const map=byWho()[field];
  return map ? map.get(id)||[] : ix().moves.filter(m=>m[field]===id);
}

/** هل يوجد زبون بالاسم نفسه؟ (تحذير لا منع) */
export function sameName(name, exceptId) {
  const n = normAr(name);
  return customers().find((c) => c.id !== exceptId && normAr(c.name) === n) || null;
}

/* ---------------- المعامل (10.5) ---------------- */
export async function saveFactory(rec) {
  const isNew = !rec.id;
  const f = isNew ? store.stampNew(rec) : Object.assign({}, store.get('factories', rec.id), rec);
  const r = await store.write([{ table: 'factories', rec: f }], { log: { text: (isNew ? 'معمل جديد: ' : 'تعديل معمل: ') + f.name, kind: 'factory' } });
  return { rec: r.recs[0], undo: r.undo };
}
export async function deleteFactory(id) {
  const f = store.get('factories', id);
  return store.remove('factories', id, { log: { text: 'حذف معمل: ' + (f ? f.name : ''), kind: 'factory' } });
}
/** آخر معمل تعاملت معه (يُحدد مسبقًا في الشيتات) */
export function lastFactoryId() {
  const fs = ix().fac;
  let best = null;
  factories().forEach((f) => { if (fs[f.id] && (!best || fs[f.id].lastAt > fs[best].lastAt)) best = f.id; });
  return best;
}

/* ---------------- الطلبيات المخطّطة (11.3) ---------------- */
/** حالة الطلبية مشتقة: planned | partial | done | cancelled */
export function orderState(o) {
  const p = ix().ord[o.id] || { received: 0, left: o.qty };
  let status = o.cancelled ? 'cancelled' : (p.received >= o.qty ? 'done' : (p.received > 0 ? 'partial' : 'planned'));
  if (o.closed && status !== 'cancelled') status = 'done';
  return { received: p.received, left: Math.max(0, o.qty - p.received), status };
}
export function orders(factoryId) {
  return store.all('orders').filter((o) => !factoryId || o.factoryId === factoryId)
    .sort((a, b) => (a.dueDate || '9') < (b.dueDate || '9') ? -1 : ((a.dueDate || '9') > (b.dueDate || '9') ? 1 : a.createdAt - b.createdAt));
}
export function openOrders(factoryId) {
  return orders(factoryId).filter((o) => { const s = orderState(o).status; return s === 'planned' || s === 'partial'; });
}
export async function saveOrder(rec) {
  const isNew = !rec.id;
  const o = isNew ? store.stampNew(rec) : Object.assign({}, store.get('orders', rec.id), rec);
  const r = await store.write([{ table: 'orders', rec: o }], { log: { text: (isNew ? 'طلبية جديدة: ' : 'تعديل طلبية: ') + o.qty + ' من ' + facName(o.factoryId), kind: 'order' } });
  return { rec: r.recs[0], undo: r.undo };
}
export async function deleteOrder(id) {
  const o = store.get('orders', id);
  return store.remove('orders', id, { log: { text: 'حذف طلبية: ' + (o ? o.qty + ' من ' + facName(o.factoryId) : ''), kind: 'order' } });
}

/* ---------------- الملاحظات والتذكيرات (10.10) ---------------- */
export function notes() { return store.all('notes'); }
export async function saveNote(rec) {
  const isNew = !rec.id;
  const n = isNew ? store.stampNew(Object.assign({ done: false }, rec)) : Object.assign({}, store.get('notes', rec.id), rec);
  const r = await store.write([{ table: 'notes', rec: n }], { log: { text: (isNew ? 'ملاحظة: ' : 'تعديل ملاحظة: ') + n.text, kind: 'note' } });
  return { rec: r.recs[0], undo: r.undo };
}
export async function setNoteDone(id, done) {
  const n = store.get('notes', id);
  if (!n) return null;
  const r = await store.write([{ table: 'notes', rec: Object.assign({}, n, { done: !!done, doneAt: done ? now() : 0 }) }],
    { log: { text: (done ? 'تم: ' : 'إعادة فتح: ') + n.text, kind: 'note' } });
  return { rec: r.recs[0], undo: r.undo };
}
export async function deleteNote(id) {
  const n = store.get('notes', id);
  return store.remove('notes', id, { log: { text: 'حذف ملاحظة: ' + (n ? n.text : ''), kind: 'note' } });
}
/** تذكيرات اليوم المفتوحة + المتأخرة (لشارة الجرس) */
export function dueNotes(at) {
  const t = at || now();
  const end = new Date(t); end.setHours(23, 59, 59, 999);
  return notes().filter((n) => !n.done && n.remindAt && n.remindAt <= end.getTime());
}
