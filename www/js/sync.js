// الحسابات والمزامنة مع Supabase (دوال RPC فقط — انظر supabase/schema.sql). على نمط تطبيق المولدة (taha).
// - البيانات مصدرها السحابة: كل دخول جديد يمسح الجهاز ثم يسحب. الجهاز يحفظ نسخة للعمل بلا إنترنت فقط،
//   وكل تعديل يُعلَّم للرفع (store.dirtyItems) ويُرفع تلقائيًا حين يعود الاتصال.
// - السحب قبل الرفع دائمًا، ولا رفع قبل اكتمال أول سحب. الأحدث (updatedAt) يفوز لكل سجل.
// - قناة Realtime (Broadcast) إشارة بلا بيانات بعد كل رفع ليسحب الآخرون فورًا، مع استطلاع احتياطي.
// - المفتاح المستعمل هو المفتاح العام (publishable) — ليس سرًا؛ الحماية في دوال الخادم وRLS.
import * as S from './store.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

// للاختبار/الإعداد اليدوي: localStorage['gas.sb'] = {"url":"…","key":"…"} حين يكون config.js فارغًا
const OV = (() => { try { return JSON.parse(localStorage.getItem('gas.sb') || 'null'); } catch (e) { return null; } })();
const URL0 = SUPABASE_URL || (OV && OV.url) || '';
const KEY0 = SUPABASE_KEY || (OV && OV.key) || '';

export const available = () => !!(URL0 && KEY0);
export const cfg = () => S.syncState().cfg;
export const user = () => (cfg() ? cfg().user : null);
export const connected = () => available() && !!cfg();
/** مفعّلة ولا جلسة ← شاشة الدخول */
export const gateRequired = () => available() && !cfg();
/** بعد الدخول وقبل اكتمال أول سحب: لا نعرض بيانات ولا نرفع */
export const loading = () => connected() && !S.syncState().ready;
export const role = () => (cfg() ? cfg().user.role : 'manager');
export const isManager = () => role() === 'manager';

const st = { state: 'idle', at: 0, err: '', busy: false };
const subs = [];
export const status = () => ({ state: st.state, at: st.at, err: st.err, busy: st.busy, pending: S.pendingCount(), connected: connected() });
export function onStatus(f) { subs.push(f); return () => { const i = subs.indexOf(f); if (i >= 0) subs.splice(i, 1); }; }
const notify = () => subs.slice().forEach((f) => { try { f(); } catch (e) { /* لا شيء */ } });
function set(p) {
  const was = st.state + '|' + st.err;
  Object.assign(st, p);
  if (was !== st.state + '|' + st.err) notify();
}

const MSG = {
  'bad credentials': 'اسم المستخدم أو كلمة المرور غير صحيحة',
  locked: 'قُفل الحساب مؤقتًا بعد محاولات خاطئة. حاول بعد 15 دقيقة',
  disabled: 'هذا الحساب موقوف. راجع المدير',
  'username taken': 'اسم المستخدم مستعمل، اختر غيره',
  'bad username': 'اسم المستخدم: حروف إنجليزية صغيرة وأرقام (3 إلى 30)',
  'weak password': 'كلمة المرور قصيرة (6 أحرف على الأقل)',
  'manager only': 'هذه العملية للمدير فقط',
  'already set up': 'الحساب مُعدّ مسبقًا — سجّل الدخول بحساب المدير',
  'cannot delete manager': 'لا يمكن حذف حساب المدير',
  forbidden: 'انتهت الجلسة، سجّل الدخول من جديد',
  'Could not find the function': 'قاعدة البيانات تحتاج تحديثًا: شغّل ملف schema.sql في Supabase',
  PGRST202: 'قاعدة البيانات تحتاج تحديثًا: شغّل ملف schema.sql في Supabase',
};
export function friendly(e) {
  if (e && e.name === 'AbortError') return 'انتهت مهلة الاتصال';
  if (e instanceof TypeError) return 'لا يوجد اتصال بالإنترنت';
  const m = (e && e.message) || '';
  const k = Object.keys(MSG).find((x) => m.indexOf(x) >= 0);
  return k ? MSG[k] : 'تعذّر الاتصال بالخادم';
}

// المفاتيح الجديدة (sb_publishable_…) ليست JWT فلا تُرسل في Authorization؛ القديمة (eyJ…) تُرسل.
function headers(key = KEY0) {
  const h = { apikey: key, 'Content-Type': 'application/json' };
  if (key.indexOf('eyJ') === 0) h.Authorization = 'Bearer ' + key;
  return h;
}
async function rpc(fn, body, timeout, url = URL0, key = KEY0) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const t = setTimeout(() => { if (ctl) ctl.abort(); }, timeout || 20000);
  try {
    const r = await fetch(url.replace(/\/$/, '') + '/rest/v1/rpc/' + fn, {
      method: 'POST', signal: ctl ? ctl.signal : undefined, headers: headers(key), redirect: 'error', body: JSON.stringify(body || {}),
    });
    const txt = await r.text();
    if (!r.ok) {
      let m = txt;
      try { m = JSON.parse(txt).message || txt; } catch (e) { /* نص خام */ }
      const e = new Error(String(m).slice(0, 200));
      e.status = r.status;
      throw e;
    }
    return txt ? JSON.parse(txt) : null;
  } finally { clearTimeout(t); }
}
const authed = (fn, body) => rpc(fn, Object.assign({ p_token: cfg().token }, body || {}));

let onLost = null; // app.js: يُعيد الرسم لشاشة الدخول
export function onSessionLost(fn) { onLost = fn; }
async function expired(e) {
  if (e && (e.message || '').indexOf('forbidden') >= 0 && cfg()) {
    rt.close();
    await S.setSyncCfg(null);
    await S.wipeAll();
    team = null;
    set({ state: 'idle', err: '' });
    if (onLost) onLost();
    return true;
  }
  return false;
}

/* ───── الإعداد الأول والدخول والخروج ───── */
// ربط يدوي من الملف الشخصي، نتحقق من تهيئة مشروع المستخدم قبل حفظ العنوان.
export async function linkProject(url, key, stillOpen) {
  if (available() || cfg()) return;
  url = url.trim().replace(/\/+$/, '');
  key = key.trim();
  if (!/^https:\/\/[a-z0-9]{20}\.supabase\.co$/.test(url) || !/^sb_publishable_[A-Za-z0-9_-]{12,}$/.test(key)) {
    throw new Error('أدخل رابط المشروع ومفتاح النشر العام فقط.');
  }
  let setup;
  try { setup = await rpc('is_setup', {}, 12000, url, key); } catch (e) { throw new Error(friendly(e)); }
  if (typeof setup !== 'boolean') throw new Error('تحقق من إعداد قاعدة البيانات أولًا.');
  if (setup && hasLocalData()) throw new Error('هذا المشروع يحوي حسابًا مسبقًا. لم نغيّر بيانات الهاتف. راجع النسخة الاحتياطية قبل نقل البيانات.');
  if (stillOpen && !stillOpen()) return;
  localStorage.setItem('gas.sb', JSON.stringify({ url, key, pending: true }));
  location.reload();
}
export function hasLocalData() {
  return S.getSettings().onboarded || S.TABLES.some((t) => t !== 'cylTypes' && S.allRaw(t).length) || S.allRaw('cylTypes').length > 1;
}
export const canCancelLink = () => !!(!SUPABASE_URL && OV && OV.pending && !cfg());
export function cancelLink() {
  if (!canCancelLink()) return;
  localStorage.removeItem('gas.sb');
  location.replace('#/');
  location.reload();
}
function confirmLink() {
  if (!OV || !OV.pending || SUPABASE_URL) return;
  delete OV.pending;
  localStorage.setItem('gas.sb', JSON.stringify(OV));
}

export async function isSetup() {
  try { return !!(await rpc('is_setup', {}, 12000)); } catch (e) { throw new Error(friendly(e)); }
}
/** المدير ينشئ المساحة. keepLocal = ما في هذا الجهاز يُرفع (لا يُمسح) */
export async function setup(o) {
  let r;
  try { r = await rpc('setup_workspace', { p_name: o.shop || '', p_username: o.username, p_password: o.password, p_display: o.display }); } catch (e) { throw new Error(friendly(e)); }
  if (!r || r.error) throw new Error(friendly(new Error((r && r.error) || 'bad credentials')));
  confirmLink();
  if (!o.keepLocal) await S.wipeAll();
  await S.setSyncCfg({ token: r.token, user: r.user });
  if (o.keepLocal) {
    await S.markAllDirty();
    await S.setSyncReady(true); // المساحة جديدة فارغة: ما في الجهاز هو البداية
  }
  rt.open();
  return syncNow({ loud: true });
}
/** دخول: يمسح الجهاز ثم يسحب كل شيء من السحابة */
export async function login(username, password) {
  if (canCancelLink() && hasLocalData()) throw new Error('توجد بيانات على هذا الهاتف. ألغِ الربط وراجع النسخة الاحتياطية أولًا.');
  let r;
  try { r = await rpc('login', { p_username: username, p_password: password }); } catch (e) { throw new Error(friendly(e)); }
  if (!r || r.error) throw new Error(friendly(new Error((r && r.error) || 'bad credentials')));
  confirmLink();
  await S.wipeAll();
  await S.setSyncCfg({ token: r.token, user: r.user });
  rt.open();
  return syncNow({ loud: true });
}
export async function logout() {
  try { if (cfg()) await authed('logout', {}); } catch (e) { /* نتجاهل */ }
  rt.close();
  await S.setSyncCfg(null);
  await S.wipeAll();
  team = null;
  set({ state: 'idle', err: '', at: 0 });
}
export async function refreshMe() {
  if (!connected()) return;
  try {
    const u = await authed('me', {});
    const c = cfg();
    if (u && c && (u.role !== c.user.role || u.display !== c.user.display)) await S.setSyncCfg({ token: c.token, user: u });
  } catch (e) { await expired(e); }
}

/* ───── الفريق (للمدير) ───── */
let team = null;
export const teamList = () => team;
export async function loadTeam() {
  if (!connected() || !isManager()) return null;
  try { team = await authed('users_list', {}); notify(); return team; } catch (e) { if (await expired(e)) throw new Error(MSG.forbidden); throw new Error(friendly(e)); }
}
async function teamCall(fn, body) {
  try { const r = await authed(fn, body); await loadTeam(); return r; } catch (e) { if (await expired(e)) throw new Error(MSG.forbidden); throw new Error(friendly(e)); }
}
export const createHelper = (o) => teamCall('user_create', { p_username: o.username, p_password: o.password, p_display: o.display });
export const updateUser = (id, o) => teamCall('user_update', { p_user: id, p_display: o.display || null, p_password: o.password || null, p_active: o.active == null ? null : o.active });
export const deleteUser = (id) => teamCall('user_delete', { p_user: id });

/* ───── السحب والرفع ───── */
let onRemote = null; // app.js: إشعار بما سجّله الآخرون
export function onRemoteLogs(fn) { onRemote = fn; }
async function pull() {
  const first = !S.syncState().ready;
  for (let guard = 0; guard < 60; guard++) {
    let since = S.syncState().lastPull || '1970-01-01T00:00:00Z';
    // الصفحة الأولى تتداخل 5 ثوانٍ: معاملة رفع بدأت قبل المؤشر وانتهت بعده لا تضيع (التطبيق متكرر بلا ضرر)
    if (guard === 0 && S.syncState().lastPull) { const t = Date.parse(since); if (t) since = new Date(t - 5000).toISOString(); }
    const r = await authed('sync_pull', { p_since: since });
    if (!r || !r.n) break;
    const res = await S.applyRemote(r.items || [], user() ? user().display : '');
    await S.setLastPull(r.cursor);
    if (!first && res.logs.length && onRemote) onRemote(res.logs);
    if (r.n < 2000) break;
  }
  if (first) await S.setSyncReady(true);
}
async function push() {
  if (!S.syncState().ready) return;
  for (let guard = 0; guard < 60; guard++) {
    const items = S.dirtyItems(300);
    if (!items.length) return;
    await authed('sync_push', { p_items: items.map((x) => ({ kind: x.kind, id: x.id, ts: x.ts, data: x.data })) });
    await S.markPushed(items);
    rt.ping();
  }
}

let again = false;
let skip = 0;
export async function syncNow(opt) {
  opt = opt || {};
  if (!connected()) return;
  if (st.busy) { again = true; return; }
  st.busy = true;
  if (opt.loud || st.state !== 'ok') set({ state: 'sync', err: '' });
  try {
    await pull();
    await push();
    skip = 0;
    st.busy = false;
    st.at = Date.now();
    set({ state: 'ok', err: '' });
    notify();
    beat();
  } catch (e) {
    st.busy = false;
    if (!(await expired(e))) { skip = 3; set({ state: navigator.onLine === false ? 'offline' : 'err', err: friendly(e) }); }
    if (opt.loud) throw new Error(friendly(e));
  }
  if (again) { again = false; setTimeout(syncNow, 150); }
}

// نبضة كل 3 أيام: كلمة واحدة في القاعدة كي لا تتوقف الخطة المجانية. فشلها صامت.
const BEAT_EVERY = 3 * 24 * 3600 * 1000;
let beating = false;
function beat() {
  let last = 0;
  try { last = +localStorage.getItem('gas.hb') || 0; } catch (e) { /* لا شيء */ }
  if (beating || Date.now() - last < BEAT_EVERY) return;
  beating = true;
  rpc('heartbeat', { p_word: 'غاز' }, 10000)
    .then(() => { try { localStorage.setItem('gas.hb', String(Date.now())); } catch (e) { /* لا شيء */ } })
    .catch(() => {}).then(() => { beating = false; });
}

/* ───── قناة لحظية (Supabase Realtime Broadcast): إشارة بلا بيانات ───── */
const rt = (() => {
  let ws = null, joined = false, ref = 0, hb = null, retry = null, wait = 1500;
  const topic = () => 'realtime:gas-' + ((cfg() && cfg().user && cfg().user.ws) || '');
  const send = (t, event, payload) => { try { ws.send(JSON.stringify({ topic: t, event, payload, ref: String(++ref) })); } catch (e) { /* لا شيء */ } };
  const close = () => {
    clearInterval(hb); clearTimeout(retry); joined = false;
    if (ws) { const w = ws; ws = null; w.onclose = null; w.onerror = null; try { w.close(); } catch (e) { /* لا شيء */ } }
  };
  const open = () => {
    if (ws || !connected() || !cfg().user.ws || document.hidden || typeof WebSocket === 'undefined') return;
    try { ws = new WebSocket(URL0.replace(/^http/, 'ws').replace(/\/$/, '') + '/realtime/v1/websocket?apikey=' + encodeURIComponent(KEY0) + '&vsn=1.0.0'); } catch (e) { ws = null; return; }
    const me = ws;
    me.onopen = () => {
      send(topic(), 'phx_join', { config: { broadcast: { self: false, ack: false }, presence: { key: '' }, postgres_changes: [] } });
      hb = setInterval(() => send('phoenix', 'heartbeat', {}), 25000);
    };
    me.onmessage = (m) => {
      let d;
      try { d = JSON.parse(m.data); } catch (e) { return; }
      if (d.event === 'phx_reply' && d.topic === topic()) { joined = !!(d.payload && d.payload.status === 'ok'); if (joined) { wait = 1500; syncNow(); } }
      else if (d.event === 'broadcast') syncNow();
    };
    const lost = () => { if (ws !== me) return; close(); retry = setTimeout(open, wait); wait = Math.min(wait * 2, 30000); };
    me.onclose = lost;
    me.onerror = lost;
  };
  return {
    open, close,
    get joined() { return joined; },
    ping() { if (joined && ws) send(topic(), 'broadcast', { type: 'broadcast', event: 'ping', payload: {} }); },
  };
})();

/* ───── التشغيل التلقائي ───── */
let pushTimer = null, ticks = 0, started = false;
const POLL_MS = 4000;
export function start() {
  if (!available() || started) return;
  started = true;
  S.on((info) => {
    if (!connected() || !info || info.type === 'remote' || info.type === 'wipe' || info.type === 'sync') return;
    if (S.pendingCount()) { clearTimeout(pushTimer); pushTimer = setTimeout(syncNow, 300); notify(); }
  });
  setInterval(() => {
    if (document.hidden || !connected()) return;
    if (skip > 0) { skip--; return; }
    ticks++;
    if (!rt.joined || ticks % 4 === 0) syncNow();
    if (ticks % 15 === 0) refreshMe();
    if (!rt.joined) rt.open();
  }, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) rt.close();
    else if (connected()) { skip = 0; rt.open(); syncNow(); }
  });
  window.addEventListener('online', () => { skip = 0; rt.open(); syncNow(); });
  window.addEventListener('offline', () => { rt.close(); set({ state: 'offline', err: '' }); });
  if (connected()) { rt.open(); refreshMe(); syncNow(); }
}
