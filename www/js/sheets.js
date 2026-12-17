// شيتات الحركات (القسم 8): بيع، تسديد/دين/له علينا/إرجاع مال، قشر، المعمل، مصروف، المخزون، تفاصيل حركة.
// كل شيت يحتفظ بحالته داخليًا ويحدّث أجزاءه فقط (لا إعادة رسم كاملة أثناء الكتابة).
import { icon, toast, openSheet, confirmBox, stepper, quickNums, stepperSet, moneyVal, hydrateMoney } from './ui.js';
import { esc, fmtNum, fmtMoney, amountWords, fmtDate, fmtDay, fmtTime, relDays, dayKey, now, countWord, DAY_FORMS } from './util.js';
import { haptic, sfx, fxFor } from './fx.js';
import * as store from './store.js';
import * as M from './model.js';
import { receiptSheet } from './sheets3.js';
import { printMove } from './print.js';
import { RECEIPT_KINDS, moveDescription } from './receipt.js';
import * as SH from './share.js';
import { initDims, typeField, locField, bindDims, dimsOf, avail as availOf, transferSheet } from './dims.js';
import { KIND, kindOf, describe, toastText, bottles, empties as emptiesW } from './kinds.js';

/* ---------------- أدوات مشتركة ---------------- */
const pad = (n) => (n < 10 ? '0' : '') + n;
export function toLocalInput(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
export function fromLocalInput(v) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(v || '');
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime();
}
const q = (el, s) => el.querySelector(s);
// «قنينة واحدة تُسجَّل» / «قنينتان تُسجَّلان» / «3 قناني تُسجَّل»
function heldWords(n) {
  if (n === 1) return 'قنينة واحدة تُسجَّل';
  if (n === 2) return 'قنينتان تُسجَّلان';
  return bottles(n) + ' تُسجَّل';
}
const show = (el, on) => { if (el) el.classList.toggle('hidden', !on); };

export function balanceText(B) {
  if (B > 0) return `<span class="t-red">عليه ${fmtNum(B)}</span>`;
  if (B < 0) return `<span class="t-blue">له علينا ${fmtNum(-B)}</span>`;
  return '<span class="t-green">لا شيء عليه</span>';
}
export function avatar(name, status) {
  const ch = String(name || '؟').replace(/^(ال|أبو |ابو |أم |ام )/, '').trim().charAt(0) || '؟';
  const cls = { clear: 'c-green', debt: 'c-red', late: 'c-amber', credit: 'c-blue' }[status] || 'c-gray';
  return `<span class="av ${cls}">${esc(ch)}</span>`;
}

// تفاصيل اختيارية مطوية: ملاحظة + وقت الحركة (لتسجيل حركة فائتة)
function moreBlock(st, notePh) {
  const open = !!(st.note || st.atEdited);
  return `<button type="button" class="more-t" data-more-t>${icon(open ? 'chevron-down' : 'chevron-left', 's')}ملاحظة ووقت الحركة` +
    `<span class="faint" data-at-label>${st.atEdited ? ' · ' + esc(fmtDate(st.at) + ' ' + fmtTime(st.at)) : ' · الآن'}</span></button>` +
    `<div class="more-b${open ? '' : ' hidden'}" data-more-b>` +
    `<div class="field"><label>ملاحظة (اختياري)</label><input class="input" data-note value="${esc(st.note || '')}" placeholder="${esc(notePh || 'مثلًا: يسدد الخميس')}" autocomplete="off"></div>` +
    `<div class="field" style="margin-bottom:0"><label>الوقت</label><input class="input" type="datetime-local" data-at value="${toLocalInput(st.at)}"></div></div>`;
}
function bindMore(el, st, onAt) {
  const t = q(el, '[data-more-t]');
  if (!t) return;
  t.addEventListener('click', () => {
    const b = q(el, '[data-more-b]');
    const open = b.classList.contains('hidden');
    show(b, open);
    t.querySelector('.ic').outerHTML = icon(open ? 'chevron-down' : 'chevron-left', 's');
  });
  q(el, '[data-note]').addEventListener('input', (e) => { st.note = e.target.value; });
  q(el, '[data-at]').addEventListener('change', (e) => {
    const v = fromLocalInput(e.target.value);
    if (v) {
      st.at = v; st.atEdited = true;
      q(el, '[data-at-label]').textContent = ' · ' + fmtDate(v) + ' ' + fmtTime(v);
      if (onAt) onAt();
    }
  });
}

function done(r, m, editing) {
  fxFor(m.kind, r.added);
  toast(editing ? 'عُدّلت الحركة — ' + describe(r.rec, r.who) : toastText(r.rec, r.who), {
    undo: () => store.undo(r.undo).then(() => sfx.play('undo')),
    kind: 'ok',
  });
}
function fail(msg) {
  haptic('error');
  sfx.play('error');
  toast(msg, { kind: 'err' });
}

/* ---------------- اختيار الزبون ---------------- */
// st: { customerId, newName, walkIn }  opts: { allowWalkIn, allowNew }
function pickerInner(st, opts) {
  if (st.customerId || st.newName || st.walkIn) {
    let name, sub;
    if (st.customerId) {
      const c = M.cust(st.customerId);
      const s = M.cstat(st.customerId);
      name = c ? c.name : '؟';
      sub = balanceText(s.B) + (s.H > 0 ? ` · <span class="t-amber">${icon('tank', 's')}${s.H} أمانة</span>` : '') +
        (c && c.regionId && M.regionName(c.regionId) ? ` · ${esc(M.regionName(c.regionId))}` : '');
      return `<div class="pick-sel">${avatar(name, s.status)}<span class="pt"><b>${esc(name)}</b><span>${sub}</span></span>` +
        (opts.lock ? '' : `<button type="button" class="btn ghost" data-pick-clear>تغيير</button>`) + '</div>';
    }
    name = st.walkIn ? M.WALKIN_NAME : st.newName;
    sub = st.walkIn ? 'نقدًا فقط — لا يظهر في القوائم' : '<span class="t-green">زبون جديد يُضاف عند التسجيل</span>';
    return `<div class="pick-sel">${avatar(name, '')}<span class="pt"><b>${esc(name)}</b><span>${sub}</span></span>` +
      `<button type="button" class="btn ghost" data-pick-clear>تغيير</button></div>`;
  }
  return `<button type="button" class="input pick-open" data-pick-open aria-haspopup="dialog">${icon('users')}<span>اختر زبونًا</span>${icon('chevron-left', 's')}</button>`;
}

function pickResults(query, opts, limit) {
  const term = query.trim();
  const list = M.searchCustomers(term);
  const stats = M.ix().cust;
  let h = !term && opts.allowWalkIn
    ? `<button type="button" class="pick-row new" data-pick-walkin>${icon('user')}<span class="pt"><b>${M.WALKIN_NAME}</b><span>بيع نقدي</span></span></button>` : '';
  h += list.slice(0, limit).map((c) => {
    const stat = stats[c.id] || {};
    return `<button type="button" class="pick-row" data-pick-id="${esc(c.id)}">${avatar(c.name, stat.status)}` +
      `<span class="pt"><b>${esc(c.name)}</b><span>${c.phone ? '<bdi dir="ltr">' + esc(c.phone) + '</bdi> · ' : ''}${balanceText(stat.B || 0)}</span></span></button>`;
  }).join('');
  if (list.length > limit) h += '<button type="button" class="btn block" data-pick-more>عرض المزيد</button>';
  if (opts.allowNew !== false && term && !list.some((c) => c.name.trim() === term)) {
    h += `<button type="button" class="pick-row new" data-pick-new>${icon('user-plus')}<span class="pt"><b>زبون جديد: ${esc(term)}</b><span>يُضاف عند التسجيل</span></span></button>`;
  }
  return h || `<p class="faint login-hint">${term ? 'لا نتائج' : 'لا يوجد زبائن بعد. اكتب اسمًا لإضافة زبون.'}</p>`;
}

function bindPicker(el, st, opts, onChange) {
  const box = q(el, '[data-picker]');
  const draw = () => { box.innerHTML = pickerInner(st, opts); };
  draw();
  box.addEventListener('click', (e) => {
    if (!e.target.closest('[data-pick-open],[data-pick-clear]')) return;
    openSheet({
      title: 'اختيار الزبون', cls: 'customer-picker',
      body: '<div class="pick-search"><input class="input" type="search" data-pick-q aria-label="ابحث بالاسم أو الهاتف" placeholder="ابحث بالاسم أو الهاتف…" autocomplete="off"></div><div class="pick-res" data-pick-res></div>',
      onOpen(panel, sheet) {
        const input = q(panel, '[data-pick-q]');
        const results = q(panel, '[data-pick-res]');
        let limit = 60;
        const refresh = () => { results.innerHTML = pickResults(input.value, opts, limit); };
        refresh();
        input.addEventListener('input', () => {
          limit = 60;
          q(panel, '.sheet-b').scrollTop = 0;
          refresh();
        });
        results.addEventListener('click', (ev) => {
          const t = ev.target.closest('[data-pick-id],[data-pick-new],[data-pick-walkin],[data-pick-more]');
          if (!t) return;
          if (t.hasAttribute('data-pick-more')) { limit += 60; refresh(); return; }
          st.customerId = t.getAttribute('data-pick-id');
          st.newName = t.hasAttribute('data-pick-new') ? input.value.trim() : '';
          st.walkIn = t.hasAttribute('data-pick-walkin');
          sheet.close('selected');
          haptic('light');
          draw();
          onChange();
        });
      },
    });
  });
  return draw;
}
function custOpts(st) {
  return { newCustomer: st.newName ? { name: st.newName } : null, walkIn: st.walkIn };
}

/* ---------------- شيت البيع ---------------- */
/**
 * o = { customerId?, newName?, qty?, empties?, noEmpty?, payMode?, paid?, price?, note?, at?, editId?, source?, cmdText?, lockCustomer? }
 */
export function saleSheet(o) {
  o = o || {};
  const old = o.editId ? store.get('movements', o.editId) : null;
  const st = {
    customerId: old ? old.customerId : (o.customerId || null), newName: o.newName || '', walkIn: false, q: '',
    qty: old ? old.full : (o.qty || 1),
    empties: old ? (old.kind === 'sale' ? old.empty : 0) : (o.empties != null ? o.empties : (o.qty || 1)),
    emptiesTouched: !!(old || o.empties != null),
    noEmpty: old ? old.kind === 'sale_noempty' : !!o.noEmpty,
    price: old ? old.unitPrice : (o.price || null), priceEdited: !!(old || o.price),
    payMode: o.payMode || 'full', paid: o.paid != null ? o.paid : null,
    useCredit: true,
    note: old ? (old.note || '') : (o.note || ''), at: old ? old.at : (o.at || now()), atEdited: !!(old || o.at),
  };
  initDims(st, old, 'sale', o);
  const walkIn = old && M.cust(old.customerId) && M.cust(old.customerId).walkIn;
  if (walkIn) { st.walkIn = true; st.customerId = null; }
  if (old) {
    const total = (old.amount || 0) - (old.discount || 0);
    st.paid = old.paid || 0;
    st.payMode = st.paid >= total ? 'full' : (st.paid > 0 ? 'partial' : 'debt');
    if (st.payMode === 'full' && st.paid > total) st.payMode = 'partial';
  }
  const title = old ? 'تعديل البيع' : 'بيع';
  const body =
    '<div class="field"><label>الزبون</label><div data-picker></div></div>' +
    typeField(st) + locField(st, 'البيع من') +
    `<div class="field"><label>العدد (قناني ممتلئة)</label>${stepper('qty', st.qty, { min: 1, max: 999 })}${quickNums('qty', [1, 2, 3, 4, 5], st.qty)}</div>` +
    '<div class="field"><div class="lbl-row"><label>القشر المستلم</label>' +
    `<button type="button" class="chip sm${st.noEmpty ? ' on' : ''}" data-noempty>${icon('tank', 's')}بلا قشر (أمانة)</button></div>` +
    `<div data-emp-box class="${st.noEmpty ? 'hidden' : ''}">${stepper('empties', st.empties, { min: 0, max: 999, small: true })}</div>` +
    '<div class="line" data-held-line></div></div>' +
    '<div class="sum" data-sum></div>' +
    '<div class="field"><label>الدفع</label><div class="seg" data-paymode>' +
    '<button type="button" data-pm="full">دفع كامل</button><button type="button" data-pm="debt">دين كامل</button><button type="button" data-pm="partial">دفع جزء</button></div>' +
    `<div data-partial class="hidden" style="margin-top:10px"><input class="input money" data-paid data-money inputmode="numeric" placeholder="المدفوع" autocomplete="off" value="${st.paid != null ? st.paid : ''}"></div>` +
    '<div class="line" data-pay-line></div><div data-credit></div></div>' +
    '<div data-warn></div>' + moreBlock(st);
  const foot = `<button class="btn primary block big" data-save>${icon('check')}${old ? 'حفظ التعديل' : 'تسجيل'}</button>`;

  return openSheet({
    title, body, foot, cls: 'mv-sheet',
    onOpen(el, sheet) {
      const priceAuto = () => {
        if (st.priceEdited) return;
        const c = st.customerId ? M.cust(st.customerId) : null;
        const p = M.priceNow(c, st.at, st.noEmpty, st.typeId);
        st.price = p.price; st.priceSource = p.source;
      };
      const bBefore = () => {
        if (!st.customerId) return 0;
        let B = M.cstat(st.customerId).B;
        if (old && old.customerId === st.customerId) B -= M.moveEffect(old).B;
        return B;
      };
      const refresh = () => {
        priceAuto();
        const total = st.price ? st.qty * st.price : 0;
        const cust = st.customerId ? M.cust(st.customerId) : null;
        const B0 = bBefore();
        const credit = B0 < 0 ? -B0 : 0;
        // الزبون العابر: نقدًا فقط
        const noDebt = st.walkIn || (!st.customerId && !st.newName);
        if (noDebt && st.payMode !== 'full') st.payMode = 'full';
        Array.prototype.forEach.call(el.querySelectorAll('[data-pm]'), (b) => {
          b.classList.toggle('on', b.getAttribute('data-pm') === st.payMode);
          b.disabled = noDebt && b.getAttribute('data-pm') !== 'full';
        });
        show(q(el, '[data-partial]'), st.payMode === 'partial');
        let paid;
        if (st.payMode === 'full') paid = st.useCredit && credit ? Math.max(0, total - credit) : total;
        else if (st.payMode === 'debt') paid = 0;
        else paid = st.paid || 0;
        st.calcPaid = paid;
        const after = B0 + total - paid;
        // سطر الأمانة
        const hl = q(el, '[data-held-line]');
        const diff = st.qty - st.empties;
        if (st.noEmpty) hl.innerHTML = `<span class="t-amber">${icon('tank', 's')}${esc(heldWords(st.qty))} أمانة عنده (بيع بلا قشر)</span>`;
        else if (diff > 0) hl.innerHTML = `<span class="t-amber">${icon('tank', 's')}${esc(heldWords(diff))} أمانة عنده</span>`;
        else if (diff < 0) hl.innerHTML = `<span class="t-blue">${icon('recycle', 's')}يرجّع ${esc(emptiesW(-diff))} أمانة قديمة</span>`;
        else hl.innerHTML = '<span class="faint">تبديل كامل</span>';
        // السعر والمجموع
        const srcTxt = { special: 'سعر خاص للزبون', region: 'سعر المنطقة', period: 'السعر الحالي', inherit: 'آخر سعر مسجّل' }[st.priceSource] || (st.priceEdited ? 'سعر معدّل لهذه الحركة' : '');
        q(el, '[data-sum]').innerHTML = st.price
          ? `<div class="sum-row"><span>${fmtNum(st.qty)} × <button type="button" class="price-btn" data-price-edit>${fmtNum(st.price)} ${icon('edit', 's')}</button></span><span class="faint">${esc(srcTxt)}</span></div>` +
            `<div class="sum-total">${fmtNum(total)} <small>د.ع</small></div><div class="money-words">${esc(amountWords(total))}</div>`
          : `<div class="note warn">${icon('alert')}<span>لا يوجد سعر للقنينة ${st.noEmpty ? 'بلا قشر ' : ''}في هذا التاريخ — اكتب السعر:</span></div>` +
            '<input class="input money" data-price-in data-money inputmode="numeric" placeholder="سعر القنينة" autocomplete="off" style="margin-top:8px">';
        // سطر الدفع
        const pl = q(el, '[data-pay-line]');
        if (!total) pl.innerHTML = '';
        else if (st.payMode === 'full') pl.innerHTML = credit && st.useCredit
          ? `يُخصم من رصيده ${fmtNum(Math.min(credit, total))} — المطلوب نقدًا <b>${fmtNum(paid)}</b>`
          : `يستلم نقدًا <b>${fmtNum(paid)}</b>`;
        else if (st.payMode === 'debt') pl.innerHTML = cust || st.newName ? `<span class="t-red">دينه بعد الحركة: <b>${fmtNum(after)}</b></span>` : '';
        else pl.innerHTML = paid < total
          ? `<span class="t-red">الباقي ${fmtNum(total - paid)} دين عليه</span> · دينه بعدها ${fmtNum(Math.max(0, after))}`
          : `<span class="t-blue">${after < 0 ? 'يصير له علينا ' + fmtNum(-after) : 'مدفوع بالكامل'}</span>`;
        // خصم الرصيد الدائن
        q(el, '[data-credit]').innerHTML = credit && st.payMode === 'full'
          ? `<button type="button" class="chip sm${st.useCredit ? ' on' : ''}" data-usecredit style="margin-top:8px">${icon(st.useCredit ? 'check' : 'x', 's')}خصم من رصيده (${fmtNum(credit)})</button>` : '';
        // تحذيرات لا تمنع
        const w = [];
        if (cust && cust.creditLimit > 0 && after > cust.creditLimit) w.push(`<div class="note bad">${icon('alert')}<span>تجاوز حد الدين (${fmtNum(cust.creditLimit)}) — دينه سيصير ${fmtNum(after)}</span></div>`);
        let avail = availOf(st).F;
        if (old && (old.typeId || M.typeId()) === st.typeId && (old.loc || 'car') === (M.useWh() ? st.loc : 'car')) avail += old.full || 0;
        if (st.qty > avail) w.push(`<div class="note warn">${icon('alert')}<span>المتوفر ${fmtNum(Math.max(0, avail))} فقط — تسجّل رغم ذلك؟ (ربما لم تسجّل استلامًا من المعمل)</span></div>`);
        q(el, '[data-warn]').innerHTML = w.join('');
      };
      bindPicker(el, st, { allowWalkIn: true, lock: o.lockCustomer }, () => { st.useCredit = true; refresh(); });
      bindDims(el, st, () => refresh());
      el.addEventListener('input', (e) => {
        const t = e.target;
        if (t.name === 'qty') {
          st.qty = +t.value;
          if (!st.emptiesTouched) { const sp = q(el, '[data-emp-box] [data-stepper]'); st.empties = st.qty; stepperSet(sp, st.qty); }
          refresh();
        } else if (t.name === 'empties') {
          st.empties = +t.value;
          refresh();
        } else if (t.hasAttribute('data-paid')) {
          st.paid = moneyVal(t);
          refresh();
        } else if (t.hasAttribute('data-price-in')) {
          const v = moneyVal(t);
          if (v) { st.price = v; st.priceEdited = true; st.priceSource = ''; }
        }
      });
      // تعديل السعر لهذه الحركة فقط (مفاوضة)
      el.addEventListener('focusout', (e) => {
        if (e.target.hasAttribute && e.target.hasAttribute('data-price-in') && st.price) refresh();
      });
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-pm],[data-noempty],[data-usecredit],[data-price-edit],[data-save]');
        if (!t) return;
        if (t.hasAttribute('data-pm')) {
          st.payMode = t.getAttribute('data-pm');
          if (st.payMode === 'partial') setTimeout(() => q(el, '[data-paid]').focus(), 30);
          refresh();
        } else if (t.hasAttribute('data-noempty')) {
          st.noEmpty = !st.noEmpty;
          t.classList.toggle('on', st.noEmpty);
          show(q(el, '[data-emp-box]'), !st.noEmpty);
          if (!st.priceEdited) st.price = null;
          refresh();
        } else if (t.hasAttribute('data-usecredit')) {
          st.useCredit = !st.useCredit; refresh();
        } else if (t.hasAttribute('data-price-edit')) {
          const box = q(el, '[data-sum]');
          box.innerHTML = '<label class="lbl">سعر القنينة لهذه الحركة فقط</label>' +
            `<input class="input money" data-price-in data-money inputmode="numeric" value="${st.price || ''}" autocomplete="off">`;
          hydrateMoney(box);
          const inp = q(box, '[data-price-in]');
          inp.focus();
          inp.select();
        } else if (t.hasAttribute('data-save')) {
          save();
        }
      });
      // emptiesTouched: أي ضغط على مُدرِج القشر يثبّت قيمته
      q(el, '[data-emp-box]').addEventListener('pointerdown', () => { st.emptiesTouched = true; });
      bindMore(el, st, () => { if (!st.priceEdited) refresh(); });
      refresh();
      hydrateMoney(el);

      async function save() {
        if (!st.price) { refresh(); return fail('اكتب سعر القنينة'); }
        if (!st.qty) return fail('اكتب العدد');
        if (!st.customerId && !st.newName && !st.walkIn) {
          if (st.payMode !== 'full') return fail('اختر الزبون أولًا');
          st.walkIn = true;
        }
        if (st.payMode === 'partial' && (st.paid == null || st.paid < 0)) return fail('المبلغ غير صحيح');
        refresh();
        const kind = st.noEmpty ? 'sale_noempty' : 'sale';
        const total = st.qty * st.price;
        const mv = {
          kind, at: st.at, full: st.qty, empty: st.noEmpty ? 0 : st.empties,
          unitPrice: st.price, amount: total, paid: st.calcPaid, note: st.note.trim(),
          source: o.source || 'form', cmdText: o.cmdText,
        };
        Object.assign(mv, dimsOf(st));
        try {
          let r;
          if (old) {
            if (st.customerId) mv.customerId = st.customerId;
            r = await M.updateMove(old.id, mv);
          } else {
            mv.customerId = st.customerId;
            const cost = M.costNow(st.at, null, st.typeId);
            if (cost != null) mv.unitCost = cost;
            r = await M.record(mv, custOpts(st));
          }
          sheet.close('done');
          done(r, mv, !!old);
          if (o.onDone) o.onDone(r);
        } catch (err) { fail('تعذّر الحفظ: ' + err.message); }
      }
    },
  });
}

/* ---------------- تسديد / دين / له علينا / إرجاع مال ---------------- */
const MONEY_TITLES = { payment: 'تسديد', debt: 'دين', credit: 'له علينا', refund: 'إرجاع مال للزبون' };
export function moneySheet(o) {
  o = o || {};
  const old = o.editId ? store.get('movements', o.editId) : null;
  const st = {
    kind: old ? old.kind : (o.kind || 'payment'),
    customerId: old ? old.customerId : (o.customerId || null), newName: o.newName || '', q: '',
    amount: old ? old.amount : (o.amount || null),
    note: old ? (old.note || '') : (o.note || ''), at: old ? old.at : (o.at || now()), atEdited: !!(old || o.at),
    cashless: old ? !!old.cashless : true,
  };
  const dirSeg = (st.kind === 'debt' || st.kind === 'credit')
    ? '<div class="seg dir" data-dir><button type="button" data-k="debt" class="red">عليه (أطلبه)</button><button type="button" data-k="credit" class="blue">له (يطلبني)</button></div>' : '';
  const body =
    '<div class="field"><label>الزبون</label><div data-picker></div></div>' + dirSeg +
    '<div class="field" style="margin-top:12px"><label>المبلغ</label>' +
    `<input class="input money big-in" data-amount data-money inputmode="numeric" placeholder="0" autocomplete="off" value="${st.amount || ''}">` +
    '<div class="chips" data-quick-a style="margin-top:8px"></div><div class="line" data-line></div></div>' +
    '<div data-cash-opt></div>' + moreBlock(st, st.kind === 'debt' ? 'السبب (اختياري)' : '');
  const foot = `<button class="btn primary block big" data-save>${icon('check')}${old ? 'حفظ التعديل' : 'تسجيل'}</button>`;
  return openSheet({
    title: old ? 'تعديل: ' + MONEY_TITLES[st.kind] : MONEY_TITLES[st.kind], body, foot, cls: 'mv-sheet',
    onOpen(el, sheet) {
      const B0 = () => {
        if (!st.customerId) return 0;
        let B = M.cstat(st.customerId).B;
        if (old && old.customerId === st.customerId) B -= M.moveEffect(old).B;
        return B;
      };
      const refresh = () => {
        Array.prototype.forEach.call(el.querySelectorAll('[data-dir] [data-k]'), (b) => b.classList.toggle('on', b.getAttribute('data-k') === st.kind));
        const h2 = q(sheet.el, '.sheet-h h2');
        if (h2) h2.textContent = (old ? 'تعديل: ' : '') + MONEY_TITLES[st.kind];
        const B = B0();
        const a = st.amount || 0;
        // شرائح سريعة
        const qs = [];
        if (st.kind === 'payment' && B > 0) { qs.push([B, 'كل الدين ' + fmtNum(B)]); if (B >= 2000) qs.push([Math.round(B / 2), 'نصفه']); }
        [5000, 10000, 25000, 50000].forEach((v) => qs.push([v, fmtNum(v)]));
        q(el, '[data-quick-a]').innerHTML = qs.map(([v, l]) => `<button type="button" class="chip${v === a ? ' on' : ''}" data-qa="${v}">${esc(l)}</button>`).join('');
        let line = '';
        if (st.customerId || st.newName) {
          if (st.kind === 'payment') {
            const after = B - a;
            line = after > 0 ? `الدين بعد التسديد: <b class="t-red">${fmtNum(after)}</b>` : (after < 0 ? `<span class="t-blue">سيصير له علينا <b>${fmtNum(-after)}</b></span>` : '<span class="t-green">يصير لا شيء عليه ✓</span>');
            if (!a) line = 'دينه الآن: ' + balanceText(B);
          } else if (st.kind === 'debt') line = `دينه بعد الحركة: <b class="t-red">${fmtNum(B + a)}</b>`;
          else if (st.kind === 'credit') line = B - a < 0 ? `<span class="t-blue">يصير له علينا <b>${fmtNum(a - B)}</b></span>` : `دينه بعدها: <b>${fmtNum(B - a)}</b>`;
          else if (st.kind === 'refund') line = `رصيده بعدها: ${balanceText(B + a)}`;
        }
        q(el, '[data-line]').innerHTML = line;
        q(el, '[data-cash-opt]').innerHTML = st.kind === 'credit'
          ? `<div class="seg" style="margin-bottom:12px"><button type="button" data-cashless="1" class="${st.cashless ? 'on' : ''}">قيد فقط</button><button type="button" data-cashless="0" class="${st.cashless ? '' : 'on'}">استلمت المبلغ نقدًا</button></div>` : '';
      };
      bindPicker(el, st, { allowWalkIn: false }, refresh);
      el.addEventListener('input', (e) => {
        if (e.target.hasAttribute('data-amount')) { st.amount = moneyVal(e.target); refresh(); }
      });
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-k],[data-qa],[data-cashless],[data-save]');
        if (!t) return;
        if (t.hasAttribute('data-k')) { st.kind = t.getAttribute('data-k'); refresh(); }
        else if (t.hasAttribute('data-qa')) {
          st.amount = +t.getAttribute('data-qa');
          const inp = q(el, '[data-amount]');
          inp.value = String(st.amount);
          hydrateMoney(el);
          refresh();
        } else if (t.hasAttribute('data-cashless')) { st.cashless = t.getAttribute('data-cashless') === '1'; refresh(); }
        else if (t.hasAttribute('data-save')) save();
      });
      bindMore(el, st);
      refresh();
      hydrateMoney(el);
      if (!st.amount && (st.customerId || st.newName)) setTimeout(() => q(el, '[data-amount]').focus(), 120);

      async function save() {
        if (!st.customerId && !st.newName) return fail('اختر الزبون أولًا');
        if (!st.amount || st.amount <= 0) return fail('المبلغ غير صحيح');
        const mv = { kind: st.kind, at: st.at, amount: st.amount, note: st.note.trim(), source: o.source || 'form', cmdText: o.cmdText };
        if (st.kind === 'credit') mv.cashless = st.cashless;
        try {
          let r;
          if (old) {
            mv.customerId = st.customerId;
            if (st.kind !== 'credit') mv.cashless = null;
            r = await M.updateMove(old.id, mv);
          } else {
            mv.customerId = st.customerId;
            r = await M.record(mv, custOpts(st));
          }
          sheet.close('done');
          done(r, mv, !!old);
          if (o.onDone) o.onDone(r);
        } catch (err) { fail('تعذّر الحفظ: ' + err.message); }
      }
    },
  });
}

/* ---------------- قشر رجع / إعارة قشر ---------------- */
export function emptySheet(o) {
  o = o || {};
  const old = o.editId ? store.get('movements', o.editId) : null;
  const st = {
    kind: old ? old.kind : (o.kind || 'empty_return'),
    customerId: old ? old.customerId : (o.customerId || null), newName: o.newName || '', q: '',
    n: old ? old.empty : (o.n || 0),
    note: old ? (old.note || '') : (o.note || ''), at: old ? old.at : (o.at || now()), atEdited: !!(old || o.at),
  };
  initDims(st, old, 'sale', o);
  // الأمانة للنوع المختار حين توجد أنواع متعددة
  const heldOf = (id) => { const c = M.cstat(id); return M.multi() ? ((c.Ht || {})[st.typeId] || 0) : c.H; };
  if (!st.n) {
    const H = st.customerId ? heldOf(st.customerId) : 0;
    st.n = H > 0 && st.kind === 'empty_return' ? H : 1;
  }
  const body =
    '<div class="field"><label>الزبون</label><div data-picker></div></div>' +
    typeField(st) + locField(st, 'القشر إلى') +
    '<div class="seg" data-ek style="margin-bottom:12px"><button type="button" data-k="empty_return">رجّع قشر (من الأمانة)</button><button type="button" data-k="empty_lend">أعرته قشرًا</button></div>' +
    `<div class="field"><label>عدد القشر</label>${stepper('n', st.n, { min: 1, max: 999 })}${quickNums('n', [1, 2, 3, 4, 5], st.n)}</div>` +
    '<div class="line" data-line></div>' + moreBlock(st);
  const foot = `<button class="btn primary block big" data-save>${icon('check')}${old ? 'حفظ التعديل' : 'تسجيل'}</button>`;
  return openSheet({
    title: old ? 'تعديل حركة قشر' : 'قشر رجع', body, foot, cls: 'mv-sheet',
    onOpen(el, sheet) {
      const refresh = () => {
        Array.prototype.forEach.call(el.querySelectorAll('[data-ek] [data-k]'), (b) => b.classList.toggle('on', b.getAttribute('data-k') === st.kind));
        let H = st.customerId ? heldOf(st.customerId) : 0;
        if (old && old.customerId === st.customerId && (!M.multi() || (old.typeId || M.typeId()) === st.typeId)) H -= M.moveEffect(old).H;
        const after = st.kind === 'empty_return' ? H - st.n : H + st.n;
        q(el, '[data-line]').innerHTML = (st.customerId || st.newName)
          ? `أمانته الآن ${fmtNum(H)} ← بعد الحركة <b class="${after < 0 ? 't-red' : ''}">${fmtNum(after)}</b>` + (after < 0 ? ' <span class="t-red">(أكثر مما عنده)</span>' : '') : '';
      };
      bindPicker(el, st, { allowWalkIn: false }, refresh);
      bindDims(el, st, () => refresh());
      el.addEventListener('input', (e) => { if (e.target.name === 'n') { st.n = +e.target.value; refresh(); } });
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-k],[data-save]');
        if (!t) return;
        if (t.hasAttribute('data-k')) { st.kind = t.getAttribute('data-k'); refresh(); } else save();
      });
      bindMore(el, st);
      refresh();
      async function save() {
        if (!st.customerId && !st.newName) return fail('اختر الزبون أولًا');
        const mv = Object.assign({ kind: st.kind, at: st.at, empty: st.n, note: st.note.trim(), customerId: st.customerId, source: o.source || 'form', cmdText: o.cmdText }, dimsOf(st));
        try {
          const r = old ? await M.updateMove(old.id, mv) : await M.record(mv, custOpts(st));
          sheet.close('done');
          done(r, mv, !!old);
        } catch (err) { fail('تعذّر الحفظ: ' + err.message); }
      }
    },
  });
}

/* ---------------- المعمل: إرسال / استلام / تبديل / دفع ---------------- */
const FAC_MODES = [['fac_send', 'إرسال'], ['fac_recv', 'استلام'], ['fac_swap', 'تبديل'], ['fac_pay', 'دفع'], ['fac_debt', 'دين']];
export function facSheet(o) {
  o = o || {};
  const old = o.editId ? store.get('movements', o.editId) : null;
  const facs = M.factories();
  const st = {
    kind: old ? old.kind : (o.kind || 'fac_send'),
    factoryId: old ? old.factoryId : (o.factoryId || (facs.length === 1 ? facs[0].id : M.lastFactoryId())), newName: o.newName || '',
    rejected: 0, orderId: old ? (old.orderId || '') : null,
    n: old ? (old.kind === 'fac_send' ? old.empty : old.full) : (o.qty || 0),
    price: old ? old.unitPrice : (o.unitPrice || null), priceEdited: !!(old && old.unitPrice) || !!o.unitPrice,
    paid: old ? ((old.kind === 'fac_pay' || old.kind === 'fac_debt') ? old.amount : old.paid) : (o.paid != null ? o.paid : null),
    amount: old ? old.amount : (o.amount || null),
    note: old ? (old.note || '') : '', at: old ? old.at : (o.at || now()), atEdited: !!old,
  };
  initDims(st, old, 'fac', o);
  const ixx = M.ix();
  if (!st.n) st.n = st.kind === 'fac_send' ? Math.max(1, ixx.E) : (st.kind === 'fac_swap' ? Math.max(1, ixx.E) : Math.max(1, st.factoryId ? M.fstat(st.factoryId).AF : ixx.AF));
  const body =
    `<div class="field"><label>المعمل</label><div class="chips" data-facs>${facs.map((f) => `<button type="button" class="chip" data-fid="${f.id}">${esc(f.name)}</button>`).join('')}` +
    `<button type="button" class="chip" data-fnew>${icon('plus', 's')}معمل جديد</button></div>` +
    `<input class="input hidden" data-fname placeholder="اسم المعمل الجديد" autocomplete="off" value="${esc(st.newName)}" style="margin-top:8px"></div>` +
    `<div class="seg wrap4" data-fk>${FAC_MODES.map(([k, l]) => `<button type="button" data-k="${k}">${l}</button>`).join('')}</div>` +
    `<div data-dimbox style="margin-top:12px">${typeField(st)}${locField(st, 'السيارة أو المخزن')}</div>` +
    `<div data-count class="field" style="margin-top:12px"><label data-count-l>العدد</label>${stepper('n', st.n, { min: 1, max: 9999 })}${quickNums('n', [10, 20, 30, 40, 50], st.n)}</div>` +
    (old ? '' : `<div data-rejbox class="field hidden"><label>رفض المعمل منها (تالفة) — اختياري</label>${stepper('rej', 0, { min: 0, max: 999, small: true })}</div>`) +
    '<div data-ordbox class="field hidden"><label>ضمن طلبية</label><div class="chips wrap" data-ords></div></div>' +
    '<div data-pricebox class="field"><label>سعر التعبئة للقنينة</label>' +
    `<input class="input money" data-fprice data-money inputmode="numeric" autocomplete="off" value="${st.price || ''}" placeholder="سعر التعبئة"></div>` +
    '<div class="sum hidden" data-fsum></div>' +
    `<div class="field" data-paidbox><label data-paid-l>المدفوع الآن (اختياري)</label><input class="input money" data-fpaid data-money inputmode="numeric" autocomplete="off" value="${st.paid != null ? st.paid : ''}" placeholder="0"></div>` +
    '<div class="line" data-line></div>' + moreBlock(st);
  const foot = `<button class="btn primary block big" data-save>${icon('check')}${old ? 'حفظ التعديل' : 'تسجيل'}</button>`;
  return openSheet({
    title: old ? 'تعديل حركة معمل' : 'المعمل', body, foot, cls: 'mv-sheet',
    onOpen(el, sheet) {
      const refresh = () => {
        Array.prototype.forEach.call(el.querySelectorAll('[data-fid]'), (b) => b.classList.toggle('on', b.getAttribute('data-fid') === st.factoryId));
        q(el, '[data-fnew]').classList.toggle('on', !st.factoryId && st.newNameMode);
        show(q(el, '[data-fname]'), !st.factoryId && (st.newNameMode || !facs.length));
        Array.prototype.forEach.call(el.querySelectorAll('[data-fk] [data-k]'), (b) => b.classList.toggle('on', b.getAttribute('data-k') === st.kind));
        const isPay = st.kind === 'fac_pay' || st.kind === 'fac_debt';
        const withPrice = st.kind === 'fac_recv' || st.kind === 'fac_swap';
        show(q(el, '[data-count]'), !isPay);
        show(q(el, '[data-dimbox]'), !isPay);
        show(q(el, '[data-pricebox]'), withPrice);
        q(el, '[data-count-l]').textContent = st.kind === 'fac_send' ? 'عدد القشر المُرسل' : (st.kind === 'fac_swap' ? 'عدد القناني المبدّلة' : 'عدد الممتلئة المستلمة');
        q(el, '[data-paid-l]').textContent = st.kind === 'fac_debt' ? 'مبلغ الدين للمعمل علينا' : (isPay ? 'المبلغ المدفوع للمعمل' : 'المدفوع الآن (اختياري)');
        show(q(el, '[data-rejbox]'), st.kind === 'fac_recv');
        // الطلبيات المفتوحة لهذا المعمل (11.3): الأقدم تُقترح افتراضيًا
        const ords = withPrice && st.factoryId ? M.openOrders(st.factoryId) : [];
        if (old && old.orderId && ords.every((x) => x.id !== old.orderId) && store.get('orders', old.orderId)) ords.push(store.get('orders', old.orderId));
        if (st.orderId === null) st.orderId = ords.length ? ords[0].id : '';
        if (st.orderId && ords.every((x) => x.id !== st.orderId)) st.orderId = ords.length ? ords[0].id : '';
        show(q(el, '[data-ordbox]'), ords.length > 0);
        q(el, '[data-ords]').innerHTML = ords.map((od) => {
          const os = M.orderState(od);
          return `<button type="button" class="chip${st.orderId === od.id ? ' on' : ''}" data-ord="${od.id}">${fmtNum(od.qty)}${od.dueDate ? ' · ' + esc(fmtDay(od.dueDate, false)) : ''} · بقي ${fmtNum(os.left)}</button>`;
        }).join('') + `<button type="button" class="chip${!st.orderId ? ' on' : ''}" data-ord="">بلا طلبية</button>`;
        show(q(el, '[data-paidbox]'), st.kind !== 'fac_send');
        if (withPrice && !st.priceEdited) {
          st.price = M.costNow(st.at, st.factoryId, st.typeId);
          const pi = q(el, '[data-fprice]');
          if (pi && document.activeElement !== pi) { pi.value = st.price || ''; hydrateMoney(q(el, '[data-pricebox]')); }
        }
        const total = withPrice && st.price ? st.n * st.price : 0;
        const fs = q(el, '[data-fsum]');
        show(fs, withPrice && total > 0);
        fs.innerHTML = total ? `<div class="sum-row"><span>${fmtNum(st.n)} × ${fmtNum(st.price)}</span><span class="faint">قيمة التعبئة</span></div><div class="sum-total">${fmtNum(total)} <small>د.ع</small></div><div class="money-words">${esc(amountWords(total))}</div>` : '';
        const f = st.factoryId ? M.fstat(st.factoryId) : { FB: 0, AF: 0 };
        let FB = f.FB, AF = f.AF;
        if (old && old.factoryId === st.factoryId) { const x = M.moveEffect(old); FB -= x.FB; AF -= x.AF; }
        const ixx2 = M.ix();
        let line = '';
        const myE = (M.useWh() || M.multi()) ? availOf(st).E : ixx2.E;
        if (st.kind === 'fac_send') line = `القشر ${M.useWh() ? 'في ' + M.LOC_NAME[st.loc] : 'في يدي'} ${fmtNum(myE)} · عند المعمل بعدها <b>${fmtNum(AF + st.n)}</b>`;
        else if (st.kind === 'fac_recv') line = `عند المعمل ${fmtNum(AF)} قشرة` + (st.n > AF ? ` <span class="t-amber">(تستلم أكثر مما أرسلت)</span>` : '') + ` · علينا للمعمل بعدها <b>${fmtNum(FB + total - (st.paid || 0))}</b>`;
        else if (st.kind === 'fac_swap') line = `القشر ${M.useWh() ? 'في ' + M.LOC_NAME[st.loc] : 'في يدي'} ${fmtNum(myE)} · علينا للمعمل بعدها <b>${fmtNum(FB + total - (st.paid || 0))}</b>`;
        else if (st.kind === 'fac_debt') line = `علينا للمعمل الآن ${fmtNum(FB)} ← بعد الدين <b>${fmtNum(FB + (st.paid || 0))}</b>`;
        else line = `علينا للمعمل الآن ${fmtNum(FB)} ← بعد الدفع <b>${fmtNum(FB - (st.paid || 0))}</b>`;
        q(el, '[data-line]').innerHTML = (st.factoryId || st.newName) ? line : '';
        st.total = total;
      };
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-fid],[data-fnew],[data-k],[data-ord],[data-save]');
        if (!t) return;
        if (t.hasAttribute('data-ord')) { st.orderId = t.getAttribute('data-ord'); refresh(); return; }
        if (t.hasAttribute('data-fid')) { st.factoryId = t.getAttribute('data-fid'); st.newNameMode = false; st.orderId = null; refresh(); }
        else if (t.hasAttribute('data-fnew')) { st.factoryId = null; st.newNameMode = true; refresh(); q(el, '[data-fname]').focus(); }
        else if (t.hasAttribute('data-k')) { st.kind = t.getAttribute('data-k'); refresh(); }
        else save();
      });
      el.addEventListener('input', (e) => {
        const t = e.target;
        if (t.name === 'n') st.n = +t.value;
        else if (t.name === 'rej') st.rejected = +t.value;
        else if (t.hasAttribute('data-fprice')) { st.price = moneyVal(t); st.priceEdited = true; }
        else if (t.hasAttribute('data-fpaid')) st.paid = moneyVal(t);
        else if (t.hasAttribute('data-fname')) { st.newName = t.value.trim(); }
        else return;
        if (!t.hasAttribute('data-fname')) refresh();
      });
      bindMore(el, st);
      bindDims(el, st, () => refresh());
      refresh();
      hydrateMoney(el);
      async function save() {
        if (!st.factoryId && !st.newName) return fail('اختر المعمل أو اكتب اسمه');
        const mv = { kind: st.kind, at: st.at, factoryId: st.factoryId, note: st.note.trim(), source: o.source || 'form', cmdText: o.cmdText };
        if (st.kind !== 'fac_pay' && st.kind !== 'fac_debt') Object.assign(mv, dimsOf(st));
        if (st.kind === 'fac_send') mv.empty = st.n;
        else if (st.kind === 'fac_pay' || st.kind === 'fac_debt') { if (!st.paid) return fail('المبلغ غير صحيح'); mv.amount = st.paid; }
        else {
          if (!st.price) return fail('اكتب سعر التعبئة');
          mv.full = st.n; mv.unitPrice = st.price; mv.amount = st.n * st.price; mv.paid = st.paid || 0;
          if (st.kind === 'fac_swap') mv.empty = st.n;
          mv.orderId = st.orderId || null;
        }
        const also = !old && st.kind === 'fac_recv' && st.rejected > 0 ? [{ kind: 'damage', empty: st.rejected, fromAF: true, note: 'رفضها المعمل' }] : [];
        try {
          const r = old ? await M.updateMove(old.id, mv) : await M.record(mv, { newFactory: !st.factoryId ? { name: st.newName } : null, also });
          sheet.close('done');
          done(r, mv, !!old);
        } catch (err) { fail('تعذّر الحفظ: ' + err.message); }
      }
    },
  });
}

/* ---------------- مصروف ---------------- */
export const EXP_CATS = [['بنزين', 'fuel'], ['تصليح', 'tool'], ['أكل', 'expense'], ['رصيد هاتف', 'phone'], ['رواتب', 'users'], ['أخرى', 'dots-v']];
export function expenseSheet(o) {
  o = o || {};
  const old = o.editId ? store.get('movements', o.editId) : null;
  const st = { amount: old ? old.amount : (o.amount || null), category: old ? (old.category || '') : (o.category || ''), note: old ? (old.note || '') : (o.note || ''), at: old ? old.at : (o.at || now()), atEdited: !!old };
  if (!st.category && st.note) { const c = EXP_CATS.find((x) => st.note.indexOf(x[0]) >= 0); if (c) { st.category = c[0]; } }
  const body =
    '<div class="field"><label>المبلغ</label>' +
    `<input class="input money big-in" data-amount data-money inputmode="numeric" placeholder="0" autocomplete="off" value="${st.amount || ''}"></div>` +
    `<div class="field"><label>الفئة</label><div class="cats" data-cats>${EXP_CATS.map(([l, ic]) => `<button type="button" class="cat" data-cat="${l}">${icon(ic)}${l}</button>`).join('')}</div></div>` +
    moreBlock(st, 'تفاصيل المصروف');
  const foot = `<button class="btn primary block big" data-save>${icon('check')}${old ? 'حفظ التعديل' : 'تسجيل'}</button>`;
  return openSheet({
    title: old ? 'تعديل المصروف' : 'مصروف', body, foot, cls: 'mv-sheet',
    onOpen(el, sheet) {
      const refresh = () => Array.prototype.forEach.call(el.querySelectorAll('[data-cat]'), (b) => b.classList.toggle('on', b.getAttribute('data-cat') === st.category));
      el.addEventListener('input', (e) => { if (e.target.hasAttribute('data-amount')) st.amount = moneyVal(e.target); });
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-cat],[data-save]');
        if (!t) return;
        if (t.hasAttribute('data-cat')) { st.category = t.getAttribute('data-cat'); refresh(); haptic('light'); } else save();
      });
      bindMore(el, st);
      refresh();
      hydrateMoney(el);
      if (!st.amount) setTimeout(() => q(el, '[data-amount]').focus(), 120);
      async function save() {
        if (!st.amount || st.amount <= 0) return fail('المبلغ غير صحيح');
        const note = st.note.trim() || st.category;
        const mv = { kind: 'expense', at: st.at, amount: st.amount, category: st.category, note, source: o.source || 'form', cmdText: o.cmdText };
        try {
          const r = old ? await M.updateMove(old.id, mv) : await M.record(mv);
          sheet.close('done');
          done(r, mv, !!old);
        } catch (err) { fail('تعذّر الحفظ: ' + err.message); }
      }
    },
  });
}

/* ---------------- المخزون: شراء / تلف / جرد فعلي ---------------- */
const ADJ_WHY = ['تالفة', 'مفقودة', 'خطأ تسجيل', 'سرقة', 'أخرى'];
export function stockSheet(o) {
  o = o || {};
  const old = o.editId ? store.get('movements', o.editId) : null;
  const ixx = M.ix();
  const st = {
    kind: old ? old.kind : (o.kind || 'purchase'),
    n: old ? (old.full || 0) + (old.empty || 0) : (o.qty || 1),
    target: old ? (old.empty ? 'empty' : 'full') : (o.target || 'empty'),
    price: old ? old.unitPrice : (o.unitPrice || null), paid: old ? old.paid : null,
    aF: ixx.F, aE: ixx.E,
    note: old ? (old.note || '') : (o.note || ''), at: old ? old.at : (o.at || now()), atEdited: !!old,
  };
  initDims(st, old, 'stock', o);
  // المحسوب للجرد: حسب النوع والموقع المختارين (أو الكل)
  let base = availOf(st);
  st.aF = base.F; st.aE = base.E;
  const body =
    '<div class="seg" data-sk style="margin-bottom:12px"><button type="button" data-k="purchase">شراء قناني</button><button type="button" data-k="damage">تلف/فقد</button><button type="button" data-k="adjust">جرد فعلي</button></div>' +
    typeField(st) + locField(st, 'أين') +
    `<div data-pd><div class="field"><label>العدد</label>${stepper('n', st.n, { min: 1, max: 9999 })}</div>` +
    '<div class="seg" data-tg style="margin-bottom:12px"><button type="button" data-t="empty">فارغة (قشر)</button><button type="button" data-t="full">ممتلئة</button></div></div>' +
    `<div data-pp class="field"><label>سعر القنينة الواحدة</label><input class="input money" data-sprice data-money inputmode="numeric" autocomplete="off" value="${st.price || ''}" placeholder="0"><div class="line" data-ptotal></div>` +
    `<label class="lbl" style="margin-top:10px">المدفوع (فارغ = كامل المبلغ)</label><input class="input money" data-spaid data-money inputmode="numeric" autocomplete="off" value="${st.paid != null ? st.paid : ''}" placeholder="كامل المبلغ"></div>` +
    `<div data-adj><p class="faint" style="margin-bottom:10px">عُدّ القناني الموجودة فعلًا واكتبها. الفرق يُسجَّل حركة تسوية بسببها.</p>` +
    `<div class="field"><label>الممتلئ الفعلي (المحسوب <span data-bF>${fmtNum(base.F)}</span>)</label>${stepper('aF', base.F, { min: 0, max: 99999, small: true })}</div>` +
    `<div class="field"><label>القشر الفعلي (المحسوب <span data-bE>${fmtNum(base.E)}</span>)</label>${stepper('aE', base.E, { min: 0, max: 99999, small: true })}</div><div class="line" data-adiff></div>` +
    `<div class="field hidden" data-why style="margin-top:10px"><label>سبب الفرق</label><div class="chips wrap">${ADJ_WHY.map((w) => `<button type="button" class="chip" data-why-v="${w}">${w}</button>`).join('')}</div></div></div>` +
    moreBlock(st, 'السبب');
  const foot = `<button class="btn primary block big" data-save>${icon('check')}${old ? 'حفظ التعديل' : 'تسجيل'}</button>`;
  return openSheet({
    title: old ? 'تعديل حركة مخزون' : 'المخزون', body, foot, cls: 'mv-sheet',
    onOpen(el, sheet) {
      const refresh = () => {
        Array.prototype.forEach.call(el.querySelectorAll('[data-sk] [data-k]'), (b) => b.classList.toggle('on', b.getAttribute('data-k') === st.kind));
        Array.prototype.forEach.call(el.querySelectorAll('[data-t]'), (b) => b.classList.toggle('on', b.getAttribute('data-t') === st.target));
        show(q(el, '[data-pd]'), st.kind !== 'adjust');
        show(q(el, '[data-pp]'), st.kind === 'purchase');
        show(q(el, '[data-adj]'), st.kind === 'adjust');
        const total = st.price ? st.price * st.n : 0;
        q(el, '[data-ptotal]').innerHTML = total ? `المجموع <b>${fmtMoney(total)}</b> — ${esc(amountWords(total))}` : '';
        const dF = st.aF - base.F, dE = st.aE - base.E;
        q(el, '[data-adiff]').innerHTML = (dF || dE)
          ? `الفرق: الممتلئ <b>${dF > 0 ? '+' : ''}${dF}</b> · القشر <b>${dE > 0 ? '+' : ''}${dE}</b>` : '<span class="t-green">مطابق للمحسوب ✓</span>';
        show(q(el, '[data-why]'), !!(dF || dE));
        Array.prototype.forEach.call(el.querySelectorAll('[data-why-v]'), (b) => b.classList.toggle('on', b.getAttribute('data-why-v') === st.why));
      };
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-k],[data-t],[data-why-v],[data-save]');
        if (!t) return;
        if (t.hasAttribute('data-why-v')) st.why = t.getAttribute('data-why-v');
        else if (t.hasAttribute('data-k')) st.kind = t.getAttribute('data-k');
        else if (t.hasAttribute('data-t')) st.target = t.getAttribute('data-t');
        else return save();
        refresh();
      });
      el.addEventListener('input', (e) => {
        const t = e.target;
        if (t.name === 'n') st.n = +t.value;
        else if (t.name === 'aF') st.aF = +t.value;
        else if (t.name === 'aE') st.aE = +t.value;
        else if (t.hasAttribute('data-sprice')) st.price = moneyVal(t);
        else if (t.hasAttribute('data-spaid')) st.paid = moneyVal(t);
        else return;
        refresh();
      });
      bindMore(el, st);
      bindDims(el, st, () => {
        base = availOf(st);
        st.aF = base.F; st.aE = base.E;
        const sps = el.querySelectorAll('[data-adj] [data-stepper]');
        if (sps[0]) stepperSet(sps[0], base.F);
        if (sps[1]) stepperSet(sps[1], base.E);
        q(el, '[data-bF]').textContent = fmtNum(base.F);
        q(el, '[data-bE]').textContent = fmtNum(base.E);
        refresh();
      });
      refresh();
      hydrateMoney(el);
      async function save() {
        const mv = Object.assign({ kind: st.kind, at: st.at, note: st.note.trim(), source: o.source || 'form', cmdText: o.cmdText }, dimsOf(st));
        if (st.kind === 'adjust') {
          mv.full = st.aF - base.F; mv.empty = st.aE - base.E;
          if (!old) await store.setSettings({ lastCountAt: now() });
          if (!mv.full && !mv.empty) {
            if (old) return fail('لا يوجد فرق لتسجيله');
            sheet.close('done');
            sfx.play('success'); haptic('success');
            toast('الجرد مطابق ✓ — حُفظ تاريخ الجرد', { kind: 'ok' });
            return;
          }
          if (st.why) mv.note = st.why + (mv.note && mv.note !== st.why ? ' — ' + mv.note : '');
        } else {
          mv.full = st.target === 'full' ? st.n : 0;
          mv.empty = st.target === 'empty' ? st.n : 0;
          if (st.kind === 'purchase') {
            mv.unitPrice = st.price || 0; mv.amount = (st.price || 0) * st.n;
            mv.paid = st.paid != null ? st.paid : mv.amount;
          }
        }
        try {
          const r = old ? await M.updateMove(old.id, mv) : await M.record(mv);
          sheet.close('done');
          done(r, mv, !!old);
        } catch (err) { fail('تعذّر الحفظ: ' + err.message); }
      }
    },
  });
}

/* ---------------- تفاصيل حركة + تعديل + حذف ---------------- */
export function editMove(m) {
  const o = { editId: m.id };
  if (m.kind === 'sale' || m.kind === 'sale_noempty') return saleSheet(o);
  if (m.kind === 'payment' || m.kind === 'debt' || m.kind === 'credit' || m.kind === 'refund') return moneySheet(o);
  if (m.kind === 'empty_return' || m.kind === 'empty_lend') return emptySheet(o);
  if (/^fac_/.test(m.kind)) return facSheet(o);
  if (m.kind === 'expense') return expenseSheet(o);
  if (m.kind === 'purchase' || m.kind === 'damage' || m.kind === 'adjust') return stockSheet(o);
  if (m.kind === 'transfer') return transferSheet(o);
  toast('لا يمكن تعديل هذا النوع هنا بعد', { icon: 'info' });
  return null;
}

export async function deleteMove(m, after) {
  const ok = await confirmBox({ title: 'حذف الحركة؟', text: 'يمكنك التراجع خلال 6 ثوانٍ، أو استرجاعها لاحقًا من سلة المحذوفات.', ok: 'حذف', danger: true });
  if (!ok) return false;
  let r;
  try { r = await M.removeMove(m.id); } catch (e) { fail(e.message); return false; }
  sfx.play('undo');
  haptic('medium');
  toast('حُذفت الحركة', { undo: () => store.undo(r.undo) });
  if (after) after();
  return true;
}

export function detailSheet(id) {
  const m = store.get('movements', id);
  if (!m) return null;
  const k = kindOf(m.kind);
  const who = M.whoOf(m);
  const rows = [];
  const row = (l, v) => rows.push(`<div class="kv"><span>${esc(l)}</span><b>${v}</b></div>`);
  if (m.customerId) row('الزبون', `<button type="button" class="link" data-href="#/customer/${m.customerId}">${esc(who)}</button>`);
  if (m.factoryId) row('المعمل', esc(who));
  row('الوقت', esc(fmtDate(m.at, true) + ' · ' + fmtTime(m.at) + ' · ' + relDays(m.at)));
  if (m.kind === 'sale' || m.kind === 'sale_noempty') {
    row('العدد', esc(bottles(m.full)));
    if (m.kind === 'sale') row('القشر المستلم', esc(fmtNum(m.empty || 0)) + (m.empty < m.full ? ` <span class="t-amber">(${m.full - m.empty} أمانة)</span>` : ''));
    row('سعر القنينة', fmtMoney(m.unitPrice || 0));
    row('المجموع', fmtMoney((m.amount || 0) - (m.discount || 0)));
    row('المدفوع', fmtMoney(m.paid || 0));
    const rest = (m.amount || 0) - (m.discount || 0) - (m.paid || 0);
    if (rest > 0) row('الباقي دين', `<span class="t-red">${fmtMoney(rest)}</span>`);
    if (m.unitCost != null) row('تكلفة التعبئة', fmtMoney(m.unitCost) + ' للقنينة');
  } else if (m.amount) row('المبلغ', fmtMoney(m.amount) + `<div class="money-words">${esc(amountWords(m.amount))}</div>`);
  if (m.kind === 'empty_return' || m.kind === 'empty_lend' || m.kind === 'fac_send') row('القشر', esc(fmtNum(m.empty)));
  if (m.kind === 'fac_recv' || m.kind === 'fac_swap') { row('العدد', esc(fmtNum(m.full))); row('المدفوع', fmtMoney(m.paid || 0)); }
  if (m.kind === 'credit') row('النوع', m.cashless ? 'قيد فقط' : 'استُلم نقدًا');
  if (M.multi() && (m.full || m.empty) && m.typeId) row('نوع القنينة', esc(M.typeName(m.typeId)));
  if (M.useWh() && (m.full || m.empty)) row(m.kind === 'transfer' ? 'من ← إلى' : 'الموقع', esc(m.kind === 'transfer' ? M.LOC_NAME[m.from === 'wh' ? 'wh' : 'car'] + ' ← ' + M.LOC_NAME[m.from === 'wh' ? 'car' : 'wh'] : M.LOC_NAME[m.loc === 'wh' ? 'wh' : 'car']));
  if (m.opening) row('رصيد افتتاحي', 'نعم (لا يمس المخزون والنقد)');
  if (m.note) row('ملاحظة', esc(m.note));
  if (m.cmdText) row('سُجّلت من «سجّل»', `«${esc(m.cmdText)}»`);
  const aft = M.ix().after[m.id];
  if (aft && m.customerId && !m.deleted) row('رصيده بعد الحركة', `${aft.B < 0 ? 'له ' : 'عليه '}${fmtMoney(Math.abs(aft.B))} · أمانة ${fmtNum(Math.max(0,aft.H))}`);
  const body = `<div class="dt-head"><span class="ri ${k.c}">${icon(k.icon)}</span><div><b>${esc(k.label)}</b><span>${esc(describe(m, who))}</span></div></div>` +
    (m.deleted ? `<div class="note warn">${icon('trash')}<span>هذه الحركة محذوفة</span></div>` : '') +
    `<div class="kvs">${rows.join('')}</div>`;
  const foot = m.deleted
    ? `<button class="btn primary block big" data-restore>${icon('restore')}استرجاع</button>`
    : (m.customerId && RECEIPT_KINDS.indexOf(m.kind) >= 0 && !m.opening
      ? `<div class="btn-row" style="margin-bottom:8px"><button class="btn big" data-rcpt>${icon('receipt')}الوصل</button><button class="btn big" data-print>${icon('printer')}طباعة</button></div>` : '') +
      `<button class="btn block" style="margin-bottom:8px" data-share-description>${icon('share')}مشاركة الوصف</button>` +
      `<div class="btn-row"><button class="btn big" data-edit>${icon('edit')}تعديل</button><button class="btn big danger-t" data-del>${icon('trash')}حذف</button></div>`;
  return openSheet({
    title: 'تفاصيل الحركة', body, foot,
    onOpen(el, sheet) {
      el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-href]')) { sheet.close('nav'); return; }
        const t = e.target.closest('[data-edit],[data-del],[data-restore],[data-rcpt],[data-print],[data-share-description]');
        if (!t) return;
        if (t.hasAttribute('data-share-description')) { try { await SH.shareText(moveDescription(m)); } catch(e) { fail(e.message); } }
        else if (t.hasAttribute('data-rcpt')) { sheet.close('receipt'); receiptSheet(m.id); }
        else if (t.hasAttribute('data-print')) { t.disabled = true; await printMove(m.id); t.disabled = false; }
        else if (t.hasAttribute('data-edit')) { sheet.close('edit'); editMove(m); }
        else if (t.hasAttribute('data-del')) { await deleteMove(m, () => sheet.close('deleted')); }
        else {
          const r = await store.restore('movements', m.id, { log: { text: 'استرجاع: ' + describe(m, who), kind: m.kind } });
          sheet.close('restored');
          fxFor(m.kind);
          toast('استُرجعت الحركة', { kind: 'ok', undo: () => store.undo(r.undo) });
        }
      });
    },
  });
}

/* ---------------- ملخص اليوم ---------------- */
export function todaySheet() {
  const t = M.ix().today;
  const r = (l, v, c) => `<div class="kv"><span>${esc(l)}</span><b class="${c || ''}">${v}</b></div>`;
  const body = '<div class="kvs">' +
    r('بيع', esc(bottles(t.sold))) + r('مبلغ المبيعات', fmtMoney(t.sales)) + r('النقد المستلم (بيع + تسديدات)', fmtMoney(t.cashIn), 't-green') +
    r('التسديدات', fmtMoney(t.payments)) + r('دين جديد', fmtMoney(t.newDebt), 't-red') + r('قشر مستلم', esc(fmtNum(t.emptiesIn))) +
    r('أمانات جديدة', esc(fmtNum(t.newHeld))) + r('المصروفات', fmtMoney(t.expenses)) + r('دفعات المعامل', fmtMoney(t.facPaid)) +
    r('الربح التقريبي', fmtMoney(t.profit), t.profit >= 0 ? 't-green' : 't-red') + '</div>' +
    (t.costMissing ? `<div class="note info" style="margin-top:12px">${icon('info')}<span>${t.costMissing} بيع بلا سعر تعبئة — الربح لها محسوب على كامل السعر. أضف سعر التعبئة من «الأسعار».</span></div>` : '') +
    `<p class="faint" style="margin-top:12px;font-size:.85rem">التقارير الكاملة (أسبوع/شهر/أرباح) تأتي في المرحلة القادمة.</p>`;
  return openSheet({ title: 'اليوم — ' + fmtDate(now(), true), body });
}

/* ---------------- فحص الأرقام ---------------- */
export function checkSheet() {
  const x = M.ix();
  const items = x.issues.length
    ? x.issues.map((i) => `<div class="note warn">${icon('alert')}<span>${esc(i.text)}</span></div>`).join('')
    : `<div class="note ok">${icon('check-circle')}<span>كل الأرقام سليمة: لا أرصدة سالبة، ومجموع القناني (${fmtNum(x.owned)}) مطابق.</span></div>`;
  return openSheet({
    title: 'فحص الأرقام',
    body: items + `<div class="kvs" style="margin-top:12px"><div class="kv"><span>كل القناني (ممتلئ + قشر + عند المعامل + أمانة)</span><b>${fmtNum(x.owned)}</b></div>` +
      `<div class="kv"><span>المتوقّع من الافتتاحي والشراء والتلف والجرد</span><b>${fmtNum(x.expectedOwned)}</b></div></div>`,
  });
}

/* ---------------- حدود التنبيه ---------------- */
export function alertsSheet() {
  const s = store.getSettings();
  return openSheet({
    title: 'حدود التنبيه',
    body: `<div class="field"><label>نبّهني إذا قلّ الممتلئ عن</label>${stepper('lowFullAlert', s.lowFullAlert, { min: 0, max: 500, small: true })}</div>` +
      `<div class="field"><label>نبّهني إذا تجمّع القشر أكثر من</label>${stepper('emptyPileAlert', s.emptyPileAlert, { min: 0, max: 2000, small: true })}</div>` +
      `<div class="field"><label>الدين متأخر بعد (يوم)</label>${stepper('debtAgeAlertDays', s.debtAgeAlertDays, { min: 1, max: 365, small: true })}</div>`,
    foot: `<button class="btn primary block big" data-save>${icon('check')}حفظ</button>`,
    onOpen(el, sheet) {
      q(el, '[data-save]').addEventListener('click', async () => {
        const v = (n) => +q(el, `input[name=${n}]`).value;
        await store.setSettings({ lowFullAlert: v('lowFullAlert'), emptyPileAlert: v('emptyPileAlert'), debtAgeAlertDays: v('debtAgeAlertDays') });
        sheet.close('done');
        sfx.play('success');
        toast('حُفظت الحدود', { kind: 'ok' });
      });
    },
  });
}

export { KIND, DAY_FORMS };
