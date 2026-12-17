// النسخ الاحتياطي (القسم 17) — الإدخال والإخراج: نسخة يومية داخلية، تصدير لملف خارجي، استعادة (استبدال/دمج).
// داخل أندرويد: النسخ اليومية في ذاكرة التطبيق الخاصة (Filesystem: DATA/backups)، والتصدير بنافذة «حفظ باسم» (Droid.saveFile).
// في المتصفح: النسخ اليومية في قاعدة IndexedDB منفصلة، والتصدير تنزيل ملف.
import * as store from './store.js';
import { pack, unpack, mergePlan, encode, decode, toB64, fromB64, DATA_TABLES } from './backup-core.js';
import { dayKey, now, fmtDate, fmtTime } from './util.js';

const Cap = window.Capacitor || null;
const P = (Cap && Cap.Plugins) || {};
const native = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform() && P.Filesystem);
const DIR = 'backups';
const pad = (n) => (n < 10 ? '0' : '') + n;

/* ---------------- مخزن النسخ الداخلية ---------------- */
const web = {
  db: null,
  open() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((res, rej) => {
      const r = indexedDB.open('gas-backups', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'name' });
      r.onsuccess = () => { this.db = r.result; res(this.db); };
      r.onerror = () => rej(r.error);
    });
  },
  async op(mode, fn) {
    const db = await this.open();
    return new Promise((res, rej) => {
      const t = db.transaction('files', mode);
      const out = fn(t.objectStore('files'));
      t.oncomplete = () => res(out && out.result !== undefined ? out.result : undefined);
      t.onerror = () => rej(t.error);
    });
  },
  write(name, bytes) { return this.op('readwrite', (s) => s.put({ name, at: now(), size: bytes.length, bytes })); },
  list() { return this.op('readonly', (s) => s.getAll()).then((a) => (a || []).map((f) => ({ name: f.name, at: f.at, size: f.size }))); },
  read(name) { return this.op('readonly', (s) => s.get(name)).then((f) => (f ? f.bytes : null)); },
  remove(name) { return this.op('readwrite', (s) => s.delete(name)); },
};
const nat = {
  async write(name, bytes) {
    await P.Filesystem.writeFile({ path: DIR + '/' + name, data: toB64(bytes), directory: 'DATA', recursive: true });
  },
  async list() {
    try {
      const r = await P.Filesystem.readdir({ path: DIR, directory: 'DATA' });
      return (r.files || []).map((f) => (typeof f === 'string' ? { name: f, at: 0, size: 0 } : { name: f.name, at: f.mtime || 0, size: f.size || 0 }));
    } catch (e) { return []; }
  },
  async read(name) {
    const r = await P.Filesystem.readFile({ path: DIR + '/' + name, directory: 'DATA' });
    return fromB64(r.data);
  },
  remove(name) { return P.Filesystem.deleteFile({ path: DIR + '/' + name, directory: 'DATA' }); },
};
const box = () => (native ? nat : web);

function stampName(prefix, ms, gz) {
  const d = new Date(ms);
  return `${prefix}-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json${gz ? '.gz' : ''}`;
}
async function build() {
  const text = await pack(store.snapshot());
  return encode(text);
}
function hasData() {
  return store.all('movements').length > 0 || store.all('customers').length > 0;
}

const POINT = { restore: 'restore-point', update: 'update-point' };
/** نسخة داخلية. kind: 'daily' | 'restore' (قبل الاستعادة) | 'update' (قبل التحديث) */
export async function makeInternal(kind) {
  const enc = await build();
  const name = stampName(POINT[kind] || 'backup', now(), enc.gz);
  await box().write(name, enc.bytes);
  await prune();
  if (!POINT[kind]) await store.setSettings({ lastBackupAt: now() });
  return name;
}
async function prune() {
  const keep = store.getSettings().backupKeep || 7;
  const all = await box().list();
  const daily = all.filter((f) => f.name.indexOf('backup-') === 0).sort((a, b) => (a.name < b.name ? 1 : -1));
  const points = all.filter((f) => f.name.indexOf('restore-point-') === 0).sort((a, b) => (a.name < b.name ? 1 : -1));
  const upd = all.filter((f) => f.name.indexOf('update-point-') === 0).sort((a, b) => (a.name < b.name ? 1 : -1));
  const drop = daily.slice(keep).concat(points.slice(3), upd.slice(2));
  for (let i = 0; i < drop.length; i++) {
    try { await box().remove(drop[i].name); } catch (e) { /* لا شيء */ }
  }
}

/** عند الإقلاع وعند الخروج: نسخة واحدة يوميًا (إن وُجدت بيانات) + نسخة في المجلد الخارجي إن اختير */
let autoJob = null;
export function autoDaily() {
  if (store.syncState().cfg && !store.syncState().ready) return Promise.resolve(null);
  if (autoJob) return autoJob;
  autoJob = autoDailyOnce().finally(() => { autoJob = null; });
  return autoJob;
}
async function autoDailyOnce() {
  const s = store.getSettings();
  if (!hasData()) return null;
  let name = null;
  if (!(s.lastBackupAt && dayKey(s.lastBackupAt) === dayKey(now()))) name = await makeInternal('daily');
  const f = s.extFolder;
  if (f && f.uri && !(s.lastFolderBackupAt && dayKey(s.lastFolderBackupAt) === dayKey(now()))) {
    await writeExternal().catch((e) => console.warn('folder backup', e));
  }
  return name;
}

/* ---------------- المجلد الخارجي (القسم 17.3): يُختار مرة بإذن دائم وتُكتب فيه النسخة اليومية ---------------- */
export const folderNative = !!(native && P.Droid && P.Droid.pickFolder);
/** ← { uri, name } أو null عند الإلغاء */
export async function pickFolder() {
  if (!folderNative) throw new Error('اختيار المجلد يعمل داخل التطبيق على الهاتف');
  let r;
  try {
    r = await P.Droid.pickFolder();
  } catch (e) {
    if (e && (e.code === 'CANCELLED' || /cancel/i.test(e.message || ''))) return null;
    throw e;
  }
  await store.setSettings({ extFolder: { uri: r.uri, name: r.name } });
  await writeExternal();
  return r;
}
export async function forgetFolder() {
  await store.setSettings({ extFolder: null });
}
/** يكتب النسخة الحالية في المجلد (اسم باليوم: نسخة واحدة لكل يوم، ويُحتفظ بآخر 30) ← { name } أو null */
export async function writeExternal() {
  const f = store.getSettings().extFolder;
  if (!f || !f.uri || !folderNative || !hasData()) return null;
  const enc = await build();
  const d = new Date(now());
  const name = `gas-backup-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json${enc.gz ? '.gz' : ''}`;
  try {
    await P.Droid.writeFolder({ uri: f.uri, name, mime: enc.gz ? 'application/gzip' : 'application/json', data: toB64(enc.bytes), prefix: 'gas-backup-', keep: 30 });
  } catch (e) {
    if (e && e.code === 'NOPERM') await store.setSettings({ extFolder: Object.assign({}, f, { lost: true }) });
    throw e;
  }
  const t = now();
  await store.setSettings({ lastFolderBackupAt: t, lastExternalBackupAt: t, extFolder: Object.assign({}, f, { lost: false }) });
  return { name };
}

/** «إرسال النسخة»: مشاركة الملف لواتساب (لنفسه) أو تيليغرام أو البريد */
export async function shareBackup() {
  const enc = await build();
  const name = stampName('gas-backup', now(), enc.gz);
  const mime = enc.gz ? 'application/gzip' : 'application/json';
  if (native && P.Droid && P.Droid.share) await P.Droid.share({ name, mime, data: toB64(enc.bytes), title: 'إرسال النسخة الاحتياطية' });
  else await saveBytes(name, mime, enc.bytes);
  await store.setSettings({ lastExternalBackupAt: now() });
  return { ok: true, name };
}

function nameDate(name) {
  const m = /(\d{4})-(\d\d)-(\d\d)-(\d\d)(\d\d)/.exec(name);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : 0;
}
/** للعرض: [{ name, label, sub }] الأحدث أولًا */
export async function listInternal() {
  const all = await box().list();
  return all.map((f) => {
    const at = nameDate(f.name) || f.at;
    const point = f.name.indexOf('restore-point-') === 0;
    const upd = f.name.indexOf('update-point-') === 0;
    return {
      name: f.name, at,
      label: (point ? 'قبل الاستعادة · ' : (upd ? 'قبل التحديث · ' : '')) + fmtDate(at, true) + ' ' + fmtTime(at),
      sub: f.size ? Math.max(1, Math.round(f.size / 1024)) + ' ك.ب' : '',
    };
  }).sort((a, b) => b.at - a.at);
}
export async function readInternal(name) {
  const bytes = await box().read(name);
  if (!bytes) throw new Error('النسخة غير موجودة');
  return unpack(await decode(bytes));
}

/* ---------------- التصدير ---------------- */
/** ← { ok, cancelled, name } */
/** حفظ ملف خارج التطبيق: أصليًا نافذة «حفظ باسم»، وفي المتصفح تنزيل. ← { ok, cancelled? } */
export async function saveBytes(name, mime, bytes) {
  if (native && P.Droid && P.Droid.saveFile) {
    try {
      await P.Droid.saveFile({ name, mime, data: toB64(bytes) });
    } catch (e) {
      if (e && (e.code === 'CANCELLED' || /cancel/i.test(e.message || ''))) return { ok: false, cancelled: true };
      throw e;
    }
  } else {
    const url = URL.createObjectURL(new Blob([bytes], { type: mime }));
    const a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2000);
  }
  return { ok: true, name };
}

export async function exportFile() {
  const enc = await build();
  const name = stampName('gas-backup', now(), enc.gz);
  const r = await saveBytes(name, enc.gz ? 'application/gzip' : 'application/json', enc.bytes);
  if (!r.ok) return r;
  await store.setSettings({ lastExternalBackupAt: now() });
  return { ok: true, name };
}

/* ---------------- الاستعادة ---------------- */
function fileBytes(file) {
  if (file.arrayBuffer) return file.arrayBuffer().then((b) => new Uint8Array(b));
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(new Uint8Array(fr.result));
    fr.onerror = () => rej(fr.error);
    fr.readAsArrayBuffer(file);
  });
}
/** ملف مختار ← { ok, error, meta, data } */
export async function readPicked(file) {
  try {
    const r = await unpack(await decode(await fileBytes(file)));
    if (r.ok && r.meta.schemaVer > store.SCHEMA_VER) return { ok: false, error: 'النسخة من إصدار أحدث من التطبيق — حدّث التطبيق أولًا' };
    return r;
  } catch (e) {
    return { ok: false, error: 'تعذّرت قراءة الملف: ' + ((e && e.message) || e) };
  }
}

/** mode: 'replace' | 'merge'. تُؤخذ نسخة «قبل الاستعادة» أولًا. ← { point, added, updated } */
export async function applyRestore(r, mode) {
  if (store.syncState().cfg) throw new Error('الاستعادة المحلية معطلة للحساب السحابي لحماية الدفتر من البيانات القديمة والتجريبية.');
  let point = null;
  if (hasData()) point = await makeInternal('restore');
  if (mode === 'replace') {
    await store.replaceAll(r.data);
    await store.mergeAll([], 'استعادة كاملة من نسخة ' + fmtDate(r.meta.at || now(), true));
    return { point };
  }
  const cur = {};
  DATA_TABLES.forEach((t) => { cur[t] = store.allRaw(t); });
  const plan = mergePlan(cur, r.data);
  await store.mergeAll(plan.changes, `دمج نسخة ${fmtDate(r.meta.at || now(), true)}: ${plan.added} جديد، ${plan.updated} محدّث`);
  return { point, added: plan.added, updated: plan.updated };
}
