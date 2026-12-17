// مكوّنات الواجهة: أيقونة، توست مع تراجع، شيت سفلي، تأكيد، مُدرِج كمية، المبلغ بالحروف (data-money).
import { esc, toLatin, parseIntSafe, fmtNum, amountWords } from './util.js';
import { haptic } from './fx.js';

/* ---------------- الأيقونات ---------------- */
// <svg class="ic"><use href="#i-cash"/></svg> — الـsprite يُحقن في الصفحة مرة واحدة عند الإقلاع
export function icon(name, cls) {
  return `<svg class="ic${cls ? ' ' + cls : ''}" aria-hidden="true"><use href="#i-${name}" xlink:href="#i-${name}"></use></svg>`;
}
export async function loadSprite() {
  const host = document.getElementById('sprite');
  if (!host || host.firstChild) return;
  try {
    const r = await fetch('icons/sprite.svg');
    host.innerHTML = await r.text();
  } catch (e) {
    console.warn('sprite', e);
  }
}

/* ---------------- التوست ---------------- */
// toast('سُجّل…', { undo: async () => {...}, kind: 'ok'|'err'|'', ms: 6000, icon: 'check-circle' })
let toastSeq = 0;
export function toast(msg, opts) {
  opts = opts || {};
  const host = document.getElementById('toasts');
  if (!host) return null;
  const ms = opts.ms || (opts.undo ? 6000 : 2600);
  const id = ++toastSeq;
  const el = document.createElement('div');
  el.className = `toast ${opts.kind || ''}`;
  el.setAttribute('role', 'status');
  const ic = opts.icon || (opts.kind === 'err' ? 'alert' : opts.kind === 'ok' ? 'check-circle' : '');
  el.innerHTML = `<div class="tb">${ic ? icon(ic) : ''}<div class="tm">${esc(msg)}</div>` +
    (opts.undo ? `<button class="ta" data-toast-undo="${id}">${icon('undo')}تراجع</button>` : '') +
    '</div>' + (opts.undo ? '<i class="tp"></i>' : '');
  // توست واحد ظاهر في كل مرة (الجديد يحل محل القديم)
  while (host.firstChild) host.removeChild(host.firstChild);
  host.appendChild(el);
  const bar = el.querySelector('.tp');
  requestAnimationFrame(() => {
    el.classList.add('in');
    if (bar) {
      bar.style.transition = `transform ${ms}ms linear`;
      bar.style.webkitTransition = `-webkit-transform ${ms}ms linear`;
      requestAnimationFrame(() => { bar.style.transform = 'scaleX(0)'; bar.style.webkitTransform = 'scaleX(0)'; });
    }
  });
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    el.classList.remove('in');
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 220);
  };
  const timer = setTimeout(close, ms);
  if (opts.onTap) {
    el.classList.add('tap');
    el.addEventListener('click', (e) => {
      if (e.target.closest('.ta')) return;
      clearTimeout(timer);
      close();
      opts.onTap();
    });
  }
  if (opts.undo) {
    el.querySelector('.ta').addEventListener('click', async (e) => {
      e.stopPropagation();
      clearTimeout(timer);
      close();
      try {
        await opts.undo();
        haptic('light');
        toast('تم التراجع', { icon: 'undo' });
      } catch (err) {
        toast('تعذّر التراجع: ' + err.message, { kind: 'err' });
      }
    });
  }
  return { close };
}

/* ---------------- الشيت السفلي ---------------- */
const sheets = [];
// openSheet({ title, body (HTML), foot (HTML), cls, onOpen(el), onClose() }) ← { el, close }
export function openSheet(o) {
  const scrim = document.createElement('div');
  scrim.className = 'scrim';
  const el = document.createElement('section');
  el.className = `sheet ${o.cls || ''}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-modal', 'true');
  el.innerHTML = '<div class="sheet-h"><div class="grab"></div>' +
    `<div class="st"><h2>${esc(o.title || '')}</h2><button class="x" data-sheet-close aria-label="إغلاق">${icon('x')}</button></div></div>` +
    `<div class="sheet-b">${o.body || ''}</div>` + (o.foot ? `<div class="sheet-f">${o.foot}</div>` : '');
  const host = document.getElementById('sheets');
  host.appendChild(scrim);
  host.appendChild(el);
  const z = 60 + sheets.length * 2;
  scrim.style.zIndex = z;
  el.style.zIndex = z + 1;

  let closed = false;
  const s = {
    el, scrim, o,
    close(reason) {
      if (closed) return;
      closed = true;
      const i = sheets.indexOf(s);
      if (i >= 0) sheets.splice(i, 1);
      if (!sheets.length) document.documentElement.classList.remove('sheet-open');
      const ae = document.activeElement;
      if (ae && el.contains(ae)) ae.blur();
      el.classList.remove('in');
      scrim.classList.remove('in');
      el.style.pointerEvents = scrim.style.pointerEvents = 'none';
      setTimeout(() => {
        if (el.parentNode) el.parentNode.removeChild(el);
        if (scrim.parentNode) scrim.parentNode.removeChild(scrim);
      }, 240);
      if (o.onClose) o.onClose(reason);
    },
  };
  sheets.push(s);
  document.documentElement.classList.add('sheet-open');
  scrim.addEventListener('click', () => s.close('scrim'));
  el.querySelector('[data-sheet-close]').addEventListener('click', () => s.close('x'));
  dragToClose(s);
  // إظهار بعد إطارين حتى تعمل الحركة
  requestAnimationFrame(() => requestAnimationFrame(() => {
    if (!closed) { el.classList.add('in'); scrim.classList.add('in'); }
  }));
  if (o.onOpen) o.onOpen(el, s);
  return s;
}
export function topSheet() {
  return sheets.length ? sheets[sheets.length - 1] : null;
}
export function closeTopSheet() {
  const s = topSheet();
  if (s) s.close('back');
  return !!s;
}
export function closeAllSheets() {
  while (sheets.length) sheets[sheets.length - 1].close('all');
}

// سحب الشيت للأسفل من رأسه لإغلاقه
function dragToClose(s) {
  const head = s.el.querySelector('.sheet-h');
  let y0 = null, dy = 0;
  head.addEventListener('touchstart', (e) => {
    if (e.target.closest('[data-sheet-close]')) return;
    y0 = e.touches[0].clientY;
    dy = 0;
    s.el.classList.add('drag');
  }, { passive: true });
  head.addEventListener('touchmove', (e) => {
    if (y0 == null) return;
    dy = Math.max(0, e.touches[0].clientY - y0);
    s.el.style.transform = `translateY(${dy}px)`;
    s.el.style.webkitTransform = `translateY(${dy}px)`;
  }, { passive: true });
  const end = () => {
    if (y0 == null) return;
    y0 = null;
    s.el.classList.remove('drag');
    s.el.style.transform = '';
    s.el.style.webkitTransform = '';
    if (dy > 90) s.close('drag');
  };
  head.addEventListener('touchend', end);
  head.addEventListener('touchcancel', end);
}

/* ---------------- التأكيد ---------------- */
// confirmBox({ title, text, ok: 'حذف', cancel: 'إلغاء', danger: true }) ← Promise<boolean>
export function confirmBox(o) {
  return new Promise((resolve) => {
    let answered = false;
    const answer = (v) => {
      if (answered) return;
      answered = true;
      resolve(v);
    };
    const s = openSheet({
      title: o.title || 'تأكيد',
      body: `<p class="confirm-t">${esc(o.text || '')}</p>` +
        `<div class="btn-row"><button class="btn big ${o.danger ? 'danger' : 'primary'}" data-cf="1">${esc(o.ok || 'تأكيد')}</button>` +
        `<button class="btn big" data-cf="0">${esc(o.cancel || 'إلغاء')}</button></div>`,
      onClose: () => answer(false),
    });
    s.el.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cf]');
      if (!b) return;
      answer(b.getAttribute('data-cf') === '1');
      s.close('answer');
    });
  });
}

/* ---------------- مُدرِج الكمية ---------------- */
// <div class="stepper" data-stepper data-min="0" data-max="999"><button data-step="-1">−</button><b class="sv">3</b><input type="hidden" name="qty" value="3"><button data-step="1">+</button></div>
export function stepper(name, value, opts) {
  opts = opts || {};
  const min = opts.min == null ? 0 : opts.min;
  const max = opts.max == null ? 9999 : opts.max;
  return `<div class="stepper${opts.small ? ' small' : ''}" data-stepper data-min="${min}" data-max="${max}">` +
    `<button type="button" class="sb" data-step="1" aria-label="زيادة">${icon('plus')}</button>` +
    `<b class="sv" data-sv>${value}</b><input type="hidden" name="${esc(name)}" value="${value}">` +
    `<button type="button" class="sb" data-step="-1" aria-label="إنقاص">${icon('minus')}</button></div>`;
}
export function quickNums(target, nums, current) {
  return `<div class="quick-n" data-quick="${esc(target)}">` +
    nums.map((n) => `<button type="button" data-qn="${n}" class="${n === current ? 'on' : ''}">${n}</button>`).join('') + '</div>';
}
export function stepperSet(st, v) {
  const min = +st.getAttribute('data-min'), max = +st.getAttribute('data-max');
  v = Math.max(min, Math.min(max, v));
  const inp = st.querySelector('input');
  if (String(v) === inp.value) return v;
  inp.value = v;
  st.querySelector('[data-sv]').textContent = v;
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  // الشرائح السريعة المرافقة (أخت المُدرِج في الحاوية نفسها)
  const q = st.parentNode && st.parentNode.querySelector(`[data-quick="${inp.name}"]`);
  if (q) Array.prototype.forEach.call(q.children, (b) => b.classList.toggle('on', +b.getAttribute('data-qn') === v));
  return v;
}

// ضغط عادي: ±1. ضغط مطوّل: تكرار متسارع. الزمن يُجمع إطارًا بإطار بحد 50ms للإطار
// (تجمّد الهاتف لا يُحسب ضغطًا طويلًا — درس المولدة).
function bindSteppers() {
  let hold = null;
  const stop = () => {
    if (hold) { cancelAnimationFrame(hold.raf); hold = null; }
  };
  document.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-step]');
    if (!b) return;
    const st = b.closest('[data-stepper]');
    if (!st) return;
    e.preventDefault();
    const d = +b.getAttribute('data-step');
    stepperSet(st, +st.querySelector('input').value + d);
    haptic('tick');
    let acc = 0, last = performance.now(), next = 450, period = 140;
    hold = { raf: 0 };
    const frame = (t) => {
      if (!hold) return;
      acc += Math.min(50, t - last);
      last = t;
      if (acc >= next) {
        stepperSet(st, +st.querySelector('input').value + d);
        next = acc + period;
        period = Math.max(45, period * 0.86);
      }
      hold.raf = requestAnimationFrame(frame);
    };
    hold.raf = requestAnimationFrame(frame);
  });
  ['pointerup', 'pointercancel', 'blur'].forEach((ev) => document.addEventListener(ev, stop, true));
  document.addEventListener('click', (e) => {
    const q = e.target.closest('[data-qn]');
    if (!q) return;
    const box = q.closest('[data-quick]');
    const inp = box.parentNode.querySelector(`[data-stepper] input[name="${box.getAttribute('data-quick')}"]`);
    if (inp) stepperSet(inp.closest('[data-stepper]'), +q.getAttribute('data-qn'));
  });
}

/* ---------------- حقول المبلغ: data-money ---------------- */
// كل <input data-money> يُكتب تحته المبلغ بالحروف (مستمع واحد مفوَّض)، ويقبل الأرقام الهندية،
// ويعرض الفواصل أثناء الكتابة دون إزعاج المؤشر.
export function moneyVal(el) {
  const n = parseIntSafe(el.value);
  return n == null ? null : n;
}
export function moneyHint(el) {
  let line = el.nextElementSibling;
  if (!line || !line.classList.contains('money-words')) {
    line = document.createElement('div');
    line.className = 'money-words';
    el.parentNode.insertBefore(line, el.nextSibling);
  }
  const n = moneyVal(el);
  line.textContent = n ? amountWords(n) : '';
}
function formatMoneyField(el) {
  const raw = el.value;
  const caret = el.selectionStart == null ? raw.length : el.selectionStart;
  // عدد الأرقام قبل المؤشر يحدّد موضعه بعد التنسيق
  const digitsBefore = toLatin(raw.slice(0, caret)).replace(/\D/g, '').length;
  const digits = toLatin(raw).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
  const out = digits ? fmtNum(parseInt(digits, 10)) : '';
  if (out !== raw) {
    el.value = out;
    let pos = 0, seen = 0;
    while (pos < out.length && seen < digitsBefore) {
      if (/\d/.test(out[pos])) seen++;
      pos++;
    }
    try { el.setSelectionRange(pos, pos); } catch (e) { /* بعض الأنواع لا تدعم التحديد */ }
  }
}
function bindMoney() {
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el || el.tagName !== 'INPUT') return;
    if (el.hasAttribute('data-money')) {
      formatMoneyField(el);
      moneyHint(el);
    } else if (el.getAttribute('inputmode') === 'numeric') {
      const v = toLatin(el.value);
      if (v !== el.value) el.value = v;
    }
  });
}
// بعد رسم HTML فيه حقول مبلغ معبأة مسبقًا
export function hydrateMoney(root) {
  Array.prototype.forEach.call((root || document).querySelectorAll('input[data-money]'), (el) => {
    if (el.value) formatMoneyField(el);
    moneyHint(el);
  });
}

/* ---------------- عام ---------------- */
export function initUi() {
  bindSteppers();
  bindMoney();
  // منع قائمة الضغط المطوّل والسحب (عدا حقول الإدخال) — درس المولدة
  document.addEventListener('contextmenu', (e) => {
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) return;
    e.preventDefault();
  });
  document.addEventListener('dragstart', (e) => e.preventDefault());
}
