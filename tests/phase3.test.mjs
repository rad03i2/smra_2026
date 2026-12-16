// المرحلة 3: ESC/POS raster، iqPhone، منطق التحديث، منطق القفل (SHA-256 + المحاولات).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { toMono, trimBottom, raster, imageToEscpos, PAPER } from '../www/js/escpos.js';
import { iqPhone } from '../www/js/util.js';
import { parseBuild, pickRelease, isNewer, fmtSize, fetchJson } from '../www/js/update-core.js';
import { sha256Pure, sha256Hex, hashPin, validPin, onWrong, waitLeft, shouldLock, newSalt, MAX_TRIES } from '../www/js/lock-core.js';

function img(w, h, fn) {
  const a = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const v = fn(x, y) ? 0 : 255, i = (y * w + x) * 4;
    a[i] = a[i + 1] = a[i + 2] = v; a[i + 3] = 255;
  }
  return a;
}

test('escpos: البكسل الأسود = بت 1 بترتيب MSB أولًا', () => {
  const m = toMono(img(16, 2, (x, y) => (y === 0 && (x === 0 || x === 9)) || (y === 1 && x === 15)), 16, 2);
  assert.equal(m.bpr, 2);
  assert.deepEqual(Array.from(m.bits), [0x80, 0x40, 0x00, 0x01]);
});

test('escpos: الشفاف أبيض، والرمادي الفاتح أبيض والغامق أسود', () => {
  const a = new Uint8ClampedArray([0, 0, 0, 0, 200, 200, 200, 255, 90, 90, 90, 255, 0, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  const m = toMono(a, 8, 1);
  assert.equal(m.bits[0], 0b00110000);
});

test('escpos: أوامر GS v 0 بأشرطة + تهيئة + تغذية، وقص الأسفل الأبيض', () => {
  const W = PAPER[58];
  assert.equal(W, 384);
  const h = 300;
  const data = img(W, h, (x, y) => y < 200 && x % 3 === 0); // آخر 100 سطر أبيض
  const out = imageToEscpos(data, W, h, { band: 128, feed: 4 });
  assert.deepEqual(Array.from(out.slice(0, 2)), [0x1b, 0x40]);
  // الشريط الأول: 128 سطرًا بعرض 48 بايت
  assert.deepEqual(Array.from(out.slice(2, 10)), [0x1d, 0x76, 0x30, 0x00, 48, 0, 128, 0]);
  const second = 10 + 48 * 128;
  assert.deepEqual(Array.from(out.slice(second, second + 8)), [0x1d, 0x76, 0x30, 0x00, 48, 0, 72, 0], 'المتبقي 200−128 = 72 سطرًا بعد القص');
  assert.equal(out.length, 2 + 8 + 48 * 128 + 8 + 48 * 72 + 3);
  assert.deepEqual(Array.from(out.slice(-3)), [0x1b, 0x64, 4]);
  const t = trimBottom(toMono(img(8, 5, () => false), 8, 5));
  assert.equal(t.h, 1, 'صورة بيضاء كلها تبقى سطرًا واحدًا');
  const cut = raster(toMono(img(8, 1, () => true), 8, 1), { cut: true, feed: 2 });
  assert.deepEqual(Array.from(cut.slice(-4)), [0x1d, 0x56, 0x42, 0x00]);
});

test('iqPhone: كل الصيغ العراقية ← 9647XXXXXXXXX', () => {
  const want = '9647701234567';
  for (const s of ['07701234567', '0770 123 4567', '٠٧٧٠١٢٣٤٥٦٧', '+964 770 123 4567', '+9640770 1234567', '00964 770-123-4567', '9647701234567', '7701234567', '۰۷۷۰۱۲۳۴۵۶۷']) {
    assert.equal(iqPhone(s), want, s);
  }
  assert.equal(iqPhone(''), '');
  assert.equal(iqPhone('123'), '');
  assert.equal(iqPhone('0123456789'), '', 'أرضي/غير صالح');
  assert.equal(iqPhone('+963 944 123 456'), '963944123456', 'دولي غير عراقي يبقى كما هو');
});

test('التحديث: build-N فقط، والأحدث فقط، واختيار ملف gas-agent.apk', () => {
  assert.equal(parseBuild('build-42'), 42);
  assert.equal(parseBuild('test-42'), 0);
  assert.equal(parseBuild('signing-key'), 0);
  const rel = { tag_name: 'build-12', draft: false, prerelease: false, published_at: '2026-12-16T10:00:00Z', body: 'x',
    assets: [{ name: 'other.txt', browser_download_url: 'u0', size: 1 }, { name: 'gas-agent.apk', browser_download_url: 'https://github.com/x/gas-agent.apk', size: 4200000 }] };
  const r = pickRelease(rel);
  assert.equal(r.n, 12);
  assert.equal(r.url, 'https://github.com/x/gas-agent.apk');
  assert.equal(r.size, 4200000);
  assert.equal(pickRelease(Object.assign({}, rel, { prerelease: true })), null);
  assert.equal(pickRelease(Object.assign({}, rel, { tag_name: 'test-12' })), null);
  assert.equal(pickRelease(Object.assign({}, rel, { assets: [] })), null);
  assert.equal(isNewer(r, 11), true);
  assert.equal(isNewer(r, '12'), false);
  assert.equal(isNewer(r, 13), false);
  assert.equal(isNewer(null, 1), false);
  assert.equal(isNewer(r, ''), true, 'نسخة التطوير بلا رقم');
  assert.equal(fmtSize(4200000), '4.0 م.ب');
});

test('التحديث: fetchJson بمحاولات (3) ومهلة، و404 = لا إصدار', async () => {
  let n = 0;
  const flaky = async () => { n++; if (n < 3) throw new Error('net'); return { ok: true, status: 200, json: async () => ({ tag_name: 'build-5' }) }; };
  assert.equal((await fetchJson('u', { fetch: flaky, backoff: 1 })).tag_name, 'build-5');
  assert.equal(n, 3);
  n = 0;
  const dead = async () => { n++; throw new Error('down'); };
  await assert.rejects(fetchJson('u', { fetch: dead, backoff: 1 }), /down/);
  assert.equal(n, 3);
  assert.equal(await fetchJson('u', { fetch: async () => ({ ok: false, status: 404 }), backoff: 1 }), null);
  const hang = () => new Promise(() => {});
  const t0 = Date.now();
  await assert.rejects(fetchJson('u', { fetch: hang, timeout: 30, tries: 2, backoff: 1 }), /المهلة/);
  assert.ok(Date.now() - t0 < 1000);
});

test('القفل: SHA-256 الاحتياطي يطابق المعيار، والرمز بملح', async () => {
  for (const s of ['', 'abc', 'سلام', 'x'.repeat(200), 'a1b2:1234']) {
    assert.equal(sha256Pure(s), createHash('sha256').update(s).digest('hex'), s);
    assert.equal(await sha256Hex(s), sha256Pure(s));
  }
  const salt = newSalt();
  assert.match(salt, /^[0-9a-f]{32}$/);
  assert.notEqual(salt, newSalt());
  const h1 = await hashPin('1234', salt);
  assert.equal(h1, await hashPin('1234', salt));
  assert.notEqual(h1, await hashPin('1235', salt));
  assert.notEqual(h1, await hashPin('1234', newSalt()), 'الملح يغيّر البصمة');
  assert.ok(validPin('1234') && validPin('123456'));
  assert.ok(!validPin('123') && !validPin('1234567') && !validPin('12a4'));
});

test('القفل: 5 محاولات خاطئة ثم انتظار 30 ثانية، والمهلة بعد الخروج', () => {
  let st = {};
  const t = 1000000;
  for (let i = 1; i < MAX_TRIES; i++) { st = onWrong(st, t); assert.equal(st.n, i); assert.equal(waitLeft(st, t), 0); }
  st = onWrong(st, t);
  assert.equal(st.n, 0);
  assert.equal(waitLeft(st, t), 30);
  assert.equal(waitLeft(st, t + 29001), 1);
  assert.equal(waitLeft(st, t + 30000), 0);
  assert.equal(shouldLock({ lock: false }, t, t + 1e6), false);
  assert.equal(shouldLock({ lock: true, lockAfter: 0 }, t, t + 1), true);
  assert.equal(shouldLock({ lock: true, lockAfter: 60000 }, t, t + 59000), false);
  assert.equal(shouldLock({ lock: true, lockAfter: 60000 }, t, t + 60000), true);
  assert.equal(shouldLock({ lock: true }, 0, t), false, 'لم يُخفَ التطبيق');
});
