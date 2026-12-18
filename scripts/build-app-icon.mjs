// «وكيل الغاز» — طوق عراقي مفتوح وصمّام وفتحتا قاعدة، مع خطّي الحركة.
// Geometry is authored once, in adaptive-icon coordinates. Notification details are optically enlarged.
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const sharp = createRequire(import.meta.url)('sharp');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const brandGreen = '#003F34';
function glyph({color=brandGreen,small=false}={}) {
  const cap = small ?
    'M46 41V28Q46 27 48 27H68Q70 27 70 29V41L64 39V31H52V39Z' :
    'M46 41V34H47.6V31.2H46V28.7Q46 27 48 27H68Q70 27 70 28.7V31.2H68.4V34H70V41L64 39V30H52V39Z';
  const valve = small ? 'M56 39V34H60V39Z' : 'M56.4 38V35.3H55.5V33.4H56.4V32H59.6V33.4H60.5V35.3H59.6V38Z';
  const body = 'M42 53V48C42 40 48.5 36 58 36C67.5 36 74 40 74 48V68Q74 72 71.8 75Q74 76 74 79V79.5Q74 81 72 81H44Q42 81 42 79.5V79Q42 76 44.2 75Q42 72 42 69L28 67.6L50 65.6L52.4 62.6H42L26.7 60.7L55.7 58.5L59.7 53Z';
  const foot = small ? 'M49 75H67V78H49Z' :
    'M47 77.5a1.65 1.65 0 1 0 3.3 0a1.65 1.65 0 1 0 -3.3 0M65.7 77.5a1.65 1.65 0 1 0 3.3 0a1.65 1.65 0 1 0 -3.3 0';
  return `<g transform="translate(54 54) scale(.94) translate(-45.36 -54) skewX(-9.09)" fill="${color}"><path d="${cap}"/><path d="${valve}"/><path fill-rule="evenodd" d="${body}${foot}"/></g>`;
}
const BG_DEFS='<defs><linearGradient id="g" x1="0" y1="0" x2=".7" y2="1"><stop stop-color="#FFB928"/><stop offset="1" stop-color="#FFA318"/></linearGradient></defs>';
const bgRect='<rect width="108" height="108" fill="url(#g)"/>';
const svg = (body, defs = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108" width="108" height="108">${defs}${body}</svg>`;
const fgSvg = svg(glyph());
const bgSvg = svg(bgRect, BG_DEFS);
const monoSvg = svg(glyph({ color: '#fff' }));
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
  const statDir = join(root, 'native/res', 'drawable-'+d);
  mkdirSync(statDir,{recursive:true});
  const sym = svg('<g transform="translate(54 54) scale(1.76) translate(-54 -54)">'+glyph({color:'#fff',small:true})+'</g>');
  writeFileSync(join(statDir,'ic_stat_gas.png'),await png(sym, Math.round(24*k)));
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
