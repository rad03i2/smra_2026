// يجمع الأيقونات المطلوبة (scripts/icons.json) من مكتبات مفتوحة المصدر في www/icons/sprite.svg
// Tabler Icons (MIT) + Material Symbols (Apache-2.0). لا رسم يدوي ولا تحميل من الإنترنت وقت التشغيل.
// تشغيل: npm run icons
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const list = JSON.parse(readFileSync(join(root, 'scripts/icons.json'), 'utf8'));
const nm = (p) => join(root, 'node_modules', p);

function inner(svg) {
  return svg
    .replace(/^[\s\S]*?<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '')
    .replace(/<path stroke="none" d="M0 0h24v24H0z" fill="none"\s*\/>/g, '')
    .replace(/\s*\n\s*/g, '')
    .trim();
}

const symbols = [];
for (const [id, ref] of Object.entries(list)) {
  if (id.startsWith('_')) continue;
  const [src, name] = ref.split(':');
  let body, vb, g;
  if (src === 'tabler') {
    body = inner(readFileSync(nm(`@tabler/icons/icons/outline/${name}.svg`), 'utf8'));
    vb = '0 0 24 24';
    g = 'fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';
  } else if (src === 'tabler-filled') {
    body = inner(readFileSync(nm(`@tabler/icons/icons/filled/${name}.svg`), 'utf8'));
    vb = '0 0 24 24';
    g = 'fill="currentColor" stroke="none"';
  } else if (src === 'material') {
    body = inner(readFileSync(nm(`@material-symbols/svg-400/outlined/${name}.svg`), 'utf8'));
    vb = '0 -960 960 960';
    g = 'fill="currentColor" stroke="none"';
  } else {
    throw new Error(`مصدر غير معروف: ${ref}`);
  }
  symbols.push(`<symbol id="i-${id}" viewBox="${vb}"><g ${g}>${body}</g></symbol>`);
}

const out = `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">\n<!-- مولَّد بـ scripts/build-icons.mjs — لا تعدّل يدويًا -->\n${symbols.join('\n')}\n</svg>\n`;
writeFileSync(join(root, 'www/icons/sprite.svg'), out);
console.log(`icons: ${symbols.length} symbols, ${out.length} bytes`);
