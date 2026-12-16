// المرحلة 4: أبعاد الحركة — نوع القنينة والموقع (السيارة/المخزن).
// تظهر الشرائح فقط حين يكون لها معنى: أكثر من نوع فعّال (M.multi) أو تفعيل المخزن (M.useWh).
// الاستعمال في أي شيت:  html += typeField(st) + locField(st, 'sale');  ثم bindDims(el, st, refresh)  و mv = Object.assign(mv, dimsOf(st)).
import { icon, toast, openSheet, stepper, quickNums } from './ui.js';
import { esc, fmtNum, now } from './util.js';
import { haptic, sfx } from './fx.js';
import * as store from './store.js';
import * as M from './model.js';
import { describe } from './kinds.js';

const LKEY = 'gas.loc.';
function lastLoc(group) {
  try { return localStorage.getItem(LKEY + group) === 'wh' ? 'wh' : 'car'; } catch (e) { return 'car'; }
}
function keepLoc(group, v) { try { localStorage.setItem(LKEY + group, v); } catch (e) { /* لا شيء */ } }

/** يضبط st.typeId وst.loc الافتراضيين (من الحركة القديمة عند التعديل) */
export function initDims(st, old, group, o) {
  o = o || {};
  st.typeId = (old && old.typeId) || o.typeId || st.typeId || M.typeId();
  st.loc = (old && old.loc) || o.loc || st.loc || lastLoc(group || 'sale');
  st.locGroup = group || 'sale';
  return st;
}

export function typeField(st) {
  if (!M.multi()) return '';
  return '<div class="field"><label>نوع القنينة</label><div class="chips wrap" data-types>' +
    M.types().map((t) => `<button type="button" class="chip${t.id === st.typeId ? ' on' : ''}" data-tid="${t.id}">${icon('tank', 's')}${esc(t.short || t.name)}</button>`).join('') +
    '</div></div>';
}

export function locField(st, label) {
  if (!M.useWh()) return '';
  return `<div class="field"><label>${esc(label || 'من')}</label><div class="seg" data-locs>` +
    `<button type="button" data-loc="car"${st.loc === 'car' ? ' class="on"' : ''}>${icon('truck', 's')}السيارة</button>` +
    `<button type="button" data-loc="wh"${st.loc === 'wh' ? ' class="on"' : ''}>${icon('warehouse', 's')}المخزن</button></div></div>`;
}

export function paintDims(el, st) {
  Array.prototype.forEach.call(el.querySelectorAll('[data-tid]'), (b) => b.classList.toggle('on', b.getAttribute('data-tid') === st.typeId));
  Array.prototype.forEach.call(el.querySelectorAll('[data-loc]'), (b) => b.classList.toggle('on', b.getAttribute('data-loc') === st.loc));
}

/** نقرة على شريحة نوع/موقع ← تحديث الحالة ثم refresh(changed) */
export function bindDims(el, st, refresh) {
  el.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tid],[data-loc]');
    if (!t || !el.contains(t)) return;
    if (t.hasAttribute('data-tid')) {
      st.typeId = t.getAttribute('data-tid');
      if (!st.priceEdited) st.price = null;
      refresh('type');
    } else {
      st.loc = t.getAttribute('data-loc');
      keepLoc(st.locGroup, st.loc);
      refresh('loc');
    }
    paintDims(el, st);
  });
}

/** الحقول التي تُحفظ على الحركة */
export function dimsOf(st) {
  const r = { typeId: st.typeId || M.typeId() };
  if (M.useWh()) r.loc = st.loc === 'wh' ? 'wh' : 'car';
  return r;
}

/** المتوفر للحالة: { F, E } حسب النوع والموقع المختارين */
export function avail(st) {
  const tid = M.multi() ? st.typeId : null;
  if (M.useWh()) return M.stockAt(st.loc, tid);
  if (tid) { const t = M.tstat(tid); return { F: t.F, E: t.E }; }
  const x = M.ix();
  return { F: x.F, E: x.E };
}

/** سطر «من السيارة: 12 ممتلئة · 3 قشر» */
export function availLine(st) {
  if (!M.useWh() && !M.multi()) return '';
  const a = avail(st);
  const where = M.useWh() ? (st.loc === 'wh' ? 'في المخزن' : 'في السيارة') : 'المتوفر';
  const t = M.multi() ? ' (' + M.typeName(st.typeId, true) + ')' : '';
  return `${where}${t}: ${fmtNum(a.F)} ممتلئة · ${fmtNum(a.E)} قشر`;
}

/* ---------------- نقل بين السيارة والمخزن ---------------- */
export function transferSheet(o) {
  o = o || {};
  const old = o.editId ? store.get('movements', o.editId) : null;
  const st = {
    from: old ? (old.from === 'wh' ? 'wh' : 'car') : (o.from || 'wh'),
    full: old ? old.full || 0 : (o.full != null ? o.full : 0), empty: old ? old.empty || 0 : (o.empty || 0),
    typeId: old ? old.typeId : (o.typeId || M.typeId()), loc: 'car', locGroup: 'transfer',
    note: old ? old.note || '' : '', at: old ? old.at : now(),
  };
  const body =
    '<div class="seg" data-dir style="margin-bottom:12px">' +
    `<button type="button" data-from="wh">${icon('truck', 's')}تحميل للسيارة</button>` +
    `<button type="button" data-from="car">${icon('warehouse', 's')}تنزيل للمخزن</button></div>` +
    typeField(st) +
    `<div class="field"><label>ممتلئة</label>${stepper('full', st.full, { min: 0, max: 9999 })}${quickNums('full', [5, 10, 20, 30, 50], st.full)}</div>` +
    `<div class="field"><label>فارغة (قشر)</label>${stepper('empty', st.empty, { min: 0, max: 9999, small: true })}</div>` +
    '<div class="line" data-line></div>';
  const foot = `<button class="btn primary block big" data-save>${icon('check')}${old ? 'حفظ التعديل' : 'تسجيل النقل'}</button>`;
  return openSheet({
    title: old ? 'تعديل النقل' : 'نقل بين السيارة والمخزن', body, foot, cls: 'mv-sheet',
    onOpen(el, sheet) {
      const refresh = () => {
        Array.prototype.forEach.call(el.querySelectorAll('[data-from]'), (b) => b.classList.toggle('on', b.getAttribute('data-from') === st.from));
        const tid = M.multi() ? st.typeId : null;
        const a = M.stockAt(st.from, tid);
        let fa = a.F, ea = a.E;
        if (old && old.from === st.from) { fa += old.full || 0; ea += old.empty || 0; }
        const to = st.from === 'car' ? 'wh' : 'car';
        const warn = st.full > fa || st.empty > ea ? ` <span class="t-amber">(أكثر من الموجود في ${M.LOC_NAME[st.from]})</span>` : '';
        el.querySelector('[data-line]').innerHTML = `في ${M.LOC_NAME[st.from]}: ${fmtNum(fa)} ممتلئة · ${fmtNum(ea)} قشر ← تنتقل إلى ${M.LOC_NAME[to]}${warn}`;
      };
      el.addEventListener('click', (e) => {
        const t = e.target.closest('[data-from],[data-save]');
        if (!t) return;
        if (t.hasAttribute('data-from')) { st.from = t.getAttribute('data-from'); refresh(); } else save();
      });
      el.addEventListener('input', (e) => {
        if (e.target.name === 'full') st.full = +e.target.value;
        else if (e.target.name === 'empty') st.empty = +e.target.value;
        else return;
        refresh();
      });
      bindDims(el, st, refresh);
      refresh();
      async function save() {
        if (!st.full && !st.empty) { toast('اكتب العدد', { kind: 'err' }); return; }
        const mv = { kind: 'transfer', at: st.at, full: st.full, empty: st.empty, from: st.from, to: st.from === 'car' ? 'wh' : 'car', typeId: st.typeId, note: st.note, source: 'form' };
        try {
          const r = old ? await M.updateMove(old.id, mv) : await M.record(mv);
          sheet.close('done');
          sfx.play('success'); haptic('success');
          toast((old ? 'عُدّل: ' : 'سُجّل: ') + describe(mv, ''), { kind: 'ok', undo: old ? null : () => store.undo(r.undo) });
        } catch (err) { toast('تعذّر الحفظ: ' + err.message, { kind: 'err' }); }
      }
    },
  });
}
