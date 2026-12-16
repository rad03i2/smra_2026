// تحويل صورة الوصل إلى أوامر ESC/POS للطابعات الحرارية (القسم 18.1). نقي بلا DOM: يُختبر في Node.
// الصورة تُطبع raster بأمر «GS v 0» على دفعات (أشرطة) حتى لا تمتلئ ذاكرة الطابعات الرخيصة (MP583 وأمثالها).

export const ESC = 0x1b, GS = 0x1d;
export const PAPER = { 58: 384, 80: 576 }; // عرض الطباعة بالنقاط

/** RGBA (Uint8ClampedArray) ← مصفوفة بتات أحادية: 1 = أسود. threshold على السطوع (الحواف الرمادية للخط تُعدّ سوداء إن كانت أغمق) */
export function toMono(rgba, w, h, threshold) {
  const th = threshold == null ? 170 : threshold;
  const bpr = Math.ceil(w / 8);
  const out = new Uint8Array(bpr * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const a = rgba[i + 3] / 255;
      // الشفاف = أبيض
      const lum = (0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]) * a + 255 * (1 - a);
      if (lum < th) out[y * bpr + (x >> 3)] |= 0x80 >> (x & 7);
    }
  }
  return { bits: out, bpr, h };
}

/** يقص الأسطر البيضاء في الأسفل (ورق أقل) */
export function trimBottom(mono) {
  let h = mono.h;
  const { bits, bpr } = mono;
  outer: while (h > 1) {
    for (let x = 0; x < bpr; x++) if (bits[(h - 1) * bpr + x]) break outer;
    h--;
  }
  return { bits: bits.subarray(0, bpr * h), bpr, h };
}

/** بايتات الطباعة الكاملة: تهيئة + أشرطة raster + تغذية الورق (+ قص إن وُجد) */
export function raster(mono, opts) {
  opts = opts || {};
  const band = opts.band || 128;
  const feed = opts.feed == null ? 4 : opts.feed;
  const { bits, bpr, h } = mono;
  const parts = [[ESC, 0x40]]; // ESC @ تهيئة
  for (let y = 0; y < h; y += band) {
    const rows = Math.min(band, h - y);
    parts.push([GS, 0x76, 0x30, 0x00, bpr & 0xff, (bpr >> 8) & 0xff, rows & 0xff, (rows >> 8) & 0xff]);
    parts.push(bits.subarray(y * bpr, (y + rows) * bpr));
  }
  parts.push([ESC, 0x64, feed]); // ESC d n: تغذية n سطر
  if (opts.cut) parts.push([GS, 0x56, 0x42, 0x00]);
  let len = 0;
  parts.forEach((p) => { len += p.length; });
  const out = new Uint8Array(len);
  let o = 0;
  parts.forEach((p) => { out.set(p, o); o += p.length; });
  return out;
}

/** اختصار: صورة RGBA ← بايتات جاهزة للإرسال */
export function imageToEscpos(rgba, w, h, opts) {
  return raster(trimBottom(toMono(rgba, w, h, opts && opts.threshold)), opts);
}
