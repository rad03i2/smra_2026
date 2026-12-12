// node --test tests/syntax.test.mjs — توافق صياغة JS مع WebView القديم (Chrome < 87، القسم 22).
// الوحدات تُحلَّل بـ ES2019 فقط: يرفض ?. و ?? و ||= و await في المستوى الأعلى و import().
// polyfill.js والسكربت المبكر في index.html بـ ES5 (يعملان قبل أي شيء آخر).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as acorn from 'acorn';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const js = join(root, 'www/js');

test('وحدات www/js بصياغة ES2019', () => {
  for (const f of readdirSync(js).filter((f) => f.endsWith('.js') && f !== 'polyfill.js')) {
    const src = readFileSync(join(js, f), 'utf8');
    try {
      acorn.parse(src, { ecmaVersion: 2019, sourceType: 'module' });
    } catch (e) {
      assert.fail(`${f}: ${e.message}`);
    }
  }
});

test('polyfill.js بصياغة ES5', () => {
  acorn.parse(readFileSync(join(js, 'polyfill.js'), 'utf8'), { ecmaVersion: 5, sourceType: 'script' });
});

test('السكربت المبكر في index.html بصياغة ES5', () => {
  const html = readFileSync(join(root, 'www/index.html'), 'utf8');
  const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  assert.ok(inline.length >= 1);
  for (const s of inline) acorn.parse(s, { ecmaVersion: 5, sourceType: 'script' });
});

test('لا روابط <a href="#"> للتنقل الداخلي (نستعمل data-href)', () => {
  for (const f of readdirSync(js).filter((f) => f.endsWith('.js'))) {
    const src = readFileSync(join(js, f), 'utf8');
    assert.ok(!/<a\s[^>]*href=["']#/.test(src), `${f} فيه <a href="#…">`);
  }
});
