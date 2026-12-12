// node --test tests/css.test.mjs — توافق CSS مع WebView القديم (القسم 22.6)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const css = readFileSync(join(root, 'www/css/app.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

// قواعد بسيطة: [selector, body]
function rules(src) {
  const out = [];
  const re = /([^{}]+)\{([^{}]*)\}/g;
  let m;
  while ((m = re.exec(src))) out.push([m[1].trim(), m[2]]);
  return out;
}

test('لا inset ولا خصائص منطقية (-inline/-block)', () => {
  for (const [sel, body] of rules(css)) {
    assert.ok(!/(^|[;\s])inset\s*:/.test(body), `${sel}: inset`);
    assert.ok(!/(margin|padding|border|inset)-(inline|block)/.test(body), `${sel}: خاصية منطقية`);
  }
});

test('لا gap داخل flex (المسافات بالهوامش)', () => {
  for (const [sel, body] of rules(css)) {
    if (/display\s*:\s*(inline-)?flex/.test(body)) assert.ok(!/(^|[;\s])gap\s*:/.test(body), `${sel}: gap مع flex`);
  }
});

test('لا محدّدات حديثة ولا color-mix بلا بديل', () => {
  assert.ok(!/:(is|where|has)\(/.test(css), ':is/:where/:has');
  assert.ok(!/aspect-ratio\s*:/.test(css), 'aspect-ratio');
  if (/color-mix\(/.test(css)) assert.ok(/@supports not \(color:\s*color-mix/.test(css), 'color-mix بلا بديل');
});

test('لا transform داخل :active', () => {
  for (const [sel, body] of rules(css)) {
    if (/:active/.test(sel)) assert.ok(!/transform\s*:/.test(body), `${sel}: transform في :active`);
  }
});

test('overscroll-behavior:none على html', () => {
  assert.ok(/html\s*\{[^}]*overscroll-behavior:\s*none/.test(css));
});
