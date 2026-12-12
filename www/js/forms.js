// التفاعل المفوَّض: عنصر فيه data-act="x" ← actions.x(el, ctx). نموذج data-form="y" ← forms.y(data, form, ctx).
// لا مستمعات مبعثرة في الشاشات.
import { icon, toast, openSheet, confirmBox, stepper, quickNums, moneyVal, hydrateMoney } from './ui.js';
import { esc, fmtMoney, amountWords, normAr } from './util.js';
import { haptic } from './fx.js';
import * as store from './store.js';

/* ---------------- شيت «سجّل» ---------------- */
const EXAMPLES = ['أحمد أخذ 3 قناني ودفع 20', 'سدد كريم ربع مليون', 'ارسلت 40 قشر لمعمل الرشيد'];
function recSheet() {
  return openSheet({
    title: 'سجّل',
    cls: 'rec-sheet',
    body:
      '<div style="display:flex;align-items:center">' +
      '<input class="input" data-rec-input style="flex:1;font-size:1.15rem" placeholder="اكتب أو قل جملة…" autocomplete="off" enterkeyhint="done">' +
      `<button class="btn" style="margin-right:8px;width:52px;padding:0" data-act="soon" aria-label="ميكروفون">${icon('mic')}</button></div>` +
      '<div class="card flat" style="margin-top:12px" data-rec-preview>' +
      `<p class="faint" style="font-size:.9rem">${icon('info', 's')} فهم الجمل (المحلّل) يصل في المرحلة 1. جرّب الكتابة الآن:</p>` +
      `<div class="chips" style="margin-top:8px">${EXAMPLES.map((x) => `<button class="chip" data-act="rec-example">${esc(x)}</button>`).join('')}</div>` +
      '<p class="faint" style="font-size:.8rem;margin-top:6px" data-rec-norm></p></div>',
    foot: `<button class="btn primary block big" disabled>${icon('check')}تأكيد</button>`,
    onOpen(el) {
      const inp = el.querySelector('[data-rec-input]');
      const out = el.querySelector('[data-rec-norm]');
      inp.addEventListener('input', () => {
        out.textContent = inp.value ? `بعد التطبيع: ${normAr(inp.value)}` : '';
      });
      setTimeout(() => inp.focus(), 80);
    },
  });
}

/* ---------------- الإجراءات ---------------- */
export const actions = {
  soon() {
    haptic('light');
    toast('قريبًا — في المرحلة القادمة', { icon: 'clock' });
  },
  rec() {
    haptic('light');
    recSheet();
  },
  'rec-example'(el) {
    const sh = el.closest('.sheet');
    const inp = sh && sh.querySelector('[data-rec-input]');
    if (!inp) return;
    inp.value = el.textContent;
    inp.dispatchEvent(new Event('input', { bubbles: true }));
    inp.focus();
  },
  async set(el, ctx) {
    const k = el.getAttribute('data-k');
    let v = el.getAttribute('data-v');
    if (k === 'fs') v = +v;
    if (k === 'haptics') v = v === '1';
    await store.setSettings({ [k]: v });
    ctx.applyTheme();
    haptic('light');
  },
  'cust-filter'(el, ctx) {
    ctx.state('customers').filter = el.getAttribute('data-v');
    ctx.schedule();
  },

  /* ---- تجربة المكوّنات ---- */
  'demo-toast'() {
    haptic('success');
    toast('حُفظت بنجاح', { kind: 'ok' });
  },
  async 'demo-confirm'() {
    const yes = await confirmBox({ title: 'حذف الحركة؟', text: 'يمكنك التراجع خلال 6 ثوانٍ.', ok: 'حذف', danger: true });
    toast(yes ? 'اخترت: حذف' : 'اخترت: إلغاء');
  },
  'demo-sheet'(el, ctx) {
    const qty = ctx.state('dev', { qty: 3 }).qty;
    openSheet({
      title: 'ملاحظة تجريبية',
      body:
        '<form data-form="demo-note" id="demo-note">' +
        '<div class="field"><label>العدد</label>' + stepper('qty', qty, { min: 1, max: 99 }) + quickNums('qty', [1, 2, 3, 4, 5], qty) + '</div>' +
        '<div class="field"><label>المبلغ</label><input class="input money" name="amount" data-money inputmode="numeric" value="25000" autocomplete="off"></div>' +
        '<div class="field"><label>نص (اختياري)</label><input class="input" name="text" placeholder="مثلًا: كريم يسدد الخميس" autocomplete="off"></div>' +
        '</form>',
      foot: `<button class="btn primary block big" type="submit" form="demo-note">${icon('check')}حفظ</button>`,
      onOpen(sh) { hydrateMoney(sh); },
    });
  },
};

/* ---------------- النماذج ---------------- */
export const forms = {
  async 'demo-note'(data, form, ctx) {
    const amount = moneyVal(form.querySelector('[name=amount]'));
    if (amount == null) {
      haptic('error');
      toast('المبلغ غير صحيح', { kind: 'err' });
      return;
    }
    const qty = +data.qty || 1;
    const text = (data.text || '').trim() || 'ملاحظة تجريبية';
    const r = await store.put('notes', { text, qty, amount, done: false }, { log: `ملاحظة: ${text} — ${fmtMoney(amount)}` });
    const sh = form.closest('.sheet');
    ctx.closeSheetOf(sh);
    haptic('success');
    toast(`سُجّل: ${qty} × ${fmtMoney(amount)} — ${amountWords(amount)}`, { undo: () => store.undo(r.undo) });
  },
};

/* ---------------- الربط ---------------- */
export function bindForms(ctx) {
  document.addEventListener('click', (e) => {
    const nav = e.target.closest('[data-href]');
    if (nav) {
      e.preventDefault();
      ctx.go(nav.getAttribute('data-href'));
      return;
    }
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled) return;
    const fn = actions[el.getAttribute('data-act')];
    if (!fn) return;
    e.preventDefault();
    Promise.resolve(fn(el, ctx, e)).catch((err) => {
      console.error(err);
      toast('حدث خطأ: ' + ((err && err.message) || err), { kind: 'err' });
    });
  });
  document.addEventListener('submit', (e) => {
    const form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    const fn = forms[form.getAttribute('data-form')];
    if (!fn) return;
    const data = {};
    new FormData(form).forEach((v, k) => { data[k] = v; });
    Promise.resolve(fn(data, form, ctx)).catch((err) => {
      console.error(err);
      toast('تعذّر الحفظ: ' + ((err && err.message) || err), { kind: 'err' });
    });
  });
  // ربط الحقول بحالة الشاشة: data-bind="customers.q" (بلا إعادة رسم أثناء الكتابة)
  document.addEventListener('input', (e) => {
    const b = e.target.getAttribute && e.target.getAttribute('data-bind');
    if (!b) return;
    const parts = b.split('.');
    ctx.state(parts[0])[parts[1]] = e.target.value;
  });
  // حفظ قيمة المُدرِج في صفحة التجربة لتُستعاد عند الرجوع
  document.addEventListener('input', (e) => {
    const t = e.target;
    if (t.type === 'hidden' && t.name === 'qty' && t.closest('#view')) ctx.state('dev', { qty: 3 }).qty = +t.value;
  });
}
