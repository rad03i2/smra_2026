// إجراءات المرحلة 4 (تُدمج في actions داخل forms.js): أنواع القناني، النقل بين السيارة والمخزن، التصدير.
import { icon, toast, openSheet, confirmBox, stepper, moneyVal, hydrateMoney } from './ui.js';
import { esc, fmtMoney, dayKey, now } from './util.js';
import { haptic, sfx } from './fx.js';
import * as store from './store.js';
import * as M from './model.js';
import { transferSheet } from './dims.js';
import * as EX from './export.js';
import * as V from './voice.js';
import { VS, refreshVoice, wireVoiceDl } from './views4.js';
import { recSheet } from './rec.js';

const q = (el, s) => el.querySelector(s);
function fail(msg) { haptic('error'); sfx.play('error'); toast(msg, { kind: 'err' }); }

/** نوع قنينة جديد أو تعديله (الاسم، الاختصار، وعند الإنشاء: العدد الموجود الآن وسعره) */
export function typeForm(o) {
  o = o || {};
  const t = o.id ? store.get('cylTypes', o.id) : null;
  const isDef = t && t.id === M.typeId();
  const body =
    `<div class="field"><label>اسم النوع *</label><input class="input" name="name" value="${esc(t ? t.name : '')}" placeholder="مثلًا: قنينة صناعية" autocomplete="off"></div>` +
    `<div class="field"><label>اسم مختصر (للشرائح والوصل)</label><input class="input" name="short" value="${esc(t && t.short ? t.short : '')}" placeholder="مثلًا: صناعية" autocomplete="off"></div>` +
    (t ? '' :
      '<p class="faint" style="font-size:.85rem;margin:0 4px 10px">كم عندك من هذا النوع الآن؟ (نقطة البداية)</p>' +
      `<div class="row2"><div class="field"><label>ممتلئة</label>${stepper('full', 0, { min: 0, max: 9999, small: true })}</div>` +
      `<div class="field"><label>فارغة</label>${stepper('empty', 0, { min: 0, max: 9999, small: true })}</div></div>` +
      '<div class="field"><label>سعر القنينة من هذا النوع (اختياري)</label><input class="input money" name="price" data-money inputmode="numeric" autocomplete="off" placeholder="يُسأل عند البيع إن تُرك"></div>' +
      '<div class="field"><label>سعر تعبئتها في المعمل (اختياري)</label><input class="input money" name="fill" data-money inputmode="numeric" autocomplete="off" placeholder="لحساب الربح"></div>') +
    (t && !isDef && !t.archived ? `<button type="button" class="btn block" data-def style="margin-bottom:8px">${icon('star')}اجعله النوع الافتراضي</button>` : '') +
    (t && isDef ? '<p class="faint" style="font-size:.85rem">هذا هو النوع الافتراضي (يُختار تلقائيًا في البيع).</p>' : '');
  const foot = `<div class="btn-row"><button class="btn primary big" data-save>${icon('check')}${t ? 'حفظ' : 'إضافة النوع'}</button>` +
    (t && !isDef ? `<button class="btn big${t.archived ? '' : ' danger-t'}" data-arch>${icon(t.archived ? 'restore' : 'inbox')}${t.archived ? 'إرجاع' : 'أرشفة'}</button>` : '') + '</div>';
  return openSheet({
    title: t ? 'تعديل النوع' : 'نوع قنينة جديد', body, foot,
    onOpen(el, sheet) {
      hydrateMoney(el);
      if (!t) setTimeout(() => q(el, '[name=name]').focus(), 120);
      el.addEventListener('click', async (e) => {
        if (e.target.closest('[data-def]')) {
          await M.setDefaultType(t.id);
          sheet.close('done'); sfx.play('success');
          toast('صار «' + t.name + '» النوع الافتراضي', { kind: 'ok' });
          return;
        }
        if (e.target.closest('[data-arch]')) {
          if (!t.archived) {
            const s = M.tstat(t.id);
            const ok = await confirmBox({ title: 'أرشفة النوع؟', text: `يختفي من الاختيار، وتبقى حركاته وأرقامه محسوبة${s.F + s.E + s.AF + s.H ? ' (عندك منه ' + (s.F + s.E + s.AF + s.H) + ' قنينة)' : ''}. يمكنك إرجاعه.`, ok: 'أرشفة' });
            if (!ok) return;
          }
          const r = await M.saveType({ id: t.id, archived: !t.archived });
          sheet.close('done');
          toast(t.archived ? 'أُرجع النوع' : 'أُرشف النوع', { kind: 'ok', undo: () => store.undo(r.undo) });
          return;
        }
        if (!e.target.closest('[data-save]')) return;
        const name = q(el, '[name=name]').value.trim();
        if (!name) return fail('اكتب اسم النوع');
        const dup = store.all('cylTypes').find((x) => x.id !== (t && t.id) && x.name.trim() === name);
        if (dup) return fail('يوجد نوع بهذا الاسم');
        const rec = { name, short: q(el, '[name=short]').value.trim() || null };
        if (t) rec.id = t.id;
        const open = t ? null : { full: +q(el, '[name=full]').value || 0, empty: +q(el, '[name=empty]').value || 0 };
        const r = await M.saveType(rec, open);
        if (!t) {
          const day = dayKey(now());
          const price = moneyVal(q(el, '[name=price]'));
          const fill = moneyVal(q(el, '[name=fill]'));
          if (price) await M.savePeriod('prices', { id: store.stampNew({}).id, typeId: r.rec.id, price, from: day }, 'سعر ' + name + ' ' + fmtMoney(price));
          if (fill) await M.savePeriod('fillPrices', { id: store.stampNew({}).id, typeId: r.rec.id, price: fill, from: day, factoryId: '' }, 'سعر تعبئة ' + name + ' ' + fmtMoney(fill));
        }
        sheet.close('done');
        sfx.play('success');
        toast(t ? 'حُفظ النوع' : 'أُضيف النوع «' + name + '» — يظهر اختياره الآن في البيع والمعمل', { kind: 'ok', ms: 4500, undo: t ? () => store.undo(r.undo) : null });
      });
    },
  });
}

export const actions4 = {
  'voice-dl'(el, ctx) {
    wireVoiceDl(ctx);
    const model = VS.st && VS.st.model;
    V.downloadLang(model).then((r) => {
      VS.via = r.via;
      if (r.started) { VS.dl = { state: 'progress', progress: 0 }; toast('بدأ تنزيل العربية', { kind: 'ok' }); }
      else if (r.via === 'settings') toast('اختر Google ← الكلام ← اللغات بلا اتصال ← العربية', { ms: 8000, icon: 'info' });
      else toast('هذه الميزة في التطبيق على الهاتف', { icon: 'info' });
      ctx.schedule();
    }).catch((e) => toast('تعذّر: ' + (e.message || e), { kind: 'err' }));
  },
  'voice-refresh'(el, ctx) { VS.st = null; refreshVoice(ctx); ctx.schedule(); },
  'voice-test'() { recSheet('', { voice: true }); },
  'type-new'() { typeForm(); },
  'type-edit'(el) { typeForm({ id: el.getAttribute('data-id') }); },
  transfer(el) { transferSheet({ from: el.getAttribute('data-from') || 'wh' }); },
  async 'export-xlsx'(el) {
    el.disabled = true;
    try {
      const r = await EX.exportXlsx();
      if (r.ok) toast('صُدّر الملف: ' + r.name, { kind: 'ok', ms: 4000 });
    } catch (e) {
      toast('تعذّر التصدير: ' + (e.message || e), { kind: 'err' });
    } finally { el.disabled = false; }
  },
  async 'export-csv'(el) {
    try {
      const r = await EX.exportCsv(el.getAttribute('data-what'));
      if (r.ok) toast('صُدّر الملف: ' + r.name, { kind: 'ok', ms: 4000 });
    } catch (e) {
      toast('تعذّر التصدير: ' + (e.message || e), { kind: 'err' });
    }
  },
};
