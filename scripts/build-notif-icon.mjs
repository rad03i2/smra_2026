// أيقونة الإشعار الصغيرة (أبيض على شفاف) من Material Symbols propane_tank-fill (Apache-2.0).
// الناتج: native/res/drawable-*dpi/ic_stat_gas.png (ينسخها patch-android.sh). تشغيل: node scripts/build-notif-icon.mjs
import { readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = readFileSync(join(root, 'node_modules/@material-symbols/svg-400/outlined/propane_tank-fill.svg'), 'utf8')
  .replace(/<svg /, '<svg fill="#ffffff" ');
const SIZES = { mdpi: 24, hdpi: 36, xhdpi: 48, xxhdpi: 72, xxxhdpi: 96 };
for (const [d, px] of Object.entries(SIZES)) {
  const dir = join(root, 'native/res', 'drawable-' + d);
  mkdirSync(dir, { recursive: true });
  await sharp(Buffer.from(src), { density: 72 * px / 24 * 4 }).resize(px, px).png().toFile(join(dir, 'ic_stat_gas.png'));
}
console.log('ic_stat_gas: ok');
