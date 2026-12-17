// شاشات المرحلة 4: أنواع القناني والمخزن (#/types)، تصدير Excel/CSV (#/export)، وإضافات شاشة المخزون.
import { icon } from './ui.js';
import { esc, fmtNum, relDays } from './util.js';
import * as store from './store.js';
import * as M from './model.js';
import { sectionHead, seg } from './views.js';
import * as V from './voice.js';
import { createVoiceModel } from './voice-model.js';

const n4 = (t) => `ممتلئ ${fmtNum(t.F)} · قشر ${fmtNum(t.E)} · عند المعامل ${fmtNum(t.AF)} · أمانة ${fmtNum(t.H)}`;

/** بطاقة السيارة/المخزن (حين يُفعَّل المخزن) */
export function locCard() {
  if (!M.useWh()) return '';
  const x = M.ix();
  const cell = (ic, name, L) => `<div class="loc-c"><div class="loc-h">${icon(ic, 's')}${name}</div>` +
    `<div class="loc-v"><b class="num">${fmtNum(L.F)}</b><span>ممتلئة</span></div><div class="loc-v"><b class="num">${fmtNum(L.E)}</b><span>قشر</span></div></div>`;
  return `<div class="card loc-card" style="margin-top:12px"><div class="loc-grid">${cell('truck', 'السيارة', x.locs.car)}${cell('warehouse', 'المخزن', x.locs.wh)}</div>` +
    `<div class="btn-row" style="margin-top:12px"><button class="btn" data-act="transfer" data-from="wh">${icon('truck')}تحميل للسيارة</button>` +
    `<button class="btn" data-act="transfer" data-from="car">${icon('warehouse')}تنزيل للمخزن</button></div></div>`;
}

/** الأرقام حسب النوع (حين توجد أنواع متعددة) */
export function typesCard() {
  if (!M.multi()) return '';
  const wh = M.useWh();
  return `<div class="section">${sectionHead('حسب النوع', '<button class="link" data-href="#/types">الأنواع</button>')}<div class="list">` +
    M.types().map((t) => {
      const s = M.tstat(t.id);
      return `<div class="row tap" data-href="#/types"><span class="ri c-green">${icon('tank')}</span>` +
        `<span class="rt"><b>${esc(t.name)}</b><span>${esc(n4(s))}${wh ? ` · السيارة ${fmtNum(s.car.F)}/${fmtNum(s.car.E)} · المخزن ${fmtNum(s.wh.F)}/${fmtNum(s.wh.E)}` : ''}</span></span>` +
        `<span class="re"><b class="num">${fmtNum(s.F + s.E + s.AF + s.H)}</b></span></div>`;
    }).join('') + '</div></div>';
}

/* ---------------- أنواع القناني والمخزن ---------------- */
function types() {
  const def = M.typeId();
  const all = store.all('cylTypes').slice().sort((a, b) => (a.order || 0) - (b.order || 0));
  const act = all.filter((t) => !t.archived);
  const arch = all.filter((t) => t.archived);
  const row = (t) => {
    const s = M.tstat(t.id);
    return `<div class="row tap" data-act="type-edit" data-id="${t.id}"><span class="ri ${t.archived ? 'c-gray' : 'c-green'}">${icon('tank')}</span>` +
      `<span class="rt"><b>${esc(t.name)}${t.id === def ? ' <span class="badge">الافتراضي</span>' : ''}</b><span>${esc(n4(s))}</span></span>${icon('chevron-left', 's faint')}</div>`;
  };
  const html =
    `<div class="section" style="margin-top:0">${sectionHead('أنواع القناني')}<div class="list">${act.map(row).join('')}</div>` +
    `<button class="btn primary block" style="margin-top:10px" data-act="type-new">${icon('plus')}نوع جديد (صناعية، كبيرة…)</button>` +
    `<p class="faint" style="font-size:.82rem;margin:8px 6px">${act.length > 1
      ? 'يظهر اختيار النوع في البيع والمعمل والمخزون، ولكل نوع سعره في «الأسعار». في «سجّل» قل اسم النوع: «أحمد أخذ 2 صناعية».'
      : 'عندك نوع واحد، فلا يظهر اختيار النوع في أي مكان. أضف نوعًا ثانيًا إن كنت تبيع أكثر من نوع.'}</p>` +
    (arch.length ? `<div class="list" style="margin-top:10px">${arch.map(row).join('')}</div>` : '') + '</div>' +

    `<div class="section">${sectionHead('السيارة والمخزن')}<div class="list">` +
    `<div class="set-block"><div class="bl">${icon('warehouse')}عندي مخزن غير السيارة</div>` +
    seg('useWarehouse', M.useWh() ? 1 : 0, [[0, 'لا'], [1, 'نعم']], 'bool') +
    '<p class="faint" style="font-size:.82rem;margin-top:8px">عند التفعيل: يُعرض ما في السيارة وما في المخزن منفصلين، وتختار المكان في الاستلام والبيع والجرد، وتسجّل «تحميل للسيارة» و«تنزيل للمخزن». كل ما سُجّل قبل التفعيل يُحسب في السيارة.</p></div>' +
    '</div>' + (M.useWh() ? locCard() : '') + '</div>';
  return { tab: 'more', title: 'أنواع القناني والمخزن', back: true, html };
}

/* ---------------- التصدير (Excel / CSV) ---------------- */
function exportScreen() {
  const s = store.getSettings();
  const html =
    `<div class="card"><div class="row" style="padding:0"><span class="ri c-green">${icon('file-sheet')}</span><span class="rt"><b>ملف Excel كامل</b>` +
    '<span>أوراق: ملخص، الزبائن، الحركات، المعامل، المصروفات، المخزون حسب النوع</span></span></div>' +
    `<div class="field" style="margin-top:12px"><label>الحركات</label>${seg('exportRange', s.exportRange || 'all', [['month', 'هذا الشهر'], ['3m', 'آخر 3 أشهر'], ['all', 'الكل']])}</div>` +
    `<button class="btn primary block big" data-act="export-xlsx">${icon('download')}تصدير Excel (.xlsx)</button></div>` +
    `<div class="section">${sectionHead('ملفات CSV منفصلة')}<div class="list">` +
    ['customers:الزبائن وأرصدتهم:users', 'movements:الحركات:history', 'factories:المعامل:factory', 'expenses:المصروفات:expense'].map((d) => {
      const a = d.split(':');
      return `<div class="set-item tap row" data-act="export-csv" data-what="${a[0]}"><span class="si c-blue">${icon(a[2])}</span><span class="st"><b>${a[1]}</b><span>يُفتح في برامج الجداول</span></span>${icon('download', 's faint')}</div>`;
    }).join('') + '</div></div>' +
    `<p class="faint" style="font-size:.82rem;margin:12px 6px">التصدير للقراءة والطباعة فقط. للنقل إلى هاتف آخر استعمل «النسخ الاحتياطي».${s.lastExportAt ? ' آخر تصدير ' + esc(relDays(s.lastExportAt)) + '.' : ''}</p>`;
  return { tab: 'more', title: 'تصدير Excel', back: true, html };
}

/* ---------------- الصوت بلا إنترنت (#/voice) ---------------- */
// الحالة تُقرأ من الهاتف مرة عند فتح الشاشة وتُحدَّث مع تقدّم التنزيل
let model;
export function voiceModel(ctx) {
  if (!model) {
    model = createVoiceModel(V, () => ctx.schedule());
    const sync = () => model.show(location.hash === '#/voice' && !document.hidden);
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('hashchange', sync);
    window.addEventListener('focus', () => {
      if (location.hash === '#/voice' && !document.hidden) model.refresh();
    });
    sync();
  }
  return model;
}
function voiceScreen(p, ctx) {
  const vs = voiceModel(ctx).state;
  const st = vs.info || { state: 'checking' };
  const dl = vs.download;
  const card = (cls, ic, title, sub, extra) =>
    `<div class="card"><div class="row" style="padding:0"><span class="ri ${cls}">${icon(ic)}</span><span class="rt"><b>${title}</b><span>${sub}</span></span></div>${extra || ''}</div>`;
  const dlBtn = `<button class="btn primary block big" style="margin-top:12px" data-act="voice-dl">${icon('download')}${dl ? 'إعادة المحاولة' : 'نزّل العربية'}</button>`;
  const setBtn = `<button class="btn block" style="margin-top:12px" data-act="voice-settings">${icon('settings')}افتح إعدادات الإدخال الصوتي</button>`;
  const steps = '<ol class="upd-steps" style="margin-top:10px"><li>افتح خدمة الإدخال الصوتي في الهاتف</li><li>اختر «التعرّف على الكلام بلا اتصال» أو «اللغات»</li><li>نزّل العربية ثم ارجع إلى التطبيق</li></ol>';
  let main;
  if (st.state === 'web') main = card('c-gray', 'device', 'هذه الميزة في التطبيق على الهاتف', 'في المتصفح يستعمل الصوت خدمة المتصفح');
  else if (st.state === 'checking') main = card('c-blue spin', 'refresh', 'أفحص العربية على هاتفك…', '');
  else if (st.state === 'installed') main = card('c-green', 'check-circle', 'العربية منزّلة على الهاتف ✓', 'جاهزة للتعرّف على الكلام بلا إنترنت' + (st.lang ? ' · ' + esc(st.lang) : ''));
  else if (dl && dl.state === 'error') {
    const why = dl.code === 1 || dl.code === 2 ? 'تحقّق من اتصال الإنترنت ثم أعد المحاولة.' : 'أعد المحاولة أو نزّلها من إعدادات الهاتف.';
    main = card('c-amber', 'alert', 'تعذّر تنزيل العربية', why, dlBtn + setBtn);
  } else if (dl && dl.slow) {
    main = card('c-amber', 'info', 'لم يؤكّد الهاتف اكتمال التنزيل بعد', 'تحقّق من اتصال Wi-Fi والمساحة المتاحة. سنواصل الفحص تلقائيًا.', dlBtn + setBtn);
  } else if (dl) {
    const pct = dl.progress;
    const title = pct ? (pct === 100 ? 'جارٍ تثبيت العربية…' : 'جارٍ تنزيل العربية · ' + pct + '%')
      : dl.state === 'scheduled' ? 'التنزيل في قائمة الانتظار' : 'بانتظار تأكيد الهاتف…';
    const hint = pct ? 'اترك الهاتف متصلًا بالإنترنت.' : 'قد يحتاج الهاتف إلى Wi-Fi. سنفحص التثبيت تلقائيًا.';
    const bar = pct
      ? `<div class="pbar upd-bar" role="progressbar" aria-label="تنزيل العربية" aria-valuenow="${pct}"><i style="width:${pct}%"></i></div>`
      : '<div class="pbar upd-bar voice-loading" role="progressbar" aria-label="بانتظار تنزيل العربية"><i></i></div>';
    main = card('c-blue', 'cloud-down', title, hint, bar + setBtn);
  } else if (st.state === 'downloadable') {
    main = card('c-amber', 'cloud-down', 'العربية متوفرة للتنزيل', 'نزّلها مرة واحدة بالإنترنت لتستخدم الصوت بلا اتصال.', dlBtn);
  } else {
    main = card('c-amber', 'info', 'نزّل العربية من إعدادات الهاتف',
      st.state === 'online' ? 'خدمة الصوت الحالية تتعرّف على العربية عبر الإنترنت فقط.' : 'تعذّر فحص العربية مباشرةً على هذا الهاتف.', steps + setBtn);
  }
  const html = main +
    `<div class="btn-row" style="margin-top:12px"><button class="btn" data-act="voice-test">${icon('mic')}جرّب الصوت</button>` +
    `<button class="btn" data-act="voice-refresh">${icon('refresh')}إعادة الفحص</button></div>` +
    `<div class="section">${sectionHead('للهجة العراقية')}<div class="card"><ul class="tips">` +
    '<li>اضغط مطوّلًا على زر «سجّل» في الأسفل وتكلّم فورًا، واترك الزر حين تنتهي.</li>' +
    '<li>قل الاسم أولًا ثم العدد والمبلغ: «رضوان أخذ ثلاث قناني ودفع عشرين».</li>' +
    '<li>ما تقوله يبقى ظاهرًا ولا يُسجَّل شيء قبل «تأكيد».</li>' +
    '<li>إن تكرر خطأ في اسم زبون، صحّحه مرة واضغط «تذكّر» فيفهمه بعدها.</li></ul></div></div>';
  return { tab: 'more', title: 'الصوت بلا إنترنت', back: true, html };
}

export const ROUTES4 = { types, export: exportScreen, voice: voiceScreen };
