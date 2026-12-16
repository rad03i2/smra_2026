// إجراءات المرحلة 3 (data-act): الصوت، الوصل والطباعة، واتساب، جهات الاتصال، المجلد الخارجي، القفل، التحديث، البحث.
// تُدمج في جدول actions داخل forms.js.
import { icon, toast, openSheet, confirmBox } from './ui.js';
import { esc } from './util.js';
import { haptic, sfx } from './fx.js';
import * as store from './store.js';
import * as M from './model.js';
import { recSheet } from './rec.js';
import { statementSheet, waSheet, searchSheet } from './sheets3.js';
import * as PR from './print.js';
import * as SH from './share.js';
import * as LK from './lock.js';
import * as UP from './update.js';
import * as BK from './backup.js';
import { demoBlocks, draw } from './receipt.js';

const cid = (el) => (el && el.getAttribute('data-cid')) || null;

export const actions3 = {
  'rec-voice'() { haptic('light'); recSheet('', { voice: true }); },
  search(el, ctx) { haptic('light'); searchSheet(ctx); },
  statement(el) { statementSheet(cid(el)); },
  wa(el) { waSheet(cid(el)); },
  async 'hide-amt'(el, ctx) {
    await store.setSettings({ hideAmounts: !store.getSettings().hideAmounts });
    haptic('light');
    ctx.applyTheme();
  },

  /* ---- واتساب ---- */
  'wa-template'() {
    const cur = store.getSettings().waTemplate || SH.DEFAULT_TEMPLATE;
    const s = openSheet({
      title: 'رسالة تذكير الدين',
      body: '<p class="faint" style="font-size:.85rem;margin-bottom:8px">تُستبدل الكلمات بين القوسين تلقائيًا: {الاسم} {المبلغ} {الأمانة} {المحل}</p>' +
        `<textarea class="input" rows="5" data-tpl>${esc(cur)}</textarea>` +
        '<div class="sub-l">معاينة</div><div class="note info" data-prev></div>',
      foot: `<div class="btn-row"><button class="btn primary big" data-save>${icon('check')}حفظ</button><button class="btn big" data-reset>الافتراضي</button></div>`,
      onOpen(el) {
        const ta = el.querySelector('[data-tpl]');
        const prev = () => { el.querySelector('[data-prev]').textContent = SH.fillTemplate(ta.value, { name: 'أحمد' }, { B: 75000, H: 2 }); };
        ta.addEventListener('input', prev);
        prev();
        el.addEventListener('click', async (e) => {
          if (e.target.closest('[data-reset]')) { ta.value = SH.DEFAULT_TEMPLATE; prev(); return; }
          if (!e.target.closest('[data-save]')) return;
          await store.setSettings({ waTemplate: ta.value.trim() || SH.DEFAULT_TEMPLATE });
          toast('حُفظ القالب', { kind: 'ok' });
          s.close('saved');
        });
      },
    });
  },
  async 'contacts-export'(el) {
    const list = SH.contactList();
    if (!list.length) { toast('لا يوجد زبائن بأرقام هواتف', { kind: 'err' }); return; }
    const ok = await confirmBox({ title: 'تصدير الأرقام', text: `يُضاف ${list.length} رقمًا إلى جهات الهاتف (الموجود مسبقًا يُتخطّى). هذا يجعل واتساب يفتح محادثة الزبون مع صورة الوصل.`, ok: 'تصدير' });
    if (!ok) return;
    if (el) el.disabled = true;
    try {
      const r = await SH.exportContacts((p) => toast(`جارٍ التصدير… ${p.done} من ${p.total}`, { ms: 1500 }));
      if (r.browser) toast('تصدير جهات الاتصال يعمل داخل التطبيق على الهاتف', { kind: 'err' });
      else { sfx.play('success'); toast(`أُضيف ${r.added} — موجود مسبقًا ${r.skipped}${r.failed ? ' — فشل ' + r.failed : ''}`, { kind: 'ok', ms: 5000 }); }
    } catch (e) {
      toast(e.code === 'DENIED' ? 'لم يُسمح بالوصول إلى جهات الاتصال' : 'تعذّر التصدير: ' + (e.message || e), { kind: 'err' });
    } finally { if (el) el.disabled = false; }
  },

  /* ---- الطابعة ---- */
  async 'printer-pick'(el, ctx) {
    const s = openSheet({
      title: 'اختر الطابعة',
      body: '<div data-list><p class="faint">جارٍ البحث في الأجهزة المقترنة…</p></div>' +
        `<p class="faint" style="font-size:.82rem;margin-top:10px">لا تظهر طابعتك؟ شغّلها واقرنها أولًا من إعدادات البلوتوث (الرمز غالبًا 0000 أو 1234).</p>` +
        `<button class="btn block" style="margin-top:8px" data-bt>${icon('bluetooth')}إعدادات البلوتوث</button>`,
      onOpen(box) {
        const list = box.querySelector('[data-list]');
        PR.listPrinters().then((r) => {
          if (r.browser) { list.innerHTML = '<p class="faint">قائمة الطابعات تظهر داخل التطبيق على الهاتف.</p>'; return; }
          if (!r.enabled) { list.innerHTML = `<div class="note warn">${icon('bluetooth')}<span>البلوتوث مطفأ — شغّله ثم أعد المحاولة.</span></div>`; return; }
          const ds = (r.devices || []).slice().sort((a, b) => (b.printer ? 1 : 0) - (a.printer ? 1 : 0));
          const cur = PR.printer();
          list.innerHTML = ds.length ? '<div class="list" style="box-shadow:none">' + ds.map((d, i) =>
            `<div class="set-item tap row" data-i="${i}"><span class="si ${d.printer ? 'c-green' : 'c-gray'}">${icon(d.printer ? 'printer' : 'bluetooth')}</span>` +
            `<span class="st"><b>${esc(d.name)}</b><span class="ltr">${esc(d.address)}</span></span>${cur && cur.address === d.address ? icon('check', 't-green') : ''}</div>`).join('') + '</div>'
            : '<p class="faint">لا أجهزة مقترنة.</p>';
          list.addEventListener('click', async (e) => {
            const t = e.target.closest('[data-i]');
            if (!t) return;
            const d = ds[+t.getAttribute('data-i')];
            await store.setSettings({ printer: { name: d.name, address: d.address } });
            s.close('picked');
            toast('الطابعة: ' + d.name, { kind: 'ok', icon: 'printer' });
            ctx.schedule();
          });
        }).catch((e) => {
          list.innerHTML = `<div class="note warn">${icon('alert')}<span>${esc(e.code === 'DENIED' ? 'لم يُسمح بالوصول إلى البلوتوث — فعّله من إعدادات التطبيق' : (e.message || String(e)))}</span></div>`;
        });
        box.querySelector('[data-bt]').addEventListener('click', () => PR.openBtSettings());
      },
    });
  },
  'bt-settings'() { PR.openBtSettings(); },
  async 'printer-test'(el) {
    if (el) el.disabled = true;
    try { await PR.printSpec(demoBlocks()); } finally { if (el) el.disabled = false; }
  },
  async 'receipt-demo'() {
    const cv = await draw(demoBlocks(), false);
    openSheet({ title: 'معاينة الوصل', cls: 'rc-sheet', body: `<div class="rc-box"><img class="rc-img" alt="" src="${cv.toDataURL('image/png')}"></div>` });
  },

  /* ---- النسخ الخارجي ---- */
  async 'bk-share'(el) {
    if (el) el.disabled = true;
    try { await BK.shareBackup(); } catch (e) { toast('تعذّرت المشاركة: ' + (e.message || e), { kind: 'err' }); } finally { if (el) el.disabled = false; }
  },
  async 'bk-folder'(el, ctx) {
    try {
      const r = await BK.pickFolder();
      if (r) { sfx.play('success'); toast('ستُحفظ نسخة يومية تلقائيًا في: ' + r.name, { kind: 'ok', ms: 5000 }); ctx.schedule(); }
    } catch (e) { toast(e.message || String(e), { kind: 'err', ms: 4500 }); }
  },
  async 'bk-folder-now'(el, ctx) {
    if (el) el.disabled = true;
    try { const r = await BK.writeExternal(); if (r) toast('كُتبت النسخة: ' + r.name, { kind: 'ok' }); ctx.schedule(); }
    catch (e) { toast(e.code === 'NOPERM' ? 'انتهى إذن المجلد — اختره من جديد' : 'تعذّرت الكتابة: ' + (e.message || e), { kind: 'err' }); ctx.schedule(); }
    finally { if (el) el.disabled = false; }
  },
  async 'bk-folder-off'(el, ctx) {
    const ok = await confirmBox({ title: 'إيقاف النسخ للمجلد', text: 'لن تُكتب نسخ جديدة في المجلد. النسخ الموجودة فيه تبقى.', ok: 'إيقاف', danger: true });
    if (!ok) return;
    await BK.forgetFolder();
    ctx.schedule();
  },

  /* ---- القفل ---- */
  async 'lock-on'(el, ctx) { if (await LK.enable(el.getAttribute('data-mode'))) ctx.schedule(); },
  async 'lock-off'(el, ctx) { if (await LK.disable()) ctx.schedule(); },
  async 'lock-pin'(el, ctx) { if (await LK.pinSetup()) { toast('تغيّر الرمز', { kind: 'ok' }); ctx.schedule(); } },
  'lock-now'() { LK.lockNow(); },

  /* ---- التحديث ---- */
  'upd-check'(el, ctx) { if (!/^#\/update/.test(location.hash)) ctx.go('#/update'); UP.checkNow(); },
  'upd-install'() { UP.install(); },
  'upd-browser'() { UP.openInBrowser(); },
};

/** إضافات قائمة الزبون (⋮) */
export function custMenuItems(id) {
  const c = M.cust(id);
  return [
    { icon: 'statement', c: 'c-blue', label: 'كشف حساب', sub: 'صورة للطباعة أو واتساب', fn() { statementSheet(id); } },
    { icon: 'whatsapp', c: 'c-green', label: M.cstat(id).B > 0 ? 'تذكير بالدين (واتساب)' : 'رسالة واتساب', sub: c && c.phone ? '' : 'لا يوجد رقم', fn() { waSheet(id); } },
  ];
}
