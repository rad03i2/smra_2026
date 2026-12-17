// محلّل «سجّل» (القسم 9): دالة نقية بلا DOM ولا تخزين، تُختبر في Node (tests/parser.test.mjs).
// المراحل: تطبيع ← تقطيع ← الأسماء المعروفة أولًا (زبائن/معامل) ← عبارات ثابتة ← الأرقام ← المقاطع والنية ← الافتراضات ← الثقة.
// لا يسجّل شيئًا: يرجع ما فهمه فقط، والتسجيل لا يتم إلا بضغط «تأكيد».
import { toLatin, normAr } from './util.js';

/* ---------------- التطبيع ---------------- */
// أخطاء التعرّف الصوتي والإملاء الشائعة (قابل للتوسعة). المفتاح والقيمة بعد التطبيع.
export const FIX = {
  گناني: 'قناني', گنينه: 'قنينه', گنينتين: 'قنينتين', گشر: 'قشر', گشره: 'قشره', گشرتين: 'قشرتين',
  غناني: 'قناني', كناني: 'قناني', قنينات: 'قناني', غنينات: 'قناني', بطلات: 'قناني', بطول: 'قناني',
  غنينه: 'قنينه', كنينه: 'قنينه', بطل: 'قنينه', غنيه: 'قنينه',
  غنينتين: 'قنينتين', كنينتين: 'قنينتين', بطلين: 'قنينتين', قنينتان: 'قنينتين',
  كشر: 'قشر', كشره: 'قشره', كشرتين: 'قشرتين', كشور: 'قشور', قشرتان: 'قشرتين',
  نطاني: 'انطاني', عطاني: 'اعطاني', نطتني: 'انطتني', نطيته: 'انطيته', عطيته: 'اعطيته', نطيتها: 'انطيتها',
  نطيت: 'انطيت', عطيت: 'اعطيت', طلبه: 'اطلبه', بانزين: 'بنزين', بنزينه: 'بنزين',
  مئه: 'ميه', مائه: 'ميه', مايه: 'ميه', مية: 'ميه', ميتين: 'ميتين', مئتين: 'ميتين', ميتان: 'ميتين',
  شكثر: 'شكد', شقد: 'شكد', اشكد: 'شكد',
};

/** تطبيع كامل ثم تقطيع إلى رموز. «على» (بالألف المقصورة) تُحفظ كرمز خاص حتى لا تختلط بالاسم «علي». */
export function tokenize(text) {
  let t = toLatin(String(text == null ? '' : text));
  t = t.replace(/(\d)[,،٬](?=\d{3}(?!\d))/g, '$1'); // 25,000 ← 25000
  t = t.replace(/(\d)\.(\d)/g, '$1#$2'); // 2.5 تبقى رقمًا عشريًا
  t = t.replace(/(^|[\s،,.؟?!])على(?=[\s،,.؟?!]|$)/g, '$1 ala ');
  t = normAr(t).replace(/(^| )عبدال(?=[ء-ي])/g, '$1عبد ال');
  t = t.replace(/(\d)(?=[^\d\s#])/g, '$1 ').replace(/([^\d\s#])(?=\d)/g, '$1 ');
  return t.split(' ').filter(Boolean).map((w) => FIX[w] || w);
}

/* ---------------- أنواع القناني ---------------- */
const TYPE_GENERIC = { قنينه: 1, قناني: 1, قنينات: 1, غاز: 1, نوع: 1, بطل: 1, بطله: 1, ابو: 1 };
/** جذع بسيط للمقارنة: بلا «ال/بال/لل» في أوله ولا «ه/ات/ين» في آخره */
export function typeStem(w) {
  w = normAr(String(w || ''));
  w = w.replace(/^(بال|لل|ال)(?=..)/, '');
  return w.replace(/(ات|ين|ه)$/, '');
}
function typeStems(ty) {
  return normAr(ty.name || '').split(/\s+/).filter((w) => w && !TYPE_GENERIC[w]).map(typeStem).filter((w) => w.length >= 3);
}

/* ---------------- الأرقام بالكلمات ---------------- */
const NUMW = {
  واحد: 1, وحده: 1, واحده: 1, اثنين: 2, ثنين: 2, اثنان: 2, ثنتين: 2, اثنتين: 2, ثنتان: 2, اثنتان: 2, اثنا: 2, اثني: 2,
  ثلاث: 3, ثلاثه: 3, تلاث: 3, تلاثه: 3, اربع: 4, اربعه: 4, خمس: 5, خمسه: 5, ست: 6, سته: 6, سبع: 7, سبعه: 7,
  ثمان: 8, ثمانيه: 8, ثمن: 8, ثمنيه: 8, ثماني: 8, تسع: 9, تسعه: 9, عشر: 10, عشره: 10,
  احدعش: 11, حدعش: 11, احدعشر: 11, اثنعش: 12, ثنعش: 12, اطنعش: 12, ثلطعش: 13, ثلاثطعش: 13, تلطعش: 13, ثلثطعش: 13,
  اربعطعش: 14, اربعتعش: 14, خمسطعش: 15, خمستعش: 15, ستطعش: 16, سطعش: 16, سبعطعش: 17, ثمنطعش: 18, ثمانطعش: 18, تسعطعش: 19,
  عشرين: 20, ثلاثين: 30, تلاثين: 30, اربعين: 40, خمسين: 50, ستين: 60, سبعين: 70, ثمانين: 80, ثمنين: 80, تسعين: 90,
  ميه: 100, ميتين: 200, ثلاثميه: 300, ثلثميه: 300, تلثميه: 300, اربعميه: 400, ربعميه: 400, خمسميه: 500,
  ستميه: 600, سبعميه: 700, ثمنميه: 800, ثمانميه: 800, تسعميه: 900,
};
const SCALE = { تلاف: 1000, تالاف: 1000, الف: 1000, الاف: 1000, الوف: 1000, k: 1000, ك: 1000, مليون: 1e6, ملايين: 1e6, ملاين: 1e6 };
const DUAL_SCALE = { الفين: 2000, الفان: 2000, مليونين: 2e6, مليونان: 2e6 };
const FRAC = { نص: 0.5, نصف: 0.5, ربع: 0.25 };

function isDigits(t) { return /^\d+(#\d+)?$/.test(t); }
function numTok(t) { return isDigits(t) || NUMW[t] != null || SCALE[t] != null || DUAL_SCALE[t] != null || FRAC[t] != null; }

/**
 * يستهلك رقمًا يبدأ عند الرمز i ويرجع { value, len, scaled } أو null.
 * يفهم: «25»، «25 الف»، «خمسة وعشرين ألف»، «مية وخمسين الف»، «ربع مليون»، «ألف ونص»، «عشرة آلاف وخمسمية»، «2.5 مليون».
 */
export function wordsToNumber(toks, i, stop) {
  let total = 0, cur = 0, any = false, scaled = false, lastScale = 0, lastWasUnit = false;
  let j = i;
  while (j < toks.length && !(stop && stop[j])) {
    let t = toks[j];
    let conj = false;
    if (any && t === 'و' && j + 1 < toks.length && numTok(toks[j + 1]) && !(stop && stop[j + 1])) { j++; t = toks[j]; conj = true; }
    else if (any && t.length > 1 && t.charAt(0) === 'و' && numTok(t.slice(1))) { t = t.slice(1); conj = true; }
    if (isDigits(t)) {
      if (any && !conj) break;
      cur += parseFloat(t.replace('#', '.'));
      any = true; lastWasUnit = false; j++; continue;
    }
    if (t === 'احد' && !any && /^عشر/.test(toks[j + 1] || '')) { cur = 11; any = true; j += 2; continue; }
    if (NUMW[t] != null) {
      const v = NUMW[t];
      if (any && !conj) {
        // «ثلاث مية» و«احد عشر»
        if (v === 100 && lastWasUnit && cur > 0 && cur < 10) { cur *= 100; lastWasUnit = false; j++; continue; }
        if (v === 10 && lastWasUnit && cur > 0 && cur < 10) { cur += 10; lastWasUnit = false; j++; continue; }
        break;
      }
      cur += v; any = true; lastWasUnit = v < 10; j++; continue;
    }
    if (SCALE[t] != null) {
      if (conj) { if (j > i) j--; break; }
      const sc = SCALE[t];
      if (!any) cur = 1;
      total += cur * sc; cur = 0; any = true; scaled = true; lastScale = sc; lastWasUnit = false; j++; continue;
    }
    if (DUAL_SCALE[t] != null) {
      if (any && !conj && cur) break;
      total += DUAL_SCALE[t]; any = true; scaled = true; lastScale = DUAL_SCALE[t] / 2; lastWasUnit = false; j++; continue;
    }
    if (FRAC[t] != null) {
      const f = FRAC[t];
      if (any && conj) { if (lastScale) total += f * lastScale; else cur += f; j++; lastWasUnit = false; continue; }
      if (!any) {
        const nx = toks[j + 1];
        if (nx && SCALE[nx] != null && !(stop && stop[j + 1])) { cur = f; any = true; j++; continue; }
      }
      break;
    }
    break;
  }
  if (!any) return null;
  return { value: Math.round(total + cur), len: j - i, scaled };
}

/* ---------------- المعجم ---------------- */
const LEX = {};
function addLex(cat, words) { words.split(' ').forEach((w) => { if (w) LEX[w] = cat; }); }
addLex('sale', 'اخذ اخذت خذ اخذو شال شالت شالو اشتري اشترت اشتروا بعت بعتله بعتلها بعته بعتها جاب جابت تبديل بدلتله بدلتلها نزلتله نزلتلها باع');
addLex('gaveHim', 'انطيته انطيتها اعطيته اعطيتها سلمته سلمتها');
addLex('gave', 'اعطيت انطيت سلمت');
addLex('got', 'انطاني اعطاني انطتني اعطتني سلمني سلمتني');
addLex('ret', 'رجع رجعت رجعو رجعوا رجعلي رجعتلي رد ردت ردلي ردتلي ارجع رجعه');
addLex('pay', 'دفع دفعت دفعو سدد سددت سددو واصل وصل وصلني دز دزلي حول حولي حولت خلص خلصت');
addLex('recv', 'استلمت جبت طلعت عبيت تعبئه عبينا استلمنا');
addLex('send', 'ارسلت دزيت وديت نزلت بعثت ارسل ودي');
addLex('swap', 'بدلت بدل بدلنا');
addLex('debt', 'دين ديون عليه عليها اطلبه اطلبها اطلب باقي بذمته بذمتها قيد اجل عالدين عالحساب');
addLex('credit', 'يطلبني يطلبنا تطلبني تطلبنا يطلبوني');
addLex('refund', 'رجعتله رجعتلها ارجعتله ارجعتلها رديتله رديتلها رجعتلهم');
addLex('expense', 'مصروف مصاريف صرفت صرف بنزين كاز تصليح تصليحات غدا غداء اكل موبايل كارت زيت تاير بنجر بنچر غسل ايجار راتب');
addLex('purchase', 'اشتريت شريت اشترينا');
addLex('damage', 'تالفه تالف تلف تلفت خربانه خربت ضايعه ضاعت انسرقت مكسوره انكسرت مفقوده فقدت');
addLex('query', 'شكد كم شنو منو وين');
addLex('fac', 'معمل معامل');
addLex('newflag', 'جديده جديد ابدان');
addLex('per', 'للوحده الوحده بالوحده للقنينه بالقنينه لكل');
addLex('money', 'فلوس نقد كاش نقدا مبلغ بمبلغ');
addLex('cur', 'دينار دنانير');
addLex('record', 'سجل سجلي اكتب ضيف قيدلي');
addLex('stop', 'مني منه منها من الي لي في يا هو هي هسه اليوم ب و ل مال عن ع اكثر بس هم ايضا ما');
addLex('time', 'امس البارحه');
const GENERIC_EXP = { مصروف: 1, مصاريف: 1, صرفت: 1, صرف: 1 };

// وحدات العدّ: [نوع، العدد الضمني]
const UNIT = {
  قنينه: ['full', 1], قناني: ['full', 0], قنينتين: ['full', 2], ممتلئه: ['full', 1], ممتليه: ['full', 1], ممتلي: ['full', 1],
  ممتلئ: ['full', 0], مليانه: ['full', 1], مليان: ['full', 0], مليانات: ['full', 0], ممتلئات: ['full', 0],
  قشر: ['empty', 0], قشره: ['empty', 1], قشور: ['empty', 0], قشرات: ['empty', 0], قشرتين: ['empty', 2],
  فارغه: ['empty', 1], فارغ: ['empty', 0], فوارغ: ['empty', 0], فارغات: ['empty', 0], فارغتين: ['empty', 2],
};

// متغيرات الرمز بعد إزالة السوابق: و ب ل ال بال لل وال فال كال
function variants(t) {
  const out = [t];
  const pre = ['وال', 'بال', 'فال', 'كال', 'لل', 'ال', 'و', 'ب', 'ل', 'ف'];
  for (let k = 0; k < pre.length; k++) {
    const p = pre[k];
    if (t.length - p.length >= 2 && t.indexOf(p) === 0) out.push(t.slice(p.length));
  }
  // «والقنينه» ← «القنينه» ← «قنينه»
  if (t.indexOf('و') === 0 && t.length > 3) {
    const r = t.slice(1);
    if (r.indexOf('ال') === 0 && r.length > 3) out.push(r.slice(2));
  }
  return out;
}
function lexOf(t) {
  if (t === 'ala') return { cat: 'ala', word: t };
  const vs = variants(t);
  for (let k = 0; k < vs.length; k++) {
    const v = FIX[vs[k]] || vs[k];
    if (LEX[v]) return { cat: LEX[v], word: v };
    if (UNIT[v]) return { cat: 'unit', word: v, unit: UNIT[v][0], n: UNIT[v][1] };
  }
  return null;
}
function isReserved(t) { return !!(lexOf(t) || numTok(t) || FRAC[t] != null); }

/* ---------------- مطابقة الأسماء (9.7) ---------------- */
const TITLES = { الحاج: 1, حجي: 1, الحجي: 1, السيد: 1, سيد: 1, الاستاذ: 1, استاذ: 1, الشيخ: 1, شيخ: 1, الحجيه: 1, حجيه: 1, الست: 1, ست: 1 };

export function lev(a, b) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  let prev = [];
  for (let j = 0; j <= n; j++) prev[j] = j;
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/**
 * فهرس الأسماء المطبّعة: يُبنى مرة عند فتح الشيت ويُعاد عند تغيّر الزبائن فقط.
 * list = [{ id, name, aliases?, lastAt? }]
 */
export function buildIndex(list, isFactory) {
  const entries = [];
  const byFirst = {};
  (list || []).forEach((c) => {
    const keys = [];
    const add = (str, score, kind) => {
      let toks = tokenize(str).filter((w) => w !== 'ala');
      if (isFactory) toks = toks.filter((w) => w !== 'معمل');
      if (!toks.length) return;
      keys.push({ toks, score, kind });
    };
    add(c.name, 1, 'exact');
    (c.aliases || []).forEach((a) => add(a, 1, 'alias'));
    const base = tokenize(c.name);
    if (base.length > 1 && TITLES[base[0]]) add(base.slice(1).join(' '), 0.9, 'title');
    const e = { id: c.id, name: c.name, lastAt: c.lastAt || 0, keys };
    entries.push(e);
    keys.forEach((k) => {
      const f = isFactory ? core(k.toks[0]) : k.toks[0];
      (byFirst[f] || (byFirst[f] = [])).push([e, k]);
    });
  });
  return { entries, byFirst, isFactory: !!isFactory };
}
function core(w) { return w.indexOf('ال') === 0 && w.length > 3 ? w.slice(2) : w; }

function eqWord(a, b, isFac) { return isFac ? core(a) === core(b) : a === b; }

// كل المطابقات الممكنة في الجملة: [{ s, L, e, score, kind }]
function findMatches(toks, used, ix) {
  if (!ix || !ix.entries.length) return [];
  const out = [];
  const isFac = ix.isFactory;
  const lastTok = toks.length - 1;
  for (let s = 0; s < toks.length; s++) {
    if (used[s]) continue;
    const firstVars = variants(toks[s]).filter((v) => v.length >= 2);
    const seen = {};
    firstVars.forEach((fv) => {
      const cands = ix.byFirst[isFac ? core(fv) : fv] || [];
      cands.forEach((pair) => {
        const e = pair[0], k = pair[1];
        let L = 1;
        while (L < k.toks.length && s + L < toks.length && !used[s + L] && eqWord(toks[s + L], k.toks[L], isFac)) L++;
        let score, kind;
        if (L === k.toks.length) { score = k.score; kind = k.kind; }
        else {
          // بداية الاسم: الاسم الأول وحده 0.8، وكلمتان فأكثر 0.85
          // كلمة جزئية تُكتب الآن في آخر الجملة: «احمد مح» ← احمد محمود
          const nx = toks[s + L];
          const free = nx && !used[s + L];
          if (free && s + L === lastTok && nx.length >= 2 && !isReserved(nx) && k.toks[L].indexOf(nx) === 0) {
            L++; score = 0.85 * k.score; kind = 'partial';
          } else if (!free || isReserved(nx) || L >= 2) {
            score = (L >= 2 ? 0.85 : 0.8) * k.score; kind = 'prefix';
          } else return;
        }
        // كلمة محجوزة وحدها (رقم/فعل) لا تكون اسمًا
        if (L === 1 && isReserved(toks[s]) && kind !== 'exact' && kind !== 'alias') return;
        const key = e.id + ':' + s + ':' + L;
        if (seen[key] && seen[key].score >= score) return;
        seen[key] = { s, L, e, score, kind };
      });
    });
    Object.keys(seen).forEach((k) => out.push(seen[k]));
  }
  if (out.length) return out;
  // مطابقة ضبابية (Levenshtein) فقط إن لم يوجد أي تطابق
  for (let s = 0; s < toks.length; s++) {
    if (used[s] || isReserved(toks[s])) continue;
    ix.entries.forEach((e) => {
      e.keys.forEach((k) => {
        const L = k.toks.length;
        if (s + L > toks.length) return;
        let ok = true, exactAll = true;
        for (let q = 0; q < L && ok; q++) {
          const a = toks[s + q], b = k.toks[q];
          if (used[s + q] || (q > 0 && isReserved(a))) { ok = false; break; }
          if (eqWord(a, b, isFac)) continue;
          exactAll = false;
          const lim = b.length >= 6 ? 2 : (b.length >= 4 ? 1 : 0);
          if (a.length < 3 || lev(a, b) > lim) ok = false;
        }
        if (ok && !exactAll) out.push({ s, L, e, score: 0.7 * k.score, kind: 'fuzzy' });
      });
    });
  }
  return out;
}

// اختيار أفضل مطابقة، أو قائمة مرشحين عند الغموض
function pickMatch(toks, matches) {
  if (!matches.length) return null;
  matches.sort((a, b) => (b.score - a.score) || (b.L - a.L) || (a.s - b.s));
  // «علي» قبل اسم زبون آخر مباشرة = حرف الجر «على» مكتوبًا بالياء
  const filtered = matches.filter((m) => !(m.L === 1 && toks[m.s] === 'علي' && matches.some((o) => o.s === m.s + 1)));
  const list = filtered.length ? filtered : matches;
  // الأطول أولًا بين المطابقات التامة، ثم الأعلى ثقة
  list.sort((a, b) => (b.score >= 0.9 && a.score >= 0.9 ? (b.L - a.L) || (b.score - a.score) : (b.score - a.score) || (b.L - a.L)) || (a.s - b.s));
  const best = list[0];
  const same = list.filter((m) => m.s === best.s && m.L === best.L && Math.abs(m.score - best.score) < 1e-9);
  const uniq = [];
  same.forEach((m) => { if (!uniq.some((u) => u.e.id === m.e.id)) uniq.push(m); });
  return { best, cands: uniq };
}

/* ---------------- التحليل ---------------- */
const MONEY_CLAUSE = { pay: 1, debt: 1, credit: 1, refund: 1, expense: 1, money: 1 };
const COUNT_CLAUSE = { sale: 1, gaveHim: 1, ret: 1, send: 1, recv: 1, swap: 1, purchase: 1, damage: 1, gave: 1 };

/**
 * parse(text, ctx) → { intent, customer?, factory?, typeId?, qty?, empties?, amount?, paid?, unitPrice?, payMode?, target?,
 *                      note?, at?, query?, options?, thousands?, confidence, missing, tokens }
 * ctx = { customers, factories, custIndex?, facIndex?, settings, now, balanceOf?(id) }
 */
export function parse(text, ctx) {
  ctx = ctx || {};
  const st = ctx.settings || {};
  const thousandsRule = st.smallNumbersAreThousands !== false;
  const nowMs = ctx.now || Date.now();
  const toks = tokenize(text);
  const res = { intent: 'unknown', confidence: 0, missing: [], tokens: toks };
  if (!toks.length) return res;
  const used = toks.map(() => false);
  const mark = (s, L) => { for (let q = s; q < s + L; q++) used[q] = true; };

  /* 1) الأسماء المعروفة أولًا: المعامل ثم الزبائن */
  const facIx = ctx.facIndex || buildIndex(ctx.factories, true);
  const custIx = ctx.custIndex || buildIndex(ctx.customers, false);
  const fm = pickMatch(toks, findMatches(toks, used, facIx).filter((m) => m.score >= 0.8));
  let factory = null;
  if (fm) {
    factory = fm.cands.length > 1
      ? { name: toks.slice(fm.best.s, fm.best.s + fm.best.L).join(' '), candidates: fm.cands.map((m) => ({ id: m.e.id, name: m.e.name, score: m.score })) }
      : { id: fm.best.e.id, name: fm.best.e.name, score: fm.best.score, kind: fm.best.kind };
    mark(fm.best.s, fm.best.L);
  }
  /* 1ب) نوع القنينة حين توجد أنواع متعددة («صناعية»، «الكبيرة»…) — قبل الزبائن حتى لا تُفهم اسمًا */
  let typeId = null;
  if (ctx.types && ctx.types.length > 1) {
    for (let k = 0; k < toks.length && !typeId; k++) {
      if (used[k]) continue;
      const t = typeStem(toks[k]);
      if (t.length < 3) continue;
      const hit = ctx.types.find((ty) => typeStems(ty).some((w) => w === t || (t.length >= 4 && w.length >= 4 && (w.indexOf(t) === 0 || t.indexOf(w) === 0))));
      if (hit) { typeId = hit.id; used[k] = true; }
    }
  }
  const cm = pickMatch(toks, findMatches(toks, used, custIx));
  let customer = null;
  if (cm) {
    if (cm.cands.length > 1) {
      const cs = cm.cands.map((m) => ({ id: m.e.id, name: m.e.name, score: m.score, lastAt: m.e.lastAt }))
        .sort((a, b) => (b.lastAt - a.lastAt) || a.name.localeCompare(b.name));
      customer = { name: toks.slice(cm.best.s, cm.best.s + cm.best.L).join(' '), candidates: cs.map((c) => ({ id: c.id, name: c.name, score: c.score })), score: 0.5 };
    } else {
      customer = { id: cm.best.e.id, name: cm.best.e.name, score: cm.best.score, kind: cm.best.kind, said: toks.slice(cm.best.s, cm.best.s + cm.best.L).join(' ') };
    }
    mark(cm.best.s, cm.best.L);
  }

  /* 2) عبارات ثابتة */
  const flags = { noempty: false, negpay: false, debtFrac: 0, credit: false, debtMark: false, ala: false, record: false, fac: false, newItem: false, dayShift: 0 };
  const lx = toks.map((t, k) => (used[k] ? null : lexOf(t)));
  const W = (k) => (lx[k] ? lx[k].word : toks[k]);
  for (let k = 0; k < toks.length; k++) {
    if (used[k]) continue;
    const w = W(k), n1 = k + 1 < toks.length && !used[k + 1] ? W(k + 1) : '';
    const unitN1 = lx[k + 1] && lx[k + 1].cat === 'unit' && lx[k + 1].unit === 'empty';
    // «كل دينه» / «نص دينه»
    if ((w === 'كل' || FRAC[toks[k]] != null) && /^(دينه|دينها|الدين|حسابه|حسابها|ديونه|دينهم)$/.test(toks[k + 1] || '')) {
      flags.debtFrac = w === 'كل' ? 1 : FRAC[toks[k]]; mark(k, 2); continue;
    }
    if (toks[k] === 'خلص' && /^(دينه|دينها|حسابه|حسابها)$/.test(toks[k + 1] || '')) { flags.debtFrac = 1; lx[k] = { cat: 'pay', word: 'خلص' }; used[k + 1] = true; continue; }
    // «بلا قشر» / «بدون قشر» / «من غير قشر»
    if (/^(بلا|بدون|بلاش|غير|بدونه)$/.test(toks[k]) && unitN1) { flags.noempty = true; mark(k, 2); continue; }
    if (/^(ما|مو|ماكو)$/.test(toks[k]) && /^(انطاني|اعطاني|جاب|رجع|عطي|انطي|اعطي|سلم)$/.test(n1) && lx[k + 2] && lx[k + 2].cat === 'unit' && lx[k + 2].unit === 'empty') {
      flags.noempty = true; mark(k, 3); continue;
    }
    if (/^(امانه|عهده|حجز|بالامانه|امانات)$/.test(toks[k])) { flags.noempty = true; mark(k, 1); continue; }
    // «ما دفع» / «بدون فلوس» = دين كامل
    if (/^(ما|مو|بدون|بلا|بلاش|ماكو)$/.test(toks[k]) && /^(دفع|انطاني|اعطاني|فلوس|نقد|دفعت|سدد|واصل)$/.test(n1)) { flags.negpay = true; mark(k, 2); continue; }
    // «له علينا» / «اله عدنا»
    if (/^(له|اله|لها|الها|الهم)$/.test(toks[k]) && /^(علينا|عدنا|عندي|عندنا|عليه)$/.test(toks[k + 1] || '')) { flags.credit = true; lx[k] = { cat: 'credit', word: 'له علينا' }; used[k + 1] = true; continue; }
    if (/^(زياده|زايد)$/.test(toks[k])) { flags.credit = true; lx[k] = { cat: 'credit', word: 'زياده' }; continue; }
    // «على الحساب»
    if (toks[k] === 'ala' && /^(الحساب|حساب|الدين|دين)$/.test(toks[k + 1] || '')) { flags.debtMark = true; lx[k] = { cat: 'debt', word: 'على الحساب' }; used[k + 1] = true; continue; }
    // «اول امس»
    if (toks[k] === 'اول' && /^(امس|البارحه)$/.test(toks[k + 1] || '')) { flags.dayShift = 2; mark(k, 2); continue; }
  }

  /* 3) المقاطع: كل فعل يبدأ مقطعًا، والأرقام والوحدات تتبع آخر مقطع */
  const clauses = [{ type: 'pre', nums: [], units: [], words: [] }];
  let cl = clauses[0];
  const leftovers = [];
  let firstMeaningful = null;
  let moneyNext = false;
  for (let k = 0; k < toks.length; k++) {
    if (used[k]) continue;
    const num = wordsToNumber(toks, k, used);
    if (num) {
      const n = { v: num.value, scaled: num.scaled, unit: null, money: num.scaled || moneyNext, cur: false, per: false, pos: k };
      moneyNext = false;
      let j = k + num.len;
      const nx = j < toks.length && !used[j] ? lexOf(toks[j]) : null;
      if (nx && nx.cat === 'unit') { n.unit = nx.unit; used[j] = true; j++; }
      else if (nx && nx.cat === 'cur') { n.money = true; n.cur = true; used[j] = true; j++; }
      else if (nx && nx.cat === 'money') { n.money = true; used[j] = true; j++; }
      const nx2 = j < toks.length && !used[j] ? lexOf(toks[j]) : null;
      if (nx2 && nx2.cat === 'per') { n.per = true; n.money = true; used[j] = true; j++; }
      cl.nums.push(n);
      if (firstMeaningful == null) firstMeaningful = 'num';
      for (let q = k; q < j; q++) used[q] = true;
      k = j - 1;
      continue;
    }
    const l = lx[k] || lexOf(toks[k]);
    if (!l) { leftovers.push(k); if (firstMeaningful == null) firstMeaningful = 'word'; continue; }
    used[k] = true;
    switch (l.cat) {
      case 'stop': break;
      case 'ala': flags.ala = true; break;
      case 'record': flags.record = true; break;
      case 'fac': flags.fac = true; break;
      case 'newflag': flags.newItem = true; break;
      case 'time': flags.dayShift = 1; break;
      case 'money': moneyNext = true; cl.moneyWord = true; break;
      case 'cur': break;
      case 'per': {
        const last = cl.nums[cl.nums.length - 1];
        if (last) { last.per = true; last.money = true; }
        break;
      }
      case 'unit': cl.units.push({ unit: l.unit, n: l.n, word: l.word }); break;
      default:
        if (firstMeaningful == null) firstMeaningful = l.cat;
        cl = { type: l.cat, word: l.word, nums: [], units: [], words: [] };
        clauses.push(cl);
    }
  }

  const types = {};
  clauses.forEach((c) => { types[c.type] = (types[c.type] || 0) + 1; });
  const has = (t) => !!types[t];
  const of = (list) => clauses.filter((c) => list.indexOf(c.type) >= 0);
  const thousandsHits = [];
  const money = (n) => {
    if (!n.scaled && !n.cur && thousandsRule && n.v > 0 && n.v < 1000) { thousandsHits.push(n.v); return n.v * 1000; }
    return n.v;
  };
  // أول عدد (قناني) في مقاطع معيّنة: رقم بوحدة أو رقم مجرد، وإلا وحدة ضمنية («قنينه»=1)
  // strict: الرقم يجب أن يحمل الوحدة نفسها (مثل «انطاني قشرتين» داخل بيع)
  const countIn = (cs, unitWanted, strict) => {
    for (let a = 0; a < cs.length; a++) {
      const n = cs[a].nums.find((x) => !x.taken && !x.money && !x.per && (!unitWanted || (strict ? x.unit === unitWanted : (!x.unit || x.unit === unitWanted))));
      if (n) { n.taken = true; return n.v; }
    }
    for (let a = 0; a < cs.length; a++) {
      const u = cs[a].units.find((x) => x.n > 0 && (!unitWanted || x.unit === unitWanted));
      if (u && !cs[a].nums.some((x) => !x.money)) return u.n;
    }
    return null;
  };
  const moneyIn = (cs) => {
    for (let a = 0; a < cs.length; a++) {
      const n = cs[a].nums.find((x) => !x.taken && !x.unit && !x.per);
      if (n) { n.taken = true; return money(n); }
    }
    return null;
  };
  const perIn = () => {
    for (let a = 0; a < clauses.length; a++) {
      const n = clauses[a].nums.find((x) => x.per);
      if (n) { n.taken = true; return money(n); }
    }
    return null;
  };
  const anyUnit = (u) => clauses.some((c) => c.units.some((x) => x.unit === u) || c.nums.some((x) => x.unit === u));
  const all = clauses;

  /* 4) النية */
  let intent = 'unknown';
  let strength = 1;
  const facCtx = !!(factory || flags.fac);
  const custIntent = () => !!customer || leftovers.length > 0;
  if (has('query')) intent = 'query';
  else if (facCtx && (has('swap') || has('recv') || has('send') || has('pay') || has('gave') || has('sale') || has('debt') || has('credit') || has('fac'))) {
    if (has('swap')) intent = 'fac_swap';
    else if (has('recv') || (has('sale') && !customer)) intent = 'fac_recv';
    else if (has('send') || (has('gave') && (anyUnit('empty') || !all.some((c) => c.nums.some((x) => x.money))))) intent = 'fac_send';
    else if (has('pay') || has('gave')) intent = 'fac_pay';
    else if (has('debt') || has('credit')) intent = 'fac_debt';
  } else if (facCtx && !customer && all.some((c) => c.nums.length || c.units.length)) {
    intent = anyUnit('empty') ? 'fac_send' : 'fac_recv'; strength = 0.75;
  }
  if (intent === 'unknown' && !has('query')) {
    if (has('purchase') || (flags.newItem && !customer && !has('sale'))) intent = 'purchase';
    else if (has('damage')) intent = 'damage';
    else if (has('expense') && !customer && !has('sale')) intent = 'expense';
    else if (has('gave') && anyUnit('empty') && !has('sale') && !has('ret')) intent = 'ambiguous';
    else if (has('refund') || (has('gaveHim') && (clauses.some((c) => c.moneyWord) || all.some((c) => c.nums.some((x) => x.money))) && countIn(of(['gaveHim'])) == null)) intent = 'refund';
    else if (has('sale') || has('gaveHim') || (has('gave') && !anyUnit('empty')) || (has('swap') && !facCtx)) intent = flags.noempty ? 'sale_noempty' : 'sale';
    else if (flags.noempty && (anyUnit('full') || all.some((c) => c.nums.length))) intent = 'sale_noempty';
    else if (has('got')) {
      const g = of(['got']);
      intent = g.some((c) => c.units.some((u) => u.unit === 'empty') || c.nums.some((x) => x.unit === 'empty')) ? 'empty_return' : 'payment';
    } else if (has('ret')) {
      const r = of(['ret']);
      const moneyOnly = r.some((c) => c.nums.some((x) => x.money)) && !r.some((c) => c.units.length || c.nums.some((x) => x.unit));
      intent = moneyOnly ? 'payment' : 'empty_return';
    } else if (has('credit') || flags.credit) intent = 'credit';
    else if (has('pay') || flags.debtFrac) intent = 'payment';
    else if (has('recv') && custIntent()) intent = anyUnit('empty') ? 'empty_return' : 'payment';
    else if (has('debt') || flags.debtMark || flags.negpay || (flags.record && flags.ala)) intent = 'debt';
    else if (has('expense')) intent = 'expense';
    else if (customer && (anyUnit('full') || all.some((c) => c.nums.some((x) => x.unit === 'full')))) { intent = 'sale'; strength = 0.75; }
  }

  /* 5) الحقول حسب النية */
  const missing = [];
  const needCustomer = () => { if (!customer || !customer.id) missing.push('customer'); };
  const out = { intent };
  if (intent === 'sale' || intent === 'sale_noempty') {
    const qty = countIn(of(['sale', 'gaveHim', 'gave', 'swap']), 'full');
    out.qty = qty != null ? qty : countIn(of(['pre', 'debt', 'pay']), 'full');
    if (out.qty == null) { out.qty = undefined; missing.push('qty'); }
    if (intent === 'sale') {
      let e = countIn(of(['ret']));
      if (e == null) e = countIn(of(['got']), 'empty', true);
      out.empties = e != null ? e : (out.qty || 0);
      out.emptiesDefault = e == null;
    } else out.empties = 0;
    const pr = perIn();
    if (pr != null) out.unitPrice = pr;
    const amt = moneyIn(of(['sale']));
    if (amt != null) out.amount = amt;
    const paid = moneyIn(of(['pay', 'got']));
    if (has('debt') || flags.negpay || flags.debtMark) out.payMode = 'debt';
    else if (paid != null) { out.paid = paid; out.payMode = 'partial'; }
    else { out.payMode = st.defaultPayMode === 'debt' ? 'debt' : 'full'; out.payModeDefault = true; }
    needCustomer();
  } else if (intent === 'empty_return') {
    const e = countIn(of(['ret', 'got', 'recv', 'pre']));
    out.empties = e != null ? e : 1;
    if (e == null) strength = Math.min(strength, 0.85);
    needCustomer();
  } else if (intent === 'ambiguous') {
    out.qty = countIn(of(['gave', 'pre'])) || 1;
    const who = customer ? customer.name : 'الزبون';
    out.options = [
      { intent: 'empty_lend', label: `إعارة قشر لـ${who} (أمانة قشر عنده)` },
      { intent: 'empty_return', label: `إرجاع قشر من ${who}` },
      { intent: 'sale_noempty', label: 'بيع بلا قشر' },
    ];
    strength = 0.5;
  } else if (intent === 'payment' || intent === 'debt' || intent === 'credit' || intent === 'refund') {
    let a = moneyIn(of(['pay', 'got', 'debt', 'credit', 'refund', 'ret', 'recv', 'gaveHim']));
    if (a == null) a = moneyIn(of(['pre']));
    if (a == null && flags.debtFrac && intent === 'payment') {
      out.amountFrom = flags.debtFrac === 1 ? 'all' : (flags.debtFrac === 0.5 ? 'half' : 'part');
      const b = customer && customer.id && ctx.balanceOf ? ctx.balanceOf(customer.id) : null;
      if (b != null && b > 0) a = Math.round(b * flags.debtFrac);
    }
    if (intent === 'credit') out.cashless = true;
    if (a == null) {
      // «أطلب حسين» بلا مبلغ = استعلام عن رصيده
      if ((intent === 'debt' || intent === 'credit') && customer && !flags.record) { out.intent = intent = 'query'; out.query = { type: 'balance' }; }
      else missing.push('amount');
    } else out.amount = a;
    if (intent !== 'query') needCustomer();
  } else if (intent === 'fac_send') {
    const e = countIn(of(['send', 'gave', 'pre', 'fac']));
    if (e == null) missing.push('qty'); else out.empties = e;
    if (!factory || !factory.id) missing.push('factory');
  } else if (intent === 'fac_recv' || intent === 'fac_swap') {
    const n = countIn(of([intent === 'fac_swap' ? 'swap' : 'recv', 'sale', 'pre']));
    if (n == null) missing.push('qty'); else out.qty = n;
    if (intent === 'fac_swap') out.empties = out.qty;
    const paid = moneyIn(of(['pay', 'gave']));
    if (paid != null) out.paid = paid;
    const pr = perIn();
    if (pr != null) out.unitPrice = pr;
    if (!factory || !factory.id) missing.push('factory');
  } else if (intent === 'fac_pay' || intent === 'fac_debt') {
    const a = moneyIn(of(['pay', 'gave', 'debt', 'credit', 'pre']));
    if (a == null) missing.push('amount'); else out.amount = a;
    if (!factory || !factory.id) missing.push('factory');
  } else if (intent === 'expense') {
    let a = moneyIn(of(['expense', 'pre', 'pay']));
    if (a == null) missing.push('amount'); else out.amount = a;
    const words = [];
    clauses.forEach((c) => { if (c.type === 'expense' && !GENERIC_EXP[c.word]) words.push(c.word); });
    leftovers.forEach((k) => words.push(toks[k]));
    if (customer && customer.said) words.push(customer.said);
    if (words.length) out.note = words.join(' ');
    customer = null;
  } else if (intent === 'purchase') {
    const n = countIn(of(['purchase', 'pre', 'sale']));
    if (n == null) missing.push('qty'); else out.qty = n;
    out.target = anyUnit('empty') ? 'empty' : (clauses.some((c) => c.units.some((u) => /ممتل|مليان/.test(u.word))) ? 'full' : 'empty');
    const pr = perIn();
    if (pr != null) { out.unitPrice = pr; if (out.qty) out.amount = pr * out.qty; }
    else { const a = moneyIn(all); if (a != null) out.amount = a; }
    customer = null;
  } else if (intent === 'damage') {
    const n = countIn(all);
    out.qty = n != null ? n : 1;
    out.target = anyUnit('empty') ? 'empty' : 'full';
    customer = null;
  }

  if (intent === 'query') {
    const words = toks.join(' ');
    const q = out.query || { type: 'unknown' };
    if (customer) q.type = 'balance';
    else if (/(منو|من)\s.*(عليه|دين|ديون|اكثر)/.test(words) && !/يطلب/.test(words)) q.type = 'top_debts';
    else if (/منو\s.*يطلب/.test(words)) q.type = 'creditors';
    else if (/(امانه|عنده|عندهم)/.test(words) && /منو/.test(words)) q.type = 'held';
    else if (/(فلوس|نقد|صندوق|كاش|بالجيب|بالصندوق)/.test(words)) q.type = 'cash';
    else if (anyUnit('full') || anyUnit('empty') || /(مخزون|عندي|ممتلي|ممتلئ|قشر)/.test(words)) {
      q.type = 'stock';
      q.what = /قشر|فارغ|فوارغ|قشور/.test(words) ? 'empty' : (/(ممتل|مليان)/.test(words) ? 'full' : 'all');
    }
    out.query = q;
  }

  /* 6) زبون جديد مقترح من الكلمات الباقية */
  const custIntents = { sale: 1, sale_noempty: 1, empty_return: 1, payment: 1, debt: 1, credit: 1, refund: 1, ambiguous: 1, query: 1 };
  if (!customer && custIntents[intent] && leftovers.length && !(intent === 'query' && out.query.type !== 'balance' && out.query.type !== 'unknown')) {
    let run = [leftovers[0]];
    for (let a = 1; a < leftovers.length && run.length < 4; a++) {
      if (leftovers[a] === run[run.length - 1] + 1) run.push(leftovers[a]); else break;
    }
    const nm = run.map((k) => toks[k]);
    if (nm[0].indexOf('لل') === 0 && nm[0].length > 4) nm[0] = nm[0].slice(1);
    customer = { name: nm.join(' '), isNew: true, score: 0.6 };
    if (intent === 'query') out.query.type = 'balance';
    const ix = missing.indexOf('customer');
    if (ix >= 0) missing.splice(ix, 1);
    missing.push('customer');
  }
  if (factory && /^fac_/.test(intent)) out.factory = factory;
  if (customer && intent !== 'expense' && intent !== 'purchase' && intent !== 'damage' && !/^fac_/.test(intent)) out.customer = customer;
  if (flags.dayShift) out.at = nowMs - flags.dayShift * 86400000;
  if (typeId) out.typeId = typeId;
  if (thousandsHits.length) out.thousands = thousandsHits;

  /* 7) الثقة */
  let conf = intent === 'unknown' ? 0 : strength;
  if (out.customer) conf *= out.customer.id ? (out.customer.score || 1) : (out.customer.isNew ? 0.6 : 0.5);
  if (out.factory) conf *= out.factory.id ? (out.factory.score || 1) : 0.5;
  if (missing.length) conf = Math.min(conf, 0.5);
  out.confidence = Math.round(conf * 100) / 100;
  out.missing = missing;
  out.tokens = toks;
  return out;
}
