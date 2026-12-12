// يولّد أيقونة التطبيق (Adaptive + Legacy + Monochrome) ومعاينتها من رموز مكتبات مفتوحة.
// المصادر: Material Symbols propane_tank (Apache-2.0) + Tabler flame filled (MIT).
// الناتج: branding/icon-fg.svg, icon-bg.svg, icon.svg + branding/android/res/** (ينسخها patch-android.sh)
// تشغيل: npm run app-icon
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const nm = (p) => readFileSync(join(root, 'node_modules', p), 'utf8');
const pathsOf = (svg) => [...svg.matchAll(/<path[^>]*\sd="([^"]+)"/g)].map((m) => m[1]).filter((d) => d !== 'M0 0h24v24H0z');

const TANK = pathsOf(nm('@material-symbols/svg-400/outlined/propane_tank-fill.svg'));
const FLAME = pathsOf(nm('@tabler/icons/icons/filled/flame.svg'));

// كل الرسم في إحداثيات 108×108 (dp للأيقونة التكيفية). المنطقة الآمنة: دائرة قطرها 66 في المركز.
// القنينة: عرض ~32.6 × ارتفاع ~40.8، أعلاها عند y=40. اللهب: ارتفاع ~15 فوق الصمام بفراغ صغير.
const S = 0.051;
const TANK_TOP = 40;
const tankT = `translate(${(54 - 480 * S).toFixed(3)} ${(TANK_TOP + 880 * S).toFixed(3)}) scale(${S})`;
const FS = 0.66; // اللهب: مربع 24 ← ~15.8
const flameT = `translate(${(54 - 12 * FS).toFixed(3)} ${(TANK_TOP - 0.8 - 23.4 * FS).toFixed(3)}) scale(${FS})`;

function glyph({ tank = '#ffffff', flame = '#fbbf24' } = {}) {
  return `<g transform="${tankT}" fill="${tank}">${TANK.map((d) => `<path d="${d}"/>`).join('')}</g>` +
    `<g transform="${flameT}" fill="${flame}">${FLAME.map((d) => `<path d="${d}"/>`).join('')}</g>`;
}
const BG_DEFS = `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
  `<stop offset="0" stop-color="#065f46"/><stop offset=".55" stop-color="#059669"/><stop offset="1" stop-color="#10b981"/>` +
  `</linearGradient><radialGradient id="h" cx=".3" cy=".2" r=".8"><stop offset="0" stop-color="#ffffff" stop-opacity=".16"/>` +
  `<stop offset="1" stop-color="#ffffff" stop-opacity="0"/></radialGradient></defs>`;
const bgRect = `<rect width="108" height="108" fill="url(#g)"/><rect width="108" height="108" fill="url(#h)"/>`;

const svg = (body, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108" width="108" height="108">${defs}${body}</svg>`;
const fgSvg = svg(glyph());
const bgSvg = svg(bgRect, BG_DEFS);
const monoSvg = svg(glyph({ tank: '#ffffff', flame: '#ffffff' }));
const fullSvg = svg(bgRect + glyph(), BG_DEFS);

const brand = join(root, 'branding');
mkdirSync(brand, { recursive: true });
writeFileSync(join(brand, 'icon-fg.svg'), fgSvg);
writeFileSync(join(brand, 'icon-bg.svg'), bgSvg);
writeFileSync(join(brand, 'icon.svg'), fullSvg);

const png = (s, size) => sharp(Buffer.from(s), { density: Math.ceil((72 * size) / 108) + 1 }).resize(size, size).png().toBuffer();

// أيقونة كاملة مقصوصة (Legacy): نأخذ المربع الأوسط 72 من 108 مثل ما يعرضه أندرويد ثم نقنّعها
const legacySvg = (shape) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="18 18 72 72" width="72" height="72">${BG_DEFS}` +
  `<clipPath id="c">${shape === 'round' ? '<circle cx="54" cy="54" r="36"/>' : '<rect x="18" y="18" width="72" height="72" rx="16"/>'}</clipPath>` +
  `<g clip-path="url(#c)">${bgRect}${glyph()}</g></svg>`;

const DENS = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
const res = join(brand, 'android/res');
for (const [d, k] of Object.entries(DENS)) {
  const dir = join(res, `mipmap-${d}`);
  mkdirSync(dir, { recursive: true });
  const L = Math.round(48 * k), A = Math.round(108 * k);
  writeFileSync(join(dir, 'ic_launcher.png'), await sharp(Buffer.from(legacySvg('square')), { density: 72 * L / 72 * 1.2 }).resize(L, L).png().toBuffer());
  writeFileSync(join(dir, 'ic_launcher_round.png'), await sharp(Buffer.from(legacySvg('round')), { density: 72 * L / 72 * 1.2 }).resize(L, L).png().toBuffer());
  writeFileSync(join(dir, 'ic_launcher_foreground.png'), await png(fgSvg, A));
  writeFileSync(join(dir, 'ic_launcher_background.png'), await png(bgSvg, A));
  writeFileSync(join(dir, 'ic_launcher_monochrome.png'), await png(monoSvg, A));
}
const any = join(res, 'mipmap-anydpi-v26');
mkdirSync(any, { recursive: true });
const adaptive = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@mipmap/ic_launcher_background"/>
    <foreground android:drawable="@mipmap/ic_launcher_foreground"/>
    <monochrome android:drawable="@mipmap/ic_launcher_monochrome"/>
</adaptive-icon>
`;
writeFileSync(join(any, 'ic_launcher.xml'), adaptive);
writeFileSync(join(any, 'ic_launcher_round.xml'), adaptive);

// أيقونة 512 للمستودع/المتجر
writeFileSync(join(brand, 'icon-512.png'), await sharp(Buffer.from(legacySvg('square')), { density: 700 }).resize(512, 512).png().toBuffer());

// معاينة: 192/96/48 على خلفية فاتحة وداكنة + شكل دائري (القسم 15.3)
const sizes = [192, 96, 48];
const tiles = [];
for (const bg of ['#f4f7f5', '#0b1310']) {
  for (const shape of ['square', 'round']) {
    for (const s of sizes) tiles.push({ bg, s, buf: await sharp(Buffer.from(legacySvg(shape)), { density: 72 * s / 72 * 1.5 }).resize(s, s).png().toBuffer() });
  }
}
const W = 3 * 2 * 220, H = 2 * 240;
const comp = [];
let i = 0;
for (let row = 0; row < 2; row++) {
  for (let col = 0; col < 6; col++) {
    const t = tiles[i++];
    comp.push({ input: t.buf, left: col * 220 + Math.round((220 - t.s) / 2), top: row * 240 + Math.round((240 - t.s) / 2) });
  }
}
const base = sharp({ create: { width: W, height: H, channels: 4, background: '#f4f7f5' } });
const darkHalf = await sharp({ create: { width: W, height: 240, channels: 4, background: '#0b1310' } }).png().toBuffer();
await base.composite([{ input: darkHalf, left: 0, top: 240 }, ...comp]).png().toFile(join(brand, 'icon-preview.png'));
console.log('app icon: ok');
