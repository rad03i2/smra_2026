// شيتات المرحلة 3: معاينة الوصل وكشف الحساب (طباعة/واتساب/مشاركة)، تذكير الدين بواتساب، البحث الشامل.
import { icon, toast, openSheet } from './ui.js';
import { esc, fmtNum, fmtDate, normAr, iqPhone } from './util.js';
import * as store from './store.js';
import * as M from './model.js';
import { haptic } from './fx.js';
import { moveBlocks, statementBlocks, draw, canvasB64, PERIODS, creditLine } from './receipt.js';
import { describe } from './kinds.js';
import * as PR from './print.js';
import * as SH from './share.js';

function previewHtml(cv) {
  return `<img class="rc-img" alt="الوصل" src="${cv.toDataURL('image/png')}">`;
}
function actsHtml(phone) {
  const wa = iqPhone(phone);
  return `<div class="rc-acts"><button type="button" class="btn big" data-print>${icon('printer')}طباعة</button>` +
    (wa ? `<button type="button" class="btn big wa-btn" data-wa>${icon('whatsapp')}واتساب</button>` : '') +
    `<button type="button" class="btn big" data-share>${icon('share')}مشاركة صورة</button></div><button type="button" class="btn block" style="margin-top:8px" data-share-text>${icon('statement')} مشاركة الوصف كنص</button>` +
    (phone && !wa ? '<p class="faint" style="font-size:.8rem;margin-top:6px">رقم الزبون ليس رقمًا عراقيًا صحيحًا لواتساب.</p>' : '') +
    (wa ? '<p class="faint" style="font-size:.78rem;margin-top:6px">واتساب يفتح محادثة الزبون مع الصورة إن كان رقمه محفوظًا في جهات الهاتف (الإعدادات ← تصدير الأرقام).</p>' : '');
}

/** يربط أزرار المعاينة. getSpec() ← { blocks, name } */
function bindActs(el, getSpec, phone, caption) {
  el.addEventListener('click', async (e) => {
    const t = e.target.closest('[data-print],[data-wa],[data-share],[data-share-text]');
    if (!t || t.disabled) return;
    haptic('light');
    const spec = getSpec();
    t.disabled = true;
    try {
      if (t.hasAttribute('data-print')) await PR.printSpec(spec);
      else if (t.hasAttribute('data-share-text')) { const r=await SH.shareText(spec.description || caption); if(r && r.copied) toast('نُسخ الوصف'); }
      else {
        const cv = await draw(spec, false);
        const b64 = canvasB64(cv);
        if (t.hasAttribute('data-wa')) await SH.waImage(phone, spec.name, b64, spec.description || caption);
        else await SH.shareFile(spec.name, 'image/png', b64, spec.description || caption);
      }
    } catch (err) {
      toast(err.code === 'NO_WA' ? 'واتساب غير مثبّت في الهاتف' : 'تعذّر: ' + (err.message || err), { kind: 'err' });
    } finally {
      t.disabled = false;
    }
  });
}

/** معاينة وصل حركة (بيع، تسديد، دين، قشر…) */
export function receiptSheet(id) {
  const m = store.get('movements', id);
  if (!m) return null;
  const c = m.customerId ? M.cust(m.customerId) : null;
  const phone = c && !c.walkIn ? c.phone : '';
  return openSheet({
    title: 'الوصل', cls: 'rc-sheet',
    body: '<div class="rc-box" data-box><p class="faint">جارٍ الرسم…</p></div>' + actsHtml(phone),
    onOpen(el) {
      const spec = moveBlocks(m);
      draw(spec, false).then((cv) => { el.querySelector('[data-box]').innerHTML = previewHtml(cv); });
      bindActs(el, () => spec, phone, '');
    },
  });
}

/** معاينة سريعة دون Canvas كبير؛ الصورة تُرسم عند طلب المشاركة أو الطباعة. */
function statementPreview(c, spec, period, limit) {
  const stat=M.cstat(c.id), balance=n=>n===0?'حساب صافٍ':(n>0?'عليكم ':'لكم ')+fmtNum(Math.abs(n))+' د.ع';
  const shop=store.getSettings().shopName, rows=spec.rows.slice(-limit);
  return '<div class="statement-preview"><div class="statement-brand"><span class="statement-mark">'+icon('flame-fill')+'</span><div><b>وكيل الغاز</b><span>'+esc(shop&&shop!=='وكيل الغاز'?shop:'كشف حساب الزبون')+'</span></div></div>'+
    '<div class="statement-person"><h3>'+esc(c.name)+'</h3><span>'+esc((PERIODS.find(p=>p[0]===period)||[])[1]||'')+'</span></div>'+
    '<div class="statement-summary"><div><span>الرصيد الحالي</span><b>'+esc(balance(stat.B))+'</b></div><div><span>الأمانة</span><b>'+fmtNum(Math.max(0,stat.H))+' قنينة</b></div></div>'+
    '<div class="statement-history"><div class="statement-history-title"><b>تفاصيل الحركات</b><span>'+fmtNum(spec.rows.length)+' حركة</span></div>'+
    (rows.length?rows.map(r=>'<div class="statement-entry"><div><span class="statement-date">'+esc(fmtDate(r.m.at,true))+'</span><b>'+esc(describe(r.m,''))+'</b></div><span>'+esc(balance(r.B))+'</span></div>').join(''):'<p class="faint">لا حركات في هذه الفترة</p>')+
    (rows.length<spec.rows.length?'<button class="btn block" data-st-more>عرض حركات أقدم</button>':'')+
    '</div><div class="statement-credit">'+esc(creditLine)+'</div></div>';
}
export function statementSheet(custId) {
  const c = M.cust(custId);
  if (!c) return null;
  const st = { period: 'month', limit: 50 };
  return openSheet({
    title: 'كشف حساب ' + c.name, cls: 'rc-sheet',
    body: `<div class="chips" data-per>${PERIODS.map(([v, l]) => `<button type="button" class="chip${v === st.period ? ' on' : ''}" data-p="${v}">${l}</button>`).join('')}</div>` +
      '<div data-box></div>' + actsHtml(c.phone),
    onOpen(el) {
      let spec = null;
      const paint = () => {
        spec = statementBlocks(custId, st.period);
        el.querySelector('[data-box]').innerHTML = statementPreview(c,spec,st.period,st.limit);
      };
      el.addEventListener('click', (e) => {
        const b = e.target.closest('[data-p]');
        if (!b) {
          if(e.target.closest('[data-st-more]')) { st.limit+=50; paint(); }
          return;
        }
        st.period = b.getAttribute('data-p'); st.limit=50;
        Array.prototype.forEach.call(el.querySelectorAll('[data-p]'), (x) => x.classList.toggle('on', x === b));
        paint();
      });
      paint();
      bindActs(el, () => spec, c.phone, '');
    },
  });
}

/** تذكير دين بواتساب برسالة مهذبة قابلة للتعديل (القسم 18.2) */
export function waSheet(custId) {
  const c = M.cust(custId);
  if (!c) return null;
  const s = M.cstat(custId);
  const wa = iqPhone(c.phone);
  const text = s.B > 0 ? SH.reminderText(custId) : `السلام عليكم ${c.name}`;
  return openSheet({
    title: s.B > 0 ? 'تذكير بالدين' : 'رسالة واتساب',
    body: (s.B > 0 ? `<p class="muted" style="margin-bottom:8px">عليه <b class="t-red num">${fmtNum(s.B)}</b> — عدّل الرسالة كما تحب:</p>` : '') +
      `<textarea class="input" rows="5" data-msg>${esc(text)}</textarea>` +
      (wa ? '' : `<div class="note warn" style="margin-top:10px">${icon('alert')}<span>${c.phone ? 'رقم الزبون غير صالح لواتساب' : 'لا يوجد رقم لهذا الزبون'} — عدّله من ⋮ ← تعديل.</span></div>`) +
      '<p class="faint" style="font-size:.8rem;margin-top:8px">القالب يُعدَّل من الإعدادات ← رسالة تذكير الدين.</p>',
    foot: `<div class="btn-row"><button class="btn primary big wa-btn" data-send ${wa ? '' : 'disabled'}>${icon('whatsapp')}واتساب</button>` +
      `<button class="btn big" data-sms ${c.phone ? '' : 'disabled'}>${icon('sms')}رسالة SMS</button></div><button class="btn block" style="margin-top:8px" data-rem-share>${icon('share')}مشاركة الوصف</button>`,
    onOpen(el, sheet) {
      el.addEventListener('click', async (e) => {
        const t = e.target.closest('[data-send],[data-sms],[data-rem-share]');
        if (!t || t.disabled) return;
        const msg = el.querySelector('[data-msg]').value.trim();
        if (!msg) return;
        try {
          if (t.hasAttribute('data-rem-share')) { const r=await SH.shareText(msg); if(r&&r.copied)toast('نُسخ الوصف'); }
          else if (t.hasAttribute('data-send')) await SH.waText(c.phone, msg);
          else await SH.sms(c.phone, msg);
          sheet.close('sent');
        } catch (err) {
          toast('تعذّر الفتح: ' + (err.message || err), { kind: 'err' });
        }
      });
    },
  });
}

/* ---------------- البحث الشامل (القسم 10.0) ---------------- */
/** نقي تقريبًا: ← [{ group, items: [{ title, sub, href|act }] }] */
export function searchAll(q) {
  const n = normAr(q || '').trim();
  if (!n) return [];
  const has = (t) => normAr(t || '').indexOf(n) >= 0;
  const out = [];
  const cs = M.searchCustomers(q).filter((c) => !c.walkIn).slice(0, 12);
  if (cs.length) {
    out.push({
      group: 'الزبائن', icon: 'user',
      items: cs.map((c) => {
        const s = M.cstat(c.id);
        return { title: c.name, sub: [c.regionId ? M.regionName(c.regionId) : '', s.B > 0 ? 'عليه ' + fmtNum(s.B) : (s.B < 0 ? 'له ' + fmtNum(-s.B) : ''), c.phone || ''].filter(Boolean).join(' · '), href: '#/customer/' + c.id };
      }),
    });
  }
  const fs = M.factories().filter((f) => has(f.name) || has(f.place));
  if (fs.length) out.push({ group: 'المعامل', icon: 'factory', items: fs.map((f) => ({ title: f.name, sub: f.place || '', href: '#/factory/' + f.id })) });
  const rs = M.regions().filter((r) => has(r.name));
  if (rs.length) out.push({ group: 'المناطق', icon: 'map-pin', items: rs.map((r) => ({ title: r.name, sub: '', act: 'go-region', id: r.id })) });
  const ns = M.notes().filter((x) => has(x.text)).slice(0, 10);
  if (ns.length) out.push({ group: 'الملاحظات', icon: 'notes', items: ns.map((x) => ({ title: x.text, sub: x.customerId ? M.custName(x.customerId) : (x.done ? 'منجزة' : ''), act: 'note-edit', id: x.id })) });
  return out;
}

export function searchSheet(ctx) {
  return openSheet({
    title: 'بحث', cls: 'search-sheet',
    body: `<input class="input" type="search" data-q placeholder="زبون، معمل، منطقة، ملاحظة…" autocomplete="off" enterkeyhint="search"><div data-res></div>`,
    onOpen(el, sheet) {
      const inp = el.querySelector('[data-q]');
      const res = el.querySelector('[data-res]');
      const paint = () => {
        const g = searchAll(inp.value);
        res.innerHTML = !inp.value.trim()
          ? '<p class="faint" style="margin:12px 4px">ابحث بالاسم أو جزء منه أو رقم الهاتف.</p>'
          : g.length ? g.map((x) => `<div class="sub-l">${esc(x.group)}</div><div class="list">` + x.items.map((it) =>
            `<div class="row tap" ${it.href ? `data-go="${it.href}"` : `data-a="${it.act}" data-id="${it.id}"`}><span class="ri c-blue">${icon(x.icon)}</span>` +
            `<span class="rt"><b>${esc(it.title)}</b>${it.sub ? `<span>${esc(it.sub)}</span>` : ''}</span></div>`).join('') + '</div>').join('')
            : '<p class="faint" style="margin:12px 4px">لا نتائج.</p>';
      };
      inp.addEventListener('input', paint);
      res.addEventListener('click', (e) => {
        const t = e.target.closest('[data-go],[data-a]');
        if (!t) return;
        sheet.close('nav');
        if (t.hasAttribute('data-go')) ctx.go(t.getAttribute('data-go'));
        else ctx.run(t.getAttribute('data-a'), t);
      });
      paint();
      setTimeout(() => inp.focus(), 60);
    },
  });
}
