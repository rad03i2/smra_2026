// نماذج التحرير: الزبون (مع الأرصدة الافتتاحية)، المنطقة، فترة السعر.
import { icon, toast, openSheet, confirmBox, stepper, quickNums, moneyVal, hydrateMoney } from './ui.js';
import { esc, fmtNum, fmtMoney, dayKey, now, toLatin, fmtDay, fmtDate, fmtTime, whenDay } from './util.js';
import { haptic, sfx } from './fx.js';
import * as store from './store.js';
import * as M from './model.js';
import * as SH from './share.js';
import { noteDescription } from './receipt.js';

const q = (el, s) => el.querySelector(s);
const TYPES = [['home', 'بيت'], ['shop', 'محل'], ['restaurant', 'مطعم'], ['other', 'أخرى']];
function fail(msg) { haptic('error'); sfx.play('error'); toast(msg, { kind: 'err' }); }

/* ---------------- الزبون ---------------- */
// o = { id?, name?, onSaved(rec) }
export function customerForm(o) {
  o = o || {};
  const c = o.id ? store.get('customers', o.id) : null;
  const st = {
    name: c ? c.name : (o.name || ''), phone: c ? (c.phone || '') : '', regionId: c ? (c.regionId || '') : (o.regionId || ''),
    address: c ? (c.address || '') : '', type: c ? (c.type || 'home') : 'home', pinned: c ? !!c.pinned : false,
    aliases: c ? (c.aliases || []).join('، ') : '', note: c ? (c.note || '') : '',
  };
  const regs = M.regions();
  const money = (name, label, v, hint) => `<div class="field"><label>${label}</label><input class="input money" name="${name}" data-money inputmode="numeric" autocomplete="off" value="${v || ''}" placeholder="${hint || 'اختياري'}"></div>`;
  const body =
    `<div class="field"><label>الاسم *</label><input class="input" name="name" value="${esc(st.name)}" placeholder="مثلًا: أحمد محمود" autocomplete="off"><div class="line" data-dup></div></div>` +
    `<div class="field"><label>الهاتف</label><div class="in-row"><input class="input ltr-in" name="phone" type="tel" inputmode="tel" value="${esc(st.phone)}" placeholder="07xx xxx xxxx" autocomplete="off">` +
    (SH.has('Contacts') ? `<button type="button" class="btn in-btn" data-contact aria-label="من جهات الاتصال">${icon('contacts')}</button>` : '') + '</div></div>' +
    '<div class="field"><label>المنطقة</label><div class="chips wrap" data-regs>' +
    `<button type="button" class="chip" data-reg="">بلا منطقة</button>` +
    regs.map((r) => `<button type="button" class="chip" data-reg="${r.id}">${esc(r.name)}</button>`).join('') +
    `<button type="button" class="chip" data-reg-new>${icon('plus', 's')}منطقة جديدة</button></div>` +
    '<input class="input hidden" name="newRegion" placeholder="اسم المنطقة الجديدة" autocomplete="off" style="margin-top:8px"></div>' +
    `<div class="field"><label>وصف المكان</label><input class="input" name="address" value="${esc(st.address)}" placeholder="مثلًا: قرب الجامع" autocomplete="off"></div>` +
    `<div class="field"><label>النوع</label><div class="seg" data-types>${TYPES.map(([k, l]) => `<button type="button" data-type="${k}">${l}</button>`).join('')}</div></div>` +
    (c ? '' : '<div class="box-title">أرصدة سابقة (اختياري — لأول يوم)</div>' +
      money('openDebt', 'دين سابق عليه', '', '0') + money('openCredit', 'له علينا سابقًا', '', '0') +
      `<div class="field"><label>قناني أمانة عنده سابقًا</label>${stepper('openHeld', 0, { min: 0, max: 999, small: true })}</div>`) +
    `<button type="button" class="more-t" data-adv-t>${icon('chevron-left', 's')}خيارات إضافية: سعر خاص، حد الدين، أسماء أخرى</button><div class="more-b hidden" data-adv>` +
    money('specialPrice', 'سعر خاص للقنينة لهذا الزبون', c && c.specialPrice, 'بلا سعر خاص') +
    money('creditLimit', 'حد أقصى للدين (تحذير عند تجاوزه)', c && c.creditLimit, 'بلا حد') +
    `<div class="field"><label>أسماء أخرى يُعرف بها (لـ«سجّل»)</label><input class="input" name="aliases" value="${esc(st.aliases)}" placeholder="مثلًا: أبو علي، حمودي" autocomplete="off"></div>` +
    `<div class="field"><label>ملاحظة</label><input class="input" name="note" value="${esc(st.note)}" autocomplete="off"></div>` +
    `<button type="button" class="chip${st.pinned ? ' on' : ''}" data-pin>${icon(st.pinned ? 'star-fill' : 'star', 's')}زبون مهم (يظهر أولًا)</button></div>`;
  const foot = `<button class="btn primary block big" data-save>${icon('check')}${c ? 'حفظ' : 'إضافة الزبون'}</button>`;
  return openSheet({
    title: c ? 'تعديل الزبون' : 'زبون جديد', body, foot,
    onOpen(el, sheet) {
      const refresh = () => {
        Array.prototype.forEach.call(el.querySelectorAll('[data-reg]'), (b) => b.classList.toggle('on', b.getAttribute('data-reg') === st.regionId && !st.newRegion));
        q(el, '[data-reg-new]').classList.toggle('on', !!st.newRegion);
        q(el, '[name=newRegion]').classList.toggle('hidden', !st.newRegion);
        Array.prototype.forEach.call(el.querySelectorAll('[data-type]'), (b) => b.classList.toggle('on', b.getAttribute('data-type') === st.type));
      };
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-reg],[data-reg-new],[data-type],[data-pin],[data-adv-t],[data-save],[data-contact]');
        if (!t) return;
        if (t.hasAttribute('data-contact')) {
          SH.pickContact().then((r) => {
            if (!r) return;
            q(el, '[name=phone]').value = toLatin(r.phone || '').replace(/[^\d+]/g, '');
            const n = q(el, '[name=name]');
            if (!n.value.trim() && r.name) { n.value = r.name; n.dispatchEvent(new Event('input')); }
          }).catch((err) => toast('تعذّر: ' + (err.message || err), { kind: 'err' }));
          return;
        }
        if (t.hasAttribute('data-reg')) { st.regionId = t.getAttribute('data-reg'); st.newRegion = false; }
        else if (t.hasAttribute('data-reg-new')) { st.newRegion = true; setTimeout(() => q(el, '[name=newRegion]').focus(), 30); }
        else if (t.hasAttribute('data-type')) st.type = t.getAttribute('data-type');
        else if (t.hasAttribute('data-pin')) { st.pinned = !st.pinned; t.classList.toggle('on', st.pinned); t.querySelector('.ic').outerHTML = icon(st.pinned ? 'star-fill' : 'star', 's'); return; }
        else if (t.hasAttribute('data-adv-t')) { q(el, '[data-adv]').classList.toggle('hidden'); return; }
        else return save();
        refresh();
      });
      q(el, '[name=name]').addEventListener('input', (e) => {
        const d = M.sameName(e.target.value, c && c.id);
        q(el, '[data-dup]').innerHTML = d ? `<span class="t-amber">${icon('alert', 's')}يوجد زبون بالاسم نفسه — أضف وصفًا يميّزه</span>` : '';
      });
      refresh();
      hydrateMoney(el);
      if (!c) setTimeout(() => q(el, '[name=name]').focus(), 120);

      async function save() {
        const v = (n) => { const i = q(el, `[name=${n}]`); return i ? i.value.trim() : ''; };
        const mv = (n) => { const i = q(el, `[name=${n}]`); return i ? (moneyVal(i) || 0) : 0; };
        const name = v('name');
        if (!name) return fail('اكتب اسم الزبون');
        const rec = {
          name, phone: toLatin(v('phone')).replace(/[^\d+]/g, ''), address: v('address'), type: st.type, pinned: st.pinned,
          note: v('note'), aliases: v('aliases').split(/[،,]/).map((x) => x.trim()).filter(Boolean),
          specialPrice: mv('specialPrice') || null, creditLimit: mv('creditLimit') || null, regionId: st.regionId || null,
        };
        if (c) rec.id = c.id;
        try {
          if (st.newRegion && v('newRegion')) {
            const reg = await store.put('regions', { name: v('newRegion'), order: M.regions().length + 1 }, { log: { text: 'منطقة جديدة: ' + v('newRegion'), kind: 'region' } });
            rec.regionId = reg.rec.id;
          }
          const openings = c ? null : { debt: mv('openDebt'), credit: mv('openCredit'), held: +(q(el, '[name=openHeld]') || { value: 0 }).value || 0 };
          const r = await M.saveCustomer(rec, openings);
          sheet.close('done');
          sfx.play(c ? 'success' : 'person'); haptic('success');
          toast(c ? 'حُفظ الزبون' : 'أُضيف الزبون: ' + name, { kind: 'ok', undo: c ? () => store.undo(r.undo) : () => store.undo(r.undo) });
          if (o.onSaved) o.onSaved(r.rec);
        } catch (err) { fail('تعذّر الحفظ: ' + err.message); }
      }
    },
  });
}

export async function confirmDeleteCustomer(id, after) {
  const c = store.get('customers', id);
  const s = M.cstat(id);
  const warn = s.B || s.H ? ` عليه رصيد (${fmtNum(s.B)}) أو أمانة (${s.H}) — ستخرج حركاته من كل الحسابات.` : '';
  const ok = await confirmBox({ title: 'حذف الزبون؟', text: `حذف «${c.name}».${warn} يمكنك التراجع أو استرجاعه من سلة المحذوفات.`, ok: 'حذف', danger: true });
  if (!ok) return;
  let r;
  try { r = await M.deleteCustomer(id); } catch (e) { fail(e.message); return; }
  sfx.play('undo');
  toast('حُذف الزبون', { undo: () => store.undo(r.undo) });
  if (after) after();
}

/* ---------------- المنطقة ---------------- */
export function regionForm(o) {
  o = o || {};
  const r = o.id ? store.get('regions', o.id) : null;
  const body = `<div class="field"><label>اسم المنطقة</label><input class="input" name="name" value="${esc(r ? r.name : '')}" placeholder="مثلًا: حي الزهراء" autocomplete="off"></div>` +
    `<div class="field"><label>ملاحظة</label><input class="input" name="note" value="${esc(r ? (r.note || '') : '')}" autocomplete="off"></div>`;
  const foot = `<div class="btn-row"><button class="btn primary big" data-save>${icon('check')}حفظ</button>` +
    (r ? `<button class="btn big danger-t" data-del>${icon('trash')}حذف</button>` : '') + '</div>';
  return openSheet({
    title: r ? 'تعديل المنطقة' : 'منطقة جديدة', body, foot,
    onOpen(el, sheet) {
      if (!r) setTimeout(() => q(el, '[name=name]').focus(), 120);
      el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-save]')) {
          const name = q(el, '[name=name]').value.trim();
          if (!name) return fail('اكتب اسم المنطقة');
          const rec = Object.assign({}, r || { order: M.regions().length + 1 }, { name, note: q(el, '[name=note]').value.trim() });
          const res = await store.put('regions', rec, { log: { text: (r ? 'تعديل منطقة: ' : 'منطقة جديدة: ') + name, kind: 'region' } });
          sheet.close('done');
          sfx.play('success');
          toast(r ? 'حُفظت المنطقة' : 'أُضيفت المنطقة', { kind: 'ok', undo: () => store.undo(res.undo) });
        } else if (e.target.closest('[data-del]')) {
          const ok = await confirmBox({ title: 'حذف المنطقة؟', text: 'الزبائن يبقون بلا منطقة. يمكنك التراجع.', ok: 'حذف', danger: true });
          if (!ok) return;
          const res = await store.remove('regions', r.id, { log: { text: 'حذف منطقة: ' + r.name, kind: 'region' } });
          sheet.close('done');
          toast('حُذفت المنطقة', { undo: () => store.undo(res.undo) });
        }
      });
    },
  });
}

export async function moveRegion(id, dir) {
  const list = M.regions().slice();
  const i = list.findIndex((r) => r.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return;
  const t = list[i]; list[i] = list[j]; list[j] = t;
  await store.write(list.map((r, k) => ({ table: 'regions', rec: Object.assign({}, r, { order: k + 1 }) })), null);
}

/* ---------------- فترة السعر (القسم 7.2) ---------------- */
// o = { table: 'prices'|'fillPrices', id? }
export function priceForm(o) {
  const table = o.table || 'prices';
  const isFill = table === 'fillPrices';
  const p = o.id ? store.get(table, o.id) : null;
  const regs = M.regions();
  const rp = (p && p.regionPrices) || {};
  const body =
    `<div class="field"><label>${isFill ? 'سعر تعبئة القنينة' : 'سعر القنينة (تبديل)'}</label>` +
    `<input class="input money big-in" name="price" data-money inputmode="numeric" autocomplete="off" value="${p ? p.price : ''}" placeholder="0"></div>` +
    '<div class="row2">' +
    `<div class="field"><label>يبدأ من</label><input class="input" type="date" name="from" value="${p ? p.from : dayKey(now())}"></div>` +
    `<div class="field"><label>ينتهي (اختياري)</label><input class="input" type="date" name="to" value="${p && p.to ? p.to : ''}"></div></div>` +
    (isFill ? '' :
      `<div class="field"><label>سعر القنينة مع البدن بلا قشر (اختياري)</label><input class="input money" name="priceNoEmpty" data-money inputmode="numeric" autocomplete="off" value="${p && p.priceNoEmpty ? p.priceNoEmpty : ''}" placeholder="اختياري"></div>` +
      (regs.length ? `<button type="button" class="more-t" data-rp-t>${icon('chevron-left', 's')}أسعار مختلفة لمناطق معيّنة (اختياري)</button><div class="more-b hidden" data-rp>` +
        regs.map((r) => `<div class="field"><label>${esc(r.name)}</label><input class="input money" data-region="${r.id}" data-money inputmode="numeric" autocomplete="off" value="${rp[r.id] || ''}" placeholder="نفس السعر العام"></div>`).join('') + '</div>' : '')) +
    '<div data-err></div>' +
    (p ? '' : '<p class="faint" style="font-size:.85rem;margin-top:6px">الفترة المفتوحة السابقة تُغلق تلقائيًا في اليوم السابق للبداية. الحركات القديمة تحتفظ بسعرها.</p>');
  const foot = `<div class="btn-row"><button class="btn primary big" data-save>${icon('check')}حفظ</button>` +
    (p ? `<button class="btn big danger-t" data-del>${icon('trash')}حذف</button>` : '') + '</div>';
  return openSheet({
    title: (p ? 'تعديل فترة السعر' : (isFill ? 'سعر تعبئة جديد' + (o.factoryId ? ' — ' + M.facName(o.factoryId) : '') : 'سعر جديد')) +
      (M.multi() ? ' — ' + M.typeName((p && p.typeId) || o.typeId, true) : ''), body, foot,
    onOpen(el, sheet) {
      hydrateMoney(el);
      if (!p) setTimeout(() => q(el, '[name=price]').focus(), 120);
      el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-rp-t]')) { q(el, '[data-rp]').classList.toggle('hidden'); return; }
        if (e.target.closest('[data-del]')) {
          const res = await store.remove(table, p.id, { log: { text: 'حذف فترة سعر ' + p.from, kind: table } });
          sheet.close('done');
          toast('حُذفت الفترة', { undo: () => store.undo(res.undo) });
          return;
        }
        if (!e.target.closest('[data-save]')) return;
        const price = moneyVal(q(el, '[name=price]'));
        if (!price) return fail('اكتب السعر');
        const rec = Object.assign({}, p || {}, {
          typeId: (p && p.typeId) || o.typeId || M.typeId(), price, from: q(el, '[name=from]').value, to: q(el, '[name=to]').value || null,
        });
        if (isFill) rec.factoryId = (p && p.factoryId) || o.factoryId || '';
        else {
          const pne = q(el, '[name=priceNoEmpty]');
          rec.priceNoEmpty = pne ? moneyVal(pne) || null : null;
          const rps = {};
          Array.prototype.forEach.call(el.querySelectorAll('[data-region]'), (i) => { const v = moneyVal(i); if (v) rps[i.getAttribute('data-region')] = v; });
          rec.regionPrices = Object.keys(rps).length ? rps : null;
        }
        if (!rec.to) delete rec.to;
        if (!p) rec.id = store.stampNew({}).id;
        const res = await M.savePeriod(table, rec, `${isFill ? 'سعر تعبئة' + (rec.factoryId ? ' ' + M.facName(rec.factoryId) : '') : 'سعر القنينة'} ${fmtMoney(price)} من ${fmtDay(rec.from)}`);
        if (res.error) {
          q(el, '[data-err]').innerHTML = `<div class="note bad">${icon('alert')}<span>${esc(res.error)}</span></div>`;
          haptic('error');
          return;
        }
        sheet.close('done');
        sfx.play('success');
        toast('حُفظ السعر', { kind: 'ok', undo: () => store.undo(res.undo) });
      });
    },
  });
}

/* ---------------- المعمل (10.5) ---------------- */
// o = { id?, after(rec) }
export function factoryForm(o) {
  o = o || {};
  const f = o.id ? store.get('factories', o.id) : null;
  const v = (k) => esc(f && f[k] != null ? f[k] : '');
  const body =
    `<div class="field"><label>اسم المعمل *</label><input class="input" name="name" value="${v('name')}" placeholder="مثلًا: معمل الرشيد" autocomplete="off"></div>` +
    `<div class="field"><label>الهاتف</label><input class="input ltr-in" name="phone" type="tel" inputmode="tel" value="${v('phone')}" placeholder="07xx xxx xxxx" autocomplete="off"></div>` +
    `<div class="field"><label>المكان</label><input class="input" name="place" value="${v('place')}" placeholder="اختياري" autocomplete="off"></div>` +
    `<div class="field"><label>الحصة الشهرية (عدد القناني، اختياري)</label>${stepper('quota', (f && f.quota) || 0, { min: 0, max: 99999, small: true })}</div>` +
    `<div class="field"><label>نبّهني إذا صار علينا للمعمل أكثر من</label><input class="input money" name="debtAlert" data-money inputmode="numeric" autocomplete="off" value="${f && f.debtAlert ? f.debtAlert : ''}" placeholder="بلا تنبيه"></div>` +
    `<div class="field"><label>ملاحظة</label><input class="input" name="note" value="${v('note')}" autocomplete="off"></div>`;
  const foot = `<div class="btn-row"><button class="btn primary big" data-save>${icon('check')}${f ? 'حفظ' : 'إضافة المعمل'}</button>` +
    (f ? `<button class="btn big danger-t" data-del>${icon('trash')}حذف</button>` : '') + '</div>';
  return openSheet({
    title: f ? 'تعديل المعمل' : 'معمل جديد', body, foot,
    onOpen(el, sheet) {
      hydrateMoney(el);
      if (!f) setTimeout(() => q(el, '[name=name]').focus(), 120);
      el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-del]')) {
          const ok = await confirmBox({ title: 'حذف المعمل؟', text: 'حركاته تخرج من الحساب حتى تسترجعه من سلة المحذوفات. يمكنك التراجع.', ok: 'حذف', danger: true });
          if (!ok) return;
          const res = await M.deleteFactory(f.id);
          sheet.close('done');
          toast('حُذف المعمل', { undo: () => store.undo(res.undo) });
          if (o.after) o.after(null);
          return;
        }
        if (!e.target.closest('[data-save]')) return;
        const val = (n) => q(el, `[name=${n}]`).value.trim();
        const name = val('name');
        if (!name) return fail('اكتب اسم المعمل');
        const rec = Object.assign(f ? { id: f.id } : {}, {
          name, phone: toLatin(val('phone')).replace(/[^\d+]/g, ''), place: val('place'), note: val('note'),
          quota: +val('quota') || null, debtAlert: moneyVal(q(el, '[name=debtAlert]')) || null,
        });
        const res = await M.saveFactory(rec);
        sheet.close('done');
        sfx.play(f ? 'success' : 'person');
        toast(f ? 'حُفظ المعمل' : 'أُضيف المعمل', { kind: 'ok', undo: () => store.undo(res.undo) });
        if (o.after) o.after(res.rec);
      });
    },
  });
}

/* ---------------- طلبية مخطّطة (11.3) ---------------- */
// o = { id?, factoryId? }
export function orderForm(o) {
  o = o || {};
  const od = o.id ? store.get('orders', o.id) : null;
  const facs = M.factories();
  const st = { factoryId: od ? od.factoryId : (o.factoryId || M.lastFactoryId() || (facs[0] && facs[0].id) || '') };
  const tomorrow = dayKey(now() + 86400000);
  const body =
    `<div class="field"><label>المعمل</label><div class="chips wrap" data-facs>${facs.map((f) => `<button type="button" class="chip" data-fid="${f.id}">${esc(f.name)}</button>`).join('')}</div>` +
    (facs.length ? '' : '<p class="faint">أضف معملًا أولًا.</p>') + '</div>' +
    `<div class="field"><label>كم قنينة سآخذ</label>${stepper('qty', od ? od.qty : 40, { min: 1, max: 99999 })}${quickNums('qty', [20, 40, 50, 100, 200], od ? od.qty : 40)}</div>` +
    `<div class="field"><label>يوم الاستلام (اختياري)</label><input class="input" type="date" name="due" value="${od ? (od.dueDate || '') : tomorrow}"></div>` +
    `<div class="field"><label>ملاحظة</label><input class="input" name="note" value="${esc(od ? od.note || '' : '')}" autocomplete="off"></div>` +
    (od ? `<button type="button" class="chip${od.cancelled ? ' on' : ''}" data-cancel>${icon('x', 's')}${od.cancelled ? 'ملغاة (اضغط لإعادتها)' : 'إلغاء الطلبية'}</button>` +
      ` <button type="button" class="chip${od.closed ? ' on' : ''}" data-close>${icon('check', 's')}${od.closed ? 'مُغلقة (اضغط لفتحها)' : 'إغلاقها رغم النقص'}</button>` : '');
  const foot = `<div class="btn-row"><button class="btn primary big" data-save>${icon('check')}حفظ</button>` +
    (od ? `<button class="btn big danger-t" data-del>${icon('trash')}حذف</button>` : '') + '</div>';
  return openSheet({
    title: od ? 'تعديل الطلبية' : 'طلبية جديدة — ماذا سآخذ', body, foot,
    onOpen(el, sheet) {
      const refresh = () => Array.prototype.forEach.call(el.querySelectorAll('[data-fid]'), (b) => b.classList.toggle('on', b.getAttribute('data-fid') === st.factoryId));
      refresh();
      const flags = { cancelled: od ? !!od.cancelled : false, closed: od ? !!od.closed : false };
      el.addEventListener('click', async (e) => {
        const t = e.target.closest('[data-fid],[data-save],[data-del],[data-cancel],[data-close]');
        if (!t) return;
        if (t.hasAttribute('data-fid')) { st.factoryId = t.getAttribute('data-fid'); refresh(); return; }
        if (t.hasAttribute('data-cancel')) { flags.cancelled = !flags.cancelled; t.classList.toggle('on', flags.cancelled); return; }
        if (t.hasAttribute('data-close')) { flags.closed = !flags.closed; t.classList.toggle('on', flags.closed); return; }
        if (t.hasAttribute('data-del')) {
          const res = await M.deleteOrder(od.id);
          sheet.close('done');
          toast('حُذفت الطلبية', { undo: () => store.undo(res.undo) });
          return;
        }
        if (!st.factoryId) return fail('اختر المعمل');
        const qty = +q(el, 'input[name=qty]').value;
        if (!qty) return fail('اكتب العدد');
        const rec = Object.assign(od ? { id: od.id } : {}, {
          factoryId: st.factoryId, qty, dueDate: q(el, '[name=due]').value || null, note: q(el, '[name=note]').value.trim(),
          cancelled: flags.cancelled, closed: flags.closed,
        });
        const res = await M.saveOrder(rec);
        sheet.close('done');
        sfx.play('success');
        toast(od ? 'حُفظت الطلبية' : `طلبية ${qty} من ${M.facName(st.factoryId)}`, { kind: 'ok', undo: () => store.undo(res.undo) });
      });
    },
  });
}

/* ---------------- ملاحظة / تذكير (10.10) ---------------- */
const pad2 = (n) => (n < 10 ? '0' : '') + n;
function localInput(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function parseLocal(v) {
  const m = /^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d)/.exec(v || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime() : null;
}
/** اقتراحات وقت التذكير: اليوم مساءً، غدًا 9 صباحًا، الخميس القادم 9 صباحًا… */
function whenChips() {
  const d = new Date(now());
  const at = (days, h) => { const x = new Date(d.getFullYear(), d.getMonth(), d.getDate() + days, h, 0); return x.getTime(); };
  const out = [];
  if (d.getHours() < 18) out.push(['اليوم 6 مساءً', at(0, 18)]);
  out.push(['غدًا 9 صباحًا', at(1, 9)]);
  const nextDow = (dow) => { let k = (dow - d.getDay() + 7) % 7; if (k <= 1) k += 7; return k; };
  out.push(['الخميس 9 صباحًا', at(nextDow(4), 9)]);
  out.push(['السبت 9 صباحًا', at(nextDow(6), 9)]);
  out.push(['بعد أسبوع', at(7, 9)]);
  return out;
}
// o = { id?, customerId?, factoryId?, text? }
export function noteForm(o) {
  o = o || {};
  const n = o.id ? store.get('notes', o.id) : null;
  const st = {
    customerId: n ? n.customerId || '' : (o.customerId || ''), factoryId: n ? n.factoryId || '' : (o.factoryId || ''),
    remindAt: n ? n.remindAt || null : null,
  };
  const who = st.customerId ? M.custName(st.customerId) : (st.factoryId ? M.facName(st.factoryId) : '');
  const sugg = st.customerId && !n ? `${M.custName(st.customerId).split(' ')[0]} يسدد ` : '';
  const body =
    (who ? `<div class="note info" style="margin-bottom:12px">${icon(st.customerId ? 'user' : 'factory')}<span>مرتبطة بـ <b>${esc(who)}</b></span></div>` : '') +
    `<div class="field"><label>الملاحظة</label><textarea class="input" name="text" rows="3" placeholder="مثلًا: كريم يسدد الخميس">${esc(n ? n.text : (o.text || sugg))}</textarea></div>` +
    `<div class="field"><label>${icon('bell', 's')} تذكير (إشعار في وقته)</label><div class="chips wrap" data-whens>` +
    `<button type="button" class="chip" data-when="0">بلا تذكير</button>` +
    whenChips().map(([l, t]) => `<button type="button" class="chip" data-when="${t}">${esc(l)}</button>`).join('') + '</div>' +
    `<input class="input" type="datetime-local" name="at" value="${st.remindAt ? localInput(st.remindAt) : ''}" style="margin-top:8px"></div>`;
  const foot = `<div class="btn-row"><button class="btn primary big" data-save>${icon('check')}حفظ</button>` +
    (n ? `<button class="btn big danger-t" data-del>${icon('trash')}حذف</button>` : '') + '</div>' + `<button class="btn block" style="margin-top:8px" data-share-note>${icon('share')}مشاركة الوصف</button>`;
  return openSheet({
    title: n ? 'تعديل الملاحظة' : (st.customerId ? 'ملاحظة / تذكير' : 'ملاحظة جديدة'), body, foot,
    onOpen(el, sheet) {
      const at = q(el, '[name=at]');
      const refresh = () => Array.prototype.forEach.call(el.querySelectorAll('[data-when]'), (b) => {
        const v = +b.getAttribute('data-when');
        b.classList.toggle('on', v ? v === st.remindAt : !st.remindAt);
      });
      refresh();
      const ta = q(el, '[name=text]');
      if (!n) setTimeout(() => { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); }, 120);
      at.addEventListener('change', () => { st.remindAt = parseLocal(at.value); refresh(); });
      el.addEventListener('click', async (e) => {
        if(e.target.closest('[data-share-note]')) { const text=ta.value.trim(); if (!text) return fail('اكتب الملاحظة'); try { await SH.shareText(noteDescription({text,customerId:st.customerId,factoryId:st.factoryId,remindAt:st.remindAt})); } catch(err){fail(err.message);} return; }
        const w = e.target.closest('[data-when]');
        if (w) { st.remindAt = +w.getAttribute('data-when') || null; at.value = st.remindAt ? localInput(st.remindAt) : ''; refresh(); haptic('light'); return; }
        if (e.target.closest('[data-del]')) {
          const res = await M.deleteNote(n.id);
          sheet.close('done');
          toast('حُذفت الملاحظة', { undo: () => store.undo(res.undo) });
          return;
        }
        if (!e.target.closest('[data-save]')) return;
        const text = ta.value.trim();
        if (!text) return fail('اكتب الملاحظة');
        const rec = Object.assign(n ? { id: n.id } : {}, { text, customerId: st.customerId || null, factoryId: st.factoryId || null, remindAt: st.remindAt || null });
        if (n && n.remindAt !== rec.remindAt) rec.notifiedAt = 0;
        const res = await M.saveNote(rec);
        sheet.close('done');
        sfx.play('success');
        toast(rec.remindAt ? `سيذكّرك ${whenDay(rec.remindAt)} ${fmtTime(rec.remindAt)}` : 'حُفظت الملاحظة', { kind: 'ok', undo: () => store.undo(res.undo) });
      });
    },
  });
}
