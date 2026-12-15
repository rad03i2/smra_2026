// النسخ الاحتياطي — الجزء النقي (يُختبر في Node): التغليف مع بصمة SHA-256، الضغط gzip، التحقق، خطة الدمج.
// الملف: { format, v, at, schemaVer, counts, sha256, payload } حيث payload نص JSON للبيانات (البصمة عليه حرفيًا).
export const FORMAT = 'gas-agent-backup';
export const DATA_TABLES = ['regions', 'customers', 'factories', 'cylTypes', 'prices', 'fillPrices', 'movements', 'orders', 'notes', 'log'];

function hex(buf) {
  const b = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16);
  return s;
}
export async function sha256(str) {
  const c = typeof crypto !== 'undefined' && crypto.subtle ? crypto.subtle : null;
  if (!c) return '';
  return hex(await c.digest('SHA-256', new TextEncoder().encode(str)));
}

/** عدد السجلات الحية في كل جدول (للمعاينة قبل الاستعادة) */
export function counts(data) {
  const o = {};
  DATA_TABLES.forEach((t) => { o[t] = (data[t] || []).filter((r) => r && !r.deleted).length; });
  return o;
}

/** snap = store.snapshot() ← نص الملف */
export async function pack(snap) {
  const payload = JSON.stringify(snap.data);
  return JSON.stringify({
    format: FORMAT, v: 1, app: snap.app || 'gas-agent', at: snap.at, schemaVer: snap.schemaVer,
    counts: counts(snap.data), sha256: await sha256(payload), payload,
  });
}

/** نص الملف ← { ok, error, meta, data } */
export async function unpack(text) {
  let o;
  try { o = JSON.parse(text); } catch (e) { return { ok: false, error: 'الملف ليس نسخة احتياطية صالحة (ليس JSON)' }; }
  if (!o || typeof o !== 'object') return { ok: false, error: 'الملف فارغ أو تالف' };
  let data;
  if (o.format === FORMAT) {
    if (typeof o.payload !== 'string') return { ok: false, error: 'الملف ناقص (لا بيانات)' };
    if (o.sha256) {
      const h = await sha256(o.payload);
      if (h && h !== o.sha256) return { ok: false, error: 'الملف تالف: البصمة لا تطابق المحتوى' };
    }
    try { data = JSON.parse(o.payload); } catch (e) { return { ok: false, error: 'بيانات الملف تالفة' }; }
  } else if (o.app === 'gas-agent' && o.data) {
    data = o.data; // لقطة خام (store.snapshot)
  } else {
    return { ok: false, error: 'هذا ليس ملف نسخة من «وكيل الغاز»' };
  }
  const bad = DATA_TABLES.filter((t) => data[t] != null && !Array.isArray(data[t]));
  if (bad.length) return { ok: false, error: 'بنية الملف غير صحيحة: ' + bad.join('، ') };
  DATA_TABLES.forEach((t) => { if (!data[t]) data[t] = []; });
  return { ok: true, meta: { at: o.at || 0, schemaVer: o.schemaVer || 1, counts: counts(data) }, data };
}

/** الدمج (17.4): لكل سجل بنفس المعرّف يفوز الأحدث updatedAt، والجديد يُضاف. cur/inc = { table: [recs] } */
export function mergePlan(cur, inc) {
  const changes = [];
  let added = 0, updated = 0;
  DATA_TABLES.forEach((t) => {
    const have = new Map();
    (cur[t] || []).forEach((r) => have.set(r.id, r));
    (inc[t] || []).forEach((r) => {
      if (!r || !r.id) return;
      const h = have.get(r.id);
      if (!h) { changes.push({ table: t, rec: r }); added++; }
      else if ((r.updatedAt || 0) > (h.updatedAt || 0)) { changes.push({ table: t, rec: r }); updated++; }
    });
  });
  return { changes, added, updated };
}

/* ---------------- الضغط ---------------- */
export const canGzip = () => typeof CompressionStream !== 'undefined';
async function streamBytes(stream) {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}
export async function gzip(str) {
  if (!canGzip()) return null;
  return streamBytes(new Blob([str]).stream().pipeThrough(new CompressionStream('gzip')));
}
export const isGzip = (b) => b && b.length > 2 && b[0] === 0x1f && b[1] === 0x8b;
/** بايتات الملف ← نص (يفك gzip إن وُجد) */
export async function decode(bytes) {
  if (isGzip(bytes)) {
    if (typeof DecompressionStream === 'undefined') throw new Error('هذا الجهاز لا يدعم فك ضغط النسخة');
    return new TextDecoder().decode(await streamBytes(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))));
  }
  return new TextDecoder().decode(bytes);
}
export async function encode(str) {
  const z = await gzip(str);
  return z ? { bytes: z, gz: true } : { bytes: new TextEncoder().encode(str), gz: false };
}

/* ---------------- base64 (للجسر الأصلي) ---------------- */
export function toB64(bytes) {
  let s = '';
  const CH = 0x8000;
  for (let i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
  return btoa(s);
}
export function fromB64(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
