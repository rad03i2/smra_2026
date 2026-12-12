// ينسخ خط Cairo (woff2) من node_modules إلى www/fonts ويكتب fonts.css.
// تشغيل: npm run fonts   (أداة تطوير فقط؛ الملفات الناتجة تُرفع مع المستودع)
import { copyFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'node_modules/@fontsource/cairo/files');
const out = join(root, 'www/fonts');
mkdirSync(out, { recursive: true });

const RANGES = {
  arabic: 'U+0600-06FF,U+0750-077F,U+0870-088E,U+0890-0891,U+0897-08E1,U+08E3-08FF,U+200C-200E,U+2010-2011,U+204F,U+2E41,U+FB50-FDFF,U+FE70-FE74,U+FE76-FEFC',
  latin: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD',
};
const WEIGHTS = [400, 600, 800];

let css = '/* مولَّد بـ scripts/copy-fonts.mjs — خط Cairo (SIL OFL 1.1) */\n';
for (const subset of Object.keys(RANGES)) {
  for (const w of WEIGHTS) {
    const f = `cairo-${subset}-${w}-normal.woff2`;
    copyFileSync(join(src, f), join(out, f));
    css += `@font-face{font-family:'Cairo';font-style:normal;font-weight:${w};font-display:swap;` +
      `src:url(${f}) format('woff2');unicode-range:${RANGES[subset]}}\n`;
  }
}
writeFileSync(join(out, 'fonts.css'), css);
copyFileSync(join(root, 'node_modules/@fontsource/cairo/LICENSE'), join(out, 'LICENSE-OFL.txt'));
console.log('fonts: ok');
