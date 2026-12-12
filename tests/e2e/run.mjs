// اختبارات تكامل المرحلة 0 بـ Playwright (chromium) على هاتف 390×844 وتابلت.
// تشغيل: npm run e2e   (يشغّل خادمًا ثابتًا لـ www بنفسه). اللقطات في tests/e2e/shots/ (غير مرفوعة).
// متغيرات: SHOTS_DIR لمجلد اللقطات، DSF لكثافة الشاشة (افتراضيًا 2).
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { join, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require('playwright'));
} catch (e) {
  ({ chromium } = require('/opt/node-tools/node_modules/playwright'));
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const WWW = join(ROOT, 'www');
const SHOTS = process.env.SHOTS_DIR || join(ROOT, 'tests/e2e/shots');
const DSF = +(process.env.DSF || 2);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.json': 'application/json', '.wav': 'audio/wav', '.png': 'image/png' };

function serve() {
  const srv = createServer(async (req, res) => {
    try {
      let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      if (p.endsWith('/')) p += 'index.html';
      const f = normalize(join(WWW, p));
      if (!f.startsWith(WWW)) throw new Error('bad path');
      const body = await readFile(f);
      res.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
      res.end(body);
    } catch (e) {
      res.writeHead(404);
      res.end('not found');
    }
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r(srv)));
}

const results = [];
async function step(name, fn) {
  try {
    await fn();
    results.push(['✔', name]);
  } catch (e) {
    results.push(['✘', name, e]);
  }
}

async function newPage(browser, base, opts) {
  const ctx = await browser.newContext(Object.assign({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: DSF, hasTouch: true, isMobile: true, locale: 'ar-IQ',
  }, opts || {}));
  const page = await ctx.newPage();
  page.errors = [];
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(base);
  await page.waitForSelector('.hero');
  return page;
}
const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`) });
const nav = async (page, hash) => {
  await page.evaluate((h) => window.__app.ctx.go(h), hash);
  await page.waitForFunction((h) => (location.hash || '#/') === h, hash);
  await page.waitForTimeout(120);
};

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  let page = await newPage(browser, base);

  await step('الرئيسية تفتح بلا أخطاء وبالأقسام كلها', async () => {
    assert.equal(await page.locator('.hero .stat').count(), 4);
    assert.equal(await page.locator('.qa .qa-btn').count(), 8);
    assert.equal(await page.locator('#tabs .tab').count(), 5);
    assert.equal(await page.getAttribute('html', 'dir'), 'rtl');
    // الأيقونات من الـsprite محمّلة
    assert.ok(await page.locator('#sprite symbol#i-tank').count() === 1);
    await page.waitForTimeout(300);
    await shot(page, '01-home');
  });

  await step('الثيم الداكن يُحفظ ويبقى بعد إعادة التحميل', async () => {
    await nav(page, '#/settings');
    await page.click('[data-act=set][data-k=theme][data-v=dark]');
    await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark');
    await page.waitForTimeout(150);
    await shot(page, '05-settings-dark');
    await page.reload();
    await page.waitForSelector('.set-block');
    assert.equal(await page.getAttribute('html', 'data-theme'), 'dark');
    await nav(page, '#/');
    await page.waitForTimeout(250);
    await shot(page, '02-home-dark');
    await nav(page, '#/settings');
    await page.click('[data-act=set][data-k=theme][data-v=light]');
    await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'light');
  });

  await step('حجم الخط الكبير يُطبَّق', async () => {
    await page.click('[data-act=set][data-k=fs][data-v="3"]');
    await page.waitForFunction(() => getComputedStyle(document.documentElement).fontSize === '20px');
    await page.click('[data-act=set][data-k=fs][data-v="1"]');
    await page.waitForFunction(() => getComputedStyle(document.documentElement).fontSize === '16px');
  });

  await step('الرجوع يحفظ الفلتر والبحث والتمرير', async () => {
    await nav(page, '#/customers');
    await page.click('[data-act=cust-filter][data-v=debt]');
    await page.fill('[data-bind="customers.q"]', 'أحمد');
    await page.locator('[data-bind="customers.q"]').blur();
    await page.click('#tabs [data-tab=stock]');
    await page.waitForFunction(() => location.hash === '#/stock');
    await page.waitForTimeout(150);
    await shot(page, '04-stock');
    await page.click('#tabs [data-tab=customers]');
    await page.waitForFunction(() => location.hash === '#/customers');
    assert.equal(await page.inputValue('[data-bind="customers.q"]'), 'أحمد');
    assert.equal(await page.getAttribute('[data-act=cust-filter].on', 'data-v'), 'debt');
    await page.waitForTimeout(150);
    await shot(page, '03-customers');
  });

  await step('زر الرجوع: يغلق الشيت أولًا، ثم يرجع، والتبويبات ترجع للرئيسية', async () => {
    await nav(page, '#/more');
    await nav(page, '#/settings');
    await page.click('#tabs .tab-rec');
    await page.waitForSelector('.sheet.in');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.sheet'));
    assert.equal(await page.evaluate(() => location.hash), '#/settings');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => location.hash === '#/more');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => location.hash === '#/');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.toast.in');
    assert.match(await page.textContent('.toast'), /اضغط مرة أخرى للخروج/);
  });

  await step('شيت «سجّل» يفتح بحقل مركّز', async () => {
    await page.click('.rec-bar');
    await page.waitForSelector('.sheet.in');
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.hasAttribute('data-rec-input')), true);
    await page.fill('[data-rec-input]', 'أحمد أخذ ٣ قناني');
    await page.waitForTimeout(100);
    assert.match(await page.textContent('[data-rec-norm]'), /احمد اخذ 3 قناني/);
    await shot(page, '06-rec-sheet');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.sheet'));
  });

  await step('المبلغ بالحروف تحت حقل المبلغ مع الأرقام الهندية والفواصل', async () => {
    await nav(page, '#/dev');
    const f = page.locator('#view input[data-money]');
    await f.click();
    await page.keyboard.type('٢٥٠٠٠');
    assert.equal(await f.inputValue(), '25,000');
    assert.equal(await page.textContent('#view .money-words'), 'خمسة وعشرون ألف دينار');
    await f.fill('');
    await page.keyboard.type('1500000');
    assert.equal(await f.inputValue(), '1,500,000');
    assert.equal(await page.textContent('#view .money-words'), 'مليون وخمسمئة ألف دينار');
    await f.blur();
  });

  await step('المُدرِج: + و − والشرائح السريعة', async () => {
    const v = () => page.textContent('#view [data-sv]');
    await page.click('#view [data-step="1"]');
    assert.equal(await v(), '4');
    await page.click('#view [data-step="-1"]');
    await page.click('#view [data-step="-1"]');
    assert.equal(await v(), '2');
    assert.equal(await page.getAttribute('#view [data-quick] .on', 'data-qn'), '2');
    await page.click('#view [data-qn="5"]');
    assert.equal(await v(), '5');
    assert.equal(await page.locator('#view [data-quick] .on').count(), 1);
    assert.equal(await page.getAttribute('#view [data-quick] .on', 'data-qn'), '5');
    await page.waitForTimeout(100);
    await shot(page, '07-dev');
  });

  await step('التخزين: حفظ في IndexedDB + توست بتراجع + بقاء بعد إعادة التحميل', async () => {
    const count = async () => +(await page.textContent('[data-test=note-count]'));
    const n0 = await count();
    await page.click('[data-act=demo-sheet]');
    await page.waitForSelector('.sheet.in');
    await page.waitForTimeout(150);
    assert.equal(await page.textContent('.sheet .money-words'), 'خمسة وعشرون ألف دينار');
    await shot(page, '08-sheet');
    await page.click('.sheet .sheet-f .btn');
    await page.waitForSelector('.toast.in .ta');
    await page.waitForTimeout(250);
    await shot(page, '09-toast-undo');
    await page.waitForFunction((n) => +document.querySelector('[data-test=note-count]').textContent === n + 1, n0);
    // تراجع
    await page.click('.toast .ta');
    await page.waitForFunction((n) => +document.querySelector('[data-test=note-count]').textContent === n, n0);
    // السجل المحذوف ناعمًا ما زال موجودًا (للاسترجاع)
    assert.ok(await page.evaluate(() => window.__app.store.allRaw('notes').some((r) => r.deleted)));
    // سجل ثانٍ يبقى بعد إعادة التحميل
    await page.click('[data-act=demo-sheet]');
    await page.waitForSelector('.sheet.in');
    await page.click('.sheet .sheet-f .btn');
    await page.waitForFunction((n) => +document.querySelector('[data-test=note-count]').textContent === n + 1, n0);
    await page.reload();
    await page.waitForSelector('[data-test=note-count]');
    assert.equal(await count(), n0 + 1);
    // سجل النشاط كُتب في المعاملة نفسها، والتراجع علّمه
    const log = await page.evaluate(() => window.__app.store.allRaw('log').map((l) => !!l.undone));
    assert.deepEqual(log.sort(), [false, true]);
  });

  await step('مرآة Write-Ahead تستعيد حركة لم تصل IndexedDB', async () => {
    await page.evaluate(() => {
      const rec = { id: 'wal-test-1', kind: 'debt', amount: 5000, at: Date.now(), createdAt: Date.now(), updatedAt: Date.now(), deleted: false };
      const a = JSON.parse(localStorage.getItem('gas.wal') || '[]');
      a.push(rec);
      localStorage.setItem('gas.wal', JSON.stringify(a));
    });
    await page.reload();
    await page.waitForSelector('#view .wrap');
    assert.ok(await page.evaluate(() => !!window.__app.store.get('movements', 'wal-test-1')));
    assert.equal(await page.evaluate(() => window.__app.store.status.recovered), 1);
    await page.reload();
    await page.waitForSelector('#view .wrap');
    assert.equal(await page.evaluate(() => window.__app.store.status.recovered), 0);
  });

  await step('لا أخطاء في الكونسول', async () => {
    assert.deepEqual(page.errors, []);
  });
  await page.context().close();

  await step('WebView قديم: بلا roundRect يعمل الـpolyfill', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(() => { delete CanvasRenderingContext2D.prototype.roundRect; });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base);
    await p.waitForSelector('.hero');
    const ok = await p.evaluate(() => {
      const c = document.createElement('canvas').getContext('2d');
      c.beginPath(); c.roundRect(0, 0, 50, 30, 8); c.fill();
      return typeof c.roundRect === 'function';
    });
    assert.ok(ok);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  await step('تابلت أفقي 1280×800: الشريط يصير عمودًا جانبيًا', async () => {
    const p = await newPage(browser, base, { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: true });
    const box = await p.locator('#tabs').boundingBox();
    assert.ok(box.height > 700 && box.width < 120 && box.x > 1100, JSON.stringify(box));
    await p.waitForTimeout(200);
    await shot(p, '10-tablet');
    await p.context().close();
  });

  await step('تابلت عمودي 600×960', async () => {
    const p = await newPage(browser, base, { viewport: { width: 600, height: 960 } });
    await p.waitForTimeout(200);
    await shot(p, '11-tablet-600');
    await p.context().close();
  });

  await browser.close();
  srv.close();
  let fail = 0;
  for (const [mark, name, err] of results) {
    console.log(`${mark} ${name}`);
    if (err) {
      fail++;
      console.log('   ', (err && err.stack) || err);
    }
  }
  console.log(`\n${results.length - fail}/${results.length} ناجحة — اللقطات في ${SHOTS}`);
  process.exit(fail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
