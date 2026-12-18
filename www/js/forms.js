// التفاعل المفوَّض: عنصر فيه data-act="x" ← actions.x(el, ctx). نموذج data-form="y" ← forms.y(data, form, ctx).
// لا مستمعات مبعثرة في الشاشات.
import { icon, toast, openSheet, confirmBox, stepper, quickNums, moneyVal, hydrateMoney } from './ui.js';
import { esc, fmtMoney, fmtNum, amountWords, parseIntSafe, toLatin, dayKey, now, debounce, fmtDate, fmtDay } from './util.js';
import { haptic, sfx } from './fx.js';
import * as store from './store.js';
import * as M from './model.js';
import { recSheet } from './rec.js';
import { openAssistantVoiceSettings } from './assistant.js';
import { saleSheet, moneySheet, emptySheet, facSheet, expenseSheet, stockSheet, detailSheet, checkSheet, alertsSheet } from './sheets.js';
import { customerForm, confirmDeleteCustomer, regionForm, moveRegion, priceForm, factoryForm, orderForm, noteForm } from './editors.js';
import { CUST_SORTS, LIVE } from './views.js';
import { reportCsv } from './views2.js';
import * as N from './notify.js';
import * as BK from './backup.js';
import { actions3, custMenuItems } from './forms3.js';
import { actions4 } from './forms4.js';

/* ---------------- قائمة خيارات صغيرة ---------------- */
// items = [{ icon, label, sub?, cls?, on?, fn }]
function menuSheet(title, items) {
  const s = openSheet({
    title,
    body: '<div class="list" style="box-shadow:none">' + items.map((it, i) =>
      `<div class="set-item tap row" data-mi="${i}"><span class="si ${it.c || 'c-gray'}">${icon(it.icon)}</span>` +
      `<span class="st"><b class="${it.cls || ''}">${esc(it.label)}</b>${it.sub ? `<span>${esc(it.sub)}</span>` : ''}</span>` +
      (it.on ? icon('check', 't-green') : '') + '</div>').join('') + '</div>',
  });
  s.el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mi]');
    if (!b) return;
    s.close('pick');
    items[+b.getAttribute('data-mi')].fn();
  });
  return s;
}

const cid = (el) => (el && el.getAttribute('data-cid')) || null;
const dismissKey = 'gas.dismiss';

/* ---------------- الإجراءات ---------------- */
export const actions = {
  soon() {
    haptic('light');
    toast('قريبًا — في المرحلة القادمة', { icon: 'clock' });
  },
  rec() { haptic('light'); recSheet(); },
  'assistant-voices'() { openAssistantVoiceSettings(); },

  /* ---- تسجيل الحركات ---- */
  sale(el) { saleSheet({ customerId: cid(el) }); },
  payment(el) { moneySheet({ kind: 'payment', customerId: cid(el) }); },
  debt(el) { moneySheet({ kind: 'debt', customerId: cid(el) }); },
  credit(el) { moneySheet({ kind: 'credit', customerId: cid(el) }); },
  refund(el) { moneySheet({ kind: 'refund', customerId: cid(el) }); },
  empty(el) { emptySheet({ kind: 'empty_return', customerId: cid(el) }); },
  'empty-lend'(el) { emptySheet({ kind: 'empty_lend', customerId: cid(el) }); },
  'fac-send'(el) { facSheet({ kind: 'fac_send', factoryId: el && el.getAttribute('data-fid') }); },
  'fac-recv'(el) { facSheet({ kind: 'fac_recv', factoryId: el && el.getAttribute('data-fid') }); },
  expense() { expenseSheet({}); },
  'stock-adjust'() { stockSheet({ kind: 'adjust' }); },
  'stock-purchase'() { stockSheet({ kind: 'purchase' }); },
  'stock-damage'() { stockSheet({ kind: 'damage' }); },
  mv(el) { detailSheet(el.getAttribute('data-id')); },
  today(el, ctx) {
    const st = ctx.state('reports', { tab: 'day', off: 0, from: '', to: '' });
    st.tab = 'day'; st.off = 0;
    ctx.go('#/reports');
  },
  'go-route'(el, ctx) { ctx.go('#/route'); },
  check() { checkSheet(); },
  'alerts-set'() { alertsSheet(); },

  /* ---- الإعدادات ---- */
  async set(el, ctx) {
    const k = el.getAttribute('data-k');
    const type = el.getAttribute('data-type');
    let v = el.getAttribute('data-v');
    if (k === 'fs' || type === 'num') v = +v;
    if (type === 'bool') v = v === '1';
    await store.setSettings({ [k]: v });
    if (k === 'volume') sfx.setVolume(v);
    ctx.applyTheme();
    haptic('light');
    if (k === 'volume' || (k === 'sounds' && v)) sfx.preview('success');
  },
  'snd-test'(el) { sfx.preview(el.getAttribute('data-n')); },
  'cash-opening'() {
    const s = openSheet({
      title: 'النقد الافتتاحي',
      body: '<p class="faint" style="margin-bottom:10px;font-size:.9rem">النقد الذي كان معك قبل أول حركة مسجّلة. «النقد في اليد» = هذا + كل حركات النقد.</p>' +
        `<input class="input money big-in" data-co data-money inputmode="numeric" value="${store.getSettings().cashOpening || ''}" placeholder="0" autocomplete="off">`,
      foot: `<button class="btn primary block big" data-save>${icon('check')}حفظ</button>`,
      onOpen(el) { hydrateMoney(el); },
    });
    s.el.querySelector('[data-save]').addEventListener('click', async () => {
      await store.setSettings({ cashOpening: moneyVal(s.el.querySelector('[data-co]')) || 0 });
      s.close('done');
      toast('حُفظ', { kind: 'ok' });
    });
  },
  dismiss(el, ctx) {
    let d = {};
    try { d = JSON.parse(localStorage.getItem(dismissKey) || '{}'); } catch (e) { d = {}; }
    d[el.getAttribute('data-id')] = dayKey(now());
    try { localStorage.setItem(dismissKey, JSON.stringify(d)); } catch (e) { /* لا شيء */ }
    haptic('light');
    ctx.schedule();
  },

  /* ---- الزبائن ---- */
  'cust-filter'(el, ctx) { const st = ctx.state('customers'); st.filter = el.getAttribute('data-v'); st.limit = 60; ctx.schedule(); },
  'cust-region'(el, ctx) { const st = ctx.state('customers'); st.region = el.getAttribute('data-v'); st.limit = 60; ctx.schedule(); },
  'cust-more'(el, ctx) { ctx.state('customers').limit += 60; ctx.schedule(); },
  'cust-sort'(el, ctx) {
    const st = ctx.state('customers');
    menuSheet('الترتيب', CUST_SORTS.map(([k, l]) => ({ icon: 'sort', label: l, on: st.sort === k, fn() { st.sort = k; ctx.schedule(); } })));
  },
  'go-cust'(el, ctx) {
    const st = ctx.state('customers', { filter: 'all', q: '', sort: 'debt', region: '', limit: 60 });
    st.filter = el.getAttribute('data-f') || 'all'; st.q = ''; st.region = ''; st.limit = 60;
    if (st.filter === 'late') st.sort = 'oldest';
    ctx.go('#/customers');
  },
  'go-region'(el, ctx) {
    const st = ctx.state('customers', { filter: 'all', q: '', sort: 'debt', region: '', limit: 60 });
    st.region = el.getAttribute('data-id'); st.filter = 'all'; st.q = '';
    ctx.go('#/customers');
  },
  'cust-new'() { customerForm({}); },
  'cust-tl-more'(el, ctx) { ctx.state('cust:' + el.getAttribute('data-id')).limit += 60; ctx.schedule(); },
  'cust-menu'(el, ctx) {
    const id = el.getAttribute('data-id');
    const c = M.cust(id);
    if (!c) return;
    menuSheet(c.name, [
      { icon: 'edit', c: 'c-blue', label: 'تعديل البيانات', sub: 'الاسم، الهاتف، المنطقة، السعر الخاص', fn() { customerForm({ id }); } },
      ...custMenuItems(id),
      { icon: c.pinned ? 'star' : 'star-fill', c: 'c-amber', label: c.pinned ? 'إلغاء «مهم»' : 'تعليمه زبونًا مهمًا', async fn() { await M.saveCustomer({ id, pinned: !c.pinned }); } },
      { icon: 'trash', c: 'c-red', cls: 't-red', label: 'حذف الزبون', sub: 'يمكن التراجع أو الاسترجاع من السلة', fn() { confirmDeleteCustomer(id, () => ctx.go('#/customers')); } },
    ]);
  },

  /* ---- المعامل (المرحلة 2) ---- */
  'fac-new'(el, ctx) { factoryForm({ after(f) { if (f) ctx.go('#/factory/' + f.id); } }); },
  'fac-swap'(el) { facSheet({ kind: 'fac_swap', factoryId: el && el.getAttribute('data-fid') }); },
  'fac-pay'(el) { facSheet({ kind: 'fac_pay', factoryId: el && el.getAttribute('data-fid') }); },
  'fac-debt'(el) { facSheet({ kind: 'fac_debt', factoryId: el && el.getAttribute('data-fid') }); },
  'fill-price'(el) { priceForm({ table: 'fillPrices', factoryId: el.getAttribute('data-fid') }); },
  'fac-tl-more'(el, ctx) { ctx.state('fac:' + el.getAttribute('data-id')).limit += 60; ctx.schedule(); },
  'fac-menu'(el, ctx) {
    const id = el.getAttribute('data-id');
    const f = M.fac(id);
    if (!f) return;
    menuSheet(f.name, [
      { icon: 'edit', c: 'c-blue', label: 'تعديل المعمل', sub: 'الاسم، الهاتف، الحصة، حد التنبيه', fn() { factoryForm({ id, after(r) { if (!r) ctx.go('#/factories'); } }); } },
      { icon: 'notes', c: 'c-blue', label: 'ملاحظة / تذكير', fn() { noteForm({ factoryId: id }); } },
      { icon: 'trash', c: 'c-red', cls: 't-red', label: 'حذف المعمل', sub: 'يمكن التراجع أو الاسترجاع من السلة', async fn() {
        const ok = await confirmBox({ title: 'حذف المعمل؟', text: 'حركاته تخرج من الحساب حتى تسترجعه. يمكنك التراجع.', ok: 'حذف', danger: true });
        if (!ok) return;
        const r = await M.deleteFactory(id);
        ctx.go('#/factories');
        toast('حُذف المعمل', { undo: () => store.undo(r.undo) });
      } },
    ]);
  },
  'order-new'(el) { orderForm({ factoryId: el && el.getAttribute('data-fid') }); },
  'order-edit'(el) { orderForm({ id: el.getAttribute('data-id') }); },

  /* ---- الملاحظات والتذكيرات ---- */
  'note-new'(el) { noteForm({ customerId: el && el.getAttribute('data-cid'), factoryId: el && el.getAttribute('data-fid') }); },
  'note-edit'(el) { noteForm({ id: el.getAttribute('data-id') }); },
  async 'note-done'(el) {
    const id = el.getAttribute('data-id');
    const n = store.get('notes', id);
    if (!n) return;
    const r = await M.setNoteDone(id, !n.done);
    haptic('success');
    if (!n.done) sfx.play('success');
    toast(n.done ? 'أُعيد فتح الملاحظة' : 'تم ✓ — ' + n.text, { kind: 'ok', undo: () => store.undo(r.undo) });
  },
  'notes-tab'(el, ctx) { ctx.state('notes').tab = el.getAttribute('data-v'); ctx.schedule(); },

  /* ---- التقارير والمصروفات ---- */
  'rep-tab'(el, ctx) { const st = ctx.state('reports'); st.tab = el.getAttribute('data-v'); st.off = 0; ctx.schedule(); },
  'rep-shift'(el, ctx) { const st = ctx.state('reports'); st.off = Math.min(0, st.off + +el.getAttribute('data-d')); haptic('light'); ctx.schedule(); },
  async 'rep-csv'(el, ctx) {
    const c = reportCsv(ctx.state('reports'));
    const r = await BK.saveBytes(c.name, 'text/csv', new TextEncoder().encode(c.text));
    if (r.ok) toast('صُدّر التقرير: ' + c.name, { kind: 'ok', ms: 3500 });
  },
  'exp-shift'(el, ctx) { const st = ctx.state('expenses', { off: 0 }); st.off = Math.min(0, st.off + +el.getAttribute('data-d')); haptic('light'); ctx.schedule(); },

  /* ---- جولة اليوم ---- */
  async 'route-region'(el) {
    const id = el.getAttribute('data-id');
    let sel = (store.getSettings().routeRegions || []).slice();
    if (!id) sel = [];
    else if (sel.indexOf(id) >= 0) sel = sel.filter((x) => x !== id);
    else sel.push(id);
    haptic('light');
    await store.setSettings({ routeRegions: sel });
  },
  'route-more'(el, ctx) { ctx.state('route').limit += 80; ctx.schedule(); },
  'route-need'(el, ctx) { const st = ctx.state('route'); st.onlyNeed = !st.onlyNeed; ctx.schedule(); },

  /* ---- الإشعارات ---- */
  async 'notif-toggle'(el) {
    const k = el.getAttribute('data-k');
    const cur = N.prefs();
    const on = !cur[k];
    if (on) await N.ensurePermission();
    await N.setPref(k, on);
    haptic('light');
  },
  async 'notif-perm'() { const ok = await N.ensurePermission(true); toast(ok ? 'الإشعارات مسموحة ✓' : 'لم يُسمح بالإشعارات — فعّلها من إعدادات الهاتف', { kind: ok ? 'ok' : 'err', ms: 4000 }); },
  async 'notif-exact'() { await N.openExactSettings(); },
  async 'notif-test'() { const r = await N.test(); toast(r, { icon: 'bell', ms: 4000 }); },
  async 'notif-time'(el) { await N.pickTime(el.getAttribute('data-k')); },
  'droid-settings'(el) { N.openSystem(el.getAttribute('data-k')); },
  async 'battery-done'() { await store.setSettings({ batteryGuideDone: true }); },

  /* ---- المناطق والأسعار ---- */
  'region-new'() { regionForm({}); },
  'region-edit'(el) { regionForm({ id: el.getAttribute('data-id') }); },
  async 'region-move'(el) { haptic('tick'); await moveRegion(el.getAttribute('data-id'), +el.getAttribute('data-d')); },
  'price-new'(el) { priceForm({ table: el.getAttribute('data-t'), typeId: el.getAttribute('data-type') || '' }); },
  'price-type'(el, ctx) { ctx.state('prices').typeId = el.getAttribute('data-id'); ctx.schedule(); },
  'price-edit'(el) { priceForm({ table: el.getAttribute('data-t'), id: el.getAttribute('data-id') }); },

  /* ---- السجل والسلة ---- */
  'log-tab'(el, ctx) { ctx.state('log').tab = el.getAttribute('data-v'); ctx.schedule(); },
  'log-group'(el, ctx) { const st = ctx.state('log'); st.group = el.getAttribute('data-v'); st.limit = 100; ctx.schedule(); },
  'log-more'(el, ctx) { ctx.state('log').limit += 100; ctx.schedule(); },
  async restore(el) {
    const t = el.getAttribute('data-t'), id = el.getAttribute('data-id');
    const r = store.get(t, id);
    const name = t === 'movements' ? 'الحركة' : (r && r.name) || '';
    let res;
    try { res = await store.restore(t, id, { log: { text: 'استرجاع: ' + name, kind: t === 'movements' ? (r && r.kind) : t.replace(/s$/, '') } }); } catch(e) { toast(e.message,{kind:'err'}); return; }
    if (!res) return;
    sfx.play('success'); haptic('success');
    toast('استُرجع: ' + name, { kind: 'ok', undo: () => store.undo(res.undo) });
  },

  /* ---- الترحيب ---- */
  'w-back'(el, ctx) { const st = ctx.state('welcome'); keepWelcome(el, st); st.step = Math.max(0, st.step - 1); ctx.schedule(); },
  async 'w-skip'(el, ctx) {
    await store.setSettings({ onboarded: true });
    ctx.go('#/', { replace: true });
  },
  'w-try'(el, ctx) { ctx.go('#/', { replace: true }); setTimeout(() => recSheet('أحمد أخذ قنينتين'), 250); },
  'w-done'(el, ctx) { ctx.go('#/', { replace: true }); },

  /* ---- النسخ الاحتياطي ---- */
  async 'bk-load'(el, ctx) {
    const st = ctx.state('backup');
    st.loading = true;
    try { st.list = await BK.listInternal(); } catch (e) { st.list = []; }
    st.loading = false;
    ctx.schedule(true);
  },
  async 'bk-now'(el, ctx) {
    await BK.makeInternal('daily');
    sfx.play('success');
    toast('أُخذت نسخة داخلية', { kind: 'ok' });
    ctx.state('backup').list = null;
    ctx.schedule();
  },
  async 'bk-export'(el) {
    el.disabled = true;
    try {
      const r = await BK.exportFile();
      if (r.ok) { sfx.play('success'); haptic('success'); toast('صُدّرت النسخة: ' + r.name, { kind: 'ok', ms: 4000 }); }
    } finally { el.disabled = false; }
  },
  'bk-import'(el, ctx) {
    const inp = document.getElementById('bk-file');
    if (!inp) return;
    inp.value = '';
    inp.onchange = async () => {
      const f = inp.files && inp.files[0];
      if (!f) return;
      const r = await BK.readPicked(f);
      restoreSheet(r, ctx, f.name);
    };
    inp.click();
  },
  async 'bk-restore-internal'(el, ctx) {
    const name = el.getAttribute('data-name');
    let r;
    try { r = await BK.readInternal(name); } catch (e) { r = { ok: false, error: e.message }; }
    restoreSheet(r, ctx, name);
  },

  /* ---- تجربة المكوّنات (للمطوّر) ---- */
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

/* ---------------- معاينة الاستعادة ---------------- */
const TBL_L = [['customers', 'زبون'], ['movements', 'حركة'], ['regions', 'منطقة'], ['factories', 'معمل'], ['prices', 'فترة سعر'], ['notes', 'ملاحظة'], ['orders', 'طلبية']];
function restoreSheet(r, ctx, fname) {
  if (!r.ok) {
    haptic('error'); sfx.play('error');
    toast(r.error || 'ملف غير صالح', { kind: 'err', ms: 5000 });
    return;
  }
  if (store.syncState().cfg) {
    confirmBox({title:'نسخة محلية قديمة',text:'قد تحتوي النسخة على بيانات قديمة أو تجريبية. لن ندمجها مع السحابة أو نستبدل الدفتر الحالي بها، حفاظًا على بياناتك.',ok:'فهمت'}); return;
  }
  const c = r.meta.counts;
  const cur = { customers: M.customers().length, movements: store.all('movements').length };
  const s = openSheet({
    title: 'استعادة نسخة',
    body: `<div class="dt-head"><span class="ri c-green">${icon('backup')}</span><div><b>${esc(fname || 'نسخة')}</b>` +
      `<span>أُخذت ${r.meta.at ? esc(fmtDate(r.meta.at, true)) : 'بتاريخ غير معروف'}</span></div></div>` +
      '<div class="kvs">' + TBL_L.map(([t, l]) => `<div class="kv"><span>${l}</span><b>${fmtNum(c[t] || 0)}</b></div>`).join('') + '</div>' +
      `<p class="faint" style="font-size:.85rem;margin:10px 4px">الآن في الهاتف: ${fmtNum(cur.customers)} زبون و${fmtNum(cur.movements)} حركة. تُؤخذ نسخة من الوضع الحالي تلقائيًا قبل أي تغيير.</p>` +
      `<button class="btn block big" data-merge style="margin-top:6px">${icon('refresh')}دمج مع الموجود</button>` +
      '<p class="faint" style="font-size:.8rem;margin:6px 4px 14px">يضيف الجديد، وعند التعارض يبقى الأحدث تعديلًا.</p>' +
      '<div class="box-title">أو استبدال كامل (يمسح الموجود ويضع النسخة مكانه)</div>' +
      '<input class="input" data-confirm placeholder="اكتب كلمة: استبدال" autocomplete="off">' +
      `<button class="btn danger block big" data-replace style="margin-top:10px" disabled>${icon('restore')}استبدال كامل</button>`,
    onOpen(el) {
      const inp = el.querySelector('[data-confirm]');
      const rb = el.querySelector('[data-replace]');
      inp.addEventListener('input', () => { rb.disabled = inp.value.trim() !== 'استبدال'; });
    },
  });
  const run = async (mode, btn) => {
    btn.disabled = true;
    try {
      const res = await BK.applyRestore(r, mode);
      s.close('done');
      sfx.play('success'); haptic('success');
      toast(mode === 'replace' ? 'استُعيدت النسخة بالكامل' : `دُمجت النسخة: ${res.added} جديد، ${res.updated} محدّث`, { kind: 'ok', ms: 5000 });
      ctx.state('backup').list = null;
      ctx.applyTheme();
      if (/^#\/welcome/.test(location.hash)) ctx.go('#/');
      ctx.schedule();
    } catch (e) {
      btn.disabled = false;
      toast('تعذّرت الاستعادة: ' + e.message, { kind: 'err' });
    }
  };
  s.el.querySelector('[data-merge]').addEventListener('click', (e) => run('merge', e.currentTarget));
  s.el.querySelector('[data-replace]').addEventListener('click', (e) => run('replace', e.currentTarget));
}

/* ---------------- الترحيب: حفظ الخطوات ---------------- */
function keepWelcome(el, st) {
  const f = document.getElementById('w-form');
  if (!f) return;
  new FormData(f).forEach((v, k) => { st[k] = /^(full|empty|atFac)$/.test(k) ? +v || 0 : v; });
}
async function finishWelcome(st) {
  const price = parseIntSafe(st.price) || 0, fill = parseIntSafe(st.fill) || 0, cash = parseIntSafe(st.cash) || 0;
  const day = dayKey(now());
  if (price) await M.savePeriod('prices', { id: store.stampNew({}).id, typeId: M.typeId(), price, from: day }, 'سعر القنينة ' + fmtMoney(price) + ' من ' + fmtDay(day));
  if (fill) await M.savePeriod('fillPrices', { id: store.stampNew({}).id, typeId: M.typeId(), price: fill, from: day, factoryId: '' }, 'سعر التعبئة ' + fmtMoney(fill) + ' من ' + fmtDay(day));
  const facName = String(st.facName || '').trim();
  if (facName || st.atFac > 0) {
    const name = facName || 'المعمل';
    if (st.atFac > 0) await M.record({ kind: 'fac_send', empty: st.atFac, opening: true, note: 'رصيد سابق' }, { newFactory: { name } });
    else await store.put('factories', { name }, { log: { text: 'معمل جديد: ' + name, kind: 'factory' } });
  }
  await store.setSettings({
    onboarded: true, shopName: String(st.shopName || '').trim(),
    stockOpening: { full: st.full || 0, empty: st.empty || 0 }, cashOpening: cash,
  });
}

/* ---------------- النماذج ---------------- */
Object.keys(actions3).forEach((k) => { actions[k] = actions3[k]; });
Object.keys(actions4).forEach((k) => { actions[k] = actions4[k]; });

export const forms = {
  async welcome(data, form, ctx) {
    const st = ctx.state('welcome');
    keepWelcome(form, st);
    if (st.step === 3) {
      await finishWelcome(st);
      sfx.play('success'); haptic('success');
    }
    st.step = Math.min(4, st.step + 1);
    window.scrollTo(0, 0);
    ctx.schedule();
  },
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
      // رابط داخل شيت: يُغلق الشيت ثم ينتقل
      const sh = nav.closest('.sheet');
      if (sh) ctx.closeSheetOf(sh);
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
  // ربط الحقول بحالة الشاشة: data-bind="customers.q". data-live="#sel" ← يُحدَّث ذلك الجزء وحده (بلا فقد التركيز)
  const patchers = {};
  document.addEventListener('input', (e) => {
    const t = e.target;
    const b = t.getAttribute && t.getAttribute('data-bind');
    if (b) {
      const parts = b.split('.');
      ctx.state(parts[0])[parts[1]] = t.value;
      if (t.hasAttribute('data-render') && e.type === 'input' && t.type === 'date') { ctx.schedule(); return; }
      const sel = t.getAttribute('data-live');
      if (sel && LIVE[sel]) {
        if (!patchers[sel]) {
          patchers[sel] = debounce(() => {
            const box = document.querySelector(sel);
            if (box) box.innerHTML = LIVE[sel](ctx);
          }, 120);
        }
        patchers[sel]();
      }
    }
    // حفظ قيمة المُدرِج في صفحة التجربة لتُستعاد عند الرجوع
    if (t.type === 'hidden' && t.name === 'qty' && t.closest('#view')) ctx.state('dev', { qty: 3 }).qty = +t.value;
  });
  // إعدادات نصية: <input data-setting="shopName"> تُحفظ عند مغادرة الحقل
  document.addEventListener('change', (e) => {
    const t = e.target;
    const k = t.getAttribute && t.getAttribute('data-setting');
    if (!k) return;
    let v = t.value.trim();
    if (k === 'shopPhone') v = toLatin(v).replace(/[^\d+]/g, '');
    store.setSettings({ [k]: v }).then(() => toast('حُفظ', { kind: 'ok', ms: 1500 }));
  });
}
