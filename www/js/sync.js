// الحسابات والمزامنة مع Supabase (دوال RPC فقط — انظر supabase/schema.sql). على نمط تطبيق المولدة (taha).
// - عند أول دخول للمدير من نسخة محلية تُرحّل بيانات الهاتف إلى المساحة الفارغة.
// - الجلسة المحفوظة تسمح بالعمل دون اتصال، وتبقى التغييرات معلّقة حتى نجاح الرفع.
// - السحب قبل الرفع دائمًا، ولا رفع قبل اكتمال أول سحب. الأحدث (updatedAt) يفوز لكل سجل.
// - قناة Realtime (Broadcast) إشارة بلا بيانات بعد كل رفع ليسحب الآخرون فورًا، مع استطلاع احتياطي.
// - المفتاح المستعمل هو المفتاح العام (publishable) — ليس سرًا؛ الحماية في دوال الخادم وRLS.
import * as S from './store.js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

const URL0 = SUPABASE_URL;
const KEY0 = SUPABASE_KEY;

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
async function rpc(fn, body, timeout) {
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const t = setTimeout(() => { if (ctl) ctl.abort(); }, timeout || 20000);
  try {
    const r = await fetch(URL0.replace(/\/$/, '') + '/rest/v1/rpc/' + fn, {
      method: 'POST', signal: ctl ? ctl.signal : undefined, headers: headers(), redirect: 'error', body: JSON.stringify(body || {}),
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
    if (S.pendingCount()) await S.pauseSync();
    else {
      await S.setSyncCfg(null);
      await S.wipeAll();
    }
    team = null;
    set({ state: 'idle', err: '' });
    if (onLost) onLost();
    return true;
  }
  return false;
}

/* ───── تسجيل الدخول إلى مشروع التطبيق ───── */
function hasLocalData() {
  const settings = S.getSettings();
  return settings.onboarded || settings.shopName || settings.cashOpening ||
    (settings.stockOpening && (settings.stockOpening.full || settings.stockOpening.empty)) ||
    S.TABLES.some((t) => t !== 'cylTypes' && S.allRaw(t).length) || S.allRaw('cylTypes').length > 1;
}

async function attachAccount(r) {
  const cfg = { token: r.token, user: r.user };
  const previous = S.syncState().resumeUser;
  if (previous) {
    if (previous !== r.user.id) throw new Error('توجد تغييرات معلّقة. ادخل بالحساب السابق لمزامنتها أولًا.');
    await S.setSyncCfg(cfg);
    return;
  }
  if (hasLocalData()) {
    if (r.user.role !== 'manager') throw new Error('توجد بيانات محل على هذا الهاتف. سجّل دخول المدير أولًا لنقلها.');
    // نرفض دمج دفترين مختلفين تلقائيًا. عند انقطاع الاتصال يبقى الدفتر المحلي كما هو.
    let page;
    try {
      page = await rpc('sync_pull', { p_token: r.token, p_since: '1970-01-01T00:00:00Z' });
    } catch (e) { throw new Error(friendly(e)); }
    if (!page || page.n !== 0 || !Array.isArray(page.items) || page.items.length) {
      throw new Error('توجد بيانات على الهاتف وفي السحابة. حُفظت نسخة الهاتف كما هي لتجنّب تكرار الحركات. راجع النسخة الاحتياطية قبل الدمج.');
    }
    await S.importLocalSession(cfg);
    return;
  }
  // جهاز جديد بلا سجلات. أزل نوع القنينة الافتراضي وحده قبل استلام نسخة المحل.
  await S.wipeAll();
  await S.setSyncCfg(cfg);
}

export async function login(username, password, opt) {
  if (connected()) return;
  const name = (username || '').trim().toLowerCase();
  if (!name || !password) throw new Error(MSG['bad credentials']);
  let r;
  try { r = await rpc('login', { p_username: name, p_password: password }); } catch (e) { throw new Error(friendly(e)); }
  if (!r || r.error || !r.token || !r.user || !r.user.id || !r.user.active || !['manager','helper'].includes(r.user.role)) {
    throw new Error(friendly(new Error((r && r.error) || 'bad credentials')));
  }
  try { await attachAccount(r); } catch (e) {
    await rpc('logout', { p_token: r.token }, 4000).catch(() => {});
    throw e;
  }
  // The login UI may proceed as soon as the authenticated session is saved.
  // A fresh device still gates data entry until the first pull is complete.
  if (opt && opt.background) {
    set({ state: 'sync', err: '' });
    const token = cfg().token;
    setTimeout(() => { if (cfg() && cfg().token === token) { rt.open(); syncNow(); } }, 80);
    return;
  }
  rt.open();
  return syncNow({ loud: true });
}
export async function logout() {
  if (S.pendingCount()) throw new Error('زامن التغييرات المعلّقة قبل الخروج.');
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
  if (!connected() || !isManager()) throw new Error(MSG['manager only']);
  try { const r = await authed(fn, body); await loadTeam(); return r; } catch (e) { if (await expired(e)) throw new Error(MSG.forbidden); throw new Error(friendly(e)); }
}
export const createHelper = (o) => teamCall('user_create', { p_username: o.username, p_password: o.password, p_display: o.display });
export async function updateUser(id, o) {
  if (!connected() || !isManager()) throw new Error(MSG['manager only']);
  const ownPassword = user().id === id && !!o.password;
  if (ownPassword && S.pendingCount()) throw new Error('زامن التغييرات المعلّقة قبل تغيير كلمة المرور.');
  const args = { p_user: id, p_display: o.display || null, p_password: o.password || null, p_active: o.active == null ? null : o.active };
  if (!ownPassword) return teamCall('user_update', args);
  // الخادم ينهي جلسات الحساب فور تغيير كلمته، فلا نطلب قائمة الفريق بالجلسة المنتهية.
  try { await authed('user_update', args); } catch (e) { await expired(e); throw new Error(friendly(e)); }
  rt.close();
  team = null;
  await S.pauseSync();
}
export const deleteUser = (id) => teamCall('user_delete', { p_user: id });

/* ───── السحب والرفع ───── */
let onRemote = null; // app.js: إشعار بما سجّله الآخرون
export function onRemoteLogs(fn) { onRemote = fn; }
async function pull(token) {
  const first = !S.syncState().ready;
  for (let guard = 0; guard < 60; guard++) {
    let since = S.syncState().lastPull || '1970-01-01T00:00:00Z';
    // الصفحة الأولى تتداخل 5 ثوانٍ: معاملة رفع بدأت قبل المؤشر وانتهت بعده لا تضيع (التطبيق متكرر بلا ضرر)
    if (guard === 0 && S.syncState().lastPull) { const t = Date.parse(since); if (t) since = new Date(t - 5000).toISOString(); }
    const r = await authed('sync_pull', { p_since: since });
    if (!cfg() || cfg().token !== token) return;
    if (!r || !r.n) break;
    const res = await S.applyRemote(r.items || [], user() ? user().display : '');
    if (!cfg() || cfg().token !== token) return;
    await S.setLastPull(r.cursor);
    if (!first && res.logs.length && onRemote) onRemote(res.logs);
    if (r.n < 2000) break;
  }
  if (first && cfg() && cfg().token === token) await S.setSyncReady(true);
}
async function push(token) {
  if (!S.syncState().ready) return;
  for (let guard = 0; guard < 60; guard++) {
    if (!cfg() || cfg().token !== token) return;
    const items = S.dirtyItems(300);
    if (!items.length) return;
    await authed('sync_push', { p_items: items.map((x) => ({ kind: x.kind, id: x.id, ts: x.ts, data: x.data })) });
    if (!cfg() || cfg().token !== token) return;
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
  const token = cfg().token;
  if (opt.loud || st.state !== 'ok') set({ state: 'sync', err: '' });
  try {
    await pull(token);
    if (cfg() && cfg().token === token) await push(token);
    skip = 0;
    st.busy = false;
    if (cfg() && cfg().token === token) {
      st.at = Date.now();
      set({ state: 'ok', err: '' });
      notify();
      beat();
    }
  } catch (e) {
    st.busy = false;
    if (cfg() && cfg().token === token && !(await expired(e))) { skip = 3; set({ state: typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'err', err: friendly(e) }); }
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
