// قاعدة البيانات: IndexedDB + نسخة كاملة في الذاكرة للقراءة السريعة.
// المبادئ (القسم 5 و17):
//  - كل سجل: id, createdAt, updatedAt, deleted (حذف ناعم). المال والكميات أعداد صحيحة.
//  - كل كتابة في معاملة واحدة (مع سطر سجل النشاط) بمتانة strict، ولا نعلن النجاح قبل oncomplete.
//  - مرآة Write-Ahead لآخر 200 حركة في localStorage تُستعاد عند الإقلاع إن ضاعت من IndexedDB.
//  - كل كتابة ترجع «رمز تراجع» يعيد السجلات لحالتها السابقة.
//  - schemaVer + ترحيلات متتالية. لا تكسر بيانات قديمة أبدًا.
import { uid, now } from './util.js';
import { validateLedger } from './ledger-guard.js';

const DB_NAME = 'gas-agent';
const DB_VER = 1;
export const SCHEMA_VER = 1;
export const TABLES = ['regions', 'customers', 'factories', 'cylTypes', 'prices', 'fillPrices', 'movements', 'orders', 'notes', 'log'];
const META = 'meta';
const WAL_KEY = 'gas.wal';
const WAL_MAX = 200;
const EARLY_KEY = 'gas.early'; // ما يحتاجه سكربت <head> قبل أي رسم: الثيم وحجم الخط والقفل

export const DEFAULT_SETTINGS = {
  theme: 'auto', fs: 1,
  sounds: true, volume: 1, haptics: true,
  smallNumbersAreThousands: true, defaultPayMode: 'full',
  lowFullAlert: 5, emptyPileAlert: 30, debtAgeAlertDays: 30,
  dailySummaryAt: '21:00', backupKeep: 7, lastBackupAt: 0, lastExternalBackupAt: 0,
  defaultTypeId: null, cashOpening: 0, stockOpening: { full: 0, empty: 0 },
  shopName: '', shopPhone: '', onboarded: false,
  sndVer: 1, schemaVer: SCHEMA_VER,
};

// ترحيلات البيانات: MIGRATIONS[n] تنقل من n-1 إلى n. تستقبل الذاكرة وترجع السجلات المعدّلة [{table, rec}].
const MIGRATIONS = {
  // 2: (mem) => [...]
};

// الإعدادات العامة للمساحة (تُزامَن مع Supabase). كل ما عداها خاص بالجهاز (الثيم، الأصوات، القفل، الطابعة…)
export const SHARED_KEYS = ['shopName', 'shopPhone', 'address', 'onboarded', 'stockOpening', 'stockOpeningType', 'cashOpening', 'defaultTypeId',
  'useWarehouse', 'lowFullAlert', 'emptyPileAlert', 'debtAgeAlertDays', 'waTemplate', 'receiptLine', 'receiptThanks', 'lastCountAt'];

let db = null;
let memOnly = false;
// حالة المزامنة (سجل meta 'sync'): الجلسة، مؤشر السحب، اكتمال أول سحب، والسجلات المعلّقة للرفع (dirty: 'جدول:id' ← updatedAt)
let sync = { cfg: null, lastPull: '', ready: false, dirty: {}, setTs: 0, base: {} };
const mem = {}; // table -> Map(id -> rec) شاملة المحذوف
let settings = Object.assign({}, DEFAULT_SETTINGS);
let version = 0;
const listeners = [];
const cache = {}; // table -> filtered array, invalidated only when that table changes
export const status = { persisted: null, memOnly: false, recovered: 0, error: '' };

TABLES.forEach((t) => { mem[t] = new Map(); });

/* ---------------- IndexedDB منخفض المستوى ---------------- */
function reqP(r) {
  return new Promise((res, rej) => {
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
function idbOpen() {
  return new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') return rej(new Error('IndexedDB غير متوفر'));
    const r = indexedDB.open(DB_NAME, DB_VER);
    r.onupgradeneeded = () => {
      const d = r.result;
      TABLES.concat([META]).forEach((t) => {
        if (!d.objectStoreNames.contains(t)) d.createObjectStore(t, { keyPath: 'id' });
      });
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('قاعدة البيانات محجوزة'));
  });
}
function tx(stores, mode) {
  try {
    return db.transaction(stores, mode, { durability: 'strict' });
  } catch (e) {
    return db.transaction(stores, mode);
  }
}
function done(t) {
  return new Promise((res, rej) => {
    t.oncomplete = () => res();
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error || new Error('أُلغيت المعاملة'));
  });
}

/* ---------------- الإقلاع ---------------- */
export async function open() {
  try {
    db = await idbOpen();
    const t = tx(TABLES.concat([META]), 'readonly');
    const reads = TABLES.map((name) => reqP(t.objectStore(name).getAll()).then((rows) => {
      const m = mem[name];
      rows.forEach((r) => m.set(r.id, r));
    }));
    reads.push(reqP(t.objectStore(META).get('settings')).then((s) => {
      if (s) settings = Object.assign({}, DEFAULT_SETTINGS, s, { id: undefined });
      delete settings.id;
    }));
    reads.push(reqP(t.objectStore(META).get('sync')).then((x) => {
      if (x) { sync = Object.assign({ cfg: null, lastPull: '', ready: false, dirty: {}, setTs: 0, base: {} }, x); delete sync.id; }
    }));
    await Promise.all(reads);
  } catch (e) {
    memOnly = true;
    status.memOnly = true;
    status.error = String((e && e.message) || e);
  }
  TABLES.forEach((name) => { delete cache[name]; });
  await recoverWal();
  await migrate();
  await seed();
  requestPersist();
  mirrorEarly();
  version++;
  return status;
}

async function recoverWal() {
  const wal = readWal();
  const fix = [];
  wal.forEach((r) => {
    const cur = mem.movements.get(r.id);
    if (!cur || (cur.updatedAt || 0) < (r.updatedAt || 0)) fix.push({ table: 'movements', rec: r });
  });
  if (fix.length) {
    await commit(fix, null);
    status.recovered = fix.length;
  }
}

async function migrate() {
  let v = settings.schemaVer || 1;
  while (v < SCHEMA_VER) {
    const step = MIGRATIONS[v + 1];
    if (step) {
      const ops = step(mem) || [];
      if (ops.length) await commit(ops, null);
    }
    v++;
  }
  if (settings.schemaVer !== SCHEMA_VER) await setSettings({ schemaVer: SCHEMA_VER });
}

async function seed() {
  // مع المزامنة: لا نوع افتراضي قبل اكتمال أول سحب (وإلا تكرّر النوع على كل جهاز)
  if (sync.cfg && !sync.ready) return;
  if (!all('cylTypes').length) {
    const t = stamp({ name: 'قنينة منزلية', short: 'منزلية', order: 1, isDefault: true });
    await commit([{ table: 'cylTypes', rec: t }], null);
    await setSettings({ defaultTypeId: t.id });
  }
}

function requestPersist() {
  const st = typeof navigator !== 'undefined' && navigator.storage;
  if (!st || !st.persist) return;
  (st.persisted ? st.persisted() : Promise.resolve(false))
    .then((p) => (p ? true : st.persist()))
    .then((p) => { status.persisted = !!p; })
    .catch(() => { status.persisted = false; });
}

/* ---------------- القراءة ---------------- */
export function ver() { return version; }

// كل السجلات غير المحذوفة (مصفوفة مخزّنة مؤقتًا حتى أول كتابة)
export function all(table) {
  const c = cache[table];
  if (c) return c;
  const arr = [];
  mem[table].forEach((r) => { if (!r.deleted) arr.push(r); });
  cache[table] = arr;
  return arr;
}
// شاملة المحذوف (للنسخ الاحتياطي وسلة المحذوفات)
export function allRaw(table) {
  return Array.from(mem[table].values());
}
export function get(table, id) {
  const r = id ? mem[table].get(id) : null;
  return r || null;
}
export function getSettings() { return settings; }
export function setting(k) { return settings[k]; }

/* ---------------- الكتابة ---------------- */
function stamp(rec) {
  const t = now();
  const r = Object.assign({}, rec);
  if (!r.id) r.id = uid();
  if (!r.createdAt) r.createdAt = t;
  r.updatedAt = Math.max(t, (rec.updatedAt || 0) + 1);
  if (r.deleted == null) r.deleted = false;
  return r;
}
// سجل جديد بمعرّف جاهز (ليُشار إليه من سجل آخر في الكتابة الذرّية نفسها)
export function stampNew(rec) { return stamp(rec); }
const clone = (o) => (o == null ? null : JSON.parse(JSON.stringify(o)));
const ledgerTables = ['customers','factories','movements','cylTypes'];
const baseMap = () => sync.base || (sync.base = {});
function keepBase(key, old) {
  if (!Object.prototype.hasOwnProperty.call(sync.dirty,key)) baseMap()[key] = clone(old);
}

// يكتب مجموعة سجلات في معاملة واحدة (+ سطر سجل النشاط) ثم يحدّث الذاكرة.
// remote = سجلات وصلت من السحابة: لا تُعلَّم للرفع
async function commit(ops, logRec, remote) {
  const tables = {};
  ops.forEach((o) => { tables[o.table] = 1; });
  if (logRec) tables.log = 1;
  // مع المزامنة: كل سجل محلي جديد/معدّل يُعلَّم للرفع في المعاملة نفسها (لا يضيع حتى لو أُغلق التطبيق)
  const track = !!sync.cfg && !remote;
  if (track) {
    ops.forEach((o) => {
      const k=o.table+':'+o.rec.id;
      if (ledgerTables.indexOf(o.table)>=0) keepBase(k,mem[o.table].get(o.rec.id));
      sync.dirty[k] = o.rec.updatedAt;
    });
    if (logRec) sync.dirty['log:' + logRec.id] = logRec.updatedAt;
    tables[META] = 1;
  }
  const names = Object.keys(tables);
  // المرآة أولًا (Write-Ahead): لو انقطع التطبيق قبل اكتمال IndexedDB تُستعاد عند الإقلاع
  const movs = ops.filter((o) => o.table === 'movements').map((o) => o.rec);
  if (movs.length) writeWal(movs);
  if (!memOnly && names.length) {
    const t = tx(names, 'readwrite');
    ops.forEach((o) => t.objectStore(o.table).put(o.rec));
    if (logRec) t.objectStore('log').put(logRec);
    if (track) t.objectStore(META).put(syncRec());
    await done(t);
  }
  ops.forEach((o) => mem[o.table].set(o.rec.id, o.rec));
  if (logRec) mem.log.set(logRec.id, logRec);
  Object.keys(tables).forEach((name) => { delete cache[name]; });
  version++;
}

function emit(info) {
  listeners.slice().forEach((fn) => {
    try { fn(info); } catch (e) { console.error(e); }
  });
}
export function on(fn) {
  listeners.push(fn);
  return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); };
}

function makeLog(log, ops) {
  if (!log) return null;
  const o = typeof log === 'string' ? { text: log } : log;
  const first = ops[0] && ops[0].rec;
  return stamp({
    at: now(), text: o.text, kind: o.kind || (first && first.kind) || (ops[0] && ops[0].table) || '',
    by: sync.cfg && sync.cfg.user ? sync.cfg.user.display : undefined,
    movementId: o.movementId || (ops[0] && ops[0].table === 'movements' ? first.id : undefined),
  });
}

/**
 * كتابة ذرّية لعدة سجلات. changes = [{ table, rec }] (rec كامل أو جديد بلا id).
 * opts.log = نص أو { text, kind } لسجل النشاط.
 * ترجع { recs, undo } حيث undo رمز يُمرَّر إلى undo().
 */
let writes = Promise.resolve();
function localWrite(fn) {
  const job = writes.then(fn);
  writes = job.catch(() => {});
  return job;
}
function checkLedger(ops) {
  const relevant = ['customers','factories','movements','cylTypes'];
  if (!ops.some(o => relevant.indexOf(o.table) >= 0)) return;
  // Names and other customer details alone cannot affect balances.
  if (!ops.some(o => o.table === 'movements' || o.table === 'cylTypes' ||
    (mem[o.table].has(o.rec.id) && !!mem[o.table].get(o.rec.id).deleted !== !!o.rec.deleted))) return;
  const tables = ['customers','factories','movements','cylTypes','orders'];
  const before = {settings}, after = {settings};
  tables.forEach(name => {
    before[name] = all(name);
    const changes = ops.filter(o => o.table === name);
    if (!changes.length) { after[name] = before[name]; return; }
    const m = new Map(mem[name]);
    changes.forEach(o => m.set(o.rec.id,o.rec));
    after[name] = Array.from(m.values()).filter(r => !r.deleted);
  });
  validateLedger(before, after, ops);
}
export function write(changes, opts) { return localWrite(() => writeNow(changes, opts)); }
async function writeNow(changes, opts) {
  const ops = changes.map((c) => ({ table: c.table, rec: stamp(c.rec) }));
  const before = ops.map((o) => ({ table: o.table, rec: clone(mem[o.table].get(o.rec.id)), id: o.rec.id }));
  checkLedger(ops);
  const logRec = makeLog(opts && opts.log, ops);
  await commit(ops, logRec);
  const token = { before, logId: logRec ? logRec.id : null };
  emit({ type: 'write', tables: ops.map((o) => o.table), log: logRec });
  return { recs: ops.map((o) => o.rec), undo: token };
}

export async function put(table, rec, opts) {
  const r = await write([{ table, rec }], opts);
  return { rec: r.recs[0], undo: r.undo };
}

// حذف ناعم (قابل للتراجع والاسترجاع)
export async function remove(table, id, opts) {
  const cur = mem[table].get(id);
  if (!cur || cur.deleted) return null;
  return put(table, Object.assign({}, cur, { deleted: true, deletedAt: now() }), opts);
}
export async function restore(table, id, opts) {
  const cur = mem[table].get(id);
  if (!cur || !cur.deleted) return null;
  const r = Object.assign({}, cur, { deleted: false });
  delete r.deletedAt;
  return put(table, r, opts);
}

// التراجع: يعيد كل سجل لحالته السابقة. السجل الذي أُنشئ بالكتابة يُحذف حذفًا ناعمًا.
export function undo(token) { return localWrite(() => undoNow(token)); }
async function undoNow(token) {
  if (!token || token.used) return false;
  const ops = token.before.map((b) => {
    const cur = mem[b.table].get(b.id);
    const base = b.rec ? b.rec : Object.assign({}, cur, { deleted: true, deletedAt: now() });
    return { table: b.table, rec: stamp(Object.assign({}, base, { updatedAt: cur ? cur.updatedAt : 0 })) };
  });
  if (token.logId && mem.log.get(token.logId)) {
    ops.push({ table: 'log', rec: stamp(Object.assign({}, mem.log.get(token.logId), { undone: true })) });
  }
  checkLedger(ops);
  await commit(ops, null);
  token.used = true;
  emit({ type: 'undo', tables: ops.map((o) => o.table) });
  return true;
}

/* ---------------- الإعدادات ---------------- */
export async function setSettings(patch, remote) {
  const was = settings;
  settings = Object.assign({}, settings, patch);
  // إعداد عام تغيّر محليًا ← يُرفع للمساحة (الإعدادات الخاصة بالجهاز لا تُرفع)
  const shared = !remote && !!sync.cfg && sync.cfg.user.role === 'manager' && Object.keys(patch).some((k) => SHARED_KEYS.indexOf(k) >= 0);
  if (shared) {
    keepBase('settings:main', was);
    sync.setTs = Math.max(now(), sync.setTs + 1);
    sync.dirty['settings:main'] = sync.setTs;
  }
  if (!memOnly) {
    const t = tx([META], 'readwrite');
    t.objectStore(META).put(Object.assign({ id: 'settings' }, settings));
    if (shared) t.objectStore(META).put(syncRec());
    await done(t);
  }
  version++;
  mirrorEarly();
  emit({ type: 'settings', keys: Object.keys(patch) });
  return settings;
}

function mirrorEarly() {
  try {
    localStorage.setItem(EARLY_KEY, JSON.stringify({ theme: settings.theme, fs: String(settings.fs || 1), lock: !!settings.lock }));
  } catch (e) { /* التخزين المحلي غير متاح */ }
}

/* ---------------- مرآة Write-Ahead ---------------- */
function readWal() {
  try {
    const a = JSON.parse(localStorage.getItem(WAL_KEY) || '[]');
    return Array.isArray(a) ? a : [];
  } catch (e) {
    return [];
  }
}
function writeWal(recs) {
  try {
    const a = readWal();
    const idx = {};
    a.forEach((r, i) => { idx[r.id] = i; });
    recs.forEach((r) => {
      if (idx[r.id] != null) a[idx[r.id]] = r;
      else a.push(r);
    });
    while (a.length > WAL_MAX) a.shift();
    localStorage.setItem(WAL_KEY, JSON.stringify(a));
  } catch (e) { /* ممتلئ: IndexedDB تبقى المصدر */ }
}

/* ---------------- لقطة كاملة (للنسخ الاحتياطي لاحقًا) ---------------- */
export function snapshot() {
  const data = {};
  TABLES.forEach((t) => { data[t] = allRaw(t); });
  const s = Object.assign({}, settings);
  delete s.lockHash; delete s.lockSalt; // لا يُنسخ رمز القفل
  data.settings = s;
  return { app: 'gas-agent', schemaVer: SCHEMA_VER, at: now(), data };
}

/* ---------------- الاستعادة (backup.js) ---------------- */
// استبدال كامل: يمسح كل الجداول ويكتب بيانات النسخة في معاملة واحدة. رمز القفل الحالي يبقى.
export async function replaceAll(data) {
  // مع المزامنة: الاستعادة تُرفع للجميع — كل سجل بطابع جديد، وما ليس في النسخة يُحذف ناعمًا
  if (sync.cfg) data = forSync(data);
  const keep = { lockHash: settings.lockHash, lockSalt: settings.lockSalt, lock: settings.lock };
  const ns = Object.assign({}, DEFAULT_SETTINGS, data.settings || {}, keep, { schemaVer: SCHEMA_VER });
  delete ns.id;
  if (!memOnly) {
    const t = tx(TABLES.concat([META]), 'readwrite');
    TABLES.forEach((name) => {
      const os = t.objectStore(name);
      os.clear();
      (data[name] || []).forEach((r) => { if (r && r.id) os.put(r); });
    });
    t.objectStore(META).put(Object.assign({ id: 'settings' }, ns));
    await done(t);
  }
  TABLES.forEach((name) => {
    mem[name] = new Map();
    delete cache[name];
    (data[name] || []).forEach((r) => { if (r && r.id) mem[name].set(r.id, r); });
  });
  settings = ns;
  // المرآة تخص البيانات القديمة: تُفرَّغ حتى لا تُعاد حركات النسخة السابقة عند الإقلاع
  try { localStorage.setItem(WAL_KEY, '[]'); } catch (e) { /* لا شيء */ }
  await seed();
  if (sync.cfg) {
    TABLES.forEach((name) => { mem[name].forEach((r) => { sync.dirty[name + ':' + r.id] = r.updatedAt; }); });
    sync.setTs = Math.max(now(), sync.setTs + 1);
    sync.dirty['settings:main'] = sync.setTs;
    await saveSync();
  }
  mirrorEarly();
  version++;
  emit({ type: 'replace', tables: TABLES });
}

function forSync(data) {
  const t = now();
  const out = Object.assign({}, data);
  TABLES.forEach((name) => {
    const ids = {};
    out[name] = (data[name] || []).filter((r) => r && r.id).map((r) => { ids[r.id] = 1; return Object.assign({}, r, { updatedAt: t }); });
    mem[name].forEach((r) => { if (!ids[r.id] && !r.deleted) out[name].push(Object.assign({}, r, { deleted: true, deletedAt: t, updatedAt: t })); });
  });
  return out;
}

// دمج: سجلات جاهزة (بطوابعها الأصلية) تُكتب كما هي في معاملة واحدة مع سطر سجل
export async function mergeAll(changes, logText) {
  const logRec = logText ? makeLog({ text: logText, kind: 'backup' }, []) : null;
  await commit(changes, logRec);
  emit({ type: 'merge', tables: TABLES });
}

/* ---------------- المزامنة (sync.js) ---------------- */
function syncRec() { return Object.assign({ id: 'sync' }, sync); }
async function saveSync() {
  if (memOnly) return;
  const t = tx([META], 'readwrite');
  t.objectStore(META).put(syncRec());
  await done(t);
}
export function syncState() { return sync; }
export function sharedSettings() {
  const o = {};
  SHARED_KEYS.forEach((k) => { if (settings[k] !== undefined) o[k] = settings[k]; });
  return o;
}
export async function setSyncCfg(cfg) { sync.cfg = cfg; if (cfg) delete sync.resumeUser; await saveSync(); emit({ type: 'sync' }); }
export async function setSyncReady(v) { sync.ready = !!v; await saveSync(); if (v) await seed(); version++; emit({ type: 'sync' }); }
export async function setLastPull(c) { if (c && c !== sync.lastPull) { sync.lastPull = c; await saveSync(); } }
export function pendingCount() { return Object.keys(sync.dirty).length; }

/** السجلات المعلّقة للرفع ← [{ kind, id, ts, data }] */
export function dirtyItems(max) {
  const out = [];
  const keys = Object.keys(sync.dirty);
  for (let i = 0; i < keys.length && out.length < (max || 300); i++) {
    const k = keys[i];
    const j = k.indexOf(':');
    const kind = k.slice(0, j), id = k.slice(j + 1);
    if (kind === 'settings') { out.push({ kind, id, ts: sync.dirty[k], data: Object.assign({ updatedAt: sync.dirty[k] }, sharedSettings()) }); continue; }
    const rec = mem[kind] && mem[kind].get(id);
    if (!rec) { delete sync.dirty[k]; continue; }
    out.push({ kind, id, ts: rec.updatedAt || sync.dirty[k], data: rec });
  }
  return out;
}
/** بعد السحب، افحص العمل المعلّق مقابل النسخ السحابية المعروفة؛ لا ترفع تعارض مخزون. */
export function checkPendingLedger() {
  const entries=dirtyItems(Number.MAX_SAFE_INTEGER).filter(x=>ledgerTables.indexOf(x.kind)>=0 || x.kind==='settings');
  if(!entries.length) return;
  // إصدارات سابقة لا تحتفظ بأصول السجلات المعلّقة؛ لا نخمنها.
  if(entries.some(x=>!Object.prototype.hasOwnProperty.call(baseMap(),x.kind+':'+x.id))) return;
  const before={settings},after={settings};
  for (const name of ledgerTables) {
    const m=new Map(mem[name]);
    after[name]=all(name);
    for (const e of entries) if(e.kind===name) {
      const v=baseMap()[name+':'+e.id];
      if(v) m.set(e.id,v); else m.delete(e.id);
    }
    before[name]=Array.from(m.values()).filter(r=>!r.deleted);
  }
  if(baseMap()['settings:main'] && sync.dirty['settings:main']) before.settings=baseMap()['settings:main'];
  validateLedger(before,after,entries.map(x=>({table:x.kind,rec:x.data})));
}
/** بعد رفع ناجح: يُزال من المعلّق ما لم يتغيّر بعد أخذه */
export async function markPushed(items) {
  items.forEach((it) => {
    const k = it.kind + ':' + it.id;
    if (sync.dirty[k] != null && sync.dirty[k] <= it.ts) {
      delete sync.dirty[k]; delete baseMap()[k];
    } else if (Object.prototype.hasOwnProperty.call(baseMap(),k)) baseMap()[k]=clone(it.data);
  });
  await saveSync();
}
/** حفظ جلسة المدير وطابور رفع نسخة الهاتف القديمة في معاملة واحدة قبل أول مزامنة. */
export async function importLocalSession(cfg) {
  const before = sync;
  const dirty = {};
  TABLES.forEach((t) => { mem[t].forEach((r) => { dirty[t + ':' + r.id] = r.updatedAt || now(); }); });
  const setTs = Math.max(now(), sync.setTs + 1);
  dirty['settings:main'] = setTs;
  sync = { cfg, lastPull: '', ready: true, dirty, setTs };
  try { await saveSync(); } catch (e) { sync = before; throw e; }
  emit({ type: 'sync' });
}

/** لا نرمي تغييرات معلقة عند انتهاء الجلسة. يمتنع كشفها لحساب آخر. */
export async function pauseSync() {
  sync.resumeUser = sync.cfg.user.id;
  sync.cfg = null;
  await saveSync();
  emit({ type: 'sync' });
}

/**
 * سجلات وصلت من السحابة: الأحدث (updatedAt) يفوز، والسجل المعلّق محليًا بنسخة أحدث يبقى.
 * ← { n, logs: [أسطر سجل جديدة كتبها غيري] }
 */
export function applyRemote(items, myName) { return localWrite(() => applyRemoteNow(items, myName)); }
async function applyRemoteNow(items, myName) {
  const ops = [];
  const logs = [];
  let setPatch = null;
  items.forEach((it) => {
    const d = it.data;
    if (!d) return;
    if (it.kind === 'settings') {
      const ts = d.updatedAt || 0;
      if(sync.dirty['settings:main'] && Object.prototype.hasOwnProperty.call(baseMap(),'settings:main')) {
        const old=baseMap()['settings:main']||{};
        if(ts >= (old.updatedAt||0)) baseMap()['settings:main']=Object.assign({},old,d);
      }
      if (ts > sync.setTs && !sync.dirty['settings:main']) {
        setPatch = {};
        SHARED_KEYS.forEach((k) => { if (d[k] !== undefined) setPatch[k] = d[k]; });
        sync.setTs = ts;
      }
      return;
    }
    if (!mem[it.kind] || !d.id) return;
    const cur = mem[it.kind].get(d.id);
    const pend = sync.dirty[it.kind + ':' + d.id];
    if (pend && pend > (d.updatedAt || 0)) {
      const k=it.kind+':'+d.id;
      if(ledgerTables.indexOf(it.kind)>=0) {
        const old=baseMap()[k];
        if(!old || (old.updatedAt||0)<(d.updatedAt||0)) baseMap()[k]=clone(d);
      }
      return;
    }
    if (cur && (cur.updatedAt || 0) >= (d.updatedAt || 0)) return;
    if (pend) { delete sync.dirty[it.kind + ':' + d.id]; delete baseMap()[it.kind+':'+d.id]; }
    ops.push({ table: it.kind, rec: d });
    if (it.kind === 'log' && !cur && d.by && !d.undone) logs.push(d);
  });
  if (ops.length) await commit(ops, null, true);
  if (setPatch) await setSettings(setPatch, true);
  if (ops.length || setPatch) emit({ type: 'remote', tables: ops.map((o) => o.table) });
  return { n: ops.length + (setPatch ? 1 : 0), logs };
}

/** مسح كل بيانات الجهاز (دخول جديد/خروج): السحابة هي المصدر. الإعدادات الخاصة بالجهاز تبقى. */
export async function wipeAll() {
  const keepSettings = Object.assign({}, settings);
  SHARED_KEYS.forEach((k) => { keepSettings[k] = DEFAULT_SETTINGS[k]; });
  if (!memOnly) {
    const t = tx(TABLES.concat([META]), 'readwrite');
    TABLES.forEach((name) => t.objectStore(name).clear());
    sync = { cfg: sync.cfg, lastPull: '', ready: false, dirty: {}, setTs: 0 };
    t.objectStore(META).put(Object.assign({ id: 'settings' }, keepSettings));
    t.objectStore(META).put(syncRec());
    await done(t);
  } else {
    sync = { cfg: sync.cfg, lastPull: '', ready: false, dirty: {}, setTs: 0 };
  }
  TABLES.forEach((name) => { mem[name] = new Map(); delete cache[name]; });
  settings = keepSettings;
  try { localStorage.setItem(WAL_KEY, '[]'); } catch (e) { /* لا شيء */ }
  version++;
  emit({ type: 'wipe', tables: TABLES });
}
