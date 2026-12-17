// شاشات المرحلة 4: أنواع القناني والمخزن (#/types)، تصدير Excel/CSV (#/export)، وإضافات شاشة المخزون.
import { icon } from './ui.js';
import { esc, fmtNum, relDays } from './util.js';
import * as store from './store.js';
import * as M from './model.js';
import { sectionHead, seg } from './views.js';
import * as V from './voice.js';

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

function voiceScreen() {
  const local = V.isNative();
  const html = `<div class="card"><div class="rc-h"><span class="ri c-green">${icon('mic')}</span><b>${local ? 'العربية مدمجة في التطبيق' : 'الصوت في المتصفح'}</b></div>` +
    `<p class="faint">${local ? 'يُحلّل هاتفك الكلام محليًا حتى بدون إنترنت. لا تحتاج إلى تنزيل لغة أو تغيير إعدادات الهاتف.' : 'النسخة المثبّتة على أندرويد تتضمن حزمة العربية. قد يحتاج المتصفح إلى اتصال بالإنترنت.'}</p>` +
    (V.supported() ? `<button class="btn primary block" data-act="voice-test">${icon('mic')}جرّب الصوت</button>` : '') +
    `</div><div class="section">${sectionHead('للهجة العراقية')}<div class="card"><ul class="tips">` +
    '<li>اضغط مطوّلًا على «سجّل» وتكلّم، ثم اترك الزر حين تنتهي.</li>' +
    '<li>جرّب «رضوان أخذ ثلاث قناني» أو «سجّل ثلاث تلاف على رضوان عبد الهادي».</li>' +
    '<li>راجع الاسم والمبلغ قبل «تأكيد». يمكنك لمس النص لتصحيحه.</li></ul></div></div>';
  return { tab: 'more', title: 'الصوت بلا إنترنت', back: true, html };
}

export const ROUTES4 = { types, export: exportScreen, voice: voiceScreen };
