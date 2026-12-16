// شاشات المرحلة 3: الوصل والطابعة (#/printer)، القفل وإخفاء المبالغ (#/security).
import { icon } from './ui.js';
import { esc } from './util.js';
import * as store from './store.js';
import { sectionHead, moreItem, seg } from './views.js';
import * as PR from './print.js';

function printer() {
  const s = store.getSettings();
  const p = PR.printer();
  const html =
    `<div class="card"><div class="row" style="padding:0"><span class="ri ${p ? 'c-green' : 'c-gray'}">${icon('printer')}</span>` +
    `<span class="rt"><b>${p ? esc(p.name) : 'لم تُختر طابعة'}</b><span class="${p ? 'ltr' : ''}">${p ? esc(p.address) : 'طابعة حرارية بلوتوث 58 أو 80 ملم'}</span></span></div>` +
    `<div class="btn-row" style="margin-top:12px"><button class="btn primary big" data-act="printer-pick">${icon('bluetooth')}${p ? 'تغيير الطابعة' : 'اختر الطابعة'}</button>` +
    `<button class="btn big" data-act="printer-test">${icon('printer')}طباعة تجريبية</button></div></div>` +

    `<div class="section">${sectionHead('الإعدادات')}<div class="list">` +
    `<div class="set-block"><div class="bl">${icon('receipt')}عرض الورق</div>` +
    seg('paper', s.paper || 58, [[58, '58 ملم'], [80, '80 ملم']], 'num') + '</div>' +
    `<div class="set-block"><div class="bl">${icon('bolt')}طباعة تلقائية بعد البيع والتسديد</div>` +
    seg('autoPrint', s.autoPrint ? 1 : 0, [[0, 'معطّلة'], [1, 'مفعّلة']], 'bool') + '</div>' +
    `<div class="set-block"><div class="bl">${icon('pencil')}سطر تحت اسم المحل (اختياري)</div>` +
    `<input class="input" data-setting="receiptLine" value="${esc(s.receiptLine || '')}" placeholder="مثلًا: العنوان أو «توصيل للبيوت»" autocomplete="off"></div>` +
    `<div class="set-block"><div class="bl">${icon('mood-happy')}سطر الشكر في آخر الوصل</div>` +
    `<input class="input" data-setting="receiptThanks" value="${esc(s.receiptThanks || '')}" placeholder="شكرًا لتعاملكم معنا" autocomplete="off"></div>` +
    '</div></div>' +
    `<div class="section"><div class="list">` +
    moreItem('receipt', 'c-blue', 'معاينة شكل الوصل', 'اسم المحل والهاتف من الإعدادات ← معلوماتك', 'data-act="receipt-demo"') +
    moreItem('bluetooth', 'c-gray', 'إعدادات البلوتوث', 'لاقتران طابعة جديدة (الرمز غالبًا 0000 أو 1234)', 'data-act="bt-settings"') +
    '</div></div>' +
    `<p class="faint" style="font-size:.82rem;margin:12px 6px">الوصل يُطبع صورةً (يدعم العربية في كل الطابعات). من تفاصيل أي بيع أو تسديد: «الوصل» للمعاينة والمشاركة، أو «طباعة».</p>`;
  return { tab: 'more', title: 'الوصل والطابعة', back: true, html };
}

const AFTER = [[0, 'فورًا'], [60000, 'بعد دقيقة'], [300000, 'بعد 5 دقائق']];
function security() {
  const s = store.getSettings();
  let lock;
  if (!s.lock) {
    lock = `<div class="card"><div class="row" style="padding:0"><span class="ri c-gray">${icon('lock-open')}</span><span class="rt"><b>القفل غير مفعّل</b>` +
      '<span>أي أحد يمسك هاتفك يرى الحسابات</span></span></div>' +
      `<button class="btn primary block big" style="margin-top:12px" data-act="lock-on" data-mode="device">${icon('fingerprint')}قفل بالبصمة أو رمز الهاتف</button>` +
      `<button class="btn block" style="margin-top:8px" data-act="lock-on" data-mode="pin">${icon('lock')}قفل برمز خاص (4–6 أرقام)</button></div>`;
  } else {
    lock = `<div class="card"><div class="row" style="padding:0"><span class="ri c-green">${icon('lock')}</span><span class="rt"><b>القفل مفعّل</b>` +
      `<span>${s.lockMode === 'pin' ? 'برمز خاص' : 'بالبصمة/النمط/رمز الهاتف'}</span></span></div></div>` +
      `<div class="section"><div class="list"><div class="set-block"><div class="bl">${icon('clock')}يُقفل عند الخروج من التطبيق</div>` +
      seg('lockAfter', s.lockAfter || 0, AFTER, 'num') + '</div>' +
      (s.lockMode === 'pin' ? moreItem('lock', 'c-blue', 'تغيير الرمز الخاص', '', 'data-act="lock-pin"') : moreItem('lock', 'c-blue', 'استعمال رمز خاص بدل البصمة', '', 'data-act="lock-on" data-mode="pin"')) +
      moreItem('lock', 'c-amber', 'اقفل الآن', '', 'data-act="lock-now"') +
      `<div class="set-item tap row" data-act="lock-off"><span class="si c-red">${icon('lock-open')}</span><span class="st"><b class="t-red">إيقاف القفل</b></span></div>` +
      '</div></div>';
  }
  const html = lock +
    `<div class="section">${sectionHead('إخفاء المبالغ')}<div class="list"><div class="set-block">` +
    `<div class="bl">${icon('eye-off')}إخفاء الأرقام المالية في الرئيسية وقائمة الزبائن</div>` +
    seg('hideAmounts', s.hideAmounts ? 1 : 0, [[0, 'ظاهرة'], [1, 'مخفية']], 'bool') +
    '<p class="faint" style="font-size:.8rem;margin-top:8px">مفيد حين تفتح التطبيق أمام الناس. زر العين 👁 أعلى الرئيسية يبدّلها بسرعة.</p></div></div></div>' +
    `<p class="faint" style="font-size:.82rem;margin:12px 6px">مع القفل يُخفى محتوى التطبيق في قائمة التطبيقات الأخيرة. الرمز الخاص لا يُحفظ في النسخ الاحتياطية.</p>`;
  return { tab: 'more', title: 'القفل وإخفاء المبالغ', back: true, html };
}

export const ROUTES3 = { printer, security };
