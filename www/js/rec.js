// شيت «سجّل» (القسم 9.1): حقل نص + معاينة حيّة مع كل حرف + شرائح الاختيار + تأكيد بضغطة (لا تسجيل بلا تأكيد).
// بعد التأكيد يُفرَّغ الحقل لأمر آخر. سجل آخر 20 أمرًا (سهم للأعلى أو شرائح «آخر الأوامر»).
import { icon, toast, openSheet, confirmBox } from './ui.js';
import * as V from './voice.js';
import { esc, fmtNum, fmtMoney, normAr, now, toLatin } from './util.js';
import { haptic, sfx, fxFor } from './fx.js';
import * as store from './store.js';
import * as M from './model.js';
import { parse } from './parser.js';
import { kindOf, bottles, empties as emptiesW, toastText } from './kinds.js';
import { saleSheet, moneySheet, emptySheet, facSheet, expenseSheet, stockSheet, balanceText } from './sheets.js';

const HIST_KEY = 'gas.rec.history';
const EXAMPLES = ['أحمد أخذ 3 قناني ودفع 20', 'علي رجع قشرتين', 'سدد كريم ربع مليون', 'بنزين 15'];

function history() {
  try { const a = JSON.parse(localStorage.getItem(HIST_KEY) || '[]'); return Array.isArray(a) ? a : []; } catch (e) { return []; }
}
function pushHistory(t) {
  const a = history().filter((x) => x !== t);
  a.unshift(t);
  try { localStorage.setItem(HIST_KEY, JSON.stringify(a.slice(0, 20))); } catch (e) { /* ممتلئ */ }
}

const MISSING_TXT = { customer: 'اختر الزبون', qty: 'كم العدد؟', amount: 'كم المبلغ؟', factory: 'اختر المعمل', price: 'لا يوجد سعر — اضغط للتعديل' };

/**
 * يحوّل نتيجة المحلّل + اختيارات المستخدم إلى حركة جاهزة للتسجيل، مع أسطر المعاينة.
 * ترجع { kind, mv, opts, lines[], missing[], cust, who, sheet }
 */
// الاسم الجديد بإملاء المستخدم الأصلي (المحلّل يعيده مطبَّعًا: «أحمد» ← «احمد»)
export function origWords(text, norm) {
  const words = toLatin(String(text || '')).split(/\s+/).filter(Boolean);
  const toks = String(norm || '').split(' ').filter(Boolean);
  if (!toks.length) return norm;
  const nw = words.map((w) => normAr(w));
  for (let i = 0; i + toks.length <= words.length; i++) {
    const out = [];
    for (let j = 0; j < toks.length; j++) {
      const w = words[i + j], n = nw[i + j], t = toks[j];
      if (n === t && w.length === n.length) out.push(w);
      else if (n === t) out.push(t);
      else if (n.length > t.length && n.slice(-t.length) === t && w.length === n.length) out.push(w.slice(w.length - t.length));
      else break;
    }
    if (out.length === toks.length) return out.join(' ');
  }
  return norm;
}

export function plan(r, st) {
  const out = { lines: [], missing: [], opts: {} };
  let intent = st.option || r.intent;
  if (intent === 'ambiguous') { out.kind = 'ambiguous'; return out; }
  out.kind = intent;
  const at = r.at || now();
  // الزبون: اختيار المستخدم يغلب
  const needCust = /^(sale|sale_noempty|empty_return|empty_lend|payment|debt|credit|refund)$/.test(intent);
  let custId = null, newName = '';
  if (st.pick) { if (st.pick.id) custId = st.pick.id; else newName = st.pick.name; }
  else if (r.customer && r.customer.id) custId = r.customer.id;
  // اسم غير معروف: الافتراض «زبون جديد» (مع شرائح الأسماء القريبة للتبديل)
  else if (needCust && r.customer && r.customer.isNew && r.customer.name) newName = r.customer.name;
  const cust = custId ? M.cust(custId) : null;
  out.custId = custId; out.newName = newName;
  out.who = cust ? cust.name : newName;
  if (needCust && !custId && !newName) out.missing.push('customer');
  if (newName) out.opts.newCustomer = { name: newName };
  const B0 = custId ? M.cstat(custId).B : 0;
  const H0 = custId ? M.cstat(custId).H : 0;
  const mv = { kind: intent, at, source: 'command' };
  if (custId) mv.customerId = custId;
  // نوع القنينة: من الجملة («صناعية») أو الافتراضي
  const tid = r.typeId || M.typeId();
  const tName = M.multi() ? ` <span class="chip xs">${esc(M.typeName(tid, true))}</span>` : '';
  if (!/^(payment|debt|credit|refund|expense|fac_pay|fac_debt)$/.test(intent)) mv.typeId = tid;
  out.mv = mv;
  switch (intent) {
    case 'sale': case 'sale_noempty': {
      const qty = st.option === 'sale_noempty' ? (r.qty || 1) : r.qty;
      if (!qty) { out.missing.push('qty'); break; }
      const noE = intent === 'sale_noempty';
      const pr = M.priceNow(cust, at, noE, tid);
      const unit = r.unitPrice || pr.price;
      const total = r.amount || (unit ? unit * qty : 0);
      if (!total) out.missing.push('price');
      const e = noE ? 0 : (r.empties != null ? r.empties : qty);
      const mode = st.payMode || r.payMode || 'full';
      const credit = B0 < 0 ? -B0 : 0;
      let paid = mode === 'debt' ? 0 : (mode === 'partial' ? Math.min(r.paid || 0, total || r.paid || 0) : Math.max(0, total - credit));
      if (mode === 'partial' && r.paid > total && total) paid = r.paid;
      Object.assign(mv, { full: qty, empty: e, unitPrice: unit || 0, amount: total, paid });
      const cost = M.costNow(at, null, tid);
      if (cost != null) mv.unitCost = cost;
      out.lines.push(`${esc(bottles(qty))}${tName}${unit ? ` × ${fmtNum(unit)}` : ''} = <b>${total ? fmtMoney(total) : '؟'}</b>`);
      const held = qty - e;
      out.lines.push((noE ? '<span class="t-amber">بلا قشر — أمانة ' + qty + '</span>' : `قشر مستلم: ${fmtNum(e)}${held > 0 ? ` <span class="t-amber">(${held} أمانة)</span>` : (held < 0 ? ` <span class="t-blue">(يرجّع ${-held} أمانة)</span>` : '')}`) +
        ` · الدفع: <button type="button" class="chip xs on" data-paymode>${mode === 'debt' ? 'دين كامل' : (mode === 'partial' ? 'دفع ' + fmtNum(paid) : 'دفع كامل')} ⇄</button>`);
      if (r.thousands && mode === 'partial') out.lines.push(`<span class="faint">«${r.thousands.join('، ')}» تعني بالآلاف</span>`);
      if (credit && mode === 'full') out.lines.push(`<span class="t-blue">يُخصم من رصيده ${fmtNum(Math.min(credit, total))}</span>`);
      if (custId || newName) out.lines.push(`دينه بعد الحركة: <b class="${B0 + total - paid > 0 ? 't-red' : ''}">${fmtNum(B0 + total - paid)}</b>`);
      if (!custId && !newName) { if (mode !== 'full') out.missing.push('customer'); else { out.opts.walkIn = true; out.missing = out.missing.filter((x) => x !== 'customer'); out.walkInDefault = true; } }
      break;
    }
    case 'empty_return': case 'empty_lend': {
      const n = st.option ? (r.qty || r.empties || 1) : (r.empties || 1);
      mv.empty = n;
      const after = intent === 'empty_return' ? H0 - n : H0 + n;
      out.lines.push(`${esc(emptiesW(n))}${tName} · أمانته بعدها <b>${fmtNum(after)}</b>`);
      break;
    }
    case 'payment': case 'debt': case 'credit': case 'refund': {
      let a = r.amount;
      if (!a && r.amountFrom && B0 > 0) a = Math.round(B0 * (r.amountFrom === 'all' ? 1 : 0.5));
      if (!a) { out.missing.push('amount'); break; }
      mv.amount = a;
      if (intent === 'credit') mv.cashless = true;
      out.lines.push(`<b>${fmtMoney(a)}</b>` + (r.thousands ? ` <span class="faint">(«${r.thousands.join('، ')}» = ${fmtNum(a)} بقاعدة الآلاف)</span>` : ''));
      const dB = { payment: -a, debt: a, credit: -a, refund: a }[intent];
      if (custId || newName) out.lines.push(`رصيده بعد الحركة: ${balanceText(B0 + dB)}`);
      break;
    }
    case 'fac_send': case 'fac_recv': case 'fac_swap': case 'fac_pay': case 'fac_debt': {
      const f = r.factory && r.factory.id ? r.factory : null;
      if (st.facPick) mv.factoryId = st.facPick;
      else if (f) mv.factoryId = f.id;
      else {
        const fs = M.factories();
        if (fs.length === 1 && !(r.factory && r.factory.name)) mv.factoryId = fs[0].id;
        else if (r.factory && r.factory.name && !r.factory.candidates) out.opts.newFactory = { name: r.factory.name };
        else out.missing.push('factory');
      }
      out.who = mv.factoryId ? M.facName(mv.factoryId) : (out.opts.newFactory ? out.opts.newFactory.name : '');
      if (intent === 'fac_send') { if (!r.empties) out.missing.push('qty'); mv.empty = r.empties; out.lines.push(esc(emptiesW(r.empties || 0))); }
      else if (intent === 'fac_pay' || intent === 'fac_debt') { if (!r.amount) out.missing.push('amount'); mv.amount = r.amount; out.lines.push(`<b>${fmtMoney(r.amount || 0)}</b>`); }
      else {
        if (!r.qty) { out.missing.push('qty'); break; }
        const unit = r.unitPrice || M.costNow(at, mv.factoryId, tid);
        if (!unit) out.missing.push('price');
        Object.assign(mv, { full: r.qty, unitPrice: unit || 0, amount: (unit || 0) * r.qty, paid: r.paid || 0 });
        if (intent === 'fac_swap') mv.empty = r.qty;
        out.lines.push(`${esc(bottles(r.qty))}${tName}${unit ? ` × ${fmtNum(unit)} = <b>${fmtMoney(unit * r.qty)}</b>` : ''}${r.paid ? ` · دفعت ${fmtNum(r.paid)}` : ''}`);
      }
      break;
    }
    case 'expense':
      if (!r.amount) { out.missing.push('amount'); break; }
      Object.assign(mv, { amount: r.amount, note: r.note || '', category: r.note || '' });
      out.lines.push(`<b>${fmtMoney(r.amount)}</b>${r.note ? ' — ' + esc(r.note) : ''}`);
      break;
    case 'purchase':
      if (!r.qty) { out.missing.push('qty'); break; }
      Object.assign(mv, { full: r.target === 'full' ? r.qty : 0, empty: r.target === 'full' ? 0 : r.qty, unitPrice: r.unitPrice || 0, amount: r.amount || 0, paid: r.amount || 0 });
      out.lines.push(`${esc(bottles(r.qty))} ${r.target === 'full' ? 'ممتلئة' : 'فارغة'}${r.amount ? ' — ' + fmtMoney(r.amount) : ''}`);
      break;
    case 'damage':
      Object.assign(mv, { full: r.target === 'empty' ? 0 : r.qty, empty: r.target === 'empty' ? r.qty : 0 });
      out.lines.push(`${esc(bottles(r.qty))} ${r.target === 'empty' ? 'فارغة' : 'ممتلئة'}`);
      break;
    default: break;
  }
  return out;
}

function queryCard(r) {
  const x = M.ix();
  const qy = r.query || {};
  if (qy.type === 'balance' && r.customer) {
    if (!r.customer.id) return `<p class="faint">لا يوجد زبون باسم «${esc(r.customer.name)}»</p>`;
    const s = M.cstat(r.customer.id);
    return `<div class="q-ans"><b>${esc(r.customer.name)}</b><div class="q-big">${balanceText(s.B)}</div>` +
      (s.H ? `<div>عنده ${fmtNum(s.H)} أمانة</div>` : '') +
      `<button type="button" class="btn ghost" data-href="#/customer/${r.customer.id}">${icon('user')}افتح صفحته</button></div>`;
  }
  if (qy.type === 'stock') {
    const parts = { full: `الممتلئ في يدك: <b>${fmtNum(x.F)}</b>`, empty: `القشر في يدك: <b>${fmtNum(x.E)}</b> · عند المعامل ${fmtNum(x.AF)}` };
    return `<div class="q-ans q-big">${qy.what === 'all' ? parts.full + '<br>' + parts.empty : parts[qy.what]}</div>`;
  }
  if (qy.type === 'cash') return `<div class="q-ans q-big">النقد في اليد: <b>${fmtMoney(x.cash)}</b></div>`;
  const listOf = (arr, val) => arr.length ? arr.map((c) => `<button type="button" class="q-row" data-href="#/customer/${c.id}"><span>${esc(M.custName(c.id))}</span><b>${val(c)}</b></button>`).join('') : '<p class="faint">لا أحد</p>';
  if (qy.type === 'top_debts') return '<div class="q-ans"><b>أكثر الزبائن دينًا</b>' + listOf(x.list.filter((c) => c.B > 0 && !(M.cust(c.id) || {}).walkIn).sort((a, b) => b.B - a.B).slice(0, 5), (c) => `<span class="t-red">${fmtNum(c.B)}</span>`) + '</div>';
  if (qy.type === 'creditors') return '<div class="q-ans"><b>من يطلبك (له علينا)</b>' + listOf(x.list.filter((c) => c.B < 0).sort((a, b) => a.B - b.B).slice(0, 5), (c) => `<span class="t-blue">${fmtNum(-c.B)}</span>`) + '</div>';
  if (qy.type === 'held') return '<div class="q-ans"><b>عندهم أمانة</b>' + listOf(x.list.filter((c) => c.H > 0).sort((a, b) => b.H - a.H).slice(0, 5), (c) => fmtNum(c.H)) + '</div>';
  return '<p class="faint">اسأل مثلًا: «شكد يطلبني حسين» أو «شكد عندي ممتلئ»</p>';
}

const VOICE_TIP = 'gas.voiceTip';
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ممتلئ */ } };

export function recSheet(prefill, opts) {
  opts = opts || {};
  const st = { text: prefill || '', r: null, pick: null, option: null, payMode: null, facPick: null, hist: -1 };
  const body =
    '<div class="rec-in"><input class="input" data-rec-input placeholder="اكتب جملة… مثل: أحمد أخذ 3" autocomplete="off" autocorrect="off" enterkeyhint="done">' +
    (V.supported() ? `<button type="button" class="btn mic-btn" data-mic aria-label="تكلّم">${icon('mic')}</button>` : '') + '</div>' +
    '<div class="rec-card" data-rec-preview></div><div data-rec-chips></div>';
  const foot = `<button class="btn primary block big" data-rec-ok disabled>${icon('check')}تأكيد</button>`;
  return openSheet({
    title: 'سجّل', body, foot, cls: opts.hold ? 'rec-sheet rec-floating' : 'rec-sheet',
    onOpen(el, sheet) {
      if (opts.hold) {
        sheet.scrim.classList.add('rec-backdrop');
        document.documentElement.classList.add('rec-open');
        // قد يوجّه WebView نقرة الإفلات إلى الغطاء الذي ظهر تحت الإصبع.
        let touchedBackdrop = false;
        sheet.scrim.addEventListener('pointerdown', () => { touchedBackdrop = opts.hold.released; });
        sheet.scrim.addEventListener('click', (e) => {
          if (!touchedBackdrop && e.detail) e.stopImmediatePropagation();
        }, true);
      }
      const inp = el.querySelector('[data-rec-input]');
      inp.value = st.text;
      const card = el.querySelector('[data-rec-preview]');
      const chipsBox = el.querySelector('[data-rec-chips]');
      const ok = el.querySelector('[data-rec-ok]');
      let pctx = M.parseCtx();
      let cur = null;

      const draw = () => {
        const text = inp.value;
        if (!text.trim()) {
          st.r = null; cur = null;
          if (!(V.listening())) card.className = 'rec-card';
          const h = history().slice(0, 6);
          card.innerHTML = `<p class="faint">${icon('info', 's')} اكتب ما حدث كما تقوله: الاسم + ماذا أخذ أو دفع.</p>`;
          chipsBox.innerHTML = `<div class="sub-l">${h.length ? 'آخر الأوامر' : 'أمثلة'}</div><div class="chips wrap">` +
            (h.length ? h : EXAMPLES).map((x) => `<button type="button" class="chip" data-fill="${esc(x)}">${esc(x)}</button>`).join('') + '</div>';
          ok.disabled = true;
          return;
        }
        const r = parse(text, pctx);
        if (r.customer && r.customer.name && !r.customer.id) r.customer.name = origWords(text, r.customer.name);
        if (r.factory && r.factory.name && !r.factory.id) r.factory.name = origWords(text, r.factory.name);
        st.r = r;
        if (r.intent === 'unknown') {
          cur = null;
          card.className = 'rec-card unk';
          card.innerHTML = `<p class="faint">لم أفهم بعد… اكتب اسم الزبون والعدد أو المبلغ</p>`;
          chipsBox.innerHTML = `<div class="chips wrap">${EXAMPLES.map((x) => `<button type="button" class="chip" data-fill="${esc(x)}">${esc(x)}</button>`).join('')}</div>`;
          ok.disabled = true;
          return;
        }
        if (r.intent === 'query') {
          cur = null;
          card.className = 'rec-card q';
          card.innerHTML = `<div class="rc-h"><span class="ri c-blue">${icon('search')}</span><b>استعلام</b></div>` + queryCard(r);
          chipsBox.innerHTML = '';
          ok.disabled = true;
          return;
        }
        const p = plan(r, st);
        cur = p;
        if (p.kind === 'ambiguous') {
          card.className = 'rec-card amb';
          card.innerHTML = `<div class="rc-h"><span class="ri c-amber">${icon('alert')}</span><b>الجملة تحتمل أكثر من معنى — اختر:</b></div>`;
          chipsBox.innerHTML = `<div class="chips wrap">${r.options.map((o) => `<button type="button" class="chip" data-opt="${o.intent}">${esc(o.label)}</button>`).join('')}</div>`;
          ok.disabled = true;
          return;
        }
        const k = kindOf(p.kind);
        const ready = !p.missing.length && (r.confidence >= 0.5 || st.pick || st.option);
        const custLine = p.who
          ? `${esc(p.who)}${p.custId && M.cust(p.custId).regionId ? ' <span class="faint">(' + esc(M.regionName(M.cust(p.custId).regionId)) + ')</span>' : ''}${p.newName ? ' <span class="t-green">(جديد)</span>' : ''}${p.walkInDefault ? ' <span class="faint">' + M.WALKIN_NAME + '</span>' : ''}`
          : '';
        card.className = 'rec-card' + (ready ? ' ok' : ' warn');
        card.innerHTML = `<div class="rc-tap" data-open>` +
          `<div class="rc-h"><span class="ri ${k.c}">${icon(k.icon)}</span><span class="rc-t"><b>${esc(k.label)}</b>${custLine ? ' — ' + custLine : ''}</span>${icon('edit', 's faint')}</div>` +
          p.lines.map((l) => `<div class="rc-l">${l}</div>`).join('') +
          p.missing.map((m) => `<div class="rc-miss">${icon('alert', 's')}${MISSING_TXT[m] || m}</div>`).join('') + '</div>';
        // شرائح الاختيار: مرشحو الاسم، زبون جديد، المعامل
        let chips = '';
        const c = r.customer;
        if (c && c.candidates && !st.pick) {
          chips += c.candidates.slice(0, 6).map((x) => `<button type="button" class="chip" data-pick="${x.id}">${esc(x.name)}</button>`).join('');
          chips += `<button type="button" class="chip" data-pick-new="${esc(c.name)}">${icon('user-plus', 's')}زبون جديد: ${esc(c.name)}</button>`;
        } else if (c && c.isNew && !st.pick) {
          const sim = M.searchCustomers(c.name.split(' ')[0]).slice(0, 4);
          chips += sim.map((x) => `<button type="button" class="chip" data-pick="${x.id}" data-said="${esc(c.name)}">${esc(x.name)}</button>`).join('');
          chips += `<button type="button" class="chip on" data-pick-new="${esc(c.name)}">${icon('user-plus', 's')}زبون جديد: ${esc(c.name)}</button>`;
        } else if (p.missing.indexOf('customer') >= 0 && !st.pick) {
          chips += M.recentCustomers(5).map((x) => `<button type="button" class="chip" data-pick="${x.id}">${esc(x.name)}</button>`).join('');
        }
        if (p.missing.indexOf('factory') >= 0) chips += M.factories().map((f) => `<button type="button" class="chip" data-fac="${f.id}">${esc(f.name)}</button>`).join('');
        if (st.pick) chips += `<button type="button" class="chip" data-unpick>${icon('x', 's')}إلغاء اختيار ${esc(st.pick.name || M.custName(st.pick.id))}</button>`;
        chipsBox.innerHTML = chips ? `<div class="chips wrap">${chips}</div>` : '';
        ok.disabled = !ready;
      };

      // فتح الشيت التفصيلي المناسب مملوءًا
      const openDetailed = () => {
        if (!cur || !st.r) return;
        const r = st.r, mv = cur.mv || {};
        const common = { customerId: cur.custId, newName: cur.newName, source: 'command', cmdText: inp.value, at: r.at };
        sheet.close('detail');
        const k = cur.kind;
        if (k === 'sale' || k === 'sale_noempty') saleSheet(Object.assign(common, { qty: mv.full || r.qty, empties: k === 'sale' ? mv.empty : 0, noEmpty: k === 'sale_noempty', payMode: st.payMode || r.payMode, paid: r.paid, price: r.unitPrice }));
        else if (/^(payment|debt|credit|refund)$/.test(k)) moneySheet(Object.assign(common, { kind: k, amount: mv.amount }));
        else if (k === 'empty_return' || k === 'empty_lend') emptySheet(Object.assign(common, { kind: k, n: mv.empty }));
        else if (/^fac_/.test(k)) facSheet({ kind: k === 'fac_debt' ? 'fac_pay' : k, factoryId: mv.factoryId, newName: cur.opts.newFactory ? cur.opts.newFactory.name : '', qty: mv.full || mv.empty, paid: mv.paid || mv.amount, unitPrice: mv.unitPrice, source: 'command', cmdText: inp.value });
        else if (k === 'expense') expenseSheet({ amount: mv.amount, note: mv.note, source: 'command', cmdText: inp.value });
        else if (k === 'purchase' || k === 'damage') stockSheet({ kind: k, qty: (mv.full || 0) + (mv.empty || 0), target: mv.empty ? 'empty' : 'full', unitPrice: mv.unitPrice, source: 'command', cmdText: inp.value });
      };

      const confirm = async () => {
        if (opts.hold && V.listening()) return;
        if (!cur || ok.disabled || cur.missing.length) {
          if (cur && cur.missing.indexOf('price') >= 0) return openDetailed();
          haptic('error'); sfx.play('error');
          toast(st.r && st.r.intent !== 'unknown' ? (MISSING_TXT[(cur && cur.missing[0])] || 'أكمل الأمر') : 'لم أفهم الجملة — جرّب: أحمد أخذ 3 قناني', { kind: 'err' });
          return;
        }
        const text = inp.value.trim();
        const mv = Object.assign({}, cur.mv, { cmdText: text });
        ok.disabled = true;
        try {
          const res = await M.record(mv, cur.opts);
          pushHistory(text);
          fxFor(mv.kind, res.added);
          toast(toastText(res.rec, res.who), { kind: 'ok', undo: () => store.undo(res.undo).then(() => sfx.play('undo')) });
          // ذاكرة التصحيح: «حمودي» = أحمد محمود؟
          const said = st.pick && st.pick.said;
          const target = st.pick && st.pick.id ? M.cust(st.pick.id) : null;
          if (said && target && normAr(said) !== normAr(target.name) && !(target.aliases || []).some((a) => normAr(a) === normAr(said))) {
            card.className = 'rec-card';
            card.innerHTML = `<div class="rc-l">تذكّر أن «${esc(said)}» = ${esc(target.name)}؟</div>` +
              `<div class="btn-row" style="margin-top:8px"><button type="button" class="btn primary" data-alias="${target.id}" data-said="${esc(said)}">نعم، تذكّر</button><button type="button" class="btn" data-noalias>لا</button></div>`;
          }
          inp.value = '';
          st.pick = null; st.option = null; st.payMode = null; st.facPick = null; st.hist = -1;
          pctx = M.parseCtx();
          if (!said) draw();
          else { chipsBox.innerHTML = ''; ok.disabled = true; }
          inp.focus();
        } catch (err) {
          ok.disabled = false;
          toast('تعذّر الحفظ: ' + err.message, { kind: 'err' });
        }
      };


      /* ---- الإدخال الصوتي: نقرة للبدء/الإيقاف، أو اضغط مطوّلًا وتكلّم ثم اترك ---- */
      const mic = el.querySelector('[data-mic]');
      let heard = false;
      const micUi = (on) => {
        if (!mic) return;
        if (opts.hold) {
          opts.hold.button.classList.toggle('recording', on && !opts.hold.released);
          if (on) ok.disabled = true;
        }
        mic.classList.toggle('on', on);
        mic.setAttribute('aria-label', on ? 'إيقاف التسجيل' : 'تكلّم');
        mic.innerHTML = icon(on ? 'stop' : 'mic');
        mic.style.setProperty('--lvl', '0');
        if (on && !inp.value.trim()) {
          card.className = 'rec-card listen';
          card.innerHTML = `<div class="listen-t"><span class="pulse"></span>أسمعك… قل مثلًا: «أحمد أخذ 3 ودفع 20»</div>`;
        }
      };
      // ما يُسمع يبقى في الحقل حتى «تأكيد» (النتيجة النهائية الفارغة لا تمسح ما سُمع)
      const setHeard = (t) => {
        if (!t || !t.trim()) return;
        heard = true;
        inp.value = t;
        st.pick = null; st.option = null;
        draw();
        if (opts.hold) ok.disabled = true;
      };
      const startVoice = () => {
        heard = false;
        inp.blur();
        micUi(true);
        haptic(opts.hold ? 'medium' : 'light');
        return V.start({
            onPartial: setHeard,
            onFinal: setHeard,
            onLevel(l) { if (mic) mic.style.setProperty('--lvl', l.toFixed(2)); },
            onError(msg, code) {
              if (heard && inp.value.trim() && (code === 6 || code === 7)) return;
              toast(msg, { kind: 'err' });
              if ((code === 2 || code === 1 || code === 'network') && !lsGet(VOICE_TIP)) {
                lsSet(VOICE_TIP, '1');
                setTimeout(() => toast('للعمل بلا إنترنت: الإعدادات ← «الصوت بلا إنترنت» ← نزّل العربية', { ms: 9000, icon: 'info', onTap: () => { location.hash = '#/settings'; } }), 600);
              }
            },
            onEnd() {
              micUi(false);
              draw();
            },
          }).catch((err) => {
          micUi(false);
          draw();
          toast(err.code === 'DENIED' ? 'لم يُسمح بالميكروفون — فعّله من إعدادات التطبيق' : (err.message || 'تعذّر تشغيل الميكروفون'), { kind: 'err' });
        });
      };
      if (mic) {
        let downAt = 0, held = false, timer = 0;
        mic.addEventListener('pointerdown', (e) => {
          downAt = Date.now(); held = false;
          if (V.listening()) return;
          timer = setTimeout(() => { held = true; startVoice(); }, 380);
          e.preventDefault();
        });
        const up = () => {
          clearTimeout(timer);
          if (!downAt) return;
          const dt = Date.now() - downAt;
          downAt = 0;
          if (held) { V.stop(); return; } // اضغط وتكلّم: الإفلات يُنهي
          if (dt < 380) { if (V.listening()) V.stop(); else startVoice(); }
        };
        mic.addEventListener('pointerup', up);
        mic.addEventListener('pointercancel', () => { clearTimeout(timer); if (held) V.stop(); downAt = 0; });
        mic.addEventListener('click', (e) => e.preventDefault());
      }
      if (opts.voice && V.supported()) {
        startVoice();
        if (opts.hold) {
          card.className = 'rec-card listen';
          card.innerHTML = '<div class="listen-t"><span class="pulse"></span>تكلّم الآن… واترك الزر حين تنتهي</div>';
          opts.hold.release = () => {
            if (!V.listening()) return;
            opts.hold.button.classList.remove('recording');
            if (!heard) card.textContent = 'جارٍ التعرّف على الكلام…';
            V.stop();
          };
        }
      } else V.prepare();

      inp.addEventListener('input', () => {
        if (opts.hold && V.listening()) { V.cancel(); micUi(false); }
        st.pick = null; st.option = null; st.payMode = null; st.facPick = null; draw();
      });
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); confirm(); }
        else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
          const h = history();
          if (!h.length) return;
          e.preventDefault();
          st.hist = Math.max(-1, Math.min(h.length - 1, st.hist + (e.key === 'ArrowUp' ? 1 : -1)));
          inp.value = st.hist < 0 ? '' : h[st.hist];
          draw();
        }
      });
      ok.addEventListener('click', confirm);
      el.addEventListener('click', async (e) => {
        const t = e.target.closest('[data-fill],[data-pick],[data-pick-new],[data-unpick],[data-opt],[data-paymode],[data-open],[data-fac],[data-alias],[data-noalias],[data-href]');
        if (!t) return;
        if (t.hasAttribute('data-href')) { sheet.close('nav'); return; }
        if (t.hasAttribute('data-fill')) { inp.value = t.getAttribute('data-fill'); st.pick = null; draw(); inp.focus(); return; }
        if (t.hasAttribute('data-pick')) st.pick = { id: t.getAttribute('data-pick'), said: t.getAttribute('data-said') || (st.r && st.r.customer && st.r.customer.kind === 'fuzzy' ? st.r.customer.said : '') };
        else if (t.hasAttribute('data-pick-new')) st.pick = { name: t.getAttribute('data-pick-new') };
        else if (t.hasAttribute('data-unpick')) st.pick = null;
        else if (t.hasAttribute('data-opt')) st.option = t.getAttribute('data-opt');
        else if (t.hasAttribute('data-fac')) st.facPick = t.getAttribute('data-fac');
        else if (t.hasAttribute('data-paymode')) {
          e.stopPropagation();
          const curMode = st.payMode || (st.r && st.r.payMode) || 'full';
          st.payMode = curMode === 'debt' ? 'full' : 'debt';
        } else if (t.hasAttribute('data-open')) { openDetailed(); return; }
        else if (t.hasAttribute('data-alias')) {
          const c = M.cust(t.getAttribute('data-alias'));
          const aliases = (c.aliases || []).concat([t.getAttribute('data-said')]);
          await M.saveCustomer({ id: c.id, aliases });
          pctx = M.parseCtx();
          toast('تذكّرت: ' + t.getAttribute('data-said') + ' = ' + c.name, { kind: 'ok' });
          draw(); return;
        } else if (t.hasAttribute('data-noalias')) { draw(); return; }
        haptic('light');
        draw();
      });
      if (!(opts.voice && V.supported())) { draw(); setTimeout(() => inp.focus(), 60); }
    },
    onClose() {
      if (opts.hold) {
        opts.hold.release = null;
        opts.hold.button.classList.remove('recording');
        document.documentElement.classList.remove('rec-open');
      }
      if (V.listening()) V.cancel();
    },
  });
}

// نتتبّع إصبعًا واحدًا حتى لو تحرّك خارج الدائرة أو ظهرت النافذة فوقه.
export function bindRecButton() {
  const button = document.querySelector('#tabs .tab-rec');
  let press = null, swallow = false;
  button.addEventListener('pointerdown', (e) => {
    if (press || !e.isPrimary || e.button !== 0 || !V.supported()) return;
    swallow = false;
    const p = { id: e.pointerId, button, released: false, held: false };
    press = p;
    try { button.setPointerCapture(p.id); } catch (err) { /* WebView قديم */ }
    p.timer = setTimeout(() => {
      if (press !== p || document.hidden) return;
      p.held = true;
      recSheet('', { voice: true, hold: p });
    }, 260);
  });

  const release = (e) => {
    if (!press || (e && e.pointerId !== press.id)) return;
    const p = press;
    press = null;
    clearTimeout(p.timer);
    if (!p.held) return;
    p.released = true;
    swallow = true;
    sfx.hush();
    if (p.release) p.release();
  };
  document.addEventListener('pointerup', release, true);
  document.addEventListener('pointercancel', release, true);
  button.addEventListener('lostpointercapture', release);
  window.addEventListener('blur', () => release());
  document.addEventListener('visibilitychange', () => { if (document.hidden) release(); });
  // النقرة المولدة عند الإفلات لا تفتح نافذة ثانية. اللمسة التالية تبدأ مستقلة.
  button.addEventListener('click', (e) => {
    if (swallow && e.detail !== 0) {
      swallow = false;
      e.stopPropagation();
      e.preventDefault();
    }
  }, true);
}
