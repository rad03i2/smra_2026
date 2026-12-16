// سيناريوهات المرحلة 2: المعامل (إرسال/استلام مع رفض/طلبية/دفع/دين/حصة)، التقارير وCSV، المصروفات،
// الملاحظات والتذكيرات (والجرس)، جولة اليوم، إعدادات الإشعارات وتخطيطها، الجرد المطابق، عتبة دين المعمل.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

export async function phase2(h) {
  const { browser, base, step, newPage, ixv, shot, sheetOpen, sheetGone, nav } = h;
  const page = await newPage(browser, base, { seed: true, acceptDownloads: true });
  const setStep = (name, v) => page.evaluate(([n, val]) => {
    const el = document.querySelector(`.sheet [name=${n}]`);
    window.__app.ui.stepperSet(el.closest('[data-stepper]'), val);
  }, [name, v]);
  const typeMoney = async (sel, v) => { await page.click(sel); await page.fill(sel, ''); await page.keyboard.type(String(v)); };
  const fac = () => page.evaluate(() => {
    const f = window.__app.M.factories()[0];
    if (!f) return null;
    const s = window.__app.M.fstat(f.id);
    return { id: f.id, name: f.name, FB: s.FB, AF: s.AF, sent: s.sent, recv: s.recv, rejected: s.rejected, recvMonth: s.recvMonth };
  });

  await step('P2-1. معمل جديد من شاشة المعامل ← صفحة المعمل', async () => {
    await nav(page, '#/factories');
    await page.click('[data-act=fac-new]');
    await sheetOpen(page);
    await page.fill('.sheet [name=name]', 'معمل الرشيد');
    await setStep('quota', 400);
    await typeMoney('.sheet [name=debtAlert]', 100000);
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    await page.waitForFunction(() => /^#\/factory\//.test(location.hash));
    assert.equal((await fac()).name, 'معمل الرشيد');
  });

  await step('P2-2. إرسال القشر كله للمعمل', async () => {
    const E0 = (await ixv(page)).E;
    await page.click('#view [data-act=fac-send]');
    await sheetOpen(page);
    assert.equal(await page.inputValue('.sheet input[name=n]'), String(E0), 'الافتراضي = القشر في يدي');
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    const f = await fac();
    assert.equal(f.AF, E0); assert.equal((await ixv(page)).E, 0);
  });

  await step('P2-3. طلبية «سآخذ 20 غدًا» ثم استلام 8 + رفض 1 مربوط بها', async () => {
    await page.click('#view .section-h [data-act=order-new]');
    await sheetOpen(page);
    await setStep('qty', 20);
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    const before = await ixv(page);
    await page.click('#view [data-act=fac-recv]');
    await sheetOpen(page);
    await setStep('n', 8);
    await setStep('rej', 1);
    await typeMoney('.sheet [data-fprice]', 6000);
    assert.ok(await page.isVisible('.sheet [data-ordbox]'), 'اقتراح الطلبية');
    assert.match(await page.textContent('.sheet [data-ord].on'), /20/);
    await shot(page, '50-fac-recv');
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    const after = await ixv(page);
    const f = await fac();
    assert.equal(after.F, before.F + 8);
    assert.equal(f.AF, 0, 'لا شيء عند المعمل بعد الاستلام والرفض');
    assert.equal(f.rejected, 1);
    assert.equal(f.FB, 48000);
    assert.equal(after.owned, before.owned - 1);
    assert.deepEqual(after.issues, []);
    const o = await page.evaluate(() => { const od = window.__app.M.orders()[0]; return window.__app.M.orderState(od); });
    assert.deepEqual(o, { received: 8, left: 12, status: 'partial' });
    assert.equal(f.recvMonth, 8);
  });

  await step('P2-4. دفع للمعمل ودين يدوي ← تنبيه علوي لتجاوز حد الدين', async () => {
    await page.click('#view [data-act=fac-pay]');
    await sheetOpen(page);
    await typeMoney('.sheet [data-fpaid]', 20000);
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    assert.equal((await fac()).FB, 28000);
    await page.click('#view [data-act=fac-debt]');
    await sheetOpen(page);
    await typeMoney('.sheet [data-fpaid]', 100000);
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    assert.equal((await fac()).FB, 128000);
    await page.waitForFunction(() => /دين المعمل/.test((document.querySelector('#toasts') || {}).textContent || ''), null, { timeout: 6000 });
    await page.waitForTimeout(300);
    await shot(page, '51-factory');
    const txt = await page.textContent('#view');
    assert.match(txt, /علينا للمعمل/);
    assert.match(txt, /أخذت هذا الشهر 8 من 400/);
    assert.match(txt, /استلمت 8 — بقي 12/);
  });

  await step('P2-5. مصروف بنزين ← شاشة المصروفات بالفئة', async () => {
    await nav(page, '#/expenses');
    await page.click('[data-act=expense].fab');
    await sheetOpen(page);
    await typeMoney('.sheet [data-amount]', 15000);
    await page.click('.sheet [data-cat="بنزين"]');
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    await page.waitForTimeout(200);
    const t = await page.textContent('#view');
    assert.match(t, /15,000/); assert.match(t, /بنزين/);
    await shot(page, '52-expenses');
  });

  await step('P2-6. التقارير: اليوم/الأسبوع/الشهر/مخصص + CSV', async () => {
    await nav(page, '#/reports');
    const x = await page.evaluate(() => window.__app.M.ix().today);
    let t = await page.textContent('#view');
    assert.match(t, new RegExp(`${x.sold}\\s*قنينة`));
    assert.match(t, /أفضل الزبائن شراءً/);
    assert.match(t, /أحمد محمود/);
    await shot(page, '53-report-day');
    await page.click('[data-act=rep-tab][data-v=month]');
    await page.waitForTimeout(150);
    t = await page.textContent('#view');
    assert.match(t, /هذا الشهر/);
    assert.ok(await page.isVisible('.bars'), 'رسم الأعمدة');
    await page.evaluate(() => window.scrollTo(0, 0));
    await shot(page, '54-report-month');
    await page.click('[data-act=rep-shift][data-d="-1"]');
    await page.waitForTimeout(100);
    assert.doesNotMatch(await page.textContent('.per-nav'), /هذا الشهر/);
    await page.click('[data-act=rep-tab][data-v=custom]');
    await page.waitForSelector('[data-bind="reports.from"]');
    await page.click('[data-act=rep-tab][data-v=week]');
    await page.waitForTimeout(100);
    assert.match(await page.textContent('.per-nav'), /هذا الأسبوع/);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=rep-csv]')]);
    const csv = await readFile(await dl.path(), 'utf8');
    assert.match(csv, /قناني مباعة/); assert.match(csv, /أحمد محمود/);
  });

  await step('P2-7. ملاحظة بتذكير من صفحة الزبون ← الملاحظات + جدول الإشعارات', async () => {
    const cid = await page.evaluate(() => window.__app.M.customers().find((c) => c.name === 'أحمد محمود').id);
    await nav(page, '#/customer/' + cid);
    await page.click('#view [data-act=note-new]');
    await sheetOpen(page);
    assert.match(await page.inputValue('.sheet [name=text]'), /^أحمد يسدد/);
    await page.fill('.sheet [name=text]', 'أحمد يسدد الخميس');
    await page.click('.sheet [data-when]:nth-child(3)');
    await shot(page, '55-note-form');
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    assert.match(await page.textContent('#view'), /أحمد يسدد الخميس/);
    const up = await page.evaluate(() => window.__app.N.upcoming().filter((n) => n.kind === 'reminder'));
    assert.equal(up.length, 1);
    assert.equal(up[0].route, '#/customer/' + cid);
    assert.match(up[0].body, /عليه/);
  });

  await step('P2-8. تذكير متأخر: شارة الجرس + بطاقة في الرئيسية + «تم ✓»', async () => {
    await page.evaluate(() => window.__app.M.saveNote({ text: 'اتصل بالمعمل', remindAt: Date.now() - 3600000 }));
    await nav(page, '#/');
    await page.waitForSelector('.tb-badge');
    assert.equal(await page.textContent('.tb-badge'), '1');
    assert.match(await page.textContent('#view'), /اتصل بالمعمل/);
    await page.click('[data-href="#/notes"]');
    await page.waitForFunction(() => location.hash === '#/notes');
    await page.waitForTimeout(150);
    assert.match(await page.textContent('.seg .on'), /المتأخرة/);
    await shot(page, '56-notes');
    await page.click('.note-row [data-act=note-done]');
    await page.waitForFunction(() => !document.querySelector('.tb-badge'));
    await page.click('[data-act=notes-tab][data-v=done]');
    await page.waitForTimeout(100);
    assert.match(await page.textContent('#view'), /اتصل بالمعمل/);
  });

  await step('P2-9. جولة اليوم: منطقة + عدّاد الزيارات + بيع من القائمة', async () => {
    await page.evaluate(async () => {
      const { store, M } = window.__app;
      const r = await store.put('regions', { name: 'حي الزهراء', order: 1 });
      for (const c of M.customers()) await M.saveCustomer({ id: c.id, regionId: r.rec.id });
      await M.saveCustomer({ name: 'أم علي', regionId: r.rec.id });
    });
    await nav(page, '#/');
    await page.click('[data-act=go-route]');
    await page.waitForFunction(() => location.hash === '#/route');
    await page.click('[data-act=route-region]:not([data-id=""])');
    await page.waitForTimeout(200);
    const t = await page.textContent('.sum-card');
    assert.match(t, /2\s*من\s*3/, t);
    await shot(page, '57-route');
    await nav(page, '#/');
    await page.waitForTimeout(150);
    await shot(page, '59-home');
    await nav(page, '#/customer/' + (await page.evaluate(() => window.__app.M.customers().find((c) => c.name === 'أحمد محمود').id)));
    await shot(page, '60-customer');
    await nav(page, '#/factories');
    await shot(page, '61-factories');
    await nav(page, '#/more');
    await shot(page, '62-more');
    await nav(page, '#/route');
    const sel = await page.evaluate(() => window.__app.store.getSettings().routeRegions.length);
    assert.equal(sel, 1);
  });

  await step('P2-10. إعدادات الإشعارات: الأنواع والقادمة والتفعيل', async () => {
    await nav(page, '#/notify');
    assert.match(await page.textContent('#view'), /ملخص اليوم/);
    const before = await page.evaluate(() => window.__app.N.prefs().need);
    assert.equal(before, false);
    await page.click('[data-act=notif-toggle][data-k=need]');
    await page.waitForFunction(() => window.__app.N.prefs().need === true);
    const up = await page.evaluate(() => window.__app.N.upcoming());
    assert.ok(up.some((n) => n.kind === 'summary'), 'الملخص مجدول');
    assert.ok(up.every((n) => n.id >= 1000 && n.id < 9000));
    await page.waitForTimeout(200);
    await shot(page, '58-notify');
  });

  await step('P2-11. جرد مطابق يحفظ تاريخ الجرد بلا حركة', async () => {
    const n0 = (await ixv(page)).moves;
    await nav(page, '#/stock');
    await page.click('.btn-row [data-act=stock-adjust]');
    await sheetOpen(page);
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    assert.equal((await ixv(page)).moves, n0);
    await page.waitForTimeout(150);
    assert.match(await page.textContent('#view'), /آخر جرد اليوم/);
  });

  await step('P2-12. رابط إشعار الديون القديمة يفتح الزبائن مفلترين', async () => {
    await nav(page, '#/customers/late');
    assert.ok(await page.isVisible('[data-act=cust-filter][data-v=late].on'));
  });

  await step('P2-13. لا أخطاء في الكونسول (المرحلة 2)', async () => {
    assert.deepEqual(page.errors, []);
  });
  await page.context().close();
}
