// إصدار 10: الحسابات والمزامنة مع Supabase. يعمل فقط حين يُعطى SB_REST (PostgREST محلي عليه supabase/schema.sql
// بقاعدة فارغة)، فطلبات التطبيق إلى http://sb.test/rest/v1/rpc/* تُحوَّل إليه. جهازان: المدير والمساعد.
import assert from 'node:assert/strict';

const SB = 'http://sb.test';
export async function phase5(h) {
  const { browser, base, step, shot, sheetOpen, sheetGone, nav } = h;
  const REST = process.env.SB_REST;
  if (!REST) { console.log('(تخطّي المرحلة 5: SB_REST غير معطى)'); return; }
  const net = { A: true, B: true };

  async function device(name) {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: h.DSF || 2, hasTouch: true, isMobile: true, locale: 'ar-IQ' });
    await ctx.route('**/js/config.js', route => route.fulfill({
      contentType: 'text/javascript',
      body: `export const SUPABASE_URL = '${SB}', SUPABASE_KEY = 'sb_publishable_test';`,
    }));
    await ctx.route(SB + '/**', async (route) => {
      if (!net[name]) return route.abort('internetdisconnected');
      const u = route.request().url().replace(SB + '/rest/v1', REST);
      if (u.indexOf(REST) !== 0) return route.abort();
      const r = await route.fetch({ url: u });
      return route.fulfill({ response: r });
    });
    const page = await ctx.newPage();
    page.errors = [];
    page.on('pageerror', (e) => page.errors.push(e.message));
    await page.goto(base);
    await page.waitForSelector('#view .wrap');
    return page;
  }
  const ev = (p, fn, arg) => p.evaluate(fn, arg);
  const synced = (p) => p.waitForFunction(() => { const s = window.__app.SY.status(); return s.state === 'ok' && !s.pending && !s.busy; }, null, { timeout: 15000 });
  const cust = (p, n) => ev(p, (nm) => { const { M } = window.__app; const c = M.customers().find((x) => x.name === nm); return c ? M.cstat(c.id).B : null; }, n);

  let A, B;
  await step('P5-1. أول تشغيل يعرض الدخول مباشرةً إلى حساب قائم', async () => {
    const fixture = await fetch(REST.replace(/\/$/, '') + '/rpc/setup_workspace', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_name: 'أبو علي للغاز', p_display: 'رضوان', p_username: 'radwan', p_password: 'secret1' }),
    });
    assert.equal(fixture.ok, true);
    A = await device('A');
    await A.waitForSelector('form[data-form=sb-login]');
    assert.equal(await A.isVisible('#tabs'), false);
    assert.equal(await A.locator('[data-act=sb-link], [data-act=local-continue], [data-form=sb-setup]').count(), 0);
    await shot(A, 'a0-login');
    await A.fill('[name=username]', 'radwan');
    await A.fill('[name=password]', 'secret1');
    await A.click('form[data-form=sb-login] [type=submit]');
    await A.waitForFunction(() => location.hash === '#/' && !window.__app.SY.loading(), null, { timeout: 15000 });
    await A.waitForSelector('.hero-grid');
    assert.equal(await A.locator('#view form[data-form=welcome]').count(), 0);
    // الإعداد السريع ثم حركات
    await ev(A, async () => {
      const { store, M } = window.__app;
      await store.setSettings({ onboarded: true, shopName: 'أبو علي للغاز', stockOpening: { full: 40, empty: 5 }, cashOpening: 50000 });
      await M.savePeriod('prices', { id: store.stampNew({}).id, price: 10000, from: '2026-01-01' }, 'سعر');
      await M.record({ kind: 'sale', full: 3, empty: 2, unitPrice: 10000, amount: 30000, paid: 10000 }, { newCustomer: { name: 'أحمد محمود' } });
      window.__app.ctx.go('#/');
    });
    await A.waitForSelector('.hero');
    await synced(A);
    assert.equal(await cust(A, 'أحمد محمود'), 20000);
    assert.ok(await A.isVisible('#tb-cloud'));
    await shot(A, 'a1-home-cloud');
  });

  await step('P5-2. المدير يضيف مساعدًا من «الحساب والمزامنة»', async () => {
    await nav(A, '#/account');
    await A.waitForSelector('[data-act=sb-team-edit]');
    await A.click('[data-act=sb-team-new]');
    await sheetOpen(A);
    await A.fill('.sheet [name=display]', 'علي');
    await A.fill('.sheet [name=username]', 'ali');
    await A.fill('.sheet [name=password]', 'pass12');
    await A.click('.sheet [data-save]');
    await sheetGone(A);
    await A.waitForFunction(() => document.querySelectorAll('[data-act=sb-team-edit]').length === 2);
    await A.waitForTimeout(150);
    await shot(A, 'a2-account');
  });

  await step('P5-3. المساعد يدخل من جهاز آخر ← يُحمَّل كل شيء ← نفس الأرقام', async () => {
    B = await device('B');
    await B.waitForFunction(() => location.hash === '#/login');
    await B.waitForSelector('form[data-form=sb-login]');
    // كلمة مرور خاطئة أولًا
    await B.fill('[name=username]', 'ali');
    await B.fill('[name=password]', 'wrong99');
    await B.click('form[data-form=sb-login] [type=submit]');
    await B.waitForSelector('.note.bad');
    assert.match(await B.textContent('.note.bad'), /غير صحيحة/);
    await shot(B, 'b0-login-err');
    await B.fill('[name=password]', 'pass12');
    await B.click('form[data-form=sb-login] [type=submit]');
    await B.waitForSelector('.hero', { timeout: 15000 });
    assert.equal(await B.evaluate(() => location.hash), '#/');
    assert.equal(await cust(B, 'أحمد محمود'), 20000);
    const xa = await ev(A, () => window.__app.M.ix().cash);
    const xb = await ev(B, () => window.__app.M.ix().cash);
    assert.equal(xa, xb);
    assert.equal(await ev(B, () => window.__app.store.getSettings().shopName), 'أبو علي للغاز');
  });

  await step('P5-4. المساعد يسجّل تسديدًا ← يظهر عند المدير خلال ثوانٍ مع تنبيه باسمه', async () => {
    await ev(B, async () => {
      const { M } = window.__app;
      const c = M.customers().find((x) => x.name === 'أحمد محمود');
      await M.record({ kind: 'payment', customerId: c.id, amount: 5000 });
    });
    await synced(B);
    await A.waitForFunction(() => { const { M } = window.__app; const c = M.customers().find((x) => x.name === 'أحمد محمود'); return M.cstat(c.id).B === 15000; }, null, { timeout: 12000 });
    await A.waitForFunction(() => /علي:/.test(document.getElementById('toasts').textContent), null, { timeout: 5000 });
    const by = await ev(A, () => window.__app.store.all('log').filter((l) => l.by === 'علي').length);
    assert.ok(by >= 1);
  });

  await step('P5-5. بلا إنترنت: المساعد يبيع ← معلّق ← يعود الاتصال ← يُرفع ويصل للمدير', async () => {
    net.B = false;
    await ev(B, async () => {
      const { M } = window.__app;
      await M.record({ kind: 'sale', full: 2, empty: 2, unitPrice: 10000, amount: 20000, paid: 0 }, { newCustomer: { name: 'كريم' } });
    });
    await B.waitForFunction(() => window.__app.SY.status().state === 'err' && window.__app.SY.status().pending > 0, null, { timeout: 8000 });
    await nav(B, '#/');
    await B.waitForSelector('#tb-cloud .tb-badge');
    await shot(B, 'b1-offline-pending');
    net.B = true;
    await ev(B, () => window.__app.SY.syncNow());
    await synced(B);
    await A.waitForFunction(() => window.__app.M.customers().some((x) => x.name === 'كريم'), null, { timeout: 12000 });
    assert.equal(await cust(A, 'كريم'), 20000);
  });

  await step('P5-6. إعدادات المحل للمدير فقط: تغيير المدير يصل للمساعد، وتغيير المساعد لا يُرفع', async () => {
    await ev(B, () => window.__app.store.setSettings({ shopName: 'محاولة المساعد' }));
    assert.equal(await ev(B, () => window.__app.store.pendingCount()), 0);
    await ev(A, () => window.__app.store.setSettings({ shopName: 'غاز الرافدين' }));
    await synced(A);
    await B.waitForFunction(() => window.__app.store.getSettings().shopName === 'غاز الرافدين', null, { timeout: 12000 });
  });

  await step('P5-7. الاستعادة من نسخة على جهاز المدير تُرفع للجميع (وما ليس فيها يُحذف)', async () => {
    const snap = await ev(A, () => JSON.stringify(window.__app.store.snapshot()));
    // نسخة قديمة: قبل «كريم» ← نحذفه من اللقطة
    await ev(A, async (s) => {
      const o = JSON.parse(s);
      const k = o.data.customers.find((c) => c.name === 'كريم');
      o.data.customers = o.data.customers.filter((c) => c.id !== k.id);
      o.data.movements = o.data.movements.filter((m) => m.customerId !== k.id);
      await window.__app.store.replaceAll(o.data);
    }, snap);
    await synced(A);
    await B.waitForFunction(() => !window.__app.M.customers().some((x) => x.name === 'كريم'), null, { timeout: 12000 });
    assert.equal(await cust(B, 'أحمد محمود'), 15000);
  });

  await step('P5-8. المدير يوقف المساعد ← يخرج تلقائيًا لشاشة الدخول وتُمسح بياناته', async () => {
    await nav(A, '#/account');
    await A.waitForSelector('[data-act=sb-team-edit]');
    await A.click('[data-act=sb-team-edit]:has-text("علي")');
    await sheetOpen(A);
    await A.click('.sheet [data-active]');
    await sheetGone(A);
    await ev(B, () => window.__app.SY.syncNow());
    await B.waitForFunction(() => location.hash === '#/login', null, { timeout: 12000 });
    assert.equal(await ev(B, () => window.__app.store.all('customers').length), 0);
  });

  await step('P5-9. خروج المدير ← تأكيد ← تُمسح بيانات الجهاز ← الدخول يعيدها', async () => {
    await nav(A, '#/account');
    await A.click('#view [data-act=sb-logout]');
    await sheetOpen(A);
    await A.click('.sheet [data-cf="1"]');
    await A.waitForFunction(() => location.hash === '#/login');
    assert.equal(await ev(A, () => window.__app.store.all('movements').length), 0);
    await A.waitForSelector('form[data-form=sb-login]');
    await A.fill('[name=username]', 'radwan');
    await A.fill('[name=password]', 'secret1');
    await A.click('form[data-form=sb-login] [type=submit]');
    await A.waitForSelector('.hero', { timeout: 15000 });
    assert.equal(await cust(A, 'أحمد محمود'), 15000);
    assert.deepEqual(A.errors.filter((e) => !/WebSocket|sb\.test/.test(e)), []);
    await A.context().close();
    await B.context().close();
  });
}
