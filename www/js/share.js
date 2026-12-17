// المشاركة وواتساب وSMS وجهات الاتصال (القسم 18.2). أصليًا عبر Droid/Contacts، وفي المتصفح بدائل بسيطة (للاختبار).
import * as store from './store.js';
import * as M from './model.js';
import { iqPhone, fmtNum } from './util.js';
import { fromB64 } from './backup-core.js';

const Cap = window.Capacitor || null;
const P = (Cap && Cap.Plugins) || {};
export const native = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform() && P.Droid);
export const has = (name) => !!(native && P[name]);

/** آخر عملية (للاختبار في المتصفح) */
export const last = { op: null };

function download(name, mime, b64) {
  const url = URL.createObjectURL(new Blob([fromB64(b64)], { type: mime }));
  const a = document.createElement('a');
  a.href = url; a.download = name; a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 2000);
}

/** مشاركة ملف (صورة وصل، نسخة احتياطية) عبر نافذة المشاركة في النظام */
export async function shareFile(name, mime, b64, text) {
  last.op = { op: 'share', name, mime, bytes: b64.length, text };
  if (native) return P.Droid.share({ name, mime, data: b64, text: text || undefined });
  download(name, mime, b64);
  return { browser: true };
}

export async function shareText(text) {
  last.op = { op:'share-text', text };
  if (native) return P.Droid.share({text});
  if (navigator.share) return navigator.share({text});
  if (navigator.clipboard) { await navigator.clipboard.writeText(text); return {copied:true}; }
  throw new Error('المشاركة النصية غير متاحة هنا');
}

/** صورة لمحادثة الزبون في واتساب مباشرة (يلزم أن يكون رقمه محفوظًا في جهات الهاتف) */
export async function waImage(phone, name, b64, text) {
  const n = iqPhone(phone);
  last.op = { op: 'wa-image', phone: n, name, bytes: b64.length, text };
  if (native) return P.Droid.whatsapp({ phone: n, name, mime: 'image/png', data: b64, text: text || undefined });
  download(name, 'image/png', b64);
  return { browser: true };
}

/** رسالة نصية جاهزة في واتساب (تعمل حتى مع رقم غير محفوظ) */
export async function waText(phone, text) {
  const n = iqPhone(phone);
  last.op = { op: 'wa-text', phone: n, text };
  if (native) return P.Droid.whatsapp({ phone: n, text });
  window.open('https://wa.me/' + n + '?text=' + encodeURIComponent(text), '_blank');
  return { browser: true };
}

export async function sms(phone, text) {
  last.op = { op: 'sms', phone, text };
  if (native) return P.Droid.sms({ phone: String(phone || '').replace(/[^\d+]/g, ''), text });
  location.href = 'sms:' + phone + '?body=' + encodeURIComponent(text);
  return { browser: true };
}

/* ---------------- قالب تذكير الدين ---------------- */
export const DEFAULT_TEMPLATE = 'السلام عليكم أستاذ {الاسم}، نود تذكيركم بأن المبلغ المتبقي {المبلغ} دينار. شكرًا لتعاملكم معنا — {المحل}';
/** يملأ القالب: {الاسم} {المبلغ} {الأمانة} {المحل} */
export function fillTemplate(tpl, c, s) {
  const st = store.getSettings();
  const first = String((c && c.name) || '').trim();
  return String(tpl || DEFAULT_TEMPLATE)
    .replace(/\{الاسم\}/g, first)
    .replace(/\{المبلغ\}/g, fmtNum(Math.max(0, (s && s.B) || 0)))
    .replace(/\{الأمانة\}/g, fmtNum(Math.max(0, (s && s.H) || 0)))
    .replace(/\{المحل\}/g, st.shopName || '');
}
export function reminderText(custId) {
  return fillTemplate(store.getSettings().waTemplate, M.cust(custId), M.cstat(custId)) + '\n\nوكيل الغاز | برمجة رضوان عبد الهادي';
}

/* ---------------- جهات الاتصال ---------------- */
/** ← { name, phone } أو null عند الإلغاء */
export async function pickContact() {
  if (!has('Contacts')) return null;
  try {
    return await P.Contacts.pick();
  } catch (e) {
    if (e && (e.code === 'CANCELLED' || /cancel/i.test(e.message || ''))) return null;
    throw e;
  }
}

/** كل الزبائن الذين لهم أرقام (بلا «زبون عابر») */
export function contactList() {
  return M.customers().filter((c) => c.phone && !c.walkIn).map((c) => ({ name: c.name, phone: c.phone }));
}
/** ← { added, skipped, failed } */
export async function exportContacts(onProgress) {
  const list = contactList();
  last.op = { op: 'contacts', count: list.length };
  if (!has('Contacts')) return { added: 0, skipped: list.length, failed: 0, browser: true };
  let h = null;
  if (onProgress && P.Contacts.addListener) h = await P.Contacts.addListener('progress', onProgress);
  try {
    return await P.Contacts.export({ list });
  } finally {
    if (h && h.remove) h.remove();
  }
}
