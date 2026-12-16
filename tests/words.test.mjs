// node --test tests/words.test.mjs — المبلغ بالحروف وأدوات الأرقام والتطبيع (القسم 16)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { amountWords, numberWords, fmtNum, fmtMoney, toLatin, parseIntSafe, normAr, relDays, countWord, DAY_FORMS } from '../www/js/util.js';

const TABLE = [
  [0, 'صفر دينار'],
  [1, 'دينار واحد'],
  [2, 'ديناران'],
  [3, 'ثلاثة دنانير'],
  [10, 'عشرة دنانير'],
  [11, 'أحد عشر دينارًا'],
  [12, 'اثنا عشر دينارًا'],
  [19, 'تسعة عشر دينارًا'],
  [20, 'عشرون دينارًا'],
  [21, 'واحد وعشرون دينارًا'],
  [99, 'تسعة وتسعون دينارًا'],
  [100, 'مئة دينار'],
  [101, 'مئة وواحد دينار'],
  [200, 'مئتا دينار'],
  [250, 'مئتان وخمسون دينارًا'],
  [500, 'خمسمئة دينار'],
  [999, 'تسعمئة وتسعة وتسعون دينارًا'],
  [1000, 'ألف دينار'],
  [1250, 'ألف ومئتان وخمسون دينارًا'],
  [1500, 'ألف وخمسمئة دينار'],
  [2000, 'ألفا دينار'],
  [2500, 'ألفان وخمسمئة دينار'],
  [3000, 'ثلاثة آلاف دينار'],
  [10000, 'عشرة آلاف دينار'],
  [11000, 'أحد عشر ألف دينار'],
  [12500, 'اثنا عشر ألف وخمسمئة دينار'],
  [25000, 'خمسة وعشرون ألف دينار'],
  [100000, 'مئة ألف دينار'],
  [103000, 'مئة وثلاثة آلاف دينار'],
  [200000, 'مئتا ألف دينار'],
  [250000, 'مئتان وخمسون ألف دينار'],
  [999999, 'تسعمئة وتسعة وتسعون ألف وتسعمئة وتسعة وتسعون دينارًا'],
  [1000000, 'مليون دينار'],
  [1500000, 'مليون وخمسمئة ألف دينار'],
  [2000000, 'مليونا دينار'],
  [2250000, 'مليونان ومئتان وخمسون ألف دينار'],
  [3000000, 'ثلاثة ملايين دينار'],
  [11000000, 'أحد عشر مليون دينار'],
  [1000000000, 'مليار دينار'],
];

test('amountWords — جدول القيم (الأمثلة الإلزامية في القسم 16.1)', () => {
  for (const [n, w] of TABLE) assert.equal(amountWords(n), w, `n=${n}`);
});

test('amountWords — السالب بقيمته المطلقة، و«عراقي» اختياري، والنص الرقمي', () => {
  assert.equal(amountWords(-25000), 'خمسة وعشرون ألف دينار');
  assert.equal(amountWords(10000, { iraqi: true }), 'عشرة آلاف دينار عراقي');
  assert.equal(amountWords('25000'), 'خمسة وعشرون ألف دينار');
  assert.equal(amountWords(null), 'صفر دينار');
});

test('numberWords — بلا عملة (بلا صيغ الإضافة)', () => {
  assert.equal(numberWords(2000), 'ألفان');
  assert.equal(numberWords(200), 'مئتان');
  assert.equal(numberWords(25), 'خمسة وعشرون');
  assert.equal(numberWords(0), 'صفر');
});

test('fmtNum / fmtMoney — فواصل وأرقام لاتينية', () => {
  assert.equal(fmtNum(0), '0');
  assert.equal(fmtNum(999), '999');
  assert.equal(fmtNum(1000), '1,000');
  assert.equal(fmtNum(1234567), '1,234,567');
  assert.equal(fmtNum(-25000), '\u200e-25,000');
  assert.equal(fmtMoney(25000), '25,000 د.ع');
});

test('toLatin / parseIntSafe — الأرقام الهندية والفارسية والفواصل', () => {
  assert.equal(toLatin('٠١٢٣٤٥٦٧٨٩'), '0123456789');
  assert.equal(toLatin('۰۱۲۳۴۵۶۷۸۹'), '0123456789');
  assert.equal(parseIntSafe('٢٥٬٠٠٠'), 25000);
  assert.equal(parseIntSafe('25,000'), 25000);
  assert.equal(parseIntSafe(' 1 500 000 '), 1500000);
  assert.equal(parseIntSafe(''), null);
  assert.equal(parseIntSafe('abc'), null);
});

test('normAr — التطبيع للبحث والمحلّل', () => {
  assert.equal(normAr('أحمد'), 'احمد');
  assert.equal(normAr('إبراهيم آل'), 'ابراهيم ال');
  assert.equal(normAr('مصطفى'), 'مصطفي');
  assert.equal(normAr('قنينة'), 'قنينه');
  assert.equal(normAr('مُحَمَّد'), 'محمد');
  assert.equal(normAr('سـلام'), 'سلام');
  assert.equal(normAr('أخذ ٣ قناني، ودفع ٢٠!'), 'اخذ 3 قناني ودفع 20');
  assert.equal(normAr('  كثير   مسافات '), 'كثير مسافات');
});

test('relDays / countWord — صيغ العدد', () => {
  const now = new Date(2026, 0, 31, 12).getTime();
  const d = (n) => now - n * 86400000;
  assert.equal(relDays(d(0), now), 'اليوم');
  assert.equal(relDays(d(1), now), 'أمس');
  assert.equal(relDays(d(2), now), 'قبل يومين');
  assert.equal(relDays(d(5), now), 'قبل 5 أيام');
  assert.equal(relDays(d(12), now), 'قبل 12 يومًا');
  assert.equal(countWord(1, DAY_FORMS), 'يوم واحد');
  assert.equal(countWord(103, DAY_FORMS), '103 أيام');
});
