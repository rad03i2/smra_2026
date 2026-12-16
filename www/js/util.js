// أدوات عامة بلا DOM (تُختبر في Node): المعرّفات، الأرقام، المال، المبلغ بالحروف، تطبيع العربية، التواريخ.
// ملاحظة توافق: لا ?. ولا ?? ولا ||= (WebView قديم). يفحصها tests/syntax.test.mjs.

/* ---------------- معرّفات ووقت ---------------- */
export function uid() {
  const c = typeof crypto !== 'undefined' ? crypto : null;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  const b = new Uint8Array(16);
  if (c && c.getRandomValues) c.getRandomValues(b);
  else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.prototype.map.call(b, (x) => (x + 0x100).toString(16).slice(1)).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
export const now = () => Date.now();

/* ---------------- الأرقام ---------------- */
// الأرقام الهندية (٠-٩) والفارسية (۰-۹) ← لاتينية. الفاصلة العشرية العربية ٫ ← نقطة، وفاصل الآلاف ٬ يُحذف.
export function toLatin(s) {
  if (s == null) return '';
  return String(s)
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/٫/g, '.')
    .replace(/٬/g, '');
}

// يقرأ عددًا صحيحًا من نص المستخدم ("25,000" / "٢٥٠٠٠" / " 25 000 ") ← 25000. فارغ أو غير صالح ← null.
export function parseIntSafe(s) {
  const t = toLatin(s).replace(/[,\s،‏‎]/g, '');
  if (!/^-?\d+$/.test(t)) return null;
  const n = parseInt(t, 10);
  return Number.isFinite(n) ? n : null;
}

// 25000 ← "25,000" (أرقام لاتينية دائمًا، بلا اعتماد على إعدادات اللغة في الجهاز)
export function fmtNum(n) {
  n = Math.round(Number(n) || 0);
  const neg = n < 0;
  const s = String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return neg ? `\u200e-${s}` : s; // LRM: حتى لا تنقلب إشارة السالب إلى يمين الرقم في RTL
}
export const CUR = 'د.ع';
export function fmtMoney(n) {
  return `${fmtNum(n)} ${CUR}`;
}

/* ---------------- المبلغ بالحروف ---------------- */
const ONES = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة',
  'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
const TENS = ['', '', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
const HUNDREDS = ['', 'مئة', 'مئتان', 'ثلاثمئة', 'أربعمئة', 'خمسمئة', 'ستمئة', 'سبعمئة', 'ثمانمئة', 'تسعمئة'];
// المراتب: [مفرد، مثنى، مثنى مضاف، جمع (3-10)]
const SCALES = [
  null,
  ['ألف', 'ألفان', 'ألفا', 'آلاف'],
  ['مليون', 'مليونان', 'مليونا', 'ملايين'],
  ['مليار', 'ملياران', 'مليارا', 'مليارات'],
];

// 1..99 بالترتيب العربي: الآحاد قبل العشرات ("خمسة وعشرون")
function below100(n) {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10), o = n % 10;
  return o ? `${ONES[o]} و${TENS[t]}` : TENS[t];
}

// مجموعة ثلاثية 1..999. construct=true: «مئتا» إن انتهت المجموعة بالمئتين (يتبعها اسم: ألف/دينار)
function below1000(n, construct) {
  const h = Math.floor(n / 100), r = n % 100;
  if (!r) return h === 2 && construct ? 'مئتا' : HUNDREDS[h];
  return h ? `${HUNDREDS[h]} و${below100(r)}` : below100(r);
}

// كلمة مجموعة مع مرتبتها (ألف/مليون/مليار).
// iDafa: لا يتبعها إلا اسم المعدود (العملة) ← حالة الإضافة «ألفا دينار»، «مئتا ألف».
function groupWithScale(c, k, iDafa) {
  const sc = SCALES[k];
  if (c === 1) return sc[0];
  if (c === 2) return iDafa ? sc[2] : sc[1];
  const r = c % 100;
  const word = below1000(c, true); // المئات التامة قبل المرتبة دائمًا مضافة: «مئتا ألف»
  if (r >= 3 && r <= 10) return `${word} ${sc[3]}`;
  return `${word} ${sc[0]}`;
}

// construct=true: العدد يتبعه اسم معدود (العملة) فتُستعمل صيغ الإضافة في آخره.
function wordsOf(n, construct) {
  const groups = [];
  let x = n;
  while (x > 0) { groups.push(x % 1000); x = Math.floor(x / 1000); }
  const parts = [];
  for (let k = groups.length - 1; k >= 0; k--) {
    const c = groups[k];
    if (!c) continue;
    let lowerNonZero = false;
    for (let j = k - 1; j >= 0; j--) if (groups[j]) { lowerNonZero = true; break; }
    if (k === 0) parts.push(below1000(c, construct));
    else parts.push(groupWithScale(c, k, construct && !lowerNonZero));
  }
  return parts.join(' و');
}

// العدد بالكلمات (بلا عملة). 0 ← «صفر». 2000 ← «ألفان»
export function numberWords(n) {
  n = Math.floor(Math.abs(Number(n) || 0));
  return n ? wordsOf(n, false) : 'صفر';
}

// المبلغ بالحروف مع العملة بقواعد العدد: «ألف دينار»، «ألفا دينار»، «عشرة آلاف دينار»، «خمسة وعشرون ألف دينار».
// opts.iraqi: يضيف «عراقي». السالب يُكتب بقيمته المطلقة.
export function amountWords(n, opts) {
  n = Math.floor(Math.abs(Number(n) || 0));
  const iraqi = opts && opts.iraqi ? ' عراقي' : '';
  if (!n) return `صفر دينار${iraqi}`;
  if (n === 1) return `دينار واحد${iraqi}`;
  if (n === 2) return `ديناران${iraqi}`;
  const r = (n % 1000) % 100;
  let cur = 'دينار';
  if (r >= 3 && r <= 10) cur = 'دنانير';
  else if (r >= 11) cur = 'دينارًا';
  return `${wordsOf(n, true)} ${cur}${iraqi}`;
}

/* ---------------- تطبيع العربية (للبحث والمحلّل) ---------------- */
// توحيد الألف والياء والتاء المربوطة، حذف التشكيل والتطويل، أرقام لاتينية، مسافة واحدة، بلا ترقيم.
export function normAr(s) {
  return toLatin(s)
    .replace(/[ً-ٰٟۖ-ۭ]/g, '') // التشكيل
    .replace(/ـ/g, '') // التطويل
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة(?=\s|$)/g, 'ه')
    .replace(/[،؛؟۔.,;:!?؟«»"'()\[\]{}\-_/\\|]+/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/* ---------------- HTML ---------------- */
const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export function esc(s) {
  return s == null ? '' : String(s).replace(/[&<>"']/g, (c) => ESC[c]);
}

/* ---------------- التواريخ ---------------- */
const pad = (n) => (n < 10 ? '0' : '') + n;
// مفتاح اليوم المحلي 'YYYY-MM-DD'
export function dayKey(ms) {
  const d = new Date(ms == null ? Date.now() : ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export function startOfDay(ms) {
  const d = new Date(ms == null ? Date.now() : ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}
// عدد الأيام التقويمية بين وقتين (b − a)
export function daysBetween(a, b) {
  return Math.round((startOfDay(b) - startOfDay(a)) / 86400000);
}
// "12/11" أو "12/11/2025" إن كانت سنة أخرى
export function fmtDate(ms, full) {
  const d = new Date(ms);
  const s = `${d.getDate()}/${d.getMonth() + 1}`;
  return full || d.getFullYear() !== new Date().getFullYear() ? `${s}/${d.getFullYear()}` : s;
}
// "7:25 م" (12 ساعة)
// 'YYYY-MM-DD' ← '15/12/2026' (مفاتيح الأيام لا تُعرض خامًا: تنقلب في RTL)
export function fmtDay(dk, full) {
  const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(dk || '');
  if (!m) return dk || '';
  return fmtDate(new Date(+m[1], +m[2] - 1, +m[3]).getTime(), full == null ? true : full);
}
export function fmtTime(ms) {
  const d = new Date(ms);
  let h = d.getHours();
  const ap = h < 12 ? 'ص' : 'م';
  h = h % 12 || 12;
  return `${h}:${pad(d.getMinutes())} ${ap}`;
}

// صيغ العدد العربية: n ← «يوم/يومان/أيام/يومًا». forms = [مفرد، مثنى، جمع 3-10، تمييز 11+]
export function countWord(n, forms) {
  n = Math.abs(n);
  const r = n % 100;
  if (n === 1) return forms[0];
  if (n === 2) return forms[1];
  if (r >= 3 && r <= 10) return `${n} ${forms[2]}`;
  return `${n} ${forms[3] || forms[0]}`;
}
export const DAY_FORMS = ['يوم واحد', 'يومان', 'أيام', 'يومًا'];

// «اليوم» / «أمس» / «قبل يومين» / «قبل 5 أيام» / «قبل 12 يومًا»
export const WEEKDAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
// يوم قادم أو ماضٍ للتذكيرات: «اليوم» «غدًا» «الخميس» «أمس» أو التاريخ
export function whenDay(ms, ref) {
  const d = daysBetween(ref == null ? Date.now() : ref, ms);
  if (d === 0) return 'اليوم';
  if (d === 1) return 'غدًا';
  if (d === -1) return 'أمس';
  if (d > 1 && d < 7) return WEEKDAYS[new Date(ms).getDay()];
  return fmtDate(ms);
}
export function relDays(ms, ref) {
  const d = daysBetween(ms, ref == null ? Date.now() : ref);
  if (d <= 0) return 'اليوم';
  if (d === 1) return 'أمس';
  if (d === 2) return 'قبل يومين';
  return `قبل ${countWord(d, DAY_FORMS)}`;
}

/* ---------------- متفرقات ---------------- */
export function clamp(n, a, b) {
  return n < a ? a : n > b ? b : n;
}
export function debounce(fn, ms) {
  let t = 0;
  return function () {
    const args = arguments, self = this;
    clearTimeout(t);
    t = setTimeout(() => fn.apply(self, args), ms);
  };
}

/** أي صيغة رقم عراقي (07…، +964، 00964، أرقام هندية، مسافات) ← 9647XXXXXXXXX، وإلا '' (القسم 18.2).
 *  الرقم الدولي غير العراقي (+ أو 00) يُعاد بأرقامه كما هو. */
export function iqPhone(raw) {
  const s = toLatin(String(raw || '')).trim();
  let d = s.replace(/\D/g, '');
  if (!d) return '';
  const intl = s.charAt(0) === '+' || d.indexOf('00') === 0;
  if (d.indexOf('00') === 0) d = d.slice(2);
  if (d.indexOf('964') === 0) d = d.slice(3);
  else if (intl) return d.length >= 8 && d.length <= 15 ? d : '';
  if (d.charAt(0) === '0') d = d.slice(1);
  return d.length === 10 && d.charAt(0) === '7' ? '964' + d : '';
}
