// الوصل وكشف الحساب صورةً (القسم 18.1): رسم على canvas بعرض 384 نقطة (طابعة 58 ملم) أو 576 (80 ملم) بخط Cairo.
// التخطيط كتل بسيطة تُقاس أولًا ثم تُرسم (مرّتان) فيُعرف الارتفاع بدقة. لا roundRect (WebView قديم).
import * as store from './store.js';
import * as M from './model.js';
import { fmtNum, fmtDate, fmtTime, amountWords, now, dayKey } from './util.js';
import { bottles, empties, saleTotal, describe } from './kinds.js';
import { PAPER } from './escpos.js';

const FONT = 'Cairo, "Noto Naskh Arabic", Tahoma, sans-serif';
let fontsOk = null;
/** انتظر تحميل الخط قبل الرسم وإلا رُسم بخط النظام */
export function fontsReady() {
  if (fontsOk) return fontsOk;
  const f = document.fonts;
  fontsOk = f && f.load
    ? Promise.all(['400 20px Cairo', '600 20px Cairo', '800 20px Cairo'].map((s) => f.load(s, 'أب 1'))).then(() => true, () => false)
    : Promise.resolve(false);
  return fontsOk;
}

export function paperWidth() {
  return PAPER[store.getSettings().paper] || 384;
}

/* ---------------- محرّك الكتل ---------------- */
// كتلة: { t: 'center'|'text'|'kv'|'sep'|'gap'|'big'|'table', … }
function font(ctx, size, weight) { ctx.font = `${weight || 400} ${size}px ${FONT}`; }

function wrap(ctx, text, maxW) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let cur = '';
  words.forEach((w) => {
    const t = cur ? cur + ' ' + w : w;
    if (cur && ctx.measureText(t).width > maxW) { lines.push(cur); cur = w; } else cur = t;
  });
  if (cur) lines.push(cur);
  return lines.length ? lines : [''];
}

function fitText(ctx, text, maxW) {
  let t = String(text);
  if (ctx.measureText(t).width <= maxW) return t;
  while (t.length > 1 && ctx.measureText(t + '…').width > maxW) t = t.slice(0, -1);
  return t + '…';
}

function layout(ctx, blocks, W, pad, color) {
  const inner = W - pad * 2;
  let y = pad;
  const ops = [];
  blocks.forEach((b) => {
    const size = b.size || 20;
    const lh = Math.round(size * 1.6);
    if (b.t === 'gap') { y += b.h || 8; return; }
    if (b.t === 'sep') { ops.push({ t: 'sep', y: y + 8, dash: b.dash !== false }); y += 16; return; }
    if (b.t === 'center' || b.t === 'text' || b.t === 'big') {
      font(ctx, b.t === 'big' ? (b.size || 34) : size, b.weight || (b.t === 'big' ? 800 : 400));
      const bl = Math.round((b.t === 'big' ? (b.size || 34) : size) * 1.5);
      wrap(ctx, b.text, inner).forEach((ln) => {
        if (color && b.t === 'big') ops.push({ t: 'band', y, h: bl, total: true });
        ops.push({ t: 'txt', text: ln, x: b.t === 'text' && b.align !== 'center' ? W - pad : W / 2, y: y + bl * 0.72, align: b.t === 'text' && b.align !== 'center' ? 'right' : 'center', size: b.t === 'big' ? (b.size || 34) : size, weight: b.weight || (b.t === 'big' ? 800 : 400) });
        y += bl;
      });
      return;
    }
    if (b.t === 'kv') {
      font(ctx, size, b.weight || 400);
      const vw = ctx.measureText(String(b.v)).width;
      const k = fitText(ctx, b.k, Math.max(40, inner - vw - 12));
      if (color && b.weight === 800) ops.push({ t: 'band', y, h: lh, total: true });
      ops.push({ t: 'txt', text: k, x: W - pad, y: y + lh * 0.7, align: 'right', size, weight: b.kw || 400 });
      ops.push({ t: 'txt', text: String(b.v), x: pad, y: y + lh * 0.7, align: 'left', size, weight: b.weight || 400 });
      y += lh;
      return;
    }
    if (b.t === 'table') {
      // cols: [{ w: كسر من العرض, align }] بالترتيب من اليمين لليسار
      const xs = [];
      let x = W - pad;
      b.cols.forEach((c) => { const w = Math.round(inner * c.w); xs.push({ r: x, l: x - w, w, align: c.align || 'right' }); x -= w; });
      const row = (cells, weight, bg, stripe) => {
        if (color && (bg || stripe)) ops.push({ t: 'band', y, h: lh, head: bg });
        if (bg) ops.push({ t: 'rule', y: y + lh - 2 });
        cells.forEach((cell, i) => {
          const c = xs[i];
          font(ctx, size, weight);
          const tx = fitText(ctx, cell == null ? '' : cell, c.w - 6);
          ops.push({ t: 'txt', text: tx, x: c.align === 'left' ? c.l + 3 : (c.align === 'center' ? (c.l + c.r) / 2 : c.r - 3), y: y + lh * 0.7, align: c.align, size, weight });
        });
        y += lh;
      };
      if (b.head) row(b.head, 600, true);
      b.rows.forEach((r, i) => row(r, 400, false, i % 2));
    }
  });
  return { ops, h: Math.ceil(y + pad) };
}

/** blocks ← canvas. opts: { width (نقاط الطباعة), scale (للعرض والمشاركة بدقة أعلى) } */
export function render(blocks, opts) {
  opts = opts || {};
  const W = opts.width || paperWidth();
  const sc = opts.scale || 1;
  const pad = W > 400 ? 16 : 10;
  const cv = document.createElement('canvas');
  cv.setAttribute('dir', 'rtl');
  let ctx = cv.getContext('2d');
  // الطباعة الحرارية تستدعي render مباشرة، وتبقى أحادية اللون افتراضيًا.
  const color = opts.color === true;
  const L = layout(ctx, blocks, W, pad, color);
  cv.width = W * sc;
  cv.height = L.h * sc;
  ctx = cv.getContext('2d');
  ctx.scale(sc, sc);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, W, L.h);
  const orange = '#FFAE20', ink = '#003F34';
  if (color) {
    const headerEnd = L.ops.find((o) => o.t === 'sep' && !o.dash);
    ctx.fillStyle = orange;
    ctx.fillRect(0, 0, W, headerEnd ? headerEnd.y : 4);
    ctx.fillRect(0, L.h - 4, W, 4);
  }
  ctx.fillStyle = color ? ink : '#000';
  ctx.strokeStyle = '#000';
  try { ctx.direction = 'rtl'; } catch (e) { /* قديم */ }
  ctx.textBaseline = 'alphabetic';
  L.ops.forEach((o) => {
    if (o.t === 'band') {
      ctx.fillStyle = o.total ? '#FFE5AE' : (o.head ? '#FFF0D4' : '#FFFAF1');
      ctx.fillRect(0, o.y, W, o.h);
      if (o.total) {
        ctx.fillStyle = orange;
        ctx.fillRect(W - 4, o.y, 4, o.h);
      }
      ctx.fillStyle = ink;
    } else if (o.t === 'sep') {
      if (color) ctx.strokeStyle = o.dash ? '#D7C29D' : orange;
      ctx.lineWidth = 2;
      if (o.dash && ctx.setLineDash) ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(pad, o.y); ctx.lineTo(W - pad, o.y); ctx.stroke();
      if (ctx.setLineDash) ctx.setLineDash([]);
    } else if (o.t === 'rule') {
      if (color) ctx.strokeStyle = orange;
      ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(pad, o.y); ctx.lineTo(W - pad, o.y); ctx.stroke();
    } else {
      font(ctx, o.size, o.weight);
      ctx.textAlign = o.align;
      ctx.fillText(o.text, o.x, o.y);
    }
  });
  cv.__w = W; cv.__h = L.h;
  return cv;
}

/* ---------------- المحتوى ---------------- */
function header(title) {
  const s = store.getSettings();
  const b = [];
  b.push({ t: 'center', text: 'وكيل الغاز', size: 29, weight: 800 });
  if (s.shopName && s.shopName !== 'وكيل الغاز') b.push({ t: 'center', text: s.shopName, size: 21, weight: 600 });
  if (s.shopPhone) b.push({ t: 'center', text: s.shopPhone, size: 20 });
  if (s.receiptLine) b.push({ t: 'center', text: s.receiptLine, size: 17 });
  b.push({ t: 'sep', dash: false });
  b.push({ t: 'center', text: title, size: 21, weight: 600 });
  return b;
}
const money = (n) => fmtNum(n) + ' د.ع';
const balanceLabel = (n) => n > 0 ? 'عليكم ' + money(n) : n < 0 ? 'لكم ' + money(-n) : 'الحساب صافٍ';
export const creditLine = 'وكيل الغاز | برمجة رضوان عبد الهادي';
const line = '━━━━━━━━━━━━━━━━';
function titleLines(title) {
  const s = store.getSettings();
  return ['وكيل الغاز', s.shopName && s.shopName !== 'وكيل الغاز' ? s.shopName : '', title, line].filter(Boolean);
}
function accountLines(s) {
  return ['الحساب: ' + balanceLabel(s.B || 0), 'الأمانة: ' + fmtNum(Math.max(0,s.H || 0)) + ' قنينة'];
}
export function moveDescription(m) {
  const c = m.customerId ? M.cust(m.customerId) : null;
  const af=M.ix().after[m.id];
  const lines=titleLines('تفاصيل العملية');
  if (c && !c.walkIn) lines.push('الزبون: '+c.name);
  lines.push('التاريخ: '+fmtDate(m.at,true)+' · '+fmtTime(m.at),describe(m,M.whoOf(m)));
  if (m.kind==='sale'||m.kind==='sale_noempty') lines.push('المجموع: '+money(saleTotal(m)),'المدفوع: '+money(m.paid||0),'القشر المستلم: '+fmtNum(m.empty||0));
  if (m.note) lines.push('ملاحظة: '+m.note);
  if (af && c && !c.walkIn) lines.push(line,...accountLines(af));
  return lines.concat(line,creditLine).join('\n');
}
export function noteDescription(n) {
  const who=n.customerId?M.custName(n.customerId):n.factoryId?M.facName(n.factoryId):'';
  return titleLines(n.remindAt?'تذكير':'ملاحظة').concat(who?['الاسم: '+who]:[],[n.text],
    n.remindAt?['الموعد: '+fmtDate(n.remindAt,true)+' · '+fmtTime(n.remindAt)]:[],line,creditLine).join('\n');
}
function balLines(after) {
  const b = [];
  if (!after) return b;
  if (after.B > 0) b.push({ t: 'kv', k: 'دينك الكلي', v: money(after.B), weight: 800, size: 22 });
  else if (after.B < 0) b.push({ t: 'kv', k: 'رصيدك لدينا', v: money(-after.B), weight: 600 });
  else b.push({ t: 'center', text: 'لا شيء عليك ✓', size: 20, weight: 600 });
  if (after.H > 0) b.push({ t: 'kv', k: 'قناني أمانة عندك', v: fmtNum(after.H) });
  return b;
}
function thanks() {
  const s = store.getSettings();
  return [{ t: 'sep' }, { t: 'center', text: s.receiptThanks || 'شكرًا لتعاملكم معنا', size: 19 }, { t: 'gap', size: 8 }, { t: 'center', text: 'وكيل الغاز | برمجة رضوان عبد الهادي', size: 14, weight: 600 }];
}

export const RECEIPT_KINDS = ['sale', 'sale_noempty', 'payment', 'debt', 'credit', 'refund', 'empty_return'];
const TITLES = { sale: 'وصل بيع', sale_noempty: 'وصل بيع', payment: 'وصل تسديد', debt: 'إشعار دين', credit: 'إشعار رصيد لكم', refund: 'وصل إرجاع مبلغ', empty_return: 'وصل استلام قشر' };

/** كتل وصل حركة ← { blocks, name } */
export function moveBlocks(m) {
  const who = M.whoOf(m);
  const c = m.customerId ? M.cust(m.customerId) : null;
  const walk = c && c.walkIn;
  const after = !walk && m.customerId ? M.ix().after[m.id] : null;
  const b = header(TITLES[m.kind] || 'وصل');
  b.push({ t: 'kv', k: fmtDate(m.at, true), v: fmtTime(m.at), size: 19 });
  if (who && !walk) b.push({ t: 'kv', k: 'الزبون', v: who, weight: 600 });
  b.push({ t: 'sep' });
  if (m.kind === 'sale' || m.kind === 'sale_noempty') {
    const n = m.full || 0;
    const tot = saleTotal(m);
    const paid = m.paid || 0;
    b.push({ t: 'kv', k: `${bottles(n)} × ${fmtNum(m.unitPrice || 0)}`, v: fmtNum(m.amount || 0) });
    if (m.discount) b.push({ t: 'kv', k: 'خصم', v: '\u200e-' + fmtNum(m.discount) });
    b.push({ t: 'kv', k: 'المجموع', v: money(tot), weight: 800, size: 22 });
    b.push({ t: 'kv', k: 'المدفوع', v: money(paid) });
    if (tot - paid > 0) b.push({ t: 'kv', k: 'الباقي', v: money(tot - paid), weight: 600 });
    else if (paid > tot) b.push({ t: 'kv', k: 'زيادة تُحسب لكم', v: money(paid - tot) });
    if (m.kind === 'sale') b.push({ t: 'kv', k: 'القشر المستلم', v: m.empty ? empties(m.empty) : 'لا شيء' });
    else b.push({ t: 'text', text: 'بلا قشر', size: 18 });
    b.push({ t: 'text', text: amountWords(tot), size: 17, align: 'center' });
  } else if (m.kind === 'empty_return' || m.kind === 'empty_lend') {
    b.push({ t: 'big', text: empties(m.empty || 0), size: 30 });
  } else {
    const a = m.amount || 0;
    b.push({ t: 'big', text: money(a) });
    b.push({ t: 'text', text: amountWords(a), size: 17, align: 'center' });
    if (after && (m.kind === 'payment' || m.kind === 'debt' || m.kind === 'credit' || m.kind === 'refund')) {
      const delta = m.kind === 'payment' || m.kind === 'credit' ? -a : a;
      const before = after.B - delta;
      b.push({ t: 'kv', k: 'الحساب قبل', v: balanceLabel(before) });
    }
  }
  if (m.note && m.note !== m.cat) b.push({ t: 'text', text: 'ملاحظة: ' + m.note, size: 17 });
  if (after) { b.push({ t: 'sep' }); balLines(after).forEach((x) => b.push(x)); }
  thanks().forEach((x) => b.push(x));
  return { blocks: b, description: moveDescription(m), name: `wasl-${dayKey(m.at)}-${m.id.slice(-5)}.png` };
}

/* ---------------- كشف الحساب ---------------- */
export const PERIODS = [['month', 'هذا الشهر'], ['3m', 'آخر 3 أشهر'], ['all', 'الكل']];
export function periodRange(p, at) {
  const d = new Date(at || now());
  if (p === 'month') return { from: new Date(d.getFullYear(), d.getMonth(), 1).getTime(), to: Infinity };
  if (p === '3m') return { from: new Date(d.getFullYear(), d.getMonth() - 2, 1).getTime(), to: Infinity };
  return { from: 0, to: Infinity };
}
const SHORT = { sale: 'بيع', sale_noempty: 'بيع بلا قشر', empty_return: 'قشر رجع', empty_lend: 'إعارة قشر', payment: 'تسديد', debt: 'دين', credit: 'له علينا', refund: 'إرجاع مال' };
function shortDesc(m) {
  const base = SHORT[m.kind] || m.kind;
  if (m.opening) return 'رصيد سابق';
  if (m.kind === 'sale' || m.kind === 'sale_noempty') return base + ' ' + fmtNum(m.full || 0);
  if (m.kind === 'empty_return' || m.kind === 'empty_lend') return base + ' ' + fmtNum(m.empty || 0);
  return base;
}
const dm = (ms) => { const d = new Date(ms); return d.getDate() + '/' + (d.getMonth() + 1); };

/** ← { blocks, name, rows, closing } */
export function statementBlocks(custId, period) {
  const c = M.cust(custId);
  const x = M.ix();
  const r = periodRange(period || 'month');
  const all = M.movesOf('customerId', custId);
  let prevB = 0, prevH = 0;
  const rows = [];
  all.forEach((m) => {
    const af = x.after[m.id] || { B: prevB, H: prevH };
    if (m.at >= r.from) {
      const d = af.B - prevB;
      rows.push({ m, d, B: af.B, H: af.H });
    }
    prevB = af.B; prevH = af.H;
  });
  const opening = rows.length ? rows[0].B - rows[0].d : prevB;
  const s = M.cstat(custId);
  const b = header('كشف حساب');
  b.push({ t: 'kv', k: 'الزبون', v: c ? c.name : '', weight: 600 });
  b.push({ t: 'kv', k: 'الفترة', v: period === 'all' ? 'كل الحركات' : `${fmtDate(r.from, true)} — ${fmtDate(now(), true)}`, size: 18 });
  b.push({ t: 'sep' });
  if (period !== 'all') b.push({ t: 'kv', k: 'الرصيد السابق', v: balanceLabel(opening), size: 19 });
  const W = paperWidth();
  const cols = W > 400
    ? [{ w: 0.16, align: 'right' }, { w: 0.38, align: 'right' }, { w: 0.23, align: 'left' }, { w: 0.23, align: 'left' }]
    : [{ w: 0.17, align: 'right' }, { w: 0.35, align: 'right' }, { w: 0.24, align: 'left' }, { w: 0.24, align: 'left' }];
  b.push({
    t: 'table', size: W > 400 ? 19 : 17, cols, head: ['التاريخ', 'البيان', 'المبلغ', 'الرصيد'],
    rows: rows.length ? rows.map((o) => [dm(o.m.at), shortDesc(o.m), o.d ? '\u200e' + (o.d > 0 ? '+' : '-') + fmtNum(Math.abs(o.d)) : '', (o.B < 0 ? 'لكم ' + fmtNum(-o.B) : fmtNum(o.B))])
      : [['', 'لا حركات في الفترة', '', '']],
  });
  b.push({ t: 'sep', dash: false });
  if (s.B > 0) b.push({ t: 'kv', k: 'المتبقي عليكم', v: money(s.B), weight: 800, size: 22 });
  else if (s.B < 0) b.push({ t: 'kv', k: 'رصيدكم لدينا', v: money(-s.B), weight: 800, size: 22 });
  else b.push({ t: 'center', text: 'الحساب صافٍ — لا شيء عليكم ✓', size: 20, weight: 600 });
  if (s.B) b.push({ t: 'text', text: amountWords(Math.abs(s.B)), size: 17, align: 'center' });
  if (s.H > 0) b.push({ t: 'kv', k: 'قناني أمانة عندكم', v: fmtNum(s.H) });
  b.push({ t: 'text', text: 'صدر في ' + fmtDate(now(), true) + ' ' + fmtTime(now()), size: 16, align: 'center' });
  thanks().forEach((y) => b.push(y));
  const details = titleLines('كشف الحساب').concat(['الزبون: ' + (c ? c.name : ''), 'الفترة: ' + (period === 'all' ? 'كل الحركات' : fmtDate(r.from,true) + ' – ' + fmtDate(now(),true)), 'الرصيد السابق: ' + balanceLabel(opening), line]);
  rows.forEach((o,i) => details.push((i+1)+'. '+fmtDate(o.m.at,true)+' · '+fmtTime(o.m.at),describe(o.m,''),...((o.m.kind==='sale'||o.m.kind==='sale_noempty')?['المدفوع: '+money(o.m.paid||0)]:[]),'بعد العملية: '+balanceLabel(o.B),'الأمانة: '+fmtNum(Math.max(0,o.H)),line));
  if(!rows.length) details.push('لا حركات خلال الفترة',line);
  details.push(...accountLines(s),'صدر في '+fmtDate(now(),true)+' · '+fmtTime(now()),line,creditLine);
  return { blocks: b, description: details.join('\n'), name: `kashf-${(c && c.name ? c.name : 'zaboon').replace(/\s+/g, '-')}-${dayKey(now())}.png`, rows, closing: s.B };
}

/** صورة للعرض/المشاركة (دقة مضاعفة) وصورة للطباعة (نقاط الطابعة) */
export async function draw(spec, forPrint) {
  await fontsReady();
  return render(spec.blocks, { scale: forPrint ? 1 : 2, color: !forPrint });
}

export function canvasB64(cv) {
  return cv.toDataURL('image/png').split(',')[1];
}

/** وصل تجريبي لفحص الطابعة */
export function demoBlocks() {
  const b = header('طباعة تجريبية');
  b.push({ t: 'kv', k: fmtDate(now(), true), v: fmtTime(now()), size: 19 });
  b.push({ t: 'sep' });
  b.push({ t: 'kv', k: `${bottles(3)} × ${fmtNum(10000)}`, v: fmtNum(30000) });
  b.push({ t: 'kv', k: 'المجموع', v: money(30000), weight: 800, size: 22 });
  b.push({ t: 'text', text: amountWords(30000), size: 17, align: 'center' });
  b.push({ t: 'sep' });
  b.push({ t: 'center', text: 'إن ظهر هذا الوصل كاملًا وواضحًا فالطابعة جاهزة ✓', size: 18 });
  return { blocks: b, name: 'test.png' };
}
