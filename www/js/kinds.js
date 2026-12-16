// أنواع الحركات: الاسم والأيقونة واللون، والجملة البشرية لسجل النشاط والتوست. بلا DOM.
import { fmtNum, fmtMoney, countWord } from './util.js';

export const KIND = {
  sale: { label: 'بيع', icon: 'sale', c: 'c-green' },
  sale_noempty: { label: 'بيع بلا قشر', icon: 'tank', c: 'c-amber' },
  empty_return: { label: 'قشر رجع', icon: 'recycle', c: 'c-gray' },
  empty_lend: { label: 'إعارة قشر', icon: 'tank-o', c: 'c-gray' },
  payment: { label: 'تسديد', icon: 'cash', c: 'c-blue' },
  debt: { label: 'دين', icon: 'debt', c: 'c-red' },
  credit: { label: 'له علينا', icon: 'credit', c: 'c-blue' },
  refund: { label: 'إرجاع مال', icon: 'undo', c: 'c-amber' },
  fac_send: { label: 'إرسال للمعمل', icon: 'truck-send', c: 'c-amber' },
  fac_recv: { label: 'استلام من المعمل', icon: 'truck-recv', c: 'c-green' },
  fac_swap: { label: 'تبديل بالمعمل', icon: 'refresh', c: 'c-green' },
  fac_pay: { label: 'دفع للمعمل', icon: 'cash', c: 'c-amber' },
  fac_debt: { label: 'دين للمعمل', icon: 'debt', c: 'c-red' },
  purchase: { label: 'شراء قناني', icon: 'plus-circle', c: 'c-blue' },
  adjust: { label: 'تسوية جرد', icon: 'list', c: 'c-gray' },
  damage: { label: 'تلف/فقد', icon: 'alert', c: 'c-red' },
  expense: { label: 'مصروف', icon: 'expense', c: 'c-red' },
  cash_in: { label: 'إيداع نقد', icon: 'wallet', c: 'c-green' },
  cash_out: { label: 'سحب نقد', icon: 'wallet', c: 'c-amber' },
  transfer: { label: 'نقل سيارة/مخزن', icon: 'transfer', c: 'c-blue' },
};
const LOCN = { car: 'السيارة', wh: 'المخزن' };
export const kindOf = (k) => KIND[k] || { label: k, icon: 'info', c: 'c-gray' };

// المثنى بالياء (قنينتين/قشرتين): الأطبع في الكلام العراقي وصحيح في موضع المفعول
export const BOTTLE = ['قنينة واحدة', 'قنينتين', 'قناني', 'قنينة'];
export const EMPTY = ['قشرة واحدة', 'قشرتين', 'قشور', 'قشرة'];
export const bottles = (n) => countWord(n, BOTTLE);
export const empties = (n) => countWord(n, EMPTY);
const i = (v) => Math.round(+v || 0);

/** المبلغ الصافي لحركة بيع */
export const saleTotal = (m) => i(m.amount) - i(m.discount);

/**
 * جملة بشرية للحركة: «بيع 3 قناني لأحمد محمود — 30,000 د.ع».
 * who = اسم الزبون أو المعمل.
 */
export function describe(m, who) {
  const n = i(m.full), e = i(m.empty), a = i(m.amount), paid = i(m.paid);
  const to = who ? `لـ${who}` : '';
  const from = who ? `من ${who}` : '';
  const op = m.opening ? ' (رصيد سابق)' : '';
  switch (m.kind) {
    case 'sale': {
      const t = saleTotal(m);
      let s = `بيع ${bottles(n)} ${to} — ${fmtMoney(t)}`;
      if (e < n) s += ` · ${countWord(n - e, BOTTLE)} أمانة`;
      if (e > n) s += ` · رجّع ${empties(e - n)} أمانة`;
      if (paid < t) s += paid > 0 ? ` · دفع ${fmtNum(paid)}` : ' · دين';
      return s;
    }
    case 'sale_noempty':
      if (m.opening) return `أمانة سابقة: ${bottles(n)} عند ${who || 'الزبون'}`;
      return `بيع بلا قشر ${bottles(n)} ${to} — ${fmtMoney(saleTotal(m))}` + (paid < saleTotal(m) ? (paid > 0 ? ` · دفع ${fmtNum(paid)}` : ' · دين') : '');
    case 'empty_return': return `قشر رجع: ${empties(e)} ${from}`;
    case 'empty_lend': return `إعارة ${empties(e)} ${to}`;
    case 'payment': return `تسديد ${fmtMoney(a)} ${from}`;
    case 'debt': return `دين ${fmtMoney(a)} على ${who || 'الزبون'}${op}` + (m.note && !m.opening ? ` — ${m.note}` : '');
    case 'credit': return `له علينا ${fmtMoney(a)} — ${who || ''}${op}`;
    case 'refund': return `إرجاع ${fmtMoney(a)} ${to}`;
    case 'fac_send': return m.opening ? `قناني عند ${who || 'المعمل'} سابقًا: ${fmtNum(e)}` : `إرسال ${empties(e)} ${to}`;
    case 'fac_recv': return `استلام ${bottles(n)} ${from}` + (a ? ` — ${fmtMoney(a)}` : '');
    case 'fac_swap': return `تبديل ${bottles(n)} ${who ? 'في ' + who : ''}` + (a ? ` — ${fmtMoney(a)}` : '');
    case 'fac_pay': return `دفع ${fmtMoney(a)} ${to}`;
    case 'fac_debt': return `دين ${fmtMoney(a)} ${to} علينا${op}`;
    case 'purchase': return `شراء ${bottles(n + e)} ${e ? 'فارغة' : 'ممتلئة'}` + (a ? ` — ${fmtMoney(a)}` : '');
    case 'adjust': {
      const parts = [];
      if (n) parts.push(`الممتلئ ${n > 0 ? '+' : ''}${n}`);
      if (e) parts.push(`القشر ${e > 0 ? '+' : ''}${e}`);
      return `تسوية جرد: ${parts.join('، ') || 'بلا فرق'}`;
    }
    case 'damage': if (m.fromAF) return `رفض ${who || 'المعمل'} ${bottles(n + e)} (تالفة)`;
      return `تلف/فقد ${bottles(n + e)} ${e ? 'فارغة' : 'ممتلئة'}`;
    case 'expense': return `مصروف ${fmtMoney(a)}${m.note ? ' — ' + m.note : ''}`;
    case 'cash_in': return `إيداع ${fmtMoney(a)}`;
    case 'cash_out': return `سحب ${fmtMoney(a)}`;
    case 'transfer': {
      const fr = m.from === 'wh' ? 'wh' : 'car';
      const t = m.to ? (m.to === 'wh' ? 'wh' : 'car') : (fr === 'car' ? 'wh' : 'car');
      const what = [n ? bottles(n) + ' ممتلئة' : '', e ? empties(e) : ''].filter(Boolean).join(' و');
      return `${t === 'car' ? 'تحميل' : 'تنزيل'} ${what || 'لا شيء'} من ${LOCN[fr]} إلى ${LOCN[t]}`;
    }
    default: return m.kind;
  }
}

/** التوست بعد التسجيل (23.3): «سُجّل البيع — 3 قناني لأحمد (30,000 د.ع)» */
export function toastText(m, who) {
  const first = who ? (who === 'زبون عابر' ? who : String(who).split(' ')[0]) : '';
  const n = i(m.full), e = i(m.empty), a = i(m.amount);
  switch (m.kind) {
    case 'sale': case 'sale_noempty': return `سُجّل البيع — ${bottles(n)}${first ? ' لـ' + first : ''} (${fmtMoney(saleTotal(m))})`;
    case 'payment': return `سُجّل التسديد — ${fmtMoney(a)}${first ? ' من ' + first : ''}`;
    case 'debt': return `سُجّل الدين — ${fmtMoney(a)}${first ? ' على ' + first : ''}`;
    case 'credit': return `سُجّل: له علينا ${fmtMoney(a)}${first ? ' — ' + first : ''}`;
    case 'refund': return `سُجّل إرجاع ${fmtMoney(a)}${first ? ' لـ' + first : ''}`;
    case 'empty_return': return `سُجّل: رجع ${empties(e)}${first ? ' من ' + first : ''}`;
    case 'empty_lend': return `سُجّلت إعارة ${empties(e)}${first ? ' لـ' + first : ''}`;
    default: return 'سُجّل: ' + describe(m, who);
  }
}

// مجموعات لفلترة سجل النشاط
export const GROUPS = [
  ['all', 'الكل', null],
  ['sale', 'بيع', ['sale', 'sale_noempty']],
  ['money', 'تسديد ودين', ['payment', 'debt', 'credit', 'refund']],
  ['empty', 'قشر', ['empty_return', 'empty_lend']],
  ['fac', 'المعامل', ['fac_send', 'fac_recv', 'fac_swap', 'fac_pay', 'fac_debt']],
  ['other', 'أخرى', ['purchase', 'adjust', 'damage', 'expense', 'cash_in', 'cash_out', 'transfer']],
];
