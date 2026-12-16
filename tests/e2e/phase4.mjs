// سيناريوهات المرحلة 4: أنواع القناني (إضافة نوع بسعره ورصيده، البيع بشريحة النوع، «سجّل» يفهم اسم النوع، الأسعار لكل نوع)،
// السيارة والمخزن (تفعيل، نقل، استلام إلى المخزن، الجرد حسب المكان)، تصدير Excel/CSV (يُفتح بـ openpyxl إن وُجد)،
// التابلت العريض بعمودين (الزبائن: القائمة + التفاصيل)، زر «عندي نسخة احتياطية» في الترحيب.
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

export async function phase4(h) {
  const { browser, base, step, newPage, shot, sheetOpen, sheetGone, nav } = h;
  const page = await newPage(browser, base, { seed: true, acceptDownloads: true });
  const ev = (fn, arg) => page.evaluate(fn, arg);
  // المُدرِج: الحقل مخفي، نضبطه كما يضبطه الزر
  const setStep = (name, v) => page.evaluate((a) => window.__app.ui.stepperSet(document.querySelector('.sheet [name=' + a.n + ']').closest('[data-stepper]'), a.v), { n: name, v });
  let indId = null;

  await step('P4-1. نوع قنينة جديد «صناعية» برصيد 10/2 وسعر 25,000 ← تظهر الأنواع', async () => {
    assert.equal(await ev(() => window.__app.M.multi()), false);
    await nav(page, '#/more');
    await page.click('[data-href="#/types"]');
    await page.waitForSelector('#view [data-act=type-new]');
    await page.click('#view [data-act=type-new]');
    await sheetOpen(page);
    await page.fill('.sheet [name=name]', 'قنينة صناعية');
    await page.fill('.sheet [name=short]', 'صناعية');
    await setStep('full', 10);
    await setStep('empty', 2);
    await page.click('.sheet [name=price]');
    await page.keyboard.type('25000');
    await page.click('.sheet [name=fill]');
    await page.keyboard.type('18000');
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    const r = await ev(() => {
      const { M } = window.__app;
      const t = M.types().find((x) => x.name === 'قنينة صناعية');
      const s = M.tstat(t.id);
      return { id: t.id, multi: M.multi(), F: s.F, E: s.E, price: M.priceNow(null, Date.now(), false, t.id).price, cost: M.costNow(Date.now(), null, t.id), defPrice: M.priceNow(null, Date.now()).price, issues: M.ix().issues.map((i) => i.code) };
    });
    indId = r.id;
    assert.equal(r.multi, true);
    assert.equal(r.F, 10); assert.equal(r.E, 2);
    assert.equal(r.price, 25000); assert.equal(r.cost, 18000);
    assert.equal(r.defPrice, 10000, 'سعر النوع الافتراضي لم يتغيّر');
    assert.deepEqual(r.issues.filter((c) => c === 'owned'), []);
    await page.waitForTimeout(200);
    await shot(page, '90-types');
  });

  await step('P4-2. البيع بشريحة النوع: السعر 25,000 والمخزون والأمانة حسب النوع', async () => {
    const cid = await ev(() => window.__app.M.customers().find((x) => x.name === 'كريم').id);
    await ev((id) => window.__app.sheets.saleSheet({ customerId: id }), cid);
    await sheetOpen(page);
    await page.waitForSelector('.sheet [data-tid]');
    await page.click(`.sheet [data-tid="${indId}"]`);
    await page.waitForFunction(() => /25,000/.test(document.querySelector('.sheet [data-sum]').textContent));
    await page.click('.sheet [data-noempty]');
    await page.waitForTimeout(100);
    await shot(page, '91-sale-type');
    // بلا قشر: لا سعر «بلا قشر» للنوع ← يطلب السعر (لا صفر)
    assert.ok(await page.isVisible('.sheet [data-price-in]'));
    await page.click('.sheet [data-noempty]');
    await page.waitForFunction(() => /25,000/.test(document.querySelector('.sheet [data-sum]').textContent));
    await page.click('.sheet [data-pm=full]');
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    const r = await ev((a) => {
      const { M } = window.__app;
      const x = M.ix();
      const m = x.moves[x.moves.length - 1];
      return { typeId: m.typeId, amount: m.amount, cost: m.unitCost, F: M.tstat(a.t).F, defF: M.tstat(M.typeId()).F, Ht: x.cust[a.c].Ht[a.t] || 0 };
    }, { t: indId, c: cid });
    assert.equal(r.typeId, indId);
    assert.equal(r.amount, 25000);
    assert.equal(r.cost, 18000);
    assert.equal(r.F, 9);
    assert.equal(r.Ht, 0);
  });

  await step('P4-3. «سجّل»: «أحمد أخذ 2 صناعية دين» ← نوع صناعية بسعرها', async () => {
    await nav(page, '#/');
    await page.click('#tabs [data-act=rec]');
    await sheetOpen(page);
    await page.fill('[data-rec-input]', 'أحمد أخذ 2 صناعية دين');
    await page.waitForFunction(() => /صناعية/.test(document.querySelector('.sheet [data-rec-preview]').textContent) && /50,000/.test(document.querySelector('.sheet [data-rec-preview]').textContent));
    await shot(page, '92-rec-type');
    const n0 = await ev(() => window.__app.M.ix().moves.length);
    await page.click('.sheet [data-rec-ok]');
    await page.waitForFunction((n) => window.__app.M.ix().moves.length === n + 1, n0);
    if (await page.$('.sheet')) { await page.keyboard.press('Escape'); await sheetGone(page); }
    const m = await ev(() => { const a = window.__app.M.ix().moves; return a[a.length - 1]; });
    assert.equal(m.typeId, indId); assert.equal(m.full, 2); assert.equal(m.amount, 50000); assert.equal(m.paid || 0, 0);
    assert.equal(await ev((t) => window.__app.M.tstat(t).F, indId), 7);
  });

  await step('P4-4. الأسعار لكل نوع: شرائح النوع وسعر الصناعية', async () => {
    await nav(page, '#/prices');
    await page.waitForSelector('#view [data-act=price-type]');
    await page.click(`#view [data-act=price-type][data-id="${indId}"]`);
    await page.waitForFunction(() => /25,000/.test(document.querySelector('#view .pc .pv').textContent));
    await shot(page, '93-prices-type');
  });

  await step('P4-5. المخزن: تفعيل ← تنزيل 20 ممتلئة للمخزن ← السيارة/المخزن منفصلان', async () => {
    await nav(page, '#/types');
    await page.click('#view [data-act=set][data-k=useWarehouse][data-v="1"]');
    await page.waitForSelector('#view .loc-card');
    await page.click('#view .loc-card [data-act=transfer][data-from=car]');
    await sheetOpen(page);
    await setStep('full', 20);
    await setStep('empty', 3);
    await page.waitForTimeout(80);
    await shot(page, '94-transfer');
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    const x = await ev(() => { const i = window.__app.M.ix(); return { car: i.locs.car, wh: i.locs.wh, F: i.F, E: i.E, issues: i.issues.map((q) => q.code) }; });
    assert.equal(x.wh.F, 20); assert.equal(x.wh.E, 3);
    assert.equal(x.car.F + x.wh.F, x.F); assert.equal(x.car.E + x.wh.E, x.E);
    assert.deepEqual(x.issues.filter((c) => c === 'owned'), []);
  });

  await step('P4-6. الاستلام من المعمل إلى المخزن ← الجرد في المخزن يرى رقمه', async () => {
    const before = await ev(() => window.__app.M.ix().locs.wh.F);
    await ev(() => window.__app.sheets.facSheet({ kind: 'fac_recv', qty: 5 }));
    await sheetOpen(page);
    await page.waitForSelector('.sheet [data-loc=wh]');
    await page.click('.sheet [data-loc=wh]');
    const fac = await page.$('.sheet [data-fid]');
    if (fac) await fac.click();
    else await page.fill('.sheet [data-fname]', 'معمل الرشيد');
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    const after = await ev(() => window.__app.M.ix().locs.wh.F);
    assert.equal(after, before + 5);
    await ev(() => window.__app.sheets.stockSheet({ kind: 'adjust' }));
    await sheetOpen(page);
    await page.click('.sheet [data-loc=wh]');
    await page.waitForFunction((n) => document.querySelector('.sheet [data-bF]').textContent === String(n), after);
    await page.keyboard.press('Escape');
    await sheetGone(page);
    await nav(page, '#/stock');
    await page.waitForSelector('#view .loc-card');
    await page.waitForTimeout(150);
    await shot(page, '95-stock-wh');
  });

  await step('P4-7. تصدير Excel: ملف xlsx صالح بأوراقه الست + CSV بـBOM', async () => {
    await nav(page, '#/export');
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('#view [data-act=export-xlsx]')]);
    assert.match(dl.suggestedFilename(), /^gas-agent-\d{4}-\d\d-\d\d\.xlsx$/);
    const dir = mkdtempSync(join(tmpdir(), 'gx-'));
    const f = join(dir, 'x.xlsx');
    await dl.saveAs(f);
    let checked = false;
    try {
      const out = execFileSync('python3', ['-I', '-c', `import openpyxl,sys,json
wb=openpyxl.load_workbook(sys.argv[1])
print(json.dumps({'names':wb.sheetnames,'rtl':wb['الزبائن'].sheet_view.rightToLeft,'cust':[[c.value for c in r] for r in wb['الزبائن'].iter_rows()][:3],'moves':wb['الحركات'].max_row,'stock':[[c.value for c in r] for r in wb['المخزون'].iter_rows()]}))`, f], { encoding: 'utf8' });
      const j = JSON.parse(out);
      assert.deepEqual(j.names, ['ملخص', 'الزبائن', 'الحركات', 'المعامل', 'المصروفات', 'المخزون']);
      assert.equal(j.rtl, true);
      assert.equal(j.cust[0][0], 'الاسم');
      assert.ok(j.moves > 5);
      assert.ok(j.stock.some((r) => r[0] === 'قنينة صناعية'));
      checked = true;
    } catch (e) {
      if (!/openpyxl|ENOENT|No module/.test(String(e.message || e))) throw e;
    }
    const [dl2] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('#view [data-act=export-csv][data-what=customers]')]);
    const f2 = join(dir, 'c.csv');
    await dl2.saveAs(f2);
    const txt = (await import('node:fs')).readFileSync(f2, 'utf8');
    assert.equal(txt.charCodeAt(0), 0xfeff);
    assert.match(txt, /أحمد محمود/);
    await shot(page, '96-export');
    writeFileSync(join(dir, 'ok'), checked ? 'openpyxl' : 'zip-only');
  });

  await step('P4-8. لا أخطاء في الكونسول (المرحلة 4)', async () => {
    assert.deepEqual(page.errors, []);
  });
  await page.context().close();

  await step('P4-9. التابلت العريض 1280: الزبائن قائمة + تفاصيل، والرئيسية بعمودين', async () => {
    const p = await newPage(browser, base, { viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: true, seed: true });
    const cols = await p.evaluate(() => getComputedStyle(document.querySelector('#view .cols')).gridTemplateColumns.split(' ').length);
    assert.equal(cols, 2);
    await p.waitForTimeout(150);
    await shot(p, '97-tablet-home');
    await nav(p, '#/customers');
    await p.waitForSelector('#view .split .pane-empty');
    await p.click('#view .pane-list [data-href^="#/customer/"] >> nth=0');
    await p.waitForSelector('#view .split .pane-main .held, #view .split .pane-main .c-head, #view .split .pane-main .card');
    await p.waitForSelector('#view .pane-list .sel');
    const second = await p.$$('#view .pane-list [data-href^="#/customer/"]');
    await second[1].click();
    await p.waitForFunction(() => document.querySelectorAll('#view .pane-list .sel').length === 1);
    await p.waitForTimeout(200);
    await shot(p, '98-tablet-split');
    // الرجوع: من تفاصيل الزبون الثاني إلى القائمة مباشرة (لا تكديس بين الزبائن)
    await p.keyboard.press('Escape');
    await p.waitForFunction(() => location.hash === '#/customers');
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });

  await step('P4-10. الترحيب فيه «عندي نسخة احتياطية — استعادة»', async () => {
    const p = await newPage(browser, base, {});
    await p.waitForSelector('#view [data-act=bk-import]');
    assert.ok(await p.isVisible('#view [data-act=bk-import]'));
    await p.context().close();
  });
}
