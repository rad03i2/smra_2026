// الطباعة بالبلوتوث (القسم 18.1): صورة الوصل ← ESC/POS raster ← Printer.print (طابور تسلسلي + محاولة ثانية في الكود الأصلي).
// مسار واحد لكل المواضع: printSpec(spec). الطباعة التلقائية بعد البيع تمرّ من الهوك M.onRecorded.
import * as store from './store.js';
import * as M from './model.js';
import { toast } from './ui.js';
import { imageToEscpos } from './escpos.js';
import { toB64 } from './backup-core.js';
import { render, fontsReady, moveBlocks, RECEIPT_KINDS } from './receipt.js';

const Cap = window.Capacitor || null;
const P = (Cap && Cap.Plugins) || {};
export const native = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform() && P.Printer);

/** آخر مهمة (للاختبار في المتصفح: لا طابعة) */
export const last = { job: null };

export function printer() {
  const s = store.getSettings();
  return s.printer && s.printer.address ? s.printer : null;
}

/** ← { enabled, devices: [{ name, address, printer }] } */
export async function listPrinters() {
  if (!native) return { enabled: true, devices: [], browser: true };
  return P.Printer.list();
}
export function openBtSettings() {
  if (native) P.Printer.settings().catch(() => {});
}

let chain = Promise.resolve();
/** يطبع canvas مرسومًا بنقاط الطابعة (scale 1) */
export function printCanvas(cv) {
  const run = async () => {
    const ctx = cv.getContext('2d');
    const img = ctx.getImageData(0, 0, cv.width, cv.height);
    const bytes = imageToEscpos(img.data, cv.width, cv.height, { feed: 4 });
    last.job = { bytes: bytes.length, w: cv.width, h: cv.height, at: Date.now() };
    const p = printer();
    if (!native) return { ok: true, browser: true, bytes: bytes.length };
    if (!p) throw Object.assign(new Error('اختر الطابعة أولًا'), { code: 'NO_PRINTER' });
    const r = await P.Printer.print({ address: p.address, data: toB64(bytes) });
    return { ok: true, bytes: r.bytes };
  };
  const job = chain.then(run, run);
  chain = job.catch(() => {});
  return job;
}

/** spec = { blocks } من receipt.js ← يطبع مع رسائل واضحة */
export async function printSpec(spec, opts) {
  opts = opts || {};
  await fontsReady();
  const cv = render(spec.blocks, { scale: 1 });
  try {
    const r = await printCanvas(cv);
    if (!opts.quiet) toast(r.browser ? 'جاهز للطباعة (الطابعة تعمل داخل التطبيق على الهاتف)' : 'طُبع الوصل', { kind: 'ok', icon: 'printer' });
    return r;
  } catch (e) {
    toast(e.message || 'تعذّرت الطباعة', { kind: 'err', ms: 5000, onTap: e.code === 'NO_PRINTER' ? () => { location.replace('#/printer'); } : null });
    return { ok: false, error: e.message };
  }
}

export function printMove(id, opts) {
  const m = store.get('movements', id);
  if (!m) return Promise.resolve({ ok: false });
  return printSpec(moveBlocks(m), opts);
}

/** طباعة تلقائية بعد البيع/التسديد (إعداد، معطّل افتراضيًا) */
export function initPrint() {
  M.onRecorded((m) => {
    const s = store.getSettings();
    if (!s.autoPrint || !m || RECEIPT_KINDS.indexOf(m.kind) < 0) return;
    if (m.kind !== 'sale' && m.kind !== 'sale_noempty' && m.kind !== 'payment') return;
    if (!printer() && native) return;
    setTimeout(() => { printMove(m.id, { quiet: false }); }, 300);
  });
}
