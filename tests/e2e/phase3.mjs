// سيناريوهات المرحلة 3: الوصل وكشف الحساب (صورة/طباعة/مشاركة)، تذكير واتساب وقالبه، الإدخال الصوتي (تعرّف مُحاكى)،
// القفل برمز خاص (خطأ/صحيح/5 محاولات/عند الإقلاع)، إخفاء المبالغ، البحث الشامل، التحديث (رد GitHub مُحاكى)، النسخ للمجلد/الإرسال،
// الطباعة التلقائية بعد البيع، الوصل في WebView قديم بلا roundRect.
import assert from 'node:assert/strict';

// تعرّف كلام مزيّف للمتصفح: يرسل نتائج جزئية ثم نهائية
const FAKE_SR = `(() => {
  window.__srText = 'أحمد أخذ قنينتين ودفع 20';
  class FakeSR {
    start() {
      window.__srStarted = (window.__srStarted || 0) + 1;
      setTimeout(() => this.onstart && this.onstart(), 10);
      const words = window.__srText.split(' ');
      let i = 0;
      const tick = () => {
        i++;
        const t = words.slice(0, i).join(' ');
        const fin = i >= words.length;
        const r = [{ 0: { transcript: t }, isFinal: fin, length: 1 }];
        this.onresult && this.onresult({ results: r });
        // __srEmptyFinal: بعض المحرّكات ترسل نتيجة نهائية فارغة عند الإيقاف ← النص يجب ألا يختفي
        if (fin && window.__srEmptyFinal) this.onresult && this.onresult({ results: [{ 0: { transcript: '' }, isFinal: true, length: 1 }] });
        if (fin) setTimeout(() => this.onend && this.onend(), 30);
        else setTimeout(tick, 40);
      };
      setTimeout(tick, 60);
    }
    stop() {}
    abort() { this.onend && this.onend(); }
  }
  window.webkitSpeechRecognition = FakeSR;
  window.SpeechRecognition = FakeSR;
})();`;

export async function phase3(h) {
  const { browser, base, step, newPage, shot, sheetOpen, sheetGone, nav } = h;
  const page = await newPage(browser, base, { seed: true, acceptDownloads: true });
  const cust = (n) => page.evaluate((name) => {
    const c = window.__app.M.customers().find((x) => x.name === name);
    const s = window.__app.M.cstat(c.id);
    return { id: c.id, B: s.B, H: s.H };
  }, n);
  await page.evaluate(async () => {
    const { M, store } = window.__app;
    const c = M.customers().find((x) => x.name === 'أحمد محمود');
    await M.saveCustomer({ id: c.id, phone: '0770 111 2233' });
    await store.setSettings({ shopPhone: '07701234567' });
  });

  await step('P3-1. وصل البيع: من تفاصيل الحركة ← صورة 384 نقطة ← طباعة ومشاركة', async () => {
    const a = await cust('أحمد محمود');
    await nav(page, '#/customer/' + a.id);
    await page.click('#view .mv[data-act=mv] >> nth=-1');
    await sheetOpen(page);
    await page.click('.sheet [data-rcpt]');
    await page.waitForSelector('.sheet .rc-img');
    await page.waitForFunction(() => document.querySelector('.sheet .rc-img').naturalWidth > 0);
    const w = await page.evaluate(() => document.querySelector('.sheet .rc-img').naturalWidth);
    assert.equal(w, 768, 'المعاينة بدقة مضاعفة لعرض 384');
    await page.waitForTimeout(250);
    await shot(page, '70-receipt-sale');
    await page.click('.sheet [data-print]');
    await page.waitForFunction(() => window.__app.PR.last.job);
    const job = await page.evaluate(() => window.__app.PR.last.job);
    assert.equal(job.w, 384);
    assert.ok(job.bytes > 384 / 8 * 200, 'بايتات raster معقولة: ' + job.bytes);
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('.sheet [data-share]')]);
    assert.match(d.suggestedFilename(), /^wasl-.*\.png$/);
    const op = await page.evaluate(() => window.__app.SH.last.op);
    assert.equal(op.op, 'share');
    await page.keyboard.press('Escape');
    await sheetGone(page);
  });

  await step('P3-2. كشف الحساب: الفترات، الرصيد الختامي = رصيد الزبون', async () => {
    const a = await cust('أحمد محمود');
    await page.click('#view [data-act=statement]');
    await sheetOpen(page);
    await page.waitForSelector('.sheet .rc-img');
    const st = await page.evaluate((id) => window.__app.RC.statementBlocks(id, 'all'), a.id);
    assert.equal(st.closing, a.B);
    assert.ok(st.rows.length >= 2);
    assert.equal(st.rows[st.rows.length - 1].B, a.B, 'آخر رصيد في الجدول = الرصيد الحالي');
    await page.click('.sheet [data-p=all]');
    await page.waitForTimeout(400);
    await shot(page, '71-statement');
    await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('.sheet [data-wa]')]);
    const op = await page.evaluate(() => window.__app.SH.last.op);
    assert.equal(op.op, 'wa-image');
    assert.equal(op.phone, '9647701112233');
    await page.keyboard.press('Escape');
    await sheetGone(page);
  });

  await step('P3-3. تذكير الدين بواتساب: القالب من الإعدادات ← رسالة بالاسم والمبلغ ← wa.me', async () => {
    await nav(page, '#/settings');
    await page.click('[data-act=wa-template]');
    await sheetOpen(page);
    await page.fill('.sheet [data-tpl]', 'مرحبا {الاسم}، الباقي {المبلغ} دينار — {المحل}');
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    const a = await cust('أحمد محمود');
    await nav(page, '#/customer/' + a.id);
    await page.evaluate(() => { window.__opened = []; window.open = (u) => { window.__opened.push(u); return null; }; });
    await page.click('#view .acts2 [data-act=wa]');
    await sheetOpen(page);
    const txt = await page.inputValue('.sheet [data-msg]');
    assert.equal(txt, `مرحبا أحمد محمود، الباقي ${a.B.toLocaleString('en-US')} دينار — أبو علي للغاز`);
    await shot(page, '72-wa-reminder');
    await page.click('.sheet [data-send]');
    await sheetGone(page);
    const u = await page.evaluate(() => window.__opened[0]);
    assert.ok(u.indexOf('https://wa.me/9647701112233?text=') === 0, u);
    assert.equal(decodeURIComponent(u.split('text=')[1]), txt);
  });

  await step('P3-4. البحث الشامل: زبون/منطقة/ملاحظة ← يفتح الشاشة المناسبة', async () => {
    await nav(page, '#/');
    await page.click('#top [data-act=search]');
    await sheetOpen(page);
    await page.fill('.sheet [data-q]', 'كري');
    await page.waitForSelector('.sheet [data-res] .row');
    await shot(page, '73-search');
    await page.click('.sheet [data-res] .row >> nth=0');
    await sheetGone(page);
    await page.waitForFunction(() => /^#\/customer\//.test(location.hash));
    assert.match(await page.textContent('#top .title'), /كريم/);
    await page.click('#view [data-act=note-new]');
    await sheetOpen(page);
    await page.fill('.sheet textarea', 'يريد قنينة كبيرة الخميس');
    await page.click('.sheet [data-save]');
    await sheetGone(page);
    await nav(page, '#/');
    await page.click('#top [data-act=search]');
    await sheetOpen(page);
    await page.fill('.sheet [data-q]', 'كبيرة');
    await page.waitForSelector('.sheet [data-res] .row');
    assert.match(await page.textContent('.sheet [data-res]'), /الملاحظات/);
    await page.fill('.sheet [data-q]', 'لا يوجد شيء بهذا');
    await page.waitForSelector('.sheet [data-res] p');
    await page.keyboard.press('Escape');
    await sheetGone(page);
  });

  await step('P3-5. إخفاء المبالغ: زر العين في الرئيسية ← نجوم بدل الأرقام المالية', async () => {
    await nav(page, '#/');
    await page.click('#top [data-act=hide-amt]');
    await page.waitForFunction(() => document.documentElement.classList.contains('hide-amt'));
    await page.waitForFunction(() => document.querySelector('.hero .amt').textContent === '****');
    assert.ok(await page.evaluate(() => Array.from(document.querySelectorAll('.amt')).every((el) => el.textContent === '****')));
    await page.waitForTimeout(150);
    await shot(page, '74-hidden-amounts');
    await page.click('#top [data-act=hide-amt]');
    await page.waitForFunction(() => !document.documentElement.classList.contains('hide-amt'));
  });

  await step('P3-6. القفل برمز خاص: تعيين ← خطأ ← صحيح ← 5 أخطاء ← انتظار ← عند الإقلاع', async () => {
    await nav(page, '#/security');
    await shot(page, '75-security');
    await page.click('[data-act=lock-on][data-mode=pin]');
    await sheetOpen(page);
    const pad = async (sel, digits) => { for (const d of digits) await page.click(`${sel} [data-k="${d}"]`); };
    await pad('.sheet', '2580');
    await page.click('.sheet [data-ok]');
    await pad('.sheet', '2581');
    await page.click('.sheet [data-ok]');
    assert.match(await page.textContent('.sheet [data-t]'), /غير متطابق/);
    await pad('.sheet', '2580'); await page.click('.sheet [data-ok]');
    await pad('.sheet', '2580'); await page.click('.sheet [data-ok]');
    await sheetGone(page);
    const s = await page.evaluate(() => window.__app.store.getSettings());
    assert.equal(s.lock, true); assert.equal(s.lockMode, 'pin'); assert.equal(s.lockLen, 4);
    assert.match(s.lockHash, /^[0-9a-f]{64}$/);
    const snap = await page.evaluate(() => window.__app.store.snapshot());
    assert.equal(snap.data.settings.lockHash, undefined, 'الرمز لا يدخل النسخة الاحتياطية');
    await page.click('[data-act=lock-now]');
    await page.waitForSelector('#lock .pin-pad');
    assert.equal(await page.isVisible('#view'), false, 'المحتوى مخفي تحت القفل');
    await shot(page, '76-lock-pin');
    await pad('#lock', '1111');
    await page.waitForFunction(() => /خاطئ/.test(document.querySelector('#lock [data-msg]').textContent));
    await pad('#lock', '2580');
    await page.waitForFunction(() => !document.documentElement.classList.contains('locked'));
    // 5 محاولات خاطئة ← انتظار
    await page.click('[data-act=lock-now]');
    await page.waitForSelector('#lock .pin-pad');
    for (let i = 0; i < 5; i++) await pad('#lock', '0000');
    await page.waitForFunction(() => /انتظر/.test(document.querySelector('#lock [data-msg]').textContent));
    await pad('#lock', '2580');
    assert.ok(await page.evaluate(() => document.documentElement.classList.contains('locked')), 'لا يُقبل حتى الصحيح أثناء الانتظار');
    await page.evaluate(() => localStorage.removeItem('gas.lockFail'));
    // عند الإقلاع: مقفل قبل أي رسم
    await page.reload();
    await page.waitForSelector('#lock .pin-pad');
    assert.ok(await page.evaluate(() => document.documentElement.classList.contains('locked')));
    await page.keyboard.type('2580');
    await page.waitForFunction(() => !document.documentElement.classList.contains('locked'));
    await nav(page, '#/security');
    await page.click('[data-act=lock-off]');
    await page.waitForFunction(() => !JSON.parse(localStorage.getItem('gas.early') || '{}').lock);
    await page.waitForTimeout(150);
    await page.reload();
    await page.waitForSelector('#view .wrap');
    assert.equal(await page.evaluate(() => document.documentElement.classList.contains('locked')), false);
  });

  await step('P3-7. التحديث: شاشة «تحديث التطبيق» ← رد GitHub مُحاكى build-99 ← «نزّل وثبّت» + خطوات الانتقال؛ 404 ← لا إصدار', async () => {
    let mode = 'ok';
    await page.route('https://api.github.com/**', (route) => {
      if (mode === '404') return route.fulfill({ status: 404, body: '{}', headers: { 'access-control-allow-origin': '*' } });
      return route.fulfill({
        status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' },
        body: JSON.stringify({ tag_name: 'build-99', draft: false, prerelease: false, published_at: '2026-12-16T09:00:00Z', assets: [{ name: 'gas-agent.apk', size: 4300000, browser_download_url: 'https://github.com/x/releases/download/build-99/gas-agent.apk' }] }),
      });
    });
    await nav(page, '#/more');
    await page.click('[data-href="#/update"]');
    await page.waitForSelector('#view [data-act=upd-check]');
    await page.click('#view [data-act=upd-check]');
    await page.waitForSelector('#view .upd-res.new');
    assert.match(await page.textContent('#view .upd'), /الإصدار 99/);
    assert.match(await page.textContent('#view .upd'), /4\.1 م\.ب/);
    // نسخة تجريبية مثبّتة ← خطوات الانتقال
    await page.evaluate(() => { window.__app.UP.state.info = { build: 6, signed: false }; window.__app.ctx.schedule(); });
    await page.waitForSelector('#view .upd-steps [data-act=upd-browser]');
    await shot(page, '77-update');
    mode = '404';
    await page.click('#view [data-act=upd-check]');
    await page.waitForFunction(() => /لا يوجد إصدار منشور/.test(document.querySelector('#view').textContent));
    await page.evaluate(() => { window.__app.UP.state.info = null; });
    await page.unroute('https://api.github.com/**');
  });

  await step('P3-8. الطابعة: شاشة الإعدادات + الطباعة التلقائية بعد البيع (مسار واحد)', async () => {
    await nav(page, '#/printer');
    await shot(page, '78-printer');
    await page.click('[data-act=set][data-k=autoPrint][data-v="1"]');
    await page.evaluate(() => { window.__app.PR.last.job = null; });
    const k = await cust('كريم');
    await page.evaluate(async (id) => { await window.__app.M.record({ kind: 'sale', customerId: id, full: 1, empty: 1, unitPrice: 10000, amount: 10000, paid: 10000 }); }, k.id);
    await page.waitForFunction(() => window.__app.PR.last.job, null, { timeout: 4000 });
    await page.evaluate(() => { window.__app.PR.last.job = null; });
    await page.evaluate(async (id) => { await window.__app.M.record({ kind: 'empty_return', customerId: id, empty: 1 }); }, k.id);
    await page.waitForTimeout(600);
    assert.equal(await page.evaluate(() => window.__app.PR.last.job), null, 'القشر لا يُطبع تلقائيًا');
    await page.click('[data-act=set][data-k=autoPrint][data-v="0"]');
  });

  await step('P3-9. النسخ: «إرسال النسخة» تنزيل ملف، والمجلد الخارجي معطّل خارج الهاتف', async () => {
    await nav(page, '#/backup');
    assert.ok(await page.isDisabled('[data-act=bk-folder]'));
    const [d] = await Promise.all([page.waitForEvent('download', { timeout: 8000 }), page.click('[data-act=bk-share]')]);
    assert.match(d.suggestedFilename(), /^gas-backup-.*\.json(\.gz)?$/);
    await page.waitForTimeout(200);
    await shot(page, '79-backup');
  });
  await page.context().close();

  await step('P3-10. الإدخال الصوتي: الميكروفون ← نص جزئي ثم نهائي ← معاينة ← تأكيد', async () => {
    const p = await newPage(browser, base, { seed: true });
    await p.evaluate(FAKE_SR);
    await p.evaluate(() => window.__app.ctx.render());
    const ix0 = await p.evaluate(() => window.__app.M.ix().moves.length);
    await p.evaluate(() => window.__app.actions.rec());
    await sheetOpen(p);
    await p.waitForSelector('.sheet [data-mic]');
    await p.waitForTimeout(400);
    const mic = await p.$('.sheet [data-mic]');
    const b = await mic.boundingBox();
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await p.mouse.down(); await p.mouse.up();
    // يبدأ فورًا (لا سؤال قبل الإذن)
    await p.waitForFunction(() => window.__srStarted === 1);
    await p.waitForFunction(() => /أحمد أخذ/.test(document.querySelector('[data-rec-input]').value));
    await p.waitForFunction(() => document.querySelector('[data-rec-input]').value === 'أحمد أخذ قنينتين ودفع 20');
    await p.waitForFunction(() => !document.querySelector('.sheet [data-mic].on'));
    await p.waitForTimeout(150);
    await shot(p, '80-voice-result');
    assert.match(await p.textContent('.sheet [data-rec-preview]'), /أحمد محمود/);
    assert.equal(await p.isDisabled('.sheet [data-rec-ok]'), false);
    await p.click('.sheet [data-rec-ok]');
    await p.waitForFunction((n) => window.__app.M.ix().moves.length === n + 1, ix0);
    const m = await p.evaluate(() => { const a = window.__app.M.ix().moves; return a[a.length - 1]; });
    assert.equal(m.kind, 'sale'); assert.equal(m.full, 2); assert.equal(m.paid, 20000);
    await sheetGone(p);
    await p.evaluate(() => window.__app.actions.rec());
    await sheetOpen(p);
    // الضغط المطوّل: اضغط وتكلّم (لا يسأل مرة أخرى)
    await p.evaluate(() => { window.__srText = 'علي رجع قشرتين'; });
    const b2 = await (await p.$('.sheet [data-mic]')).boundingBox();
    await p.mouse.move(b2.x + b2.width / 2, b2.y + b2.height / 2);
    await p.mouse.down();
    await p.waitForTimeout(450);
    await p.waitForFunction(() => window.__srStarted === 2);
    await p.waitForFunction(() => document.querySelector('[data-rec-input]').value === 'علي رجع قشرتين');
    await p.mouse.up();
    await p.waitForFunction(() => !document.querySelector('.sheet [data-mic].on') && !window.__app.V.listening());
    await p.waitForTimeout(300);
    // شاشة «أسمعك» أثناء الاستماع
    await p.evaluate(() => { window.__srText = 'كريم أخذ واحدة وسدد'; document.querySelector('[data-rec-input]').value = ''; });
    await p.evaluate(() => { window.webkitSpeechRecognition.prototype.start = function () { window.__srStarted++; this.onstart && this.onstart(); }; });
    const b3 = await (await p.$('.sheet [data-mic]')).boundingBox();
    await p.mouse.move(b3.x + b3.width / 2, b3.y + b3.height / 2);
    await p.mouse.down(); await p.waitForTimeout(60); await p.mouse.up();
    await p.waitForSelector('.sheet .rec-card.listen');
    await p.waitForSelector('.sheet [data-mic].on');
    await p.waitForTimeout(200);
    await shot(p, '81-voice-listening');
    await p.keyboard.press('Escape');
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });

  await step('P3-10b. ضغط مطوّل على زر «سجّل» السفلي ← يبدأ التسجيل فورًا ← النص يبقى بعد الإفلات حتى التأكيد', async () => {
    const p = await newPage(browser, base, { seed: true });
    await p.evaluate(FAKE_SR);
    await p.evaluate(() => { window.__srText = 'كريم أخذ قنينة وسدد'; window.__srEmptyFinal = true; });
    const n0 = await p.evaluate(() => window.__app.M.ix().moves.length);
    const b = await p.locator('#tabs .tab-rec').boundingBox();
    await p.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
    await p.mouse.down();
    await sheetOpen(p);
    await p.waitForFunction(() => window.__srStarted === 1);
    await p.waitForSelector('#tabs .tab-rec.recording');
    assert.equal(await p.locator('#tabs .tab').count(), 5);
    await p.waitForFunction(() => document.querySelector('[data-rec-input]').value === 'كريم أخذ قنينة وسدد');
    await shot(p, '82-voice-hold');
    await p.mouse.up();
    await p.waitForFunction(() => !window.__app.V.listening());
    await p.waitForTimeout(500);
    assert.equal(await p.locator('.sheet').count(), 1);
    assert.equal(await p.locator('#tabs .recording').count(), 0);
    const popup = await p.locator('.rec-floating').boundingBox();
    const dot = await p.locator('#tabs .rec-dot').boundingBox();
    const center = (popup.y + popup.height / 2) / p.viewportSize().height;
    assert.ok(center > 0.5 && center < 0.6 && popup.y + popup.height < dot.y, 'النافذة أسفل المنتصف ولا تغطي الأزرار');
    assert.equal(await p.evaluate(() => window.__app.M.ix().moves.length), n0);
    assert.equal(await p.inputValue('[data-rec-input]'), 'كريم أخذ قنينة وسدد', 'النص بقي بعد الإيقاف');
    assert.match(await p.textContent('.sheet [data-rec-preview]'), /كريم/);
    await p.click('.sheet [data-rec-ok]');
    await p.waitForFunction((n) => window.__app.M.ix().moves.length === n + 1, n0);
    // نقرة عادية على الزر تفتح المساعد العائم وتبدأ المايك دون إظهار لوحة الكتابة.
    await sheetGone(p);
    await p.evaluate(() => { window.__srText = 'شكد باقي على كريم'; window.__srEmptyFinal = false; });
    await p.click('#tabs [data-act=rec]');
    await p.waitForSelector('.assistant-sheet.in');
    await p.waitForFunction(() => window.__srStarted === 2);
    assert.equal(await p.locator('.assistant-sheet.rec-floating').count(), 1);
    assert.equal(await p.locator('[data-as-entry]').isVisible(), false);
    assert.equal(await p.locator('#top [data-assistant]').count(), 0);
    await p.keyboard.press('Escape');
    // شاشة «الصوت بلا إنترنت» في المتصفح
    await nav(p, '#/voice');
    await p.waitForSelector('#view [data-act=voice-test]');
    await shot(p, '83-voice-settings');
    assert.deepEqual(p.errors, []);
    await p.context().close();
  });

  await step('P3-11. WebView قديم بلا roundRect: الوصل يُرسم كاملًا', async () => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1 });
    await ctx.addInitScript(() => { delete CanvasRenderingContext2D.prototype.roundRect; });
    const p = await ctx.newPage();
    const errs = [];
    p.on('pageerror', (e) => errs.push(e.message));
    await p.goto(base);
    await p.waitForSelector('#view .wrap');
    await h.seed(p);
    const r = await p.evaluate(async () => {
      const { M, RC } = window.__app;
      const m = M.ix().moves.find((x) => x.kind === 'sale');
      const cv = await RC.draw(RC.moveBlocks(m), true);
      const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data;
      let black = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i] < 128) black++;
      return { w: cv.width, h: cv.height, black };
    });
    assert.equal(r.w, 384);
    assert.ok(r.h > 400, 'ارتفاع ' + r.h);
    assert.ok(r.black > 3000, 'فيه حبر: ' + r.black);
    assert.deepEqual(errs, []);
    await ctx.close();
  });
}
