// الشاشات: كل شاشة دالة ترجع { tab, title, back?, html }. لا مستمعات هنا (كل التفاعل عبر data-act / data-form / data-href).
// المرحلة 0: الهيكل والتصميم بأرقام صفرية. الأرقام الحقيقية تأتي من calc.js في المرحلة 1.
import { icon, stepper, quickNums } from './ui.js';
import { esc, fmtNum, amountWords } from './util.js';
import * as store from './store.js';

const SOON = 'data-act="soon"';

/* ---------------- أجزاء مشتركة ---------------- */
function emptyState(ic, title, text, btn) {
  return `<div class="empty"><div class="ei">${icon(ic)}</div><h3>${esc(title)}</h3>` +
    (text ? `<p>${esc(text)}</p>` : '') + (btn || '') + '</div>';
}
function sectionHead(title, link) {
  return `<div class="section-h"><h3>${esc(title)}</h3>${link || ''}</div>`;
}
function stat(ic, label, val, sub, extra) {
  return `<div class="stat" ${SOON}><div class="lbl">${icon(ic)}${esc(label)}</div>` +
    `<div class="val">${val}</div><div class="sub">${sub}</div>${extra || ''}</div>`;
}
function qaBtn(ic, label, color, act) {
  return `<button class="qa-btn" data-act="${act || 'soon'}"><span class="qi ${color}">${icon(ic)}</span>${esc(label)}</button>`;
}

/* ---------------- الرئيسية ---------------- */
function home() {
  const s = store.getSettings();
  const lowPct = Math.min(100, Math.round((0 / Math.max(1, s.lowFullAlert * 4)) * 100));
  const html =
    `<button class="rec-bar" data-act="rec"><span class="bolt">${icon('bolt')}</span>` +
    '<span class="txt"><b>سجّل…</b><span>مثال: أحمد أخذ 3 قناني ودفع 20</span></span>' +
    `<span class="mic">${icon('mic')}</span></button>` +

    '<div class="hero"><div class="hero-grid">' +
    stat('cash', 'نقد اليوم', '0<small>د.ع</small>', 'في اليد: 0') +
    stat('debt', 'ديون الزبائن', '0<small>د.ع</small>', 'على 0 زبون') +
    stat('tank', 'ممتلئ', '0', `حد التنبيه ${s.lowFullAlert}`, `<div class="meter"><i style="width:${lowPct}%"></i></div>`) +
    stat('tank-o', 'قشر', '0', 'عند المعامل: 0') +
    '</div></div>' +

    `<div class="section">${sectionHead('إجراءات سريعة')}<div class="qa">` +
    qaBtn('sale', 'بيع', 'c-green') + qaBtn('cash', 'تسديد', 'c-blue') + qaBtn('debt', 'دين', 'c-red') +
    qaBtn('recycle', 'قشر رجع', 'c-gray') + qaBtn('truck-send', 'إرسال للمعمل', 'c-amber') +
    qaBtn('truck-recv', 'استلام من المعمل', 'c-green') + qaBtn('expense', 'مصروف', 'c-red') + qaBtn('route', 'جولة اليوم', 'c-blue') +
    '</div></div>' +

    `<div class="section">${sectionHead('اليوم')}<div class="card today tap" ${SOON}>` +
    '<div class="cell"><b>0</b><span>بيع (قنينة)</span></div><div class="cell"><b>0</b><span>ربح</span></div>' +
    '<div class="cell"><b class="t-red">0</b><span>دين جديد</span></div><div class="cell"><b>0</b><span>مصروف</span></div></div></div>' +

    `<div class="section">${sectionHead('آخر الحركات')}<div class="card">` +
    emptyState('history', 'لا حركات بعد', 'سجّل أول بيع من زر «سجّل» أو من الأزرار السريعة.',
      `<button class="btn primary" data-act="rec">${icon('bolt')}سجّل أول حركة</button>`) +
    '</div></div>';
  return { tab: 'home', title: store.getSettings().shopName || 'وكيل الغاز', html };
}

/* ---------------- الزبائن ---------------- */
const CUST_FILTERS = [
  ['all', 'الكل'], ['debt', 'عليهم دين'], ['credit', 'له علينا'], ['held', 'عندهم أمانة'],
  ['late', 'متأخرون'], ['pinned', 'مهمّون'], ['nophone', 'بلا هاتف'],
];
function customers(p, ctx) {
  const st = ctx.state('customers', { filter: 'all', q: '' });
  const chips = CUST_FILTERS.map(([k, l]) =>
    `<button class="chip${st.filter === k ? ' on' : ''}" data-act="cust-filter" data-v="${k}">${esc(l)}</button>`).join('');
  const html =
    '<div class="field" style="margin-bottom:10px">' +
    `<input class="input" type="search" data-bind="customers.q" value="${esc(st.q)}" placeholder="ابحث بالاسم أو الهاتف…" autocomplete="off"></div>` +
    `<div class="chips">${chips}</div>` +
    '<div class="card" style="margin-top:6px">' +
    emptyState('users', 'لا زبائن بعد', 'أضف أول زبون، أو اكتب اسمه مباشرة في «سجّل» وسيُقترح إنشاؤه.',
      `<button class="btn primary" ${SOON}>${icon('user-plus')}أضف أول زبون</button>`) +
    '</div>';
  return { tab: 'customers', title: 'الزبائن', html };
}

/* ---------------- المخزون ---------------- */
function stockCard(ic, color, label, sub) {
  return `<div class="sc"><div class="sh"><span class="dot ${color}">${icon(ic)}</span>${esc(label)}</div>` +
    `<div class="sv">0</div><div class="ss">${esc(sub)}</div></div>`;
}
function stock() {
  const html =
    '<div class="stock-grid">' +
    stockCard('tank', 'c-green', 'ممتلئ', 'جاهزة للبيع') +
    stockCard('tank-o', 'c-gray', 'قشر', 'فارغة في يدي') +
    stockCard('factory', 'c-amber', 'عند المعامل', 'أُرسلت ولم ترجع') +
    stockCard('users', 'c-blue', 'أمانة عند الزبائن', 'قناني لنا عند الناس') +
    '</div>' +
    '<div class="card" style="margin-top:12px"><div style="display:flex;align-items:center;justify-content:space-between">' +
    '<b>المجموع الكلي الذي أملكه</b><b class="num" style="font-size:1.3rem">0 قنينة</b></div>' +
    '<div class="bar4"><i style="width:0"></i></div>' +
    '<p class="faint" style="font-size:.82rem;margin-top:8px">هذا الرقم ثابت إلا عند الشراء أو التلف أو الجرد.</p></div>' +
    `<div class="section"><div class="btn-row"><button class="btn" ${SOON}>${icon('list')}جرد فعلي</button>` +
    `<button class="btn" ${SOON}>${icon('plus')}شراء قناني</button></div></div>`;
  return { tab: 'stock', title: 'المخزون', html };
}

/* ---------------- المزيد ---------------- */
function moreItem(ic, color, title, sub, attrs) {
  return `<div class="set-item tap row" ${attrs}><span class="si ${color}">${icon(ic)}</span>` +
    `<span class="st"><b>${esc(title)}</b>${sub ? `<span>${esc(sub)}</span>` : ''}</span>${icon('chevron-left', 's faint')}</div>`;
}
function more(p, ctx) {
  const html =
    '<div class="list">' +
    moreItem('factory', 'c-amber', 'المعامل', 'الإرسال والاستلام والحساب', SOON) +
    moreItem('map-pin', 'c-blue', 'المناطق والجولة', '', SOON) +
    moreItem('tag', 'c-green', 'الأسعار', 'سعر القنينة بالفترات وأسعار التعبئة', SOON) +
    moreItem('chart', 'c-green', 'التقارير والأرباح', '', SOON) +
    moreItem('expense', 'c-red', 'المصروفات', '', SOON) +
    moreItem('notes', 'c-blue', 'الملاحظات والتذكيرات', '', SOON) +
    moreItem('history', 'c-gray', 'سجل النشاط', 'كل حركة مع التراجع والاسترجاع', SOON) +
    '</div><div class="list" style="margin-top:12px">' +
    moreItem('settings', 'c-gray', 'الإعدادات', 'المظهر، حجم الخط، الاهتزاز', 'data-href="#/settings"') +
    moreItem('backup', 'c-green', 'النسخ الاحتياطي', 'تصدير واستعادة', SOON) +
    moreItem('components', 'c-blue', 'تجربة المكوّنات', 'للتأكد من الشيت والتوست والمبلغ بالحروف', 'data-href="#/dev"') +
    '</div>' + versionLine(ctx);
  return { tab: 'more', title: 'المزيد', html };
}
function versionLine(ctx) {
  const i = ctx.appInfo;
  return `<div class="ver">وكيل الغاز · الإصدار <b class="num">${esc(i.build || 'تطوير')}</b>` +
    `<br>WebView ${esc(String(window.__wv || '?'))} · قاعدة البيانات ${store.status.memOnly ? '<span class="t-red">في الذاكرة فقط!</span>' : 'IndexedDB'}</div>`;
}

/* ---------------- الإعدادات ---------------- */
function seg(name, cur, opts) {
  return `<div class="seg">${opts.map(([v, l, ic]) =>
    `<button class="${String(cur) === String(v) ? 'on' : ''}" data-act="set" data-k="${name}" data-v="${v}">${ic ? icon(ic) : ''}${esc(l)}</button>`).join('')}</div>`;
}
// حالة حماية التخزين: داخل تطبيق أندرويد البيانات في ذاكرة التطبيق الخاصة (لا تُمسح إلا بحذف التطبيق أو «مسح البيانات»)
function storageItem(per, native) {
  let ic = 'shield', c = 'c-green', t = 'التخزين محمي من المسح التلقائي';
  if (!per && native) { ic = 'database'; c = 'c-blue'; t = 'البيانات محفوظة داخل التطبيق'; }
  else if (per === false) { ic = 'alert'; c = 'c-amber'; t = 'المتصفح قد يمسح البيانات عند امتلاء الذاكرة'; }
  else if (per == null) { ic = 'clock'; c = 'c-gray'; t = 'جارٍ فحص حماية التخزين…'; }
  return `<div class="set-item"><span class="si ${c}">${icon(ic)}</span><span class="st"><b>${t}</b>` +
    '<span>كل حركة تُكتب فورًا مع مرآة احتياطية. النسخ الخارجية (خارج الهاتف) تأتي في المرحلة 1.</span></span></div>';
}
function settings(p, ctx) {
  const s = store.getSettings();
  const per = store.status.persisted;
  const html =
    '<div class="list">' +
    `<div class="set-block"><div class="bl">${icon('sun-moon')}المظهر</div>` +
    seg('theme', s.theme, [['auto', 'تلقائي', 'device'], ['light', 'فاتح', 'sun'], ['dark', 'داكن', 'moon']]) + '</div>' +
    `<div class="set-block"><div class="bl">${icon('text-size')}حجم الخط</div>` +
    seg('fs', s.fs, [[1, 'عادي'], [2, 'كبير'], [3, 'كبير جدًا']]) + '</div>' +
    `<div class="set-block"><div class="bl">${icon('vibrate')}الاهتزاز عند اللمس والتسجيل</div>` +
    seg('haptics', s.haptics ? 1 : 0, [[1, 'مفعّل'], [0, 'معطّل']]) + '</div>' +
    '</div>' +
    `<div class="section">${sectionHead('حفظ البيانات')}<div class="list">` +
    storageItem(per, ctx.isNative) +
    `<div class="set-item"><span class="si c-blue">${icon('database')}</span><span class="st"><b>قاعدة البيانات</b>` +
    `<span>${store.status.memOnly ? 'تعمل في الذاكرة فقط — ' + esc(store.status.error) : 'IndexedDB · نسخة البنية ' + store.SCHEMA_VER}</span></span></div>` +
    '</div></div>' + versionLine(ctx);
  return { tab: 'more', title: 'الإعدادات', back: true, html };
}

/* ---------------- تجربة المكوّنات (للمطوّر) ---------------- */
function dev(p, ctx) {
  const st = ctx.state('dev', { qty: 3 });
  const n = store.all('notes').length;
  const html =
    '<div class="note info">' + icon('info') + '<span>صفحة لاختبار مكوّنات المرحلة 0 على الجهاز: الشيت، التوست مع التراجع، التأكيد، المُدرِج، والمبلغ بالحروف. تُحذف لاحقًا.</span></div>' +
    `<div class="section">${sectionHead('المُدرِج')}<div class="card">` +
    stepper('qty', st.qty, { min: 0, max: 999 }) + quickNums('qty', [1, 2, 3, 4, 5], st.qty) + '</div></div>' +
    `<div class="section">${sectionHead('حقل مبلغ (data-money)')}<div class="card"><div class="field" style="margin:0">` +
    '<label>المبلغ</label><input class="input money" data-money inputmode="numeric" placeholder="0" autocomplete="off"></div></div></div>' +
    `<div class="section">${sectionHead('أمثلة المبلغ بالحروف')}<div class="list">` +
    [1000, 2000, 10000, 25000, 250000, 1500000].map((v) =>
      `<div class="row"><span class="rt"><b class="num">${fmtNum(v)}</b><span>${esc(amountWords(v))}</span></span></div>`).join('') +
    '</div></div>' +
    `<div class="section">${sectionHead('الشيت والتوست والتخزين')}<div class="card">` +
    `<p class="muted" style="margin-bottom:12px">ملاحظات تجريبية محفوظة في IndexedDB: <b class="num" data-test="note-count">${n}</b></p>` +
    `<button class="btn primary block big" data-act="demo-sheet">${icon('plus')}افتح شيت وأضف ملاحظة</button>` +
    `<div class="btn-row" style="margin-top:10px"><button class="btn" data-act="demo-toast">${icon('check-circle')}توست</button>` +
    `<button class="btn" data-act="demo-confirm">${icon('alert')}تأكيد</button></div></div></div>`;
  return { tab: 'more', title: 'تجربة المكوّنات', back: true, html };
}

export const ROUTES = { home, customers, stock, more, settings, dev };
