// اختبارات تكامل المراحل 0 و1 و2 و3 و4 بـ Playwright (chromium) على هاتف 390×844 وتابلت.
// تشغيل: npm run e2e   (يشغّل خادمًا ثابتًا لـ www بنفسه). اللقطات في tests/e2e/shots/ (غير مرفوعة).
// متغيرات: SHOTS_DIR لمجلد اللقطات، DSF لكثافة الشاشة (افتراضيًا 2)، ONLY=3,4 لمراحل بعينها.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { join, extname, dirname, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { phase2 } from './phase2.mjs';
import { phase3 } from './phase3.mjs';
import { phase4 } from './phase4.mjs';
import { phase5 } from './phase5.mjs';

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
      // لا تتصل اختبارات الواجهة بمشروع المستخدم. المرحلة الخامسة تستبدل هذا الملف ببيئة الاختبار.
      const body = p === '/js/config.js' ? "export const SUPABASE_URL = '', SUPABASE_KEY = '';" : await readFile(f);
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
// ONLY=3,4 يشغّل مراحل بعينها فقط (1، 2، 3، 4، 5، t للتابلت)
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null;
let PH = '1';
async function step(name, fn) {
  if (ONLY && ONLY.indexOf(PH) < 0) return;
  try {
    await fn();
    results.push(['✔', name]);
  } catch (e) {
    results.push(['✘', name, e]);
  }
}

async function newPage(browser, base, opts) {
  opts = Object.assign({}, opts || {});
  const doSeed = opts.seed;
  delete opts.seed;
  const ctx = await browser.newContext(Object.assign({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: DSF, hasTouch: true, isMobile: true, locale: 'ar-IQ',
  }, opts || {}));
  const page = await ctx.newPage();
  page.errors = [];
  page.on('console', (m) => { if (m.type() === 'error') page.errors.push(m.text()); });
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.goto(base);
  await page.waitForSelector('#view .wrap');
  await page.waitForFunction(() => location.hash === '#/welcome');
  if (doSeed) await seed(page);
  return page;
}
// بيانات تجريبية سريعة (للتابلت والـWebView القديم): بلا ترحيب، سعر، زبونان، حركات
async function seed(page) {
  await page.evaluate(async () => {
    const { store, M } = window.__app;
    await store.setSettings({ onboarded: true, shopName: 'أبو علي للغاز', stockOpening: { full: 40, empty: 5 }, cashOpening: 50000 });
    await M.savePeriod('prices', { id: store.stampNew({}).id, price: 10000, from: '2026-01-01' }, 'سعر');
    const a = await M.record({ kind: 'sale', full: 3, empty: 2, unitPrice: 10000, amount: 30000, paid: 10000 }, { newCustomer: { name: 'أحمد محمود' } });
    await M.record({ kind: 'sale', full: 2, empty: 2, unitPrice: 10000, amount: 20000, paid: 20000 }, { newCustomer: { name: 'كريم' } });
    await M.record({ kind: 'payment', customerId: a.rec.customerId, amount: 5000 });
  });
  await page.evaluate(() => window.__app.ctx.go('#/'));
  await page.waitForSelector('.hero');
}
const ixv = (page) => page.evaluate(() => {
  const x = window.__app.M.ix();
  return { F: x.F, E: x.E, AF: x.AF, H: x.H, cash: x.cash, debt: x.debtTotal, credit: x.creditTotal, owned: x.owned, expected: x.expectedOwned, moves: x.moves.length, issues: x.issues.map((i) => i.code) };
});
const custBy = (page, name) => page.evaluate((n) => {
  const c = window.__app.M.customers().find((x) => x.name === n);
  if (!c) return null;
  const s = window.__app.M.cstat(c.id);
  return { id: c.id, B: s.B, H: s.H };
}, name);
const sheetOpen = (page) => page.waitForSelector('.sheet.in');
const sheetGone = (page) => page.waitForFunction(() => !document.querySelector('.sheet'));
async function recSay(page, text) {
  await page.fill('[data-rec-input]', text);
  await page.waitForTimeout(80);
}
const shot = (page, name) => page.screenshot({ path: join(SHOTS, `${name}.png`) });
const nav = async (page, hash) => {
  await page.evaluate((h) => window.__app.ctx.go(h), hash);
  await page.waitForFunction((h) => (location.hash || '#/') === h, hash);
  await page.waitForTimeout(150);
};

async function main() {
  await mkdir(SHOTS, { recursive: true });
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  let page = await newPage(browser, base);

  /* ================= المرحلة 1: سيناريوهات القسم 21.3 ================= */
  await step('1. الترحيب: أول تشغيل ← 4 خطوات ← جاهز', async () => {
    assert.equal(await page.evaluate(() => location.hash), '#/welcome');
    assert.equal(await page.isVisible('#tabs'), false);
    await page.fill('[name=shopName]', 'أبو علي للغاز');
    await shot(page, '20-welcome-1');
    await page.click('#w-form [type=submit]');
    await page.waitForSelector('[name=price]');
    await page.click('[name=price]');
    await page.keyboard.type('10000');
    await page.click('[name=fill]');
    await page.keyboard.type('7000');
    await shot(page, '21-welcome-2');
    await page.click('#w-form [type=submit]');
    await page.waitForSelector('[name=facName]');
    await page.evaluate(() => {
      const set = (n, v) => window.__app.ui.stepperSet(document.querySelector(`[name=${n}]`).closest('[data-stepper]'), v);
      set('full', 50); set('empty', 10); set('atFac', 20);
    });
    await page.fill('[name=facName]', 'معمل الرشيد');
    await shot(page, '22-welcome-3');
    await page.click('#w-form [type=submit]');
    await page.waitForSelector('[name=cash]');
    await page.click('[name=cash]');
    await page.keyboard.type('100000');
    await page.click('#w-form [type=submit]');
    await page.waitForSelector('[data-act=w-try]');
    await shot(page, '23-welcome-done');
    const s = await page.evaluate(() => window.__app.store.getSettings());
    assert.equal(s.onboarded, true);
    assert.equal(s.shopName, 'أبو علي للغاز');
    assert.deepEqual(s.stockOpening, { full: 50, empty: 10 });
    assert.equal(s.cashOpening, 100000);
    const x = await ixv(page);
    assert.deepEqual([x.F, x.E, x.AF, x.cash, x.owned, x.expected], [50, 10, 20, 100000, 80, 80]);
    await page.click('[data-act=w-done]');
    await page.waitForSelector('.hero');
    assert.match(await page.textContent('.hero'), /100,000/);
  });

  await step('الرئيسية: الأقسام كلها والـsprite', async () => {
    assert.equal(await page.locator('.hero .stat').count(), 4);
    assert.equal(await page.locator('.qa .qa-btn').count(), 8);
    assert.equal(await page.locator('#tabs .tab').count(), 5);
    assert.equal(await page.getAttribute('html', 'dir'), 'rtl');
    assert.ok(await page.locator('#sprite symbol#i-tank').count() === 1);
  });

  await step('2. «سجّل»: «أحمد أخذ 3 قناني» ← زبون جديد + بيع نقدي', async () => {
    await page.evaluate(() => window.__app.actions.rec());
    await sheetOpen(page);
    await page.waitForTimeout(120);
    assert.equal(await page.evaluate(() => document.activeElement && document.activeElement.hasAttribute('data-rec-input')), false);
    await recSay(page, 'أحمد أخذ ٣ قناني');
    assert.match(await page.getAttribute('[data-rec-preview]', 'class'), /ok/);
    const card = await page.textContent('[data-rec-preview]');
    assert.match(card, /أحمد/);
    assert.match(card, /30,000/);
    await shot(page, '24-rec-new-customer');
    await page.click('[data-rec-ok]');
    await page.waitForSelector('.toast.in');
    assert.match(await page.textContent('.toast'), /سُجّل البيع — 3 قناني لـأحمد \(30,000 د.ع\)/);
    await sheetGone(page);
    const c = await custBy(page, 'أحمد');
    assert.ok(c, 'الزبون أُنشئ بإملائه الأصلي');
    assert.deepEqual([c.B, c.H], [0, 0]);
    const x = await ixv(page);
    assert.deepEqual([x.F, x.E, x.cash], [47, 13, 130000]);
  });

  await step('اختيار زبون موجود والبحث داخل الإجراءات السريعة', async () => {
    for (const act of ['sale', 'payment', 'debt', 'empty']) {
      await page.click('.qa [data-act=' + act + ']');
      await sheetOpen(page);
      assert.equal(await page.locator('[data-pick-q]').count(), 0);
      await page.click('[data-pick-open]');
      await page.waitForSelector('.customer-picker.in [data-pick-id]');
      assert.match(await page.textContent('[data-pick-res]'), /أحمد/);
      await page.fill('[data-pick-q]', 'أحم');
      await page.click('[data-pick-id]');
      await page.waitForSelector('.customer-picker', { state: 'detached' });
      assert.match(await page.textContent('[data-picker]'), /أحمد/);
      await page.click('[data-pick-clear]');
      await page.click('.customer-picker [data-sheet-close]');
      await page.waitForSelector('.customer-picker', { state: 'detached' });
      assert.match(await page.textContent('[data-picker]'), /أحمد/);
      await page.click('[data-sheet-close]');
      await sheetGone(page);
    }
  });

  await step('3. بيع 2 بقشرة واحدة دينًا من صفحة الزبون', async () => {
    const c = await custBy(page, 'أحمد');
    await nav(page, '#/customer/' + c.id);
    await page.click('.acts4 [data-act=sale]');
    await sheetOpen(page);
    await page.click('.sheet [data-qn="2"]');
    await page.click('.sheet [data-emp-box] [data-step="-1"]');
    await page.click('.sheet [data-pm=debt]');
    assert.match(await page.textContent('.sheet [data-held-line]'), /قنينة واحدة تُسجَّل أمانة/);
    assert.match(await page.textContent('.sheet [data-pay-line]'), /20,000/);
    await page.waitForTimeout(150);
    await shot(page, '25-sale-sheet');
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    const c2 = await custBy(page, 'أحمد');
    assert.deepEqual([c2.B, c2.H], [20000, 1]);
    const x = await ixv(page);
    assert.deepEqual([x.F, x.E, x.H, x.cash], [45, 14, 1, 130000]);
  });

  await step('4. تسديد 25 ألف (أرقام هندية) ← له علينا 5,000 ← البيع التالي يخصمها', async () => {
    await page.click('.acts4 [data-act=payment]');
    await sheetOpen(page);
    await page.click('.sheet [data-amount]');
    await page.keyboard.type('٢٥٠٠٠');
    assert.equal(await page.inputValue('.sheet [data-amount]'), '25,000');
    assert.equal(await page.textContent('.sheet .money-words'), 'خمسة وعشرون ألف دينار');
    assert.match(await page.textContent('.sheet [data-line]'), /له علينا 5,000/);
    await shot(page, '26-payment-sheet');
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    assert.equal((await custBy(page, 'أحمد')).B, -5000);
    await page.waitForTimeout(150);
    await shot(page, '27-customer-credit');
    await page.click('.acts4 [data-act=sale]');
    await sheetOpen(page);
    assert.match(await page.textContent('.sheet [data-pay-line]'), /يُخصم من رصيده 5,000.*5,000/);
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    assert.equal((await custBy(page, 'أحمد')).B, 0);
    assert.equal((await ixv(page)).cash, 160000);
  });

  await step('5. التراجع من التوست يلغي الحركة ويعلّم السجل', async () => {
    await page.click('.acts4 [data-act=debt]');
    await sheetOpen(page);
    await page.click('.sheet [data-qa="10000"]');
    await page.click('.sheet [data-save]');
    await page.waitForFunction(() => { const t = document.querySelector('.toast.in'); return t && /سُجّل الدين/.test(t.textContent); });
    assert.equal((await custBy(page, 'أحمد')).B, 10000);
    await page.click('.toast .ta');
    await page.waitForFunction(() => document.querySelector('.toast') && /تم التراجع/.test(document.querySelector('.toast').textContent));
    assert.equal((await custBy(page, 'أحمد')).B, 0);
    assert.ok(await page.evaluate(() => window.__app.store.allRaw('log').some((l) => l.undone && /دين/.test(l.text))));
  });

  await step('6. عشر جمل في «سجّل» تُسجَّل صحيحة', async () => {
    const before = await ixv(page);
    await page.evaluate(() => window.__app.actions.rec());
    await sheetOpen(page);
    const said = [
      'أحمد أخذ قنينتين ودفع 10',
      'أحمد رجع قشرة',
      'سدد أحمد 10',
      'كريم أخذ 4 قناني دين',
      'كريم انطاني 15',
      'سجل دين على كريم 5',
      'ارسلت 10 قشر للمعمل',
      'استلمت 10 من المعمل',
      'بنزين 15',
      'دفعت للمعمل 50',
    ];
    const bad = [];
    for (const t of said) {
      await recSay(page, t);
      const ok = await page.evaluate(() => !document.querySelector('[data-rec-ok]').disabled);
      if (!ok) { bad.push(t + ' ← ' + (await page.textContent('[data-rec-preview]'))); await page.fill('[data-rec-input]', ''); continue; }
      await page.keyboard.press('Enter');
      await sheetGone(page);
      await page.evaluate(() => window.__app.actions.rec());
      await sheetOpen(page);
    }
    assert.deepEqual(bad, []);
    await recSay(page, 'شكد عند كريم');
    assert.match(await page.textContent('[data-rec-preview]'), /30,000/);
    assert.equal(await page.evaluate(() => document.querySelector('[data-rec-ok]').disabled), true);
    await shot(page, '28-rec-query');
    await page.keyboard.press('Escape');
    await sheetGone(page);
    const x = await ixv(page);
    assert.equal(x.moves, before.moves + 10);
    assert.deepEqual([(await custBy(page, 'أحمد')).B, (await custBy(page, 'كريم')).B], [0, 30000]);
    const f = await page.evaluate(() => { const f = window.__app.M.factories()[0]; return window.__app.M.fstat(f.id); });
    assert.deepEqual([f.AF, f.FB], [20, 20000]);
    assert.equal(await page.evaluate(() => window.__app.M.ix().today.expenses), 15000);
    assert.deepEqual(x.issues, []);
  });

  await step('7. البحث والفلاتر تبقى عند الرجوع من صفحة الزبون', async () => {
    await nav(page, '#/customers');
    await page.click('[data-act=cust-filter][data-v=debt]');
    await page.waitForTimeout(100);
    assert.equal(await page.locator('#cust-list .c-row').count(), 1);
    await page.click('[data-act=cust-filter][data-v=all]');
    await page.click('[data-bind="customers.q"]');
    await page.keyboard.type('كر');
    await page.waitForTimeout(300);
    assert.equal(await page.locator('#cust-list .c-row').count(), 1);
    assert.match(await page.textContent('#cust-list'), /كريم/);
    await shot(page, '29-customers-search');
    await page.click('#cust-list .c-row');
    await page.waitForFunction(() => /^#\/customer\//.test(location.hash));
    await page.waitForTimeout(150);
    await shot(page, '30-customer-page');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => location.hash === '#/customers');
    assert.equal(await page.inputValue('[data-bind="customers.q"]'), 'كر');
    assert.equal(await page.locator('#cust-list .c-row').count(), 1);
    await page.fill('[data-bind="customers.q"]', '');
    await page.waitForTimeout(250);
    await page.locator('[data-bind="customers.q"]').blur();
    await page.waitForTimeout(100);
    await shot(page, '31-customers');
  });

  await step('الحذف الناعم: حذف حركة ← السلة ← استرجاع', async () => {
    await nav(page, '#/');
    const n0 = (await ixv(page)).moves;
    await page.click('.list .mv >> nth=0');
    await sheetOpen(page);
    await page.waitForTimeout(100);
    await shot(page, '32-move-detail');
    await page.click('.sheet [data-del]');
    await page.waitForSelector('.sheet [data-cf="1"]');
    await page.click('.sheet [data-cf="1"]');
    await page.waitForFunction((n) => window.__app.M.ix().moves.length === n - 1, n0);
    await nav(page, '#/log');
    await page.click('[data-act=log-tab][data-v=trash]');
    await page.waitForSelector('[data-act=restore]');
    await shot(page, '33-trash');
    await page.click('[data-act=restore] >> nth=0');
    await page.waitForFunction((n) => window.__app.M.ix().moves.length === n, n0);
    await page.click('[data-act=log-tab][data-v=log]');
  });

  await step('شاشات المخزون والأسعار والمناطق والسجل تُرسم', async () => {
    for (const [h, name] of [['#/stock', '34-stock'], ['#/prices', '35-prices'], ['#/log', '36-log'], ['#/more', '37-more']]) {
      await nav(page, h);
      await page.waitForTimeout(100);
      await shot(page, name);
    }
    await nav(page, '#/regions');
    await page.click('[data-act=region-new]');
    await sheetOpen(page);
    await page.fill('.sheet [name=name]', 'حي الزهراء');
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    assert.equal(await page.locator('#view .row').count(), 1);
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
    const c = await custBy(page, 'كريم');
    await nav(page, '#/customer/' + c.id);
    await page.waitForTimeout(150);
    await shot(page, '38-customer-dark');
    await page.click('.acts4 [data-act=sale]');
    await sheetOpen(page);
    await page.waitForTimeout(150);
    await shot(page, '39-sale-dark');
    await page.keyboard.press('Escape');
    await sheetGone(page);
    await nav(page, '#/settings');
    await page.click('[data-act=set][data-k=theme][data-v=light]');
    await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'light');
  });

  await step('حجم الخط الكبير يُطبَّق', async () => {
    await page.click('[data-act=set][data-k=fs][data-v="3"]');
    await page.waitForFunction(() => getComputedStyle(document.documentElement).fontSize === '20px');
    await nav(page, '#/');
    await page.waitForTimeout(150);
    await shot(page, '40-home-fs3');
    await nav(page, '#/settings');
    await page.click('[data-act=set][data-k=fs][data-v="1"]');
    await page.waitForFunction(() => getComputedStyle(document.documentElement).fontSize === '16px');
  });

  await step('زر الرجوع: يغلق الشيت أولًا، ثم يرجع، والتبويبات ترجع للرئيسية', async () => {
    await nav(page, '#/more');
    await nav(page, '#/settings');
    await page.click('#tabs .tab-rec');
    await sheetOpen(page);
    await page.keyboard.press('Escape');
    await sheetGone(page);
    assert.equal(await page.evaluate(() => location.hash), '#/settings');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => location.hash === '#/more');
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => location.hash === '#/');
    await page.keyboard.press('Escape');
    await page.waitForSelector('.toast.in');
    assert.match(await page.textContent('.toast'), /اضغط مرة أخرى للخروج/);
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

  await step('المُدرِج: + و −', async () => {
    const v = () => page.textContent('#view [data-sv]');
    await page.click('#view [data-step="1"]');
    assert.equal(await v(), '4');
    await page.click('#view [data-step="-1"]');
    await page.click('#view [data-step="-1"]');
    assert.equal(await v(), '2');
  });

  await step('التخزين: IndexedDB + توست بتراجع + بقاء بعد إعادة التحميل', async () => {
    const count = async () => +(await page.textContent('[data-test=note-count]'));
    const n0 = await count();
    await page.click('[data-act=demo-sheet]');
    await sheetOpen(page);
    await page.click('.sheet .sheet-f .btn');
    await page.waitForSelector('.toast.in .ta');
    await page.waitForFunction((n) => +document.querySelector('[data-test=note-count]').textContent === n + 1, n0);
    await page.click('.toast .ta');
    await page.waitForFunction((n) => +document.querySelector('[data-test=note-count]').textContent === n, n0);
    assert.ok(await page.evaluate(() => window.__app.store.allRaw('notes').some((r) => r.deleted)));
    await page.click('[data-act=demo-sheet]');
    await sheetOpen(page);
    await page.click('.sheet .sheet-f .btn');
    await page.waitForFunction((n) => +document.querySelector('[data-test=note-count]').textContent === n + 1, n0);
    const before = await ixv(page);
    await page.reload();
    await page.waitForSelector('[data-test=note-count]');
    assert.equal(await count(), n0 + 1);
    const after = await ixv(page);
    assert.deepEqual(after, before);
  });

  await step('مرآة Write-Ahead تستعيد حركة لم تصل IndexedDB', async () => {
    await page.evaluate(() => {
      const rec = { id: 'wal-test-1', kind: 'cash_in', amount: 5000, at: Date.now(), createdAt: Date.now(), updatedAt: Date.now(), deleted: false };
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

  await step('النسخة اليومية الداخلية تُؤخذ تلقائيًا', async () => {
    await page.waitForFunction(() => window.__app.store.getSettings().lastBackupAt > 0, null, { timeout: 8000 });
    const list = await page.evaluate(() => window.__app.BK.listInternal());
    assert.ok(list.length >= 1);
  });

  await step('8. تصدير ← مسح ← استعادة كاملة = الأرقام نفسها', async () => {
    const before = await ixv(page);
    const nCust = await page.evaluate(() => window.__app.M.customers().length);
    await nav(page, '#/backup');
    await page.waitForSelector('[data-act=bk-restore-internal], .card');
    await page.waitForTimeout(200);
    await shot(page, '41-backup');
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=bk-export]')]);
    const file = join(SHOTS, 'export-test.json.gz');
    await dl.saveAs(file);
    assert.ok(await page.evaluate(() => window.__app.store.getSettings().lastExternalBackupAt > 0));
    // مسح (بلا واجهة — لا يوجد زر «مسح كل البيانات» عمدًا) مع إبقاء الإعدادات
    await page.evaluate(() => window.__app.store.replaceAll({ settings: window.__app.store.getSettings() }));
    assert.equal((await ixv(page)).moves, 0);
    await nav(page, '#/backup');
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-act=bk-import]')]);
    await fc.setFiles(file);
    await sheetOpen(page);
    assert.match(await page.textContent('.sheet'), new RegExp(String(nCust)));
    await page.fill('.sheet [data-confirm]', 'استبدال');
    await page.waitForTimeout(100);
    await shot(page, '42-restore-sheet');
    await page.click('.sheet [data-replace]');
    await sheetGone(page);
    const after = await ixv(page);
    after.moves -= 0;
    assert.deepEqual(after, before);
    assert.equal(await page.evaluate(() => window.__app.M.customers().length), nCust);
  });

  await step('الدمج: نسخة قديمة لا تمسح الجديد', async () => {
    const file = join(SHOTS, 'export-test.json.gz');
    await page.evaluate(() => window.__app.M.record({ kind: 'cash_in', amount: 1000 }));
    const before = await ixv(page);
    const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('[data-act=bk-import]')]);
    await fc.setFiles(file);
    await sheetOpen(page);
    await page.click('.sheet [data-merge]');
    await sheetGone(page);
    assert.deepEqual(await ixv(page), before);
  });

  await step('لا أخطاء في الكونسول', async () => {
    assert.deepEqual(page.errors, []);
  });
  await page.context().close();

  await step('WebView قديم: بلا roundRect ولا CompressionStream يعمل', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addInitScript(() => { delete CanvasRenderingContext2D.prototype.roundRect; delete window.CompressionStream; });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base);
    await p.waitForSelector('#view .wrap');
    await seed(p);
    const ok = await p.evaluate(() => {
      const c = document.createElement('canvas').getContext('2d');
      c.beginPath(); c.roundRect(0, 0, 50, 30, 8); c.fill();
      return typeof c.roundRect === 'function';
    });
    assert.ok(ok);
    const enc = await p.evaluate(async () => (await window.__app.BC.encode('{"a":1}')).gz);
    assert.equal(enc, false);
    assert.deepEqual(errs, []);
    await ctx.close();
  });

  /* ================= المرحلة 2 ================= */
  PH = '2';
  await phase2({ browser, base, step, newPage, seed, ixv, shot, sheetOpen, sheetGone, nav });

  /* ================= المرحلة 3 ================= */
  PH = '3';
  await phase3({ browser, base, step, newPage, seed, ixv, shot, sheetOpen, sheetGone, nav });

  /* ================= المرحلة 4 ================= */
  PH = '4';
  await phase4({ browser, base, step, newPage, seed, ixv, shot, sheetOpen, sheetGone, nav });

  /* ================= إصدار 10: الحسابات والمزامنة (SB_REST) ================= */
  PH = '5';
  await phase5({ browser, base, step, newPage, seed, ixv, shot, sheetOpen, sheetGone, nav, DSF });

  PH = 't';
  await step('تابلت أفقي 1280×800: الشريط يصير عمودًا جانبيًا', async () => {
    const p = await newPage(browser, base, { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: true, seed: true });
    const box = await p.locator('#tabs').boundingBox();
    assert.ok(box.height > 700 && box.width < 120 && box.x > 1100, JSON.stringify(box));
    await p.waitForTimeout(200);
    await shot(p, '10-tablet');
    await p.context().close();
  });

  await step('تابلت عمودي 600×960', async () => {
    const p = await newPage(browser, base, { viewport: { width: 600, height: 960 }, seed: true });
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
