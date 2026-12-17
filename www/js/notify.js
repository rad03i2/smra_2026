// الإشعارات المحلية (القسم 13): @capacitor/local-notifications بلا خادم.
// القناة gas-alerts-2 بصوت مخصص (res/raw/gas_notify.wav). درس: أندرويد يثبّت صوت القناة عند إنشائها —
// لتغيير الصوت لاحقًا استعمل معرّفًا جديدًا (gas-alerts-2) واحذف القديمة.
import * as store from './store.js';
import * as M from './model.js';
import { toast, openSheet, icon } from './ui.js';
import { sfx, haptic } from './fx.js';
import { esc } from './util.js';
import { plan, thresholds, prefsOf } from './notify-plan.js';

const P = (window.Capacitor && window.Capacitor.Plugins) || {};
const native = !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform());
const LN = () => (native ? P.LocalNotifications : null);
export const CHANNEL = 'gas-alerts-2';
export const QUIET = 'gas-quiet';
const OLD_CHANNELS = ['gas-alerts-1']; // عند تغيير الصوت: أضف القديمة هنا لتُحذف
const THR_KEY = 'gas.thr';

export const status = { native, perm: native ? 'unknown' : 'web', exact: null, last: [], scheduled: 0, error: '' };
let ctxRef = null;

export function prefs() { return prefsOf(store.getSettings()); }
export async function setPref(k, v) {
  const n = Object.assign({}, store.getSettings().notif || {}, { [k]: v });
  await store.setSettings({ notif: n });
}

/* ---------------- الأذونات ---------------- */
export async function ensurePermission(force) {
  const ln = LN();
  if (!ln) return true;
  try {
    let p = await ln.checkPermissions();
    if (p.display !== 'granted' && (force || p.display === 'prompt' || p.display === 'prompt-with-rationale')) p = await ln.requestPermissions();
    status.perm = p.display;
    return p.display === 'granted';
  } catch (e) { status.error = e.message; return false; }
}
export async function checkExact() {
  const ln = LN();
  if (!ln || !ln.checkExactNotificationSetting) return null;
  try { const r = await ln.checkExactNotificationSetting(); status.exact = r.exact_alarm; } catch (e) { status.exact = null; }
  return status.exact;
}
export async function openExactSettings() {
  const ln = LN();
  if (ln && ln.changeExactNotificationSetting) { try { await ln.changeExactNotificationSetting(); } catch (e) { /* لا شيء */ } }
  await checkExact();
  if (ctxRef) ctxRef.schedule(true);
}
/** شاشات النظام: battery | autostart | app | notif (DroidPlugin.openSettings) */
export function openSystem(kind) {
  if (!P.Droid || !P.Droid.openSettings) { toast('متاح داخل تطبيق أندرويد فقط', { icon: 'info' }); return; }
  P.Droid.openSettings({ kind }).catch((e) => toast('تعذّر فتح الإعداد: ' + e.message, { kind: 'err' }));
}
export function deviceInfo() {
  if (!P.Droid || !P.Droid.info) return Promise.resolve(null);
  return P.Droid.info().catch(() => null);
}

/* ---------------- الجدولة ---------------- */
function data() {
  return {
    customers: store.all('customers'), factories: store.all('factories'), orders: store.all('orders'),
    notes: store.all('notes'), prices: store.all('prices'), movements: store.all('movements'),
    settings: store.getSettings(), x: M.ix(),
  };
}
export function upcoming() { return plan(data(), Date.now()); }

let chanReady = false;
async function channels(ln) {
  if (chanReady || !ln.createChannel) return;
  for (const id of OLD_CHANNELS) { try { await ln.deleteChannel({ id }); } catch (e) { /* لا شيء */ } }
  await ln.createChannel({ id: CHANNEL, name: 'تنبيهات وكيل الغاز', description: 'التذكيرات والملخص اليومي وتنبيهات المخزون', importance: 4, visibility: 1, sound: 'gas_notify.wav', vibration: true, lights: true, lightColor: '#10b981' });
  await ln.createChannel({ id: QUIET, name: 'اقتراحات هادئة', description: 'من يحتاج غازًا اليوم وتذكير الجرد', importance: 2, visibility: 1, vibration: false });
  chanReady = true;
}

let busy = null, again = false;
/** يلغي كل إشعاراتنا المعلّقة ويعيد جدولة القائمة كاملة */
export async function reschedule() {
  if (store.syncState().cfg && !store.syncState().ready) return null;
  if (busy) { again = true; return busy; }
  busy = (async () => {
    const list = upcoming();
    status.last = list;
    const ln = LN();
    if (!ln) return;
    try {
      const p = await ln.checkPermissions();
      status.perm = p.display;
      if (p.display !== 'granted') return;
      await channels(ln);
      const pend = await ln.getPending();
      const mine = (pend.notifications || []).filter((n) => n.id >= 1000 && n.id < 9000).map((n) => ({ id: n.id }));
      if (mine.length) await ln.cancel({ notifications: mine });
      if (list.length) {
        await ln.schedule({
          notifications: list.slice(0, 300).map((n) => ({
            id: n.id, title: n.title, body: n.body, largeBody: n.body,
            schedule: { at: new Date(n.at), allowWhileIdle: true },
            channelId: n.quiet ? QUIET : CHANNEL, smallIcon: 'ic_stat_gas', iconColor: '#059669',
            extra: { route: n.route, kind: n.kind },
          })),
        });
      }
      status.scheduled = list.length;
      status.error = '';
    } catch (e) {
      status.error = (e && e.message) || String(e);
      console.warn('notify', e);
    }
  })();
  try { await busy; } finally {
    busy = null;
    if (again) { again = false; reschedule(); }
  }
  return null;
}

/** إشعار كل سجل نشاط جديد، بما فيه عمليات المستخدم نفسه. */
export async function activityLog(log) {
  const ln = LN();
  if (!ln || !log || !log.id || !log.text || log.undone) return;
  if (!store.syncState().cfg || !store.syncState().ready) return;
  try {
    const p = await ln.checkPermissions();
    if (p.display !== 'granted') return;
    await channels(ln);
    let hash = 0;
    for (let i = 0; i < log.id.length; i++) hash = (Math.imul(hash,31) + log.id.charCodeAt(i)) | 0;
    await ln.schedule({ notifications:[{
      id: 100000 + ((hash >>> 0) % 2000000000),
      title: 'وكيل الغاز' + (log.by ? ' · ' + log.by : ''),
      body: log.text, channelId: CHANNEL, smallIcon:'ic_stat_gas', iconColor:'#059669',
      extra:{kind:'activity',route:'#/log'}
    }] });
  } catch(e) { status.error = e.message || String(e); }
}

/* ---------------- تنبيه علوي داخل التطبيق ---------------- */
export function banner(n) {
  sfx.play('notify');
  haptic('medium');
  toast(n.title + ' — ' + n.body, { icon: 'bell-ring', ms: 5000, onTap: n.route && ctxRef ? () => ctxRef.go(n.route) : null });
}

/** عتبات المخزون ودين المعمل: مرة لكل عبور (والتطبيق ظاهر دائمًا عند الكتابة ← تنبيه علوي) */
function checkThresholds() {
  if (store.syncState().cfg && !store.syncState().ready) return;
  let prev = null;
  try { prev = JSON.parse(localStorage.getItem(THR_KEY) || 'null'); } catch (e) { prev = null; }
  const r = thresholds(M.ix(), store.getSettings(), store.all('factories'), prev);
  try { localStorage.setItem(THR_KEY, JSON.stringify(r.state)); } catch (e) { /* لا شيء */ }
  r.fire.forEach((n, i) => setTimeout(() => banner(n), 1200 + i * 5200));
}

let permissionAsked = false;
function askOnce() {
  if (!native || permissionAsked || !store.syncState().cfg || !store.syncState().ready) return;
  permissionAsked = true;
  // The Android permission is device-local, not part of the shared ledger.
  const ln = LN();
  if (ln) ln.checkPermissions().then(p => {
    if (p.display === 'prompt' || p.display === 'prompt-with-rationale') return ensurePermission();
  }).then(() => reschedule()).catch(() => {});
}
let timer = 0;
function soon() {
  clearTimeout(timer);
  timer = setTimeout(() => { checkThresholds(); reschedule(); }, 1500);
}

export function initNotify(ctx) {
  ctxRef = ctx;
  const cosmetic = ['theme', 'fs', 'hideAmounts', 'sounds', 'volume', 'haptics', 'lastBackupAt', 'lastExternalBackupAt', 'lastFolderBackupAt'];
  store.on((e) => {
    if (e && (e.type === 'ui' || (e.type === 'settings' && e.keys && e.keys.every(k => cosmetic.indexOf(k) >= 0)))) return;
    if (store.syncState().cfg && !store.syncState().ready) return;
    if (e && e.log) activityLog(e.log);
    askOnce();
    soon();
  });
  const ln = LN();
  if (ln) {
    ln.addListener('localNotificationActionPerformed', (a) => {
      const r = a && a.notification && a.notification.extra && a.notification.extra.route;
      if (r) setTimeout(() => ctx.go(r), 50);
    });
    // التطبيق ظاهر: تنبيه علوي بدل إشعار النظام
    ln.addListener('localNotificationReceived', (n) => {
      if (document.visibilityState !== 'visible' || (n.extra && n.extra.kind === 'activity')) return;
      try { ln.removeDeliveredNotifications({ notifications: [{ id: n.id }] }); } catch (e) { /* لا شيء */ }
      banner({ title: n.title, body: n.body, route: n.extra && n.extra.route });
    });
    if (P.App) P.App.addListener('resume', () => soon());
    checkExact();
  }
  setTimeout(() => {
    // الإذن يُطلب عند أول تشغيل بعد الترحيب (بشرح في شاشة الإشعارات أيضًا)
    askOnce();
    reschedule();
    checkThresholds();
  }, 3000);
}

/* ---------------- مساعدات للإعدادات ---------------- */
export async function test() {
  const ln = LN();
  if (!ln) { banner({ title: 'تجربة', body: 'هكذا يظهر التنبيه داخل التطبيق' }); return 'في المتصفح: يظهر تنبيه داخل التطبيق فقط'; }
  const ok = await ensurePermission(true);
  if (!ok) return 'الإشعارات غير مسموحة — فعّلها من إعدادات الهاتف';
  await channels(ln);
  await ln.schedule({ notifications: [{ id: 8999, title: 'وكيل الغاز', body: 'تجربة الإشعار والصوت ✓ (بعد 5 ثوانٍ)', schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true }, channelId: CHANNEL, smallIcon: 'ic_stat_gas', iconColor: '#059669', extra: { route: '#/notify' } }] });
  return 'سيصل إشعار تجريبي بعد 5 ثوانٍ — أغلق التطبيق لتراه في الشريط';
}

export function pickTime(k) {
  const cur = store.getSettings()[k] || (k === 'morningAt' ? '08:00' : '21:00');
  const s = openSheet({
    title: k === 'morningAt' ? 'وقت إشعارات الصباح' : 'وقت الملخص اليومي',
    body: `<input class="input big-in" type="time" data-t value="${esc(cur)}">`,
    foot: `<button class="btn primary block big" data-save>${icon('check')}حفظ</button>`,
  });
  s.el.querySelector('[data-save]').addEventListener('click', async () => {
    const v = s.el.querySelector('[data-t]').value;
    if (/^\d\d:\d\d$/.test(v)) await store.setSettings({ [k]: v });
    s.close('done');
    toast('حُفظ الوقت', { kind: 'ok' });
  });
}
